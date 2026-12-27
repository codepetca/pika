import { afterEach, describe, expect, it, vi } from 'vitest'
import { isTeacherTodayEnabled, loadTeacherToday } from '@/lib/server/teacher-today'
import { classroomPageAdmission } from '@/lib/server/classroom-page-access'
import { readClassroomAdmissionRegistry } from '@/lib/server/classroom-admission-registry'
import type { AuthenticatedUser } from '@/types'

vi.mock('@/lib/server/classroom-admission-registry', () => ({ readClassroomAdmissionRegistry: vi.fn() }))
vi.mock('@/lib/server/classroom-page-access', () => ({ classroomPageAdmission: vi.fn(async () => ({ mode: 'legacy' })) }))
const actor = { id: '00000000-0000-4000-8000-000000000001', role: 'teacher' } as AuthenticatedUser
const id = '00000000-0000-4000-8000-000000000002'
const child = '00000000-0000-4000-8000-000000000003'
const room = { id, teacher_id: actor.id, archived_at: null, title: 'Example', theme_color: 'blue', position: 0, feature_visibility: {} }
const root = { id, teacher_id: actor.id, archived_at: null, feature_visibility: {} }
const date = '2026-03-08'
const now = new Date('2026-03-08T15:00:00Z')

type Fixture = Record<string, unknown>
function client(fixtures: Fixture, calls: string[] = []) {
  return { from: () => {
    let key = 'rooms'
    const query: Record<string, unknown> = {}
    query.select = (s: string) => { key = s.includes('class_days:') ? 'class_days' : s.includes('plans:') ? 'plans' : s.includes('assignments:') ? 'assignments' : s.includes('tests:') ? 'tests' : 'rooms'; calls.push(s); return query }
    for (const method of ['eq', 'is', 'in', 'order', 'limit', 'gte', 'lt']) query[method] = (...args: unknown[]) => { calls.push(`${method}:${String(args[0])}`); return query }
    query.then = (resolve: (value: unknown) => unknown) => resolve(fixtures[key] ?? { data: [{ ...root, [key]: [] }], error: null })
    return query
  } } as unknown as Parameters<typeof loadTeacherToday>[0]['supabase']
}
const ok = (data: unknown) => ({ data, error: null })
afterEach(() => { vi.unstubAllEnvs() })

describe('teacher today loader', () => {
  it('denies disabled, invalid and student actors before reading', async () => {
    vi.stubEnv('PIKA_TEACHER_TODAY_ENABLED', 'false')
    expect(isTeacherTodayEnabled(actor)).toBe(false)
    const from = vi.fn()
    await expect(loadTeacherToday({ user: actor, supabase: { from } as never, now })).rejects.toThrow()
    expect(from).not.toHaveBeenCalled()
    vi.stubEnv('PIKA_TEACHER_TODAY_ENABLED', 'true')
    expect(isTeacherTodayEnabled({ ...actor, role: 'student' })).toBe(false)
    expect(isTeacherTodayEnabled({ ...actor, id: 'bad' })).toBe(false)
  })
  it.each(['malformed', 'registry failure'])('fails closed before reads on %s with contextual Home disabled', async failure => {
    vi.stubEnv('PIKA_TEACHER_TODAY_ENABLED', 'true')
    vi.stubEnv('PIKA_CONTEXTUAL_CLASSROOM_HOME_ENABLED', 'false')
    vi.stubEnv('PIKA_CLASSROOM_EXPERIENCE_ADMISSION', failure === 'malformed' ? '{' : JSON.stringify({ version: 2, source: 'registry', bootstrapManifestSha256: 'a'.repeat(64) }))
    if (failure === 'registry failure') vi.mocked(readClassroomAdmissionRegistry).mockRejectedValueOnce(new Error('synthetic'))
    const from = vi.fn()
    await expect(loadTeacherToday({ user: actor, supabase: { from } as never, now })).rejects.toThrow('Unable to load teacher today')
    expect(from).not.toHaveBeenCalled()
  })
  it.each([
    ['oversized', { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x'.repeat(20_001) }] }] }],
    ['malformed', '{bad json'],
  ])('marks %s legacy plans unavailable', async (_name, content) => {
    vi.stubEnv('PIKA_TEACHER_TODAY_ENABLED', 'true')
    const result = await loadTeacherToday({ user: actor, now, supabase: client({ rooms: ok([room]), plans: ok([{ ...root, plans: [{ id: child, classroom_id: id, date, content_markdown: null, content, blueprint_archived_at: null }] }]) }) })
    expect(result.rooms[0]).toMatchObject({ partial: true, lesson: null, unavailable: ['plans'] })
    expect(result.partial).toBe(true)
  })
  it.each([
    [null, null],
    [{ type: 'doc', content: [] }, null],
    [null, '# Markdown lesson'],
  ])('preserves empty and valid markdown plans', async (content, content_markdown) => {
    vi.stubEnv('PIKA_TEACHER_TODAY_ENABLED', 'true')
    const result = await loadTeacherToday({ user: actor, now, supabase: client({ rooms: ok([room]), plans: ok([{ ...root, plans: [{ id: child, classroom_id: id, date, content_markdown, content, blueprint_archived_at: null }] }]) }) })
    expect(result.rooms[0]).toMatchObject({ partial: false, unavailable: [], lesson: content_markdown ? 'Markdown lesson' : null })
  })
  it('reads bounded owner-scoped batches and returns only minimal today data', async () => {
    vi.stubEnv('PIKA_TEACHER_TODAY_ENABLED', 'true')
    const calls: string[] = []
    const supabase = client({ rooms: ok([room]), class_days: ok([{ ...root, class_days: [{ id: child, classroom_id: id, date, is_class_day: true }] }]), plans: ok([{ ...root, plans: [{ id: child, classroom_id: id, date, content_markdown: '# Example lesson\nprivate next line', blueprint_archived_at: null }] }]), assignments: ok([{ ...root, assignments: [{ id: child, classroom_id: id, title: 'Practice', due_at: '2026-03-08T12:00:00+00:00', is_draft: true, blueprint_archived_at: null }] }]), tests: ok([{ ...root, tests: [{ id: child, classroom_id: id, title: 'Quiz', test_date: date, status: 'draft', blueprint_archived_at: null }] }]) }, calls)
    const result = await loadTeacherToday({ user: actor, supabase, now })
    expect(result.date).toBe(date)
    expect(result.rooms[0]).toMatchObject({ classDay: true, lesson: 'Example lesson', assignments: [{ id: child, title: 'Practice', draft: true }], tests: [{ id: child, title: 'Quiz', status: 'draft' }] })
    expect(JSON.stringify(result)).not.toContain('private next line')
    expect(calls.filter(x => x.startsWith('id,teacher_id'))).toHaveLength(5)
    expect(calls.filter(x => x === 'eq:teacher_id')).toHaveLength(5)
    expect(calls).toContain('gte:assignments.due_at')
    expect(calls).toContain('order:due_at')
    expect(calls).toContain('eq:tests.test_date')
  })
  it('fails closed on owner mismatch and reports malformed child or query failures', async () => {
    vi.stubEnv('PIKA_TEACHER_TODAY_ENABLED', 'true')
    await expect(loadTeacherToday({ user: actor, supabase: client({ rooms: ok([{ ...room, teacher_id: child }]) }), now })).rejects.toThrow()
    const result = await loadTeacherToday({ user: actor, supabase: client({ rooms: ok([room]), class_days: ok([{ ...root, class_days: [{ id: child, classroom_id: child, date, is_class_day: true }] }]), plans: { data: null, error: 'synthetic' } }), now })
    expect(result.rooms[0]).toMatchObject({ classDay: 'unknown', partial: true, unavailable: ['class_days', 'plans'] })
  })
  it('hides disabled work and marks room limit', async () => {
    vi.stubEnv('PIKA_TEACHER_TODAY_ENABLED', 'true')
    const many = Array.from({ length: 51 }, (_, n) => ({ ...room, id: `00000000-0000-4000-8000-${String(n + 1).padStart(12, '0')}`, feature_visibility: { classwork: false, tests: false } }))
    const result = await loadTeacherToday({ user: actor, supabase: client({ rooms: ok(many) }), now })
    expect(result.limited).toBe(true)
    expect(result.rooms).toHaveLength(50)
    expect(result.rooms[0].assignments).toEqual([])
    expect(result.rooms[0].tests).toEqual([])
  })
  it('fails closed when admission fails and rejects archived or excessive children', async () => {
    vi.stubEnv('PIKA_TEACHER_TODAY_ENABLED', 'true')
    vi.mocked(classroomPageAdmission).mockRejectedValueOnce(new Error('synthetic'))
    await expect(loadTeacherToday({ user: actor, supabase: client({}), now })).rejects.toThrow('Unable to load teacher today')
    const assignments = Array.from({ length: 21 }, (_, n) => ({
      id: `00000000-0000-4000-8000-${String(n + 10).padStart(12, '0')}`,
      classroom_id: id, title: 'Practice', due_at: '2026-03-08T12:00:00Z', is_draft: false, blueprint_archived_at: null,
    }))
    const result = await loadTeacherToday({ user: actor, now, supabase: client({
      rooms: ok([room]), assignments: ok([{ ...root, assignments }]),
      tests: ok([{ ...root, tests: [{ id: child, classroom_id: id, title: 'Hidden', test_date: date, status: 'draft', blueprint_archived_at: '2026-01-01T00:00:00Z' }] }]),
    }) })
    expect(result.rooms[0].assignments).toHaveLength(20)
    expect(result.rooms[0]).toMatchObject({ limited: true, partial: true, unavailable: ['tests'], tests: [] })
  })
})
