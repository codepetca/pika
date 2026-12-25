import { describe, expect, it, vi } from 'vitest'
import {
  decodeAssignmentListProofManifest, validateAssignmentListProofTarget, containedAssignmentListProofFetch,
  assignmentListProofDiagnostic, isAssignmentListProofSummary, assignmentListProofRequests,
} from '../../scripts/check-contextual-assignment-list-reads'

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const token = (claims: unknown) => `header.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.signature`
const target = () => ({ API_URL: 'http://127.0.0.1:54321', DB_URL: 'postgresql://postgres:private@127.0.0.1:54322/postgres', SERVICE_ROLE_KEY: token({ iss: 'supabase-demo', role: 'service_role' }) })
const manifest = () => {
  const actors = Array.from({ length: 5 }, (_, n) => ({ id: uuid(n + 1), email: `assignmentlist_abcdef123456_${n}@example.invalid`, role: n % 2 ? 'teacher' : 'student' }))
  const classrooms = [6, 7].map(n => ({ id: uuid(n), title: `assignmentlist_abcdef123456 ${n}` }))
  const labels = ['owner_student', 'owner_teacher', 'member_student', 'member_teacher', 'outsider', 'self_owner', 'archived_member', 'hidden_member']
  return { version: 1, syntheticTag: 'assignmentlist_abcdef123456', now: '2026-10-03T12:00:00Z', actors, classrooms,
    cases: labels.map((label, n) => ({ label, actorId: actors[n % 5].id, classroomId: classrooms[n % 2].id, permission: n < 2 ? 'owner' : 'member', expectedStatus: n < 4 ? '200' : '403',
      assignmentIds: n === 0 ? Array.from({ length: 1001 }, (_, i) => uuid(i + 10)) : [],
      ...(n === 0 ? { stats: [{ id: uuid(10), totalStudents: 1001, submitted: 1001, requirementIds: Array.from({ length: 1001 }, (_, i) => uuid(i + 2000)) }] } : {}) })) }
}

describe('assignment-list proof contracts (no commands, database or network)', () => {
  it('permits only the bounded owner summary for the reviewed classroom and assignment IDs', () => {
    const url = new URL(target().API_URL + '/rest/v1/rpc/get_assignment_list_summary_for_owner_v2')
    const scope = { permission: 'owner' as const, actorId: uuid(1), classroomId: uuid(2), assignmentIds: [uuid(3)] }
    const body = { p_actor_id: uuid(1), p_classroom_id: uuid(2), p_assignment_ids: [uuid(3)] }
    const init = { method: 'POST', signal: new AbortController().signal, body: JSON.stringify(body) }
    expect(isAssignmentListProofSummary(url, init, scope)).toBe(true)
    expect(isAssignmentListProofSummary(new URL(url.href.replace('_v2', '_v1')), init, scope)).toBe(false)
    expect(() => isAssignmentListProofSummary(url, init, { ...scope, permission: 'member' })).toThrow()
    expect(() => isAssignmentListProofSummary(url, { ...init, method: 'GET' }, scope)).toThrow()
    for (const patch of [{ p_actor_id: uuid(9) }, { p_classroom_id: uuid(9) }, { p_assignment_ids: [uuid(9)] },
      { p_assignment_ids: [uuid(3), uuid(3)] }, { p_assignment_ids: [] }, { extra: true }]) {
      expect(() => isAssignmentListProofSummary(url, { ...init, body: JSON.stringify({ ...body, ...patch }) }, scope)).toThrow()
    }
  })
  const owner = { ...decodeAssignmentListProofManifest(manifest()).cases[0], assignmentIds: Array.from({ length: 51 }, (_, n) => uuid(60 - n)) }
  const ids = [...owner.assignmentIds].sort()
  const signal = new AbortController().signal
  const summaryRequest = (batch: string[]) => [target().API_URL + '/rest/v1/rpc/get_assignment_list_summary_for_owner_v2', {
    signal, method: 'POST', body: JSON.stringify({ p_actor_id: owner.actorId, p_classroom_id: owner.classroomId, p_assignment_ids: batch }),
  }] as const
  const classroom = (select: string) => `${target().API_URL}/rest/v1/classrooms?id=eq.${owner.classroomId}&teacher_id=eq.${owner.actorId}&select=${select}`
  it('requires first-page authority and limits ID-only probes to a denied second request', async () => {
    const transport = vi.fn<typeof fetch>(async () => Response.json([]))
    const first = classroom('id,teacher_id,assignments:assignments(id)')
    const probe = `${target().API_URL}/rest/v1/classrooms?id=eq.${owner.classroomId}&select=id`
    const init = { signal, method: 'GET' }
    await expect(assignmentListProofRequests(owner, transport).send(first.replace('teacher_id=eq.', 'teacher_id=neq.'), init)).rejects.toThrow()
    await expect(assignmentListProofRequests(owner, transport).send(classroom('id,teacher_id'), init)).rejects.toThrow()
    const denial = () => assignmentListProofRequests({ ...owner, expectedStatus: '403', assignmentIds: [] }, transport)
    await expect(denial().send(probe, init)).rejects.toThrow()
    expect(transport).not.toHaveBeenCalled()
    const proof = denial()
    await proof.send(first, init)
    await proof.send(probe, init)
    await expect(proof.send(first, init)).rejects.toThrow('Unexpected retry after denial probe')
    expect(transport).toHaveBeenCalledTimes(2)
  })
  it('requires every successful summary batch in discovery order and a terminal classroom check', async () => {
    const proof = assignmentListProofRequests(owner, async () => Response.json({}))
    await proof.send(classroom('id,teacher_id,assignments:assignments(id)'), { signal })
    expect(proof.verifyComplete).toThrow('Missing owner assignment summary batches')
    await proof.send(...summaryRequest(ids.slice(0, 50)))
    await proof.send(classroom('id,teacher_id'), { signal })
    expect(proof.verifyComplete).toThrow('Missing owner assignment summary batches')
    await proof.send(...summaryRequest(ids.slice(50)))
    expect(proof.verifyComplete).toThrow()
    await proof.send(classroom('id,teacher_id'), { signal })
    expect(proof.verifyComplete).not.toThrow()
  })
  it('rejects missing functions, partial, reordered and repeated batches in a migrated proof', async () => {
    const transport = vi.fn<typeof fetch>(async () => Response.json({}))
    const proof = assignmentListProofRequests(owner, transport)
    await expect(proof.send(...summaryRequest(ids.slice(0, 49)))).rejects.toThrow()
    await expect(proof.send(...summaryRequest(ids.slice(1)))).rejects.toThrow()
    expect(transport).not.toHaveBeenCalled()
    await proof.send(...summaryRequest(ids.slice(0, 50)))
    await expect(proof.send(...summaryRequest(ids.slice(0, 50)))).rejects.toThrow()
    const missing = assignmentListProofRequests(owner, async () => Response.json({ code: 'PGRST202' }, { status: 404 }))
    await expect(missing.send(...summaryRequest(ids.slice(0, 50)))).rejects.toThrow('Owner assignment summary RPC failed')
    expect(missing.verifyComplete).toThrow('Missing owner assignment summary batches')
  })
  it.each(['enrollments:classroom_enrollments', 'docs:assignment_docs', 'requirements:assignment_submission_requirements'])(
    'prevents an owner fallback read of %s before transport', async select => {
      const transport = vi.fn<typeof fetch>()
      const proof = assignmentListProofRequests(owner, transport)
      await expect(proof.send(classroom(select), { signal })).rejects.toThrow('Legacy owner list read')
      expect(transport).not.toHaveBeenCalled()
    },
  )
  const member = { ...owner, permission: 'member' as const, label: 'member_student' as const }
  const visibility = { classwork: true, attendance: false }
  const control = new URL(classroom('id,teacher_id,archived_at,feature_visibility,membership:classroom_enrollments!classroom_enrollments_classroom_id_fkey!inner(classroom_id,student_id)'))
  control.searchParams.set('teacher_id', `neq.${member.actorId}`)
  control.searchParams.set('archived_at', 'is.null')
  control.searchParams.set('membership.student_id', `eq.${member.actorId}`)
  control.searchParams.set('membership.classroom_id', `eq.${member.classroomId}`)
  const final = new URL(control)
  final.searchParams.set('feature_visibility', `eq.${JSON.stringify(visibility)}`)
  const controlOnly = new URL(final)
  final.searchParams.set('select', final.searchParams.get('select') + ',unreleased:assignments!assignments_classroom_id_fkey(id,classroom_id,position,title)')
  final.searchParams.set('unreleased.or', '(is_draft.eq.true,released_at.gte.2026-10-03T12:00:00.001Z)')
  final.searchParams.set('unreleased.order', 'id.asc')
  final.searchParams.set('unreleased.limit', '1000')
  const get = { signal, method: 'GET' }
  const page = target().API_URL + '/rest/v1/rpc/get_assignment_page_for_member_v1'
  const docs = target().API_URL + '/rest/v1/rpc/get_assignment_docs_for_member_v1'
  const post = (args = {}) => ({ signal, method: 'POST', body: JSON.stringify({
    p_actor_id: member.actorId, p_classroom_id: member.classroomId, p_feature_visibility: visibility,
    p_release_exclusive: '2026-10-03T12:00:00.001Z', ...args,
  }) })
  function memberProof() {
    const transport = vi.fn<typeof fetch>(async (request, init) => {
      if (String(request) === docs) {
        const batch = JSON.parse(String(init?.body)).p_assignment_ids as string[]
        return Response.json({ assignments: batch.map(id => ({ id, docs: [] })) })
      }
      if (String(request) === String(final)) return Response.json([{ feature_visibility: visibility, unreleased: [] }])
      return Response.json([{ feature_visibility: visibility }])
    })
    return { ...assignmentListProofRequests(member, transport, manifest().now), transport }
  }
  it('requires a member control, empty terminal page, every document batch and a final pinned check', async () => {
    const proof = memberProof()
    await proof.send(control, get)
    await proof.send(page, post())
    expect(proof.verifyComplete).toThrow()
    await proof.send(page, post({ p_after_id: ids.at(-1) }))
    await proof.send(docs, post({ p_assignment_ids: ids.slice(0, 50) }))
    expect(proof.verifyComplete).toThrow()
    await proof.send(docs, post({ p_assignment_ids: ids.slice(50) }))
    expect(proof.verifyComplete).toThrow()
    await expect(proof.send(controlOnly, get)).rejects.toThrow()
    for (const key of ['membership.student_id', 'feature_visibility', 'unreleased.or', 'unreleased.limit']) {
      const drift = new URL(final)
      drift.searchParams.delete(key)
      await expect(proof.send(drift, get)).rejects.toThrow()
    }
    const extra = new URL(final)
    extra.searchParams.set('select', extra.searchParams.get('select')!.replace('position,title', 'position,title,description'))
    await expect(proof.send(extra, get)).rejects.toThrow()
    await proof.send(final, get)
    expect(proof.verifyComplete).not.toThrow()
    await expect(proof.send(final, get)).rejects.toThrow()
  })
  it('rejects member RPC drift or a legacy page before transport', async () => {
    await expect(memberProof().send(page, post())).rejects.toThrow()
    for (const [url, init] of [
      [page, { ...post(), method: 'GET' }], [page, { ...post(), signal: undefined }], [page + '?select=id', post()],
      [page, post({ p_actor_id: uuid(99) })], [page, post({ p_classroom_id: uuid(99) })],
      [page, post({ p_feature_visibility: { classwork: true } })], [page, post({ p_release_exclusive: manifest().now })],
      [page, post({ p_after_id: null })], [page, post({ extra: true })], [docs, post({ p_assignment_ids: ids })],
      [control + '&select=assignments:assignments(id)', get],
    ] as const) {
      const proof = memberProof()
      await proof.send(control, get)
      await expect(proof.send(url, init)).rejects.toThrow()
      expect(proof.transport).toHaveBeenCalledTimes(1)
    }
  })
  it('rejects a skipped or repeated cursor, early document read, and incomplete, oversized or reordered batches', async () => {
    const proof = memberProof()
    await proof.send(control, get)
    await proof.send(page, post())
    await expect(proof.send(page, post())).rejects.toThrow()
    await expect(proof.send(page, post({ p_after_id: ids[1] }))).rejects.toThrow()
    await expect(proof.send(docs, post({ p_assignment_ids: ids.slice(0, 50) }))).rejects.toThrow()
    await proof.send(page, post({ p_after_id: ids.at(-1) }))
    for (const batch of [ids, ids.slice(0, 49), ids.slice(1), ids.slice(0, 50).reverse(), Array(50).fill(ids[0])]) {
      await expect(proof.send(docs, post({ p_assignment_ids: batch }))).rejects.toThrow()
    }
    await expect(proof.send(final, get)).rejects.toThrow()
    expect(proof.transport).toHaveBeenCalledTimes(3)
  })
  it('accepts only the exact local target and demo service identity', () => {
    expect(validateAssignmentListProofTarget(target())).toMatchObject({ API_URL: 'http://127.0.0.1:54321' })
  })
  it('binds isolated projects to explicit disjoint ports and rejects canonical crossover', async () => {
    const project = 'pika_assignment_list_abcdef123456'
    const isolated = { ...target(), API_URL: 'http://127.0.0.1:54331', DB_URL: 'postgresql://postgres:private@127.0.0.1:54332/postgres' }
    expect(validateAssignmentListProofTarget(isolated, project)).toEqual(isolated)
    expect(() => validateAssignmentListProofTarget(target(), project)).toThrow('Local assignment-list target guard failed')
    expect(() => validateAssignmentListProofTarget(isolated)).toThrow('Local assignment-list target guard failed')
    const original = vi.fn()
    await expect(containedAssignmentListProofFetch(original as typeof fetch, project)('http://127.0.0.1:54321/rest/v1/classrooms')).rejects.toThrow('Local assignment-list transport rejected')
    expect(original).not.toHaveBeenCalled()
  })
  it.each([
    { API_URL: 'https://hosted.supabase.co' }, { API_URL: 'http://localhost:54321' }, { API_URL: 'http://127.0.0.1:54321/' },
    { DB_URL: 'postgresql://postgres:p@hosted.example:54322/postgres' }, { DB_URL: 'postgresql://postgres:p@127.0.0.1:5432/postgres' },
    { DB_URL: 'postgresql://postgres:p@127.0.0.1:54322/postgres?options=x' }, { DB_URL: 'postgresql://postgres:p@127.0.0.1:54322/postgres#x' },
    { SERVICE_ROLE_KEY: token({ iss: 'hosted', role: 'service_role' }) }, { SERVICE_ROLE_KEY: token({ iss: 'supabase-demo', role: 'anon' }) },
    { SERVICE_ROLE_KEY: 'sb_secret_private' },
  ])('rejects wrong-target or credential substitutions %# with private diagnostics', patch => {
    expect(() => validateAssignmentListProofTarget({ ...target(), ...patch })).toThrow('Local assignment-list target guard failed')
    try { validateAssignmentListProofTarget({ ...target(), ...patch }) } catch (error) { expect(String(error)).not.toContain('private') }
  })
  it('decodes the scoped large-collection fixture contract', () => {
    expect(decodeAssignmentListProofManifest(manifest()).cases).toHaveLength(8)
  })
  it.each([
    (f: any) => ({ ...f, version: 2 }), (f: any) => ({ ...f, extra: true }),
    (f: any) => ({ ...f, actors: [...f.actors, f.actors[0]] }),
    (f: any) => ({ ...f, actors: f.actors.map((a: any, n: number) => n ? a : { ...a, email: 'real@example.com' }) }),
    (f: any) => ({ ...f, cases: f.cases.map((c: any, n: number) => n ? c : { ...c, actorId: uuid(9000) }) }),
    (f: any) => ({ ...f, cases: f.cases.map((c: any, n: number) => n ? c : { ...c, assignmentIds: [uuid(10), uuid(10)] }) }),
    (f: any) => ({ ...f, cases: f.cases.map((c: any) => ({ ...c, assignmentIds: [] })) }),
    (f: any) => ({ ...f, cases: f.cases.map((c: any) => ({ ...c, stats: [] })) }),
  ])('fails closed on malformed, unscoped, duplicate or incomplete fixture %#', mutate => {
    expect(() => decodeAssignmentListProofManifest(mutate(manifest()))).toThrow('Reviewed assignment-list fixture rejected')
  })
  it.each(['https://provider.example/api', 'http://127.0.0.1:54321/storage/v1/object/x', 'http://127.0.0.1:54321/auth/v1/token', 'http://user:private@127.0.0.1:54321/rest/v1/classrooms', 'http://127.0.0.1:54321/rest/v1/classrooms#private'])('blocks out-of-scope fetch before transport: %s', async url => {
    const original = vi.fn()
    await expect(containedAssignmentListProofFetch(original as typeof fetch)(url)).rejects.toThrow('Local assignment-list transport rejected')
    expect(original).not.toHaveBeenCalled()
  })
  it('denies redirects, bounds the transport and preserves reader cancellation', async () => {
    const controller = new AbortController(); const original = vi.fn<typeof fetch>(async () => new Response('{}'))
    await containedAssignmentListProofFetch(original as typeof fetch)('http://127.0.0.1:54321/rest/v1/classrooms', { signal: controller.signal })
    const init = original.mock.calls[0][1] as RequestInit
    expect(init.redirect).toBe('error'); expect(init.signal?.aborted).toBe(false)
    controller.abort(); expect(init.signal?.aborted).toBe(true)
  })
  it('renders diagnostics from closed vocabularies only', () => {
    expect(assignmentListProofDiagnostic('private@example.com', 'postgresql://private', 999)).toBe('DIAG assignment-list stage=unknown category=unexpected status=none')
    expect(assignmentListProofDiagnostic('cleanup', 'assertion', 503)).toBe('DIAG assignment-list stage=cleanup category=assertion status=503')
  })
})
