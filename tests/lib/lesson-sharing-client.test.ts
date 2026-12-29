import { fetchTeacherLessonPlansForRange, invalidateTeacherLessonPlansForClassroom } from '@/lib/teacher-lesson-plans-client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { acknowledgeCalendarShare, changeCalendarShare, finishCalendarShare, lessonShareOfferFromSave, previewLessonSharing, takeCalendarShare, writeLessonSharing, type CalendarShareSession } from '@/lib/lesson-sharing-client'

const source = { classroom_id: '11111111-1111-4111-8111-111111111111', id: '22222222-2222-4222-8222-222222222222', date: '2026-12-29', updated_at: '2026-12-29T12:00:00Z', source_artifact_id: '33333333-3333-4333-8333-333333333333', source_blueprint_version_id: '44444444-4444-4444-8444-444444444444' }
const target = { classroom_id: '55555555-5555-4555-8555-555555555555', id: '66666666-6666-4666-8666-666666666666', date: '2026-12-30', updated_at: '2026-12-29T12:00:00Z', title: 'P5 ICS3U', markdown: 'Before' }
const teacher = '77777777-7777-4777-8777-777777777777'

afterEach(() => vi.unstubAllGlobals())

describe('lesson sharing client', () => {
  it.each(['finish first', 'acknowledgement first'])('waits for the matching Calendar save and finish in either order: %s', order => {
    const session: CalendarShareSession = { teacher, room: source.classroom_id, date: source.date, id: source.id, before: 'Before', draft: 'Before', generation: null, finished: false, acknowledged: null, offered: false }
    const plan = { ...source, content_markdown: 'After' }
    changeCalendarShare(session, 'Intermediate', 1)
    changeCalendarShare(session, 'After', 2)
    acknowledgeCalendarShare(session, 1, 'Intermediate', true, { ...plan, content_markdown: 'Intermediate' })
    expect(takeCalendarShare(session)).toBeNull()
    if (order === 'finish first') finishCalendarShare(session, 'After')
    else acknowledgeCalendarShare(session, 2, 'After', true, plan)
    expect(takeCalendarShare(session)).toBeNull()
    if (order === 'finish first') acknowledgeCalendarShare(session, 2, 'After', true, plan)
    else finishCalendarShare(session, 'After')
    expect(takeCalendarShare(session)?.after).toBe('After')
    expect(takeCalendarShare(session)).toBeNull()
  })

  it('does not offer rejected or superseded Calendar saves', () => {
    const session: CalendarShareSession = { teacher, room: source.classroom_id, date: source.date, id: source.id, before: 'Before', draft: 'Before', generation: null, finished: false, acknowledged: null, offered: false }
    changeCalendarShare(session, 'After', 1)
    acknowledgeCalendarShare(session, 1, 'After', false, { ...source, content_markdown: 'After' })
    finishCalendarShare(session, 'After')
    expect(takeCalendarShare(session)).toBeNull()
    changeCalendarShare(session, 'Newest', 2)
    acknowledgeCalendarShare(session, 1, 'After', true, { ...source, content_markdown: 'After' })
    expect(takeCalendarShare(session)).toBeNull()
  })
  it('offers only a changed, existing, confirmed linked identity', () => {
    const plan = { ...source, content_markdown: 'After' }
    expect(lessonShareOfferFromSave(plan, source.classroom_id, source.date, source.id, 'Before', 'After')).toEqual({ source, before: 'Before', after: 'After' })
    expect(lessonShareOfferFromSave(plan, source.classroom_id, source.date, null, 'Before', 'After')).toBeNull()
    expect(lessonShareOfferFromSave({ ...plan, source_artifact_id: null }, source.classroom_id, source.date, source.id, 'Before', 'After')).toBeNull()
    expect(lessonShareOfferFromSave(plan, source.classroom_id, source.date, target.id, 'Before', 'After')).toBeNull()
    expect(lessonShareOfferFromSave(plan, source.classroom_id, source.date, source.id, 'After', 'After')).toBeNull()
    expect(lessonShareOfferFromSave(plan, source.classroom_id, source.date, source.id, 'Before', '')).toBeNull()
  })
  it('validates preview responses and binds the teacher', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ targets: [target] })))
    vi.stubGlobal('fetch', fetchMock)
    expect(await previewLessonSharing(teacher, source)).toEqual([target])
    expect(fetchMock.mock.calls[0][1].headers['X-Pika-Teacher']).toBe(teacher)
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ targets: [{ ...target, id: 'bad' }] })))
    await expect(previewLessonSharing(teacher, source)).rejects.toThrow()
  })

  it('sends only target identity and validates the returned revision and content', async () => {
    const updated = { ...target, title: 'Renamed P5', markdown: 'After', updated_at: '2026-12-29T12:01:00Z' }
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ target: updated })))
    vi.stubGlobal('fetch', fetchMock)
    expect(await writeLessonSharing(teacher, source, target, 'After')).toEqual(updated)
    const payload = JSON.parse(fetchMock.mock.calls[0][1].body)
    expect(payload.target).toEqual({ classroom_id: target.classroom_id, id: target.id, date: target.date, updated_at: target.updated_at })
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ target: { ...updated, id: source.id } })))
    await expect(writeLessonSharing(teacher, source, target, 'After')).rejects.toThrow()
  })

  it.each([409, 503])('invalidates cached lessons and avoids retrying after HTTP %i', async status => {
    const read = () => fetchTeacherLessonPlansForRange(target.classroom_id, target.date, target.date)
    invalidateTeacherLessonPlansForClassroom(target.classroom_id)
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ lesson_plans: [target] }))
      .mockResolvedValueOnce(new Response(null, { status }))
      .mockResolvedValueOnce(Response.json({ lesson_plans: [] }))
    vi.stubGlobal('fetch', fetchMock)
    expect(await read()).toEqual([target])
    expect(await read()).toEqual([target])
    await expect(writeLessonSharing(teacher, source, target, 'After')).rejects.toThrow(status === 503 ? /could not be confirmed.*re-open/i : /changed.*re-open/i)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(await read()).toEqual([])
    expect(fetchMock).toHaveBeenCalledTimes(3)
    invalidateTeacherLessonPlansForClassroom(target.classroom_id)
  })
})
