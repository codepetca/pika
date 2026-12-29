import { describe, expect, it } from 'vitest'
import { lessonSharePreviewSchema, lessonShareWriteSchema } from '@/lib/lesson-sharing'

const source = { classroom_id: '11111111-1111-4111-8111-111111111111', id: '22222222-2222-4222-8222-222222222222', date: '2030-01-02', updated_at: '2030-01-01T12:00:00Z', source_artifact_id: '33333333-3333-4333-8333-333333333333', source_blueprint_version_id: '44444444-4444-4444-8444-444444444444' }
const target = { classroom_id: '55555555-5555-4555-8555-555555555555', id: '66666666-6666-4666-8666-666666666666', date: '2030-01-03', updated_at: '2030-01-01T12:00:00Z' }
const mutation = { client_id: '77777777-7777-4777-8777-777777777777', sequence: 1 }

describe('lesson sharing contract', () => {
  it('requires complete immutable source identity and strict dates and revisions', () => {
    expect(lessonSharePreviewSchema.safeParse({ source }).success).toBe(true)
    for (const patch of [{ source_artifact_id: null }, { date: '2030-02-30' }, { updated_at: '2030-01-01T12:00:00' }, { id: 'bad' }, { extra: true }]) {
      expect(lessonSharePreviewSchema.safeParse({ source: { ...source, ...patch } }).success).toBe(false)
    }
  })
  it('requires meaningful content and a valid mutation', () => {
    const input = { source, target, content_markdown: 'Lesson', mutation }
    expect(lessonShareWriteSchema.safeParse(input).success).toBe(true)
    expect(lessonShareWriteSchema.safeParse({ ...input, content_markdown: ' \n ' }).success).toBe(false)
    expect(lessonShareWriteSchema.safeParse({ ...input, mutation: { ...mutation, sequence: 0 } }).success).toBe(false)
    expect(lessonShareWriteSchema.safeParse({ ...input, target: { ...target, title: 'unexpected' } }).success).toBe(false)
  })
})

import { beforeEach, vi } from 'vitest'
import { buildLessonPlanContentFields } from '@/lib/lesson-plan-content'
import { loadLessonShareTargets, writeSharedLesson } from '@/lib/server/lesson-sharing'

const mocks = vi.hoisted(() => ({ from: vi.fn(), save: vi.fn() }))
vi.mock('@/lib/supabase', () => ({ getServiceRoleClient: () => ({ from: mocks.from }) }))
vi.mock('@/lib/server/teacher-week-lesson', () => ({ saveTeacherWeekLesson: mocks.save }))
const actor = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const blueprint = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const write = { source, target, content_markdown: 'New lesson', mutation }
function room(identity: typeof target, text: string) {
  return { id: identity.classroom_id, title: identity.classroom_id === source.classroom_id ? 'Source room' : 'Synthetic room', teacher_id: actor, archived_at: null, start_date: '2029-01-01', end_date: '2031-01-01', source_blueprint_id: blueprint, feature_visibility: null, plans: [{ ...identity, ...buildLessonPlanContentFields(text), blueprint_archived_at: null, source_artifact_id: source.source_artifact_id, source_blueprint_version_id: source.source_blueprint_version_id }] }
}
function database(rooms: unknown[], days: unknown[] = [source, target].map(value => ({ classroom_id: value.classroom_id, date: value.date, is_class_day: true })), timetable: unknown = null) {
  mocks.from.mockImplementation((table: string) => {
    const query: Record<string, unknown> = {}
    for (const method of ['select', 'eq', 'is', 'in']) query[method] = vi.fn(() => query)
    query.maybeSingle = vi.fn(async () => ({ data: timetable, error: null }))
    query.limit = vi.fn((_limit: number, options?: unknown) => options ? query : Promise.resolve({ data: table === 'classrooms' ? rooms : days, error: null }))
    return query
  })
}
beforeEach(() => { vi.clearAllMocks(); vi.useFakeTimers(); vi.setSystemTime(new Date('2029-12-30T12:00:00Z')); database([room(source, 'Source'), room(target, 'Old lesson')]) })
describe('shared lesson verification', () => {
  it('distinguishes same-day namesakes by period and withholds ambiguous choices', async () => {
    vi.stubEnv('PIKA_TEACHER_TODAY_ENABLED', 'true')
    vi.stubEnv('PIKA_TEACHER_TIMETABLE_ENABLED', 'true')
    try {
      const third = { ...target, classroom_id: '88888888-8888-4888-8888-888888888888', id: '99999999-9999-4999-8999-999999999999' }
      const rooms = [room(source, 'Revised'), room(target, 'Original'), room(third, 'Original')]
      const days = [source, target, third].map(item => ({ ...item, is_class_day: true }))
      const periods = [target, third].map((item, index) => ({ name: index ? 'P5' : 'P3', roomIds: [item.classroom_id],
        regular: { start: '09:00', end: '10:00' }, short: null }))
      const config = { periods, override: null }
      database(rooms, days, { teacher_id: actor, config })
      expect((await loadLessonShareTargets(actor, source)).map(item => item.title)).toEqual(['P3 Synthetic room', 'P5 Synthetic room'])
      const custom = { periods: periods.map((period, index) => ({ ...period, name: index ? 'C' : 'U' })), override: null }
      database(rooms.map(item => ({ ...item, title: 'ICS3U' })), days, { teacher_id: actor, config: custom })
      expect((await loadLessonShareTargets(actor, source)).map(item => item.title)).toEqual(['U ICS3U', 'C ICS3U'])
      database(rooms, days, { teacher_id: third.id, config })
      expect(await loadLessonShareTargets(actor, source)).toEqual([])
      database(rooms, days)
      expect(await loadLessonShareTargets(actor, source)).toEqual([])
      await expect(writeSharedLesson(actor, write)).rejects.toMatchObject({ statusCode: 409 })
      expect(mocks.save).not.toHaveBeenCalled()
    } finally { vi.unstubAllEnvs() }
  })
  it('previews related future class-day lessons and hides identical content', async () => {
    expect(await loadLessonShareTargets(actor, source)).toEqual([{ ...target, title: 'Synthetic room', markdown: 'Old lesson' }])
    database([room(source, 'Same'), room(target, 'Same')])
    expect(await loadLessonShareTargets(actor, source)).toEqual([])
  })
  it('fails closed for stale source and filters unrelated, duplicate or non-class days', async () => {
    await expect(loadLessonShareTargets(actor, { ...source, updated_at: '2030-01-01T13:00:00Z' })).rejects.toMatchObject({ statusCode: 409 })
    const unrelated = room(target, 'Old lesson'); unrelated.source_blueprint_id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
    database([room(source, 'Source'), unrelated], [{ classroom_id: source.classroom_id, date: source.date, is_class_day: true }])
    expect(await loadLessonShareTargets(actor, source)).toEqual([])
    const duplicate = room(target, 'Old lesson'); duplicate.plans.push(duplicate.plans[0])
    database([room(source, 'Source'), duplicate], [{ classroom_id: source.classroom_id, date: source.date, is_class_day: true }])
    expect(await loadLessonShareTargets(actor, source)).toEqual([])
    database([room(source, 'Source'), room(target, 'Old lesson')], [{ classroom_id: source.classroom_id, date: source.date, is_class_day: true }, { classroom_id: target.classroom_id, date: target.date, is_class_day: false }])
    expect(await loadLessonShareTargets(actor, source)).toEqual([])
  })
  it('excludes hidden, past, and legacy targets', async () => {
    const hidden = room(target, 'Old lesson'); hidden.feature_visibility = { calendar: false } as never
    database([room(source, 'Source'), hidden], [{ classroom_id: source.classroom_id, date: source.date, is_class_day: true }])
    expect(await loadLessonShareTargets(actor, source)).toEqual([])
    vi.setSystemTime(new Date('2030-01-04T12:00:00Z'))
    database([room(source, 'Source'), room(target, 'Old lesson')], [{ classroom_id: source.classroom_id, date: source.date, is_class_day: true }])
    expect(await loadLessonShareTargets(actor, source)).toEqual([])
    vi.setSystemTime(new Date('2029-12-30T12:00:00Z'))
    const legacy = room(target, 'Old lesson'); legacy.plans[0].content = { type: 'doc', content: [{ type: 'unsupported' }] } as never
    database([room(source, 'Source'), legacy])
    expect(await loadLessonShareTargets(actor, source)).toEqual([])
  })
  it('guards the target revision and accepts only a confirmed new save', async () => {
    const savedPlan = { ...room(target, 'New lesson').plans[0], updated_at: '2030-01-01T13:00:00Z' }
    mocks.save.mockResolvedValue({ applied: true, lesson_plan: savedPlan })
    expect(await writeSharedLesson(actor, write)).toMatchObject({ updated_at: savedPlan.updated_at, markdown: 'New lesson' })
    expect(mocks.save).toHaveBeenCalledWith(actor, expect.objectContaining({ expected_id: target.id, expected_updated_at: target.updated_at }))
    await expect(writeSharedLesson(actor, { ...write, target: { ...target, updated_at: '2030-01-01T11:00:00Z' } })).rejects.toMatchObject({ statusCode: 409 })
    mocks.save.mockResolvedValue({ applied: false, lesson_plan: null })
    await expect(writeSharedLesson(actor, write)).rejects.toMatchObject({ statusCode: 409 })
    mocks.save.mockResolvedValue({ applied: true, lesson_plan: { ...savedPlan, updated_at: target.updated_at } })
    await expect(writeSharedLesson(actor, write)).rejects.toMatchObject({ statusCode: 503 })
  })
  it('rejects rows with a different owner and never saves', async () => {
    const other = room(target, 'Old lesson'); other.teacher_id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
    database([room(source, 'Source'), other])
    await expect(writeSharedLesson(actor, write)).rejects.toMatchObject({ statusCode: 503 })
    expect(mocks.save).not.toHaveBeenCalled()
  })
})
