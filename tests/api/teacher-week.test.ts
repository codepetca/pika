import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = vi.hoisted(() => ({ enabled: true, auth: true, rows: {} as Record<string, unknown>, calls: [] as string[] }))
const actor = '00000000-0000-4000-8000-000000000001'
const room = '00000000-0000-4000-8000-000000000002'
const other = '00000000-0000-4000-8000-000000000003'
vi.mock('@/lib/auth', () => ({ requireRole: async () => { if (!state.auth) { const error = new Error('Not authenticated'); error.name = 'AuthenticationError'; throw error } return { id: actor, role: 'teacher' } } }))
vi.mock('@/lib/server/teacher-today', () => ({
  isTeacherTodayEnabled: () => state.enabled,
  loadAuthorizedTodayRooms: async () => ({ rooms: [{ id: room, title: 'Synthetic', theme_color: null, feature_visibility: null }], limited: false }),
}))
vi.mock('@/lib/supabase', () => ({ getServiceRoleClient: () => ({ from: () => {
  let kind = ''
  const chain: Record<string, unknown> = {}
  chain.select = (value: string) => { kind = ['class_days', 'plans', 'assignments', 'tests'].find(key => value.includes(`${key}:`)) ?? 'terms'; state.calls.push(kind); return chain }
  for (const method of ['eq', 'is', 'in', 'order', 'gte', 'lt', 'limit']) chain[method] = () => chain
  chain.then = (resolve: (value: unknown) => unknown) => resolve(state.rows[kind] ?? { data: [], error: null })
  return chain
} }) }))
import { GET } from '@/app/api/teacher/today/week/route'

const base = { id: room, teacher_id: actor, archived_at: null, feature_visibility: null }
const child = { id: other, classroom_id: room }
function request(query = 'start=2026-03-08', header = actor) {
  return GET(new NextRequest(`http://localhost/api/teacher/today/week?${query}`, { headers: { 'x-pika-teacher': header } }), { params: Promise.resolve({}) })
}
describe('teacher week', () => {
  beforeEach(() => {
    state.enabled = true; state.auth = true; state.calls = []
    state.rows = {
      terms: { data: [{ ...base, start_date: '2026-01-01', end_date: '2026-06-30' }], error: null },
      class_days: { data: [{ ...base, class_days: [{ ...child, date: '2026-03-09', is_class_day: true }] }], error: null },
      plans: { data: [{ ...base, plans: [{ ...child, date: '2026-03-09', content_markdown: '# Synthetic lesson\nMore', content: null, blueprint_archived_at: null }] }], error: null },
      assignments: { data: [{ ...base, assignments: [{ ...child, title: 'Draft', due_at: '2026-03-09T03:30:00Z', is_draft: true, blueprint_archived_at: null }] }], error: null },
      tests: { data: [{ ...base, tests: [{ ...child, title: 'Test', test_date: '2026-03-09', status: 'draft', blueprint_archived_at: null }] }], error: null },
    }
  })
  it('returns fourteen dates and maps deadlines through Toronto DST', async () => {
    const response = await request(); expect(response.status).toBe(200); expect(response.headers.get('cache-control')).toContain('no-store')
    const body = await response.json(); expect(body.partial).toBe(false); expect(body.rooms[0].days).toHaveLength(14)
    expect(body.rooms[0].days[0].assignments[0].is_draft).toBe(true)
    expect(body.rooms[0].days[1]).toMatchObject({ classDay: true, lesson: 'Synthetic lesson', tests: [{ title: 'Test' }] })
    expect(body.rooms[0].days[2].classDay).toBe('unknown')
    expect(state.calls).toHaveLength(5)
  })
  it('rejects disabled, incorrect identity and malformed or duplicate parameters', async () => {
    state.auth = false; expect((await request()).status).toBe(401); state.auth = true
    state.enabled = false; expect((await request()).status).toBe(404); state.enabled = true
    expect((await request('start=2026-03-08', other)).status).toBe(403)
    for (const query of ['start=2026-03-09', 'start=2026-02-30', 'start=2026-03-08&start=2026-03-08', 'start=2026-03-08&extra=1']) expect((await request(query)).status).toBe(400)
    expect(state.calls).toHaveLength(0)
  })
  it('withholds a whole source on cross-room data or source failure', async () => {
    state.rows.assignments = { data: [{ ...base, assignments: [{ ...child, classroom_id: other, title: 'Private', due_at: '2026-03-09T03:30:00Z', is_draft: false, blueprint_archived_at: null }] }], error: null }
    state.rows.tests = { data: null, error: { message: 'private error' } }
    const body = await (await request()).json()
    expect(body.partial).toBe(true); expect(body.rooms[0].partial).toBe(true)
    expect(JSON.stringify(body)).not.toContain('Private'); expect(JSON.stringify(body)).not.toContain('private error')
    expect(body.rooms[0].days[1].lesson).toBe('Synthetic lesson')
  })
  it('reports overflow and only exposes bounded records', async () => {
    const assignments = Array.from({ length: 281 }, (_, index) => ({ ...child, id: `00000000-0000-4000-8000-${(index + 10).toString().padStart(12, '0')}`, title: `Item ${index}`, due_at: '2026-03-09T03:30:00Z', is_draft: true, blueprint_archived_at: null }))
    state.rows.assignments = { data: [{ ...base, assignments }], error: null }
    const body = await (await request()).json()
    expect(body.limited).toBe(true); expect(body.partial).toBe(true)
    expect(body.rooms[0].days[0].assignments).toHaveLength(280)
  })
  it('withholds rows if the root visibility changes', async () => {
    state.rows.plans = { data: [{ ...base, feature_visibility: { calendar: false }, plans: [] }], error: null }
    const body = await (await request()).json(); expect(body.partial).toBe(true); expect(body.rooms[0].days[1].lesson).toBeNull()
  })
})
