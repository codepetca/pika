import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { startClassroomTabSwitch } from '@/lib/classroom-ux-metrics'

describe('classroom ux tab switch metrics', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  beforeEach(() => {
    window.__classroomTabMetrics = []
    window.__classroomTabContentMetrics = []
  })

  it('separates immediate feedback from committed primary content', () => {
    vi.spyOn(performance, 'now').mockReturnValueOnce(10).mockReturnValueOnce(26).mockReturnValueOnce(160)
    const mark = startClassroomTabSwitch('assignments')

    mark.recordFeedback()
    expect(window.__classroomTabContentMetrics).toEqual([])
    mark.recordContent('data')

    const [feedback] = window.__classroomTabMetrics!
    expect(feedback).toEqual({
      tab: 'assignments',
      generation: expect.any(Number),
      startedAt: 10,
      feedbackAt: 26,
      durationMs: 16,
    })
    expect(window.__classroomTabContentMetrics).toEqual([{
      tab: 'assignments',
      generation: feedback.generation,
      startedAt: 10,
      settledAt: 160,
      durationMs: 150,
      outcome: 'data',
    }])
  })

  it('ignores cancelled and superseded marks even when the destination is the same', () => {
    const first = startClassroomTabSwitch('assignments')
    const other = startClassroomTabSwitch('tests')
    const latest = startClassroomTabSwitch('assignments')

    first.recordFeedback()
    first.recordContent('data')
    other.recordContent('data')
    latest.recordFeedback()
    latest.recordContent('empty')
    latest.recordContent('data')
    latest.recordFeedback()

    const cancelled = startClassroomTabSwitch('calendar')
    cancelled.cancel()
    cancelled.recordFeedback()
    cancelled.recordContent('data')

    expect(window.__classroomTabMetrics).toHaveLength(1)
    expect(window.__classroomTabContentMetrics).toEqual([
      expect.objectContaining({
        tab: 'assignments',
        generation: window.__classroomTabMetrics![0].generation,
        outcome: 'empty',
      }),
    ])
  })

  it('keeps error outcomes and caps both metric buffers at 20', () => {
    for (let i = 0; i < 21; i += 1) {
      const mark = startClassroomTabSwitch(`tab-${i}`)
      mark.recordFeedback()
      mark.recordContent('error')
    }

    expect(window.__classroomTabMetrics).toHaveLength(20)
    expect(window.__classroomTabContentMetrics).toHaveLength(20)
    expect(window.__classroomTabMetrics![0].tab).toBe('tab-1')
    expect(window.__classroomTabContentMetrics![19]).toMatchObject({ tab: 'tab-20', outcome: 'error' })
  })

  it('clamps negative durations to 0 when the clock moves backward', () => {
    vi.spyOn(performance, 'now').mockReturnValueOnce(100).mockReturnValue(90)
    const mark = startClassroomTabSwitch('tests')
    mark.recordFeedback()
    mark.recordContent('empty')
    expect(window.__classroomTabMetrics![0].durationMs).toBe(0)
    expect(window.__classroomTabContentMetrics![0].durationMs).toBe(0)
  })
})
