import { createClient } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import { readContextualAnnouncements } from '@/lib/server/contextual-announcement-read'
import { readContextualLessonPlans } from '@/lib/server/contextual-lesson-plan-read'
import { readContextualMaterials } from '@/lib/server/contextual-material-read'
import type { Database } from '@/types/database'

const actorId = '11111111-1111-4111-8111-111111111111'
const classroomId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const teacherId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const readers = [
  { relation: 'plans', read: readContextualLessonPlans },
  { relation: 'materials', read: readContextualMaterials },
  { relation: 'announcements', read: readContextualAnnouncements },
]

function database(responses: Response[]) {
  const requests: URL[] = []
  const supabase = createClient<Database>('http://127.0.0.1:54321', 'fake-service-key', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async input => {
      requests.push(new URL(String(input)))
      const next = responses.shift()
      if (!next) throw new Error('Unexpected extra request')
      return next
    } },
  })
  return { supabase, requests }
}

describe.each(readers)('$relation shared classroom reads', ({ relation, read }) => {
  const input = { classroomId, actorId, start: '2026-09-01', end: '2026-09-30' }
  it.each(['owner', 'member'] as const)('returns an authorized empty %s result in one request', async permission => {
    const row = {
      id: classroomId, archived_at: null, teacher_id: permission === 'owner' ? actorId : teacherId,
      ...(permission === 'member' ? { membership: [{ classroom_id: classroomId, student_id: actorId }] } : {}),
      ...(relation === 'plans' ? { lesson_plan_visibility: 'all' } : {}),
      [relation]: [],
    }
    const { supabase, requests } = database([Response.json([row])])
    const expected = relation === 'plans'
      ? { lesson_plans: [], ...(permission === 'member' ? { visibility: 'all', max_date: null } : {}) }
      : { [relation]: [] }
    await expect(read({ ...input, permission, supabase })).resolves.toEqual(expected)
    expect(requests).toHaveLength(1)
    expect(requests[0].searchParams.get('select')).toContain(`${relation}:`)
  })

  it.each(['owner', 'member'] as const)('checks %s access in the first query and probes only a missing root', async permission => {
    for (const [rows, statusCode] of [[[], 404], [[{ id: classroomId }], 403]] as const) {
      const { supabase, requests } = database([Response.json([]), Response.json(rows)])
      await expect(read({ ...input, permission, supabase })).rejects.toMatchObject({ statusCode })
      expect(requests).toHaveLength(2)
      for (const url of requests) {
        expect(url.pathname).toBe('/rest/v1/classrooms')
        expect(url.searchParams.get('id')).toBe(`eq.${classroomId}`)
      }
      const root = requests[0].searchParams
      expect(root.get('select')).toContain(`${relation}:`)
      expect(root.get('teacher_id')).toBe(`${permission === 'owner' ? 'eq' : 'neq'}.${actorId}`)
      if (permission === 'member') {
        expect(root.get('select')).toContain('membership:classroom_enrollments!classroom_enrollments_classroom_id_fkey!inner(')
        expect(root.get('membership.student_id')).toBe(`eq.${actorId}`)
        expect(root.get('archived_at')).toBe('is.null')
      }
      expect(Object.fromEntries(requests[1].searchParams)).toEqual({ select: 'id', id: `eq.${classroomId}` })
    }
  })

  it('denies access without retrying when maybeSingle normalizes a wire failure to an empty result', async () => {
    // The installed SDK reports these as successful nulls, indistinguishable from no matching row.
    for (const malformed of [
      () => new Response(''),
      () => Response.json(null),
      () => Response.json([null]),
      () => Response.json({ message: 'private', details: '0 rows' }, { status: 500 }),
    ]) {
      const first = database([malformed(), Response.json([{ id: classroomId }])])
      await expect(read({ ...input, permission: 'member', supabase: first.supabase }))
        .rejects.toMatchObject({ statusCode: 403, message: 'Forbidden' })
      expect(first.requests).toHaveLength(2)
      expect(first.requests[1].searchParams.get('select')).toBe('id')

      const probe = database([Response.json([]), malformed()])
      await expect(read({ ...input, permission: 'owner', supabase: probe.supabase }))
        .rejects.toMatchObject({ statusCode: 404, message: 'Classroom not found' })
      expect(probe.requests).toHaveLength(2)
      expect(probe.requests[1].searchParams.get('select')).toBe('id')
    }
  })

  it('discards SDK errors and malformed roots without a second read', async () => {
    for (const response of [new Response('', { status: 404 }), Response.json({ message: 'private' }, { status: 500 }), Response.json([{}])]) {
      const { supabase, requests } = database([response])
      await expect(read({ ...input, permission: 'member', supabase })).rejects.toMatchObject({ statusCode: 503 })
      expect(requests).toHaveLength(1)
    }
  })

  it('never retries the payload or authorizes on uncertain existence evidence', async () => {
    for (const probe of [
      Response.json([{ id: actorId }]), Response.json([{ id: classroomId }, { id: classroomId }]),
      Response.json([{ id: classroomId, unexpected: true }]), new Response('', { status: 404 }),
      Response.json({ message: 'private' }, { status: 500 }),
    ]) {
      const { supabase, requests } = database([Response.json([]), probe])
      await expect(read({ ...input, permission: 'owner', supabase })).rejects.toMatchObject({ statusCode: 503 })
      expect(requests).toHaveLength(2)
    }
  })
})
