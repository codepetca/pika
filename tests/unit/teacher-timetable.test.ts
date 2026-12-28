import { createHash } from 'crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { effectiveSchedule, selectedSchedule, type PeriodConfig } from '@/lib/teacher-today-periods'
import { checkTeacherTimetableAccess, readTeacherTimetable, teacherTimetableWriteSchema, writeTeacherTimetable } from '@/lib/server/teacher-timetable'
import { loadAuthorizedTodayRooms } from '@/lib/server/teacher-today'
import type { AuthenticatedUser } from '@/types'
import type { getServiceRoleClient } from '@/lib/supabase'

vi.mock('@/lib/server/teacher-today', () => ({
  isTeacherTodayEnabled: (user: { role: string }) => process.env.PIKA_TEACHER_TODAY_ENABLED === 'true' && user.role === 'teacher',
  loadAuthorizedTodayRooms: vi.fn(),
}))
const actor = { id: '11111111-1111-4111-8111-111111111111', role: 'teacher' } as AuthenticatedUser
const room = '22222222-2222-4222-8222-222222222222'
const other = '33333333-3333-4333-8333-333333333333'
const revision = '44444444-4444-4444-8444-444444444444'
const config = { periods: [{ name: 'One', roomIds: [room], regular: { start: '09:00', end: '10:00' }, short: { start: '09:00', end: '09:30' } }], override: { date: '2026-12-26', schedule: 'short' as const } }
const token = (value: PeriodConfig | null, visible: string[] = [room]) => createHash('sha256').update(JSON.stringify([revision, [...new Set((value?.periods ?? []).flatMap(period => period.roomIds).filter(id => visible.includes(id)))].sort()])).digest('hex')
const day = () => new Date('2026-12-27T17:00:00Z')
const setup = (response: unknown) => {
  const query = { select: vi.fn(), eq: vi.fn(), maybeSingle: vi.fn(), insert: vi.fn(), update: vi.fn(), single: vi.fn() }
  query.select.mockReturnValue(query); query.eq.mockReturnValue(query); query.insert.mockReturnValue(query); query.update.mockReturnValue(query)
  query.maybeSingle.mockResolvedValue(response); query.single.mockResolvedValue(response)
  const from = vi.fn().mockReturnValue(query)
  return { client: { from } as unknown as ReturnType<typeof getServiceRoleClient>, query, from }
}
afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks() })
describe('account timetable', () => {
  it('requires both server flags and the authenticated account header', () => {
    vi.stubEnv('PIKA_TEACHER_TODAY_ENABLED', 'true'); vi.stubEnv('PIKA_TEACHER_TIMETABLE_ENABLED', 'true')
    expect(() => checkTeacherTimetableAccess(actor, actor.id)).not.toThrow()
    expect(() => checkTeacherTimetableAccess(actor, other)).toThrowError(expect.objectContaining({ statusCode: 403 }))
    vi.stubEnv('PIKA_TEACHER_TIMETABLE_ENABLED', 'false')
    expect(() => checkTeacherTimetableAccess(actor, actor.id)).toThrowError(expect.objectContaining({ statusCode: 404 }))
  })
  it('validates strict inputs and caps total unique classrooms', () => {
    expect(teacherTimetableWriteSchema.safeParse({ revision: null, config, date: '2026-12-27', extra: true }).success).toBe(false)
    expect(teacherTimetableWriteSchema.safeParse({ revision: null, config, date: '2026-02-30' }).success).toBe(false)
    expect(teacherTimetableWriteSchema.safeParse({ revision: null, config: { ...config, override: { date: '2026-02-30', schedule: 'short' } }, date: '2026-12-27' }).success).toBe(false)
    expect(teacherTimetableWriteSchema.safeParse({ action: 'apply', revision: null, date: '2026-12-27', schedule: 'short' }).success).toBe(false)
    expect(teacherTimetableWriteSchema.safeParse({ action: 'apply', revision: token(config), date: '2026-12-27', schedule: 'short', config }).success).toBe(false)
    for (const invalid of [revision, 'A'.repeat(64), 'a'.repeat(63)]) expect(teacherTimetableWriteSchema.safeParse({ revision: invalid, config: null, date: '2026-12-27' }).success).toBe(false)
    const upperId = 'AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA'
    const parsed = teacherTimetableWriteSchema.parse({ revision: null, config: { ...config, periods: [{ ...config.periods[0], roomIds: [upperId] }] }, date: '2026-12-27' })
    expect('config' in parsed && parsed.config?.periods[0].roomIds).toEqual([upperId.toLowerCase()])
    const many = Array.from({ length: 51 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`)
    expect(teacherTimetableWriteSchema.safeParse({ revision: null, date: '2026-12-27', config: { ...config, periods: [{ ...config.periods[0], roomIds: many.slice(0, 50) }, { ...config.periods[0], roomIds: many.slice(50) }] } }).success).toBe(false)
  })
  it('filters inaccessible rooms and expires old overrides without leaking IDs', async () => {
    vi.mocked(loadAuthorizedTodayRooms).mockResolvedValue({ rooms: [{ id: room }] , limited: false } as never)
    const saved = { ...config, periods: [...config.periods, { ...config.periods[0], roomIds: [other] }] }
    const { client, query } = setup({ data: { teacher_id: actor.id, revision, config: saved }, error: null })
    expect(await readTeacherTimetable(actor, client, day())).toEqual({ revision: token(saved), config: { ...config, override: null } })
    expect(query.eq).toHaveBeenCalledWith('teacher_id', actor.id)
  })
  it('fails closed for limited rooms, missing schema, and invalid saved data', async () => {
    vi.mocked(loadAuthorizedTodayRooms).mockResolvedValue({ rooms: [], limited: true } as never)
    await expect(readTeacherTimetable(actor, setup({}).client, day())).rejects.toMatchObject({ statusCode: 503 })
    vi.mocked(loadAuthorizedTodayRooms).mockResolvedValue({ rooms: [], limited: false } as never)
    await expect(readTeacherTimetable(actor, setup({ data: null, error: { code: '42P01' } }).client, day())).rejects.toMatchObject({ statusCode: 503 })
    await expect(readTeacherTimetable(actor, setup({ data: { teacher_id: other, revision, config: null }, error: null }).client, day())).rejects.toMatchObject({ statusCode: 503 })
  })
  it('rejects unknown rooms and stale dates and conflicts on concurrent writes', async () => {
    vi.mocked(loadAuthorizedTodayRooms).mockResolvedValue({ rooms: [{ id: room }], limited: false } as never)
    const { client, query } = setup({ data: null, error: null })
    await expect(writeTeacherTimetable(actor, client, { revision: token(config), config, date: '2026-12-26' }, day)).rejects.toMatchObject({ statusCode: 412 })
    await expect(writeTeacherTimetable(actor, client, { revision: null, config: { ...config, periods: [{ ...config.periods[0], roomIds: [other] }] }, date: '2026-12-27' }, day)).rejects.toMatchObject({ statusCode: 400 })
    await expect(writeTeacherTimetable(actor, client, { revision: token(null), config: null, date: '2026-12-27' }, day)).rejects.toMatchObject({ statusCode: 409 })
    expect(query.eq).toHaveBeenCalledWith('teacher_id', actor.id)
    const insert = setup({ data: null, error: null })
    insert.query.single.mockResolvedValue({ data: null, error: { code: '23505' } })
    await expect(writeTeacherTimetable(actor, insert.client, { revision: null, config: null, date: '2026-12-27' }, day)).rejects.toMatchObject({ statusCode: 409 })
  })
  it('saves a clear with a fresh revision and normalizes expired overrides on write', async () => {
    vi.mocked(loadAuthorizedTodayRooms).mockResolvedValue({ rooms: [{ id: room }], limited: false } as never)
    const { client, query } = setup({})
    query.maybeSingle.mockResolvedValue({ data: { teacher_id: actor.id, revision, config: null }, error: null })
    query.update.mockImplementation(value => {
      query.maybeSingle.mockResolvedValue({ data: { teacher_id: actor.id, ...value }, error: null })
      return query
    })
    const cleared = await writeTeacherTimetable(actor, client, { revision: token(null), config: null, date: '2026-12-27' }, day)
    expect(cleared.config).toBeNull()
    expect(cleared.revision).not.toBe(revision)
    expect(cleared.revision).toMatch(/^[0-9a-f]{64}$/)
    query.maybeSingle.mockResolvedValue({ data: { teacher_id: actor.id, revision, config: null }, error: null })
    const saved = await writeTeacherTimetable(actor, client, { revision: token(null), config, date: '2026-12-27' }, day)
    expect(saved.config?.override).toBeNull()
    expect(saved.revision).not.toBe(cleared.revision)
  })
  it('preserves archived split memberships through apply, edits, clear, and unarchive', async () => {
    const original = { ...config, periods: [{ ...config.periods[0], roomIds: [other, room] }], override: null }
    let row = { teacher_id: actor.id, revision, config: original as typeof original | null }
    const { client, query } = setup({})
    query.maybeSingle.mockImplementation(async () => ({ data: row, error: null }))
    query.update.mockImplementation(value => {
      row = { teacher_id: actor.id, ...value }
      return query
    })
    vi.mocked(loadAuthorizedTodayRooms).mockResolvedValue({ rooms: [{ id: room }], limited: false } as never)
    const applied = await writeTeacherTimetable(actor, client, { action: 'apply', revision: token(original), date: '2026-12-27', schedule: 'short' }, day)
    expect(applied.config?.periods[0].roomIds).toEqual([room])
    expect(row.config?.periods[0].roomIds).toEqual([other, room])
    const edited = await writeTeacherTimetable(actor, client, { revision: applied.revision, date: '2026-12-27', config: { ...applied.config!, periods: [{ ...applied.config!.periods[0], name: 'Edited' }] } }, day)
    expect(row.config?.periods[0]).toMatchObject({ name: 'Edited', roomIds: [other, room] })
    vi.mocked(loadAuthorizedTodayRooms).mockResolvedValue({ rooms: [{ id: room }, { id: other }], limited: false } as never)
    expect((await readTeacherTimetable(actor, client, day())).config?.periods[0].roomIds).toEqual([other, room])
    vi.mocked(loadAuthorizedTodayRooms).mockResolvedValue({ rooms: [{ id: room }], limited: false } as never)
    const cleared = await writeTeacherTimetable(actor, client, { revision: edited.revision, date: '2026-12-27', config: null }, day)
    expect(cleared.config).toBeNull()
    expect(row.config?.periods[0]).toMatchObject({ name: 'Edited', roomIds: [other] })
  })
  it('fails closed if preserving hidden rooms exceeds the membership cap', async () => {
    const visible = Array.from({ length: 50 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`)
    vi.mocked(loadAuthorizedTodayRooms).mockResolvedValue({ rooms: visible.map(id => ({ id })), limited: false } as never)
    const saved = { ...config, periods: [{ ...config.periods[0], roomIds: [other] }] }
    const { client, query } = setup({ data: { teacher_id: actor.id, revision, config: saved }, error: null })
    const edited = { ...config, periods: [{ ...config.periods[0], roomIds: visible }] }
    await expect(writeTeacherTimetable(actor, client, { revision: token(saved), date: '2026-12-27', config: edited }, day)).rejects.toMatchObject({ statusCode: 400 })
    expect(query.update).not.toHaveBeenCalled()
  })
  it('fails on stale CAS, unavailable schedules, wrong actor, and Toronto rollover', async () => {
    vi.mocked(loadAuthorizedTodayRooms).mockResolvedValue({ rooms: [{ id: room }], limited: false } as never)
    const { client, query } = setup({ data: { teacher_id: actor.id, revision, config }, error: null })
    query.update.mockImplementation(() => { query.maybeSingle.mockResolvedValue({ data: null, error: null }); return query })
    await expect(writeTeacherTimetable(actor, client, { action: 'apply', revision: token(config), date: '2026-12-27', schedule: 'short' }, day)).rejects.toMatchObject({ statusCode: 409 })
    expect(query.eq).toHaveBeenCalledWith('revision', revision)
    query.maybeSingle.mockResolvedValue({ data: { teacher_id: other, revision, config }, error: null })
    await expect(writeTeacherTimetable(actor, client, { action: 'apply', revision: token(config), date: '2026-12-27', schedule: 'short' }, day)).rejects.toMatchObject({ statusCode: 503 })
    query.maybeSingle.mockResolvedValue({ data: { teacher_id: actor.id, revision, config: { ...config, periods: [{ ...config.periods[0], short: null }] } }, error: null })
    await expect(writeTeacherTimetable(actor, client, { action: 'apply', revision: token(config), date: '2026-12-27', schedule: 'short' }, day)).rejects.toMatchObject({ statusCode: 400 })
    query.maybeSingle.mockResolvedValue({ data: { teacher_id: actor.id, revision, config }, error: null })
    const clock = vi.fn().mockReturnValueOnce(day()).mockReturnValueOnce(new Date('2026-12-28T05:00:00Z'))
    await expect(writeTeacherTimetable(actor, client, { action: 'apply', revision: token(config), date: '2026-12-27', schedule: 'regular' }, clock)).rejects.toMatchObject({ statusCode: 412 })
  })
  it('rejects edits and clears after visibility changes without a stored revision change', async () => {
    const saved = { ...config, periods: [{ ...config.periods[0], roomIds: [room, other] }] }
    const { client, query } = setup({ data: { teacher_id: actor.id, revision, config: saved }, error: null })
    vi.mocked(loadAuthorizedTodayRooms).mockResolvedValue({ rooms: [{ id: room }], limited: false } as never)
    const snapshot = await readTeacherTimetable(actor, client, day())
    vi.mocked(loadAuthorizedTodayRooms).mockResolvedValue({ rooms: [{ id: room }, { id: other }], limited: false } as never)
    for (const edit of [null, { ...snapshot.config!, periods: [{ ...snapshot.config!.periods[0], name: 'Renamed' }] }]) {
      await expect(writeTeacherTimetable(actor, client, { revision: snapshot.revision, config: edit, date: '2026-12-27' }, day)).rejects.toMatchObject({ statusCode: 409 })
    }
    expect(query.update).not.toHaveBeenCalled()
  })
  it('preserves hidden short hours and their selected day during a visible regular-only edit', async () => {
    const saved = { periods: [{ ...config.periods[0], roomIds: [other] }, { ...config.periods[0], roomIds: [room], short: null }], override: { date: '2026-12-27', schedule: 'short' as const } }
    const { client, query } = setup({ data: { teacher_id: actor.id, revision, config: saved }, error: null })
    query.update.mockImplementation(value => { query.maybeSingle.mockResolvedValue({ data: { teacher_id: actor.id, ...value }, error: null }); return query })
    vi.mocked(loadAuthorizedTodayRooms).mockResolvedValue({ rooms: [{ id: room }], limited: false } as never)
    await writeTeacherTimetable(actor, client, { revision: token(saved), date: '2026-12-27', config: { periods: [{ ...saved.periods[1], name: 'Changed' }], override: null } }, day)
    expect(query.update.mock.calls[0][0].config).toMatchObject({ override: saved.override, periods: [expect.anything(), saved.periods[0]] })
  })
  it('keeps hidden members at original hours when a visible member joins another group', async () => {
    const third = '55555555-5555-4555-8555-555555555555'
    const saved = { ...config, periods: [{ ...config.periods[0], roomIds: [other, room] }, { ...config.periods[0], name: 'Two', roomIds: [third] }] }
    const { client, query } = setup({ data: { teacher_id: actor.id, revision, config: saved }, error: null })
    query.update.mockImplementation(value => { query.maybeSingle.mockResolvedValue({ data: { teacher_id: actor.id, ...value }, error: null }); return query })
    vi.mocked(loadAuthorizedTodayRooms).mockResolvedValue({ rooms: [{ id: room }, { id: third }], limited: false } as never)
    const edited = { ...config, periods: [{ ...saved.periods[1], roomIds: [third, room] }] }
    await writeTeacherTimetable(actor, client, { revision: token(saved, [room, third]), date: '2026-12-27', config: edited }, day)
    expect(query.update.mock.calls[0][0].config.periods).toEqual([edited.periods[0], { ...saved.periods[0], roomIds: [other] }])
  })
  it('displays regular when no short periods are eligible while retaining the selected short day', () => {
    const selected = { ...config, override: { date: '2026-12-27', schedule: 'short' as const } }
    expect(effectiveSchedule(selected, [{ id: room, classDay: 'unknown' }], '2026-12-27')).toBe('regular')
    expect(selectedSchedule(selected, '2026-12-27')).toBe('short')
    expect(selected.override.schedule).toBe('short')
  })
})
