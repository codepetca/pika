import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { useTestExitReview } from '@/hooks/useTestExitReview'
import type { TeacherTestGradingStudentRow } from '@/lib/test-api-contract'
import { emptyTestFocusSummary } from '@/lib/tests'

function student(id: string, total: number, signals = total): TeacherTestGradingStudentRow {
  return {
    student_id: id, name: id, first_name: null, last_name: null, email: `${id}@example.test`,
    status: 'in_progress', submitted_at: null, last_activity_at: null,
    points_earned: 0, points_possible: 1, percent: null,
    graded_open_responses: 0, ungraded_open_responses: 0,
    focus_summary: { ...emptyTestFocusSummary(), exit_count: total, away_count: signals,
      window_unmaximize_attempts: signals, route_exit_attempts: signals },
  }
}

describe('useTestExitReview', () => {
  it('keeps existing history quiet, accumulates simultaneous deltas and ignores overlapping signals', () => {
    const { result } = renderHook(() => useTestExitReview())
    const callbacks = { record: result.current.record, reset: result.current.reset, review: result.current.review }
    act(() => result.current.record('a', [student('mia', 2), student('alex', 0)]))
    expect(result.current.pending.size).toBe(0)
    act(() => result.current.record('a', [student('mia', 3), student('alex', 1)]))
    expect([...result.current.pending]).toEqual([['mia', 1], ['alex', 1]])
    act(() => result.current.record('a', [student('mia', 5), student('alex', 1, 3)]))
    expect([...result.current.pending]).toEqual([['mia', 3], ['alex', 1]])
    const unchanged = result.current.pending
    act(() => result.current.record('a', [student('mia', 5), student('alex', 1, 4)]))
    expect(result.current.pending).toBe(unchanged)
    expect(result.current.record).toBe(callbacks.record)
    expect(result.current.reset).toBe(callbacks.reset)
    expect(result.current.review).toBe(callbacks.review)
  })

  it('acknowledges one displayed total and preserves arrivals received before the click', () => {
    const { result } = renderHook(() => useTestExitReview())
    act(() => result.current.record('a', [student('mia', 2), student('alex', 0)]))
    act(() => result.current.record('a', [student('mia', 3), student('alex', 1)]))
    act(() => result.current.record('a', [student('mia', 4), student('alex', 1)]))
    act(() => result.current.review('mia', 3))
    expect([...result.current.pending]).toEqual([['mia', 1], ['alex', 1]])
    act(() => result.current.review('mia', 2))
    expect(result.current.pending.get('mia')).toBe(1)
    act(() => result.current.review('mia', 4))
    expect([...result.current.pending]).toEqual([['alex', 1]])
    act(() => result.current.record('a', [student('mia', 5), student('alex', 1)]))
    expect(result.current.pending.get('mia')).toBe(1)
  })

  it('prunes removals, baselines newly observed students and rebases corrected totals', () => {
    const { result } = renderHook(() => useTestExitReview())
    act(() => result.current.record('a', [student('mia', 2)]))
    act(() => result.current.record('a', [student('mia', 4), student('alex', 8)]))
    expect([...result.current.pending]).toEqual([['mia', 2]])
    act(() => result.current.record('a', [student('mia', 1), student('alex', 9)]))
    expect([...result.current.pending]).toEqual([['alex', 1]])
    act(() => result.current.record('a', [student('mia', 2)]))
    expect([...result.current.pending]).toEqual([['mia', 1]])
    act(() => result.current.record('a', [student('mia', 2), student('alex', 9)]))
    expect([...result.current.pending]).toEqual([['mia', 1]])
  })

  it('clears ownership on test changes and reset, and ignores removed or invalid acknowledgements', () => {
    const { result } = renderHook(() => useTestExitReview())
    act(() => result.current.record('a', [student('mia', 1)]))
    act(() => result.current.record('a', [student('mia', 2)]))
    act(() => result.current.record('b', [student('mia', 7)]))
    expect(result.current.pending.size).toBe(0)
    act(() => result.current.record('b', [student('mia', 8)]))
    act(() => result.current.review('mia', Number.NaN))
    act(() => result.current.review('missing', 8))
    expect(result.current.pending.get('mia')).toBe(1)
    act(() => result.current.reset())
    expect(result.current.pending.size).toBe(0)
    act(() => result.current.review('mia', 8))
    act(() => result.current.record('b', [student('mia', 9)]))
    expect(result.current.pending.size).toBe(0)
  })
})
