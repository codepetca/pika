import { describe, expect, it, vi } from 'vitest'
import { createClient } from '@supabase/supabase-js'
import { readContextualAssignmentList } from '@/lib/server/contextual-assignment-list-read'
import type { Database } from '@/types/database'
import { assignmentListProofRequests } from '../../../scripts/check-contextual-assignment-list-reads'

const actorId = '11111111-1111-4111-8111-111111111111'
const classroomId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const otherId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const now = new Date('2026-10-03T12:00:00.123Z')
const stamp = '2026-10-01T12:00:00Z'
const assignment = (n: number) => ({ id: id(n), classroom_id: classroomId, position: n, title: 'Essay', description: '', due_at: stamp,
  created_by: otherId, created_at: stamp, updated_at: stamp, is_draft: false, released_at: null, instructions_markdown: 'Hello', rich_instructions: null,
  artifact_id: id(n + 10000), source_artifact_id: null, source_blueprint_version_id: null, blueprint_archived_at: null,
  points_possible: 30, gradebook_category_id: null, gradebook_maximum_override: null, gradebook_score_scale: 1, gradebook_weight: 1, include_in_final: true, track_authenticity: true })
const requirement = (n: number) => ({ id: id(n + 20000), assignment_id: id(1), artifact_id: id(n + 30000), type: 'link', label: 'Evidence', instructions: '', required: true,
  position: n, created_at: stamp, updated_at: stamp, source_artifact_id: null, source_blueprint_version_id: null, validation_policy_json: {} })
const doc = (n: number, member = false) => ({ id: id(n + 40000), assignment_id: id(1), student_id: member ? actorId : id(n + 50000),
  is_submitted: true, submitted_at: stamp, returned_at: null, teacher_cleared_at: null,
  ...(member ? { content: { type: 'doc', content: [] }, content_legacy: '', created_at: stamp, updated_at: stamp, viewed_at: null,
    feedback_returned_at: null, github_username: null, repo_url: null, save_sequence: null, save_session_id: null } :
    { graded_at: null, participant: { id: id(n + 50000), enrollment: [{ classroom_id: classroomId, student_id: id(n + 50000) }] } }) })

const memberPagePath = '/rest/v1/rpc/get_assignment_page_for_member_v1'
const memberDocsPath = '/rest/v1/rpc/get_assignment_docs_for_member_v1'
const memberScope = { p_actor_id: actorId, p_classroom_id: classroomId, p_feature_visibility: {}, p_release_exclusive: '2026-10-03T12:00:00.124Z' }
const summaryPath = '/rest/v1/rpc/get_assignment_list_summary_for_owner_v2'
const missingFunction = { code: 'PGRST202', message: 'Could not find the function public.get_assignment_list_summary_for_owner_v2(p_actor_id, p_assignment_ids, p_classroom_id) in the schema cache' }
const emptyProgress = { submitted: 0, review: 0, resubmitted: 0, ready: 0, returned: 0 }
const summaryRow = (assignmentId: string) => ({ id: assignmentId, updated_at: stamp, due_at: stamp, submitted: 0, late: 0, progress: emptyProgress, requirements: [], requirement_count: 0 })
const summary = (ids: string[]) => ({ classroom_id: classroomId, teacher_id: actorId, total_students: 1, assignments: ids.map(summaryRow) })

const offlineClient = (fetcher: typeof fetch) => createClient<Database>('http://127.0.0.1:54321', 'fake-key', { global: { fetch: fetcher }, auth: { persistSession: false, autoRefreshToken: false } })

function fixture(options: { oldSchema?: boolean; summaryResponse?: (ids: string[]) => Response; member?: boolean; unreleased?: unknown[]; archived?: string | null; feature?: unknown; assignments?: unknown[]; requirements?: unknown[]; docs?: unknown[]; grades?: unknown[]; feedback?: unknown[];
  intercept?: (row: unknown, url: URL, index: number) => unknown } = {}) {
  const urls: URL[] = []
  const root = { id: classroomId, teacher_id: options.member ? otherId : actorId, archived_at: options.archived ?? null }
  const membership = [{ classroom_id: classroomId, student_id: actorId }]
  const assignments = options.assignments ?? [assignment(1)]
  const fetcher = vi.fn(async (request: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(request)); urls.push(url)
    const select = url.searchParams.get('select') ?? ''
    const memberPage = url.pathname === memberPagePath
    const memberDocs = url.pathname === memberDocsPath
    const args = memberPage || memberDocs ? JSON.parse(String(init?.body)) : undefined
    const after = (key: string) => url.searchParams.getAll(key).find(value => value.startsWith('gt.'))?.slice(3) ?? ''
    let row: unknown
    if (url.pathname === summaryPath) {
      const ids = JSON.parse(String(init?.body)).p_assignment_ids as string[]
      if (options.oldSchema) return Response.json(missingFunction, { status: 404 })
      if (options.summaryResponse) return options.summaryResponse(ids)
      row = summary(ids)
    } else if (select === 'id') row = { id: root.id }
    else if (url.searchParams.get('teacher_id') === `eq.${actorId}` && root.teacher_id !== actorId
      || url.searchParams.get('teacher_id') === `neq.${actorId}` && root.teacher_id === actorId
      || url.searchParams.get('archived_at') === 'is.null' && root.archived_at !== null) row = []
    else {
      const base = { ...root, feature_visibility: options.feature ?? {}, ...(options.member ? { membership } : {}) }
      if (select.includes('unreleased:')) {
        row = { ...base, unreleased: (options.unreleased ?? []).filter((a: any) => a.id > after('unreleased.id')).slice(0, 1000) }
      } else if (memberPage) {
        row = { ...base, assignments: assignments.filter((a: any) => a.id > (args.p_after_id ?? '')).slice(0, 1000) }
      } else if (!memberDocs && !select.includes('assignments:')) {
        row = select.includes('enrollments:') ? { ...base, enrollments: (options.docs ?? []).filter((d: any) => d.student_id > after('enrollments.student_id')).slice(0, 1000).map((d: any) => ({ classroom_id: classroomId, student_id: d.student_id })) } : base
      } else if (memberDocs || select.includes('docs:') || select.includes('requirements:')) {
        const kind = select.includes('requirements:') ? 'requirements' : 'docs'
        const collection = kind === 'requirements' ? options.requirements ?? [] : select.includes('score_completion') ? options.grades ?? [] : select.includes(',feedback)') ? options.feedback ?? [] : options.docs ?? []
        const scoped = memberDocs ? args.p_assignment_ids : (url.searchParams.get('assignments.id') ?? '').slice(4, -1).split(',')
        row = { ...base, assignments: assignments.filter((a: any) => scoped.includes(a.id)).map((a: any) => ({ id: a.id, classroom_id: a.classroom_id, is_draft: a.is_draft, released_at: a.released_at,
          [kind]: collection.filter((d: any) => d.assignment_id === a.id && d.id > after(`assignments.${kind}.id`)).slice(0, memberDocs ? undefined : Number(url.searchParams.get(`assignments.${kind}.limit`))) })) }
      } else row = { ...base, assignments: assignments.filter((a: any) => a.id > after('assignments.id')).slice(0, 1000) }
    }
    if (options.intercept) row = options.intercept(row, url, urls.length - 1)
    if (row instanceof Response) return row
    return new Response(JSON.stringify(row), { status: 200, headers: { 'content-type': 'application/json' } })
  })
  const supabase = offlineClient(fetcher)
  function rpcBodies(path: string) {
    return fetcher.mock.calls.filter(([request]) => new URL(String(request)).pathname === path).map(([, init]) => JSON.parse(String(init?.body)))
  }
  return { supabase, urls, fetcher, rpcBodies, read: () => readContextualAssignmentList({ supabase, actorId, classroomId, permission: options.member ? 'member' : 'owner', now }) }
}

describe('current assignment list statements using the installed SDK offline', () => {
  it('reserves Gradebook numbers without exposing unreleased work', async () => {
    const hidden = { id: id(2), classroom_id: classroomId, position: 0, title: 'Private draft' }
    const f = fixture({ member: true, unreleased: [hidden] })
    const result = await f.read()
    expect(result.assignments).toMatchObject([{ id: id(1), gradebook_code: 'A2' }])
    expect(JSON.stringify(result)).not.toContain(hidden.title)
    expect(JSON.stringify(result)).not.toContain(hidden.id)
    const query = f.urls.find(url => url.searchParams.has('unreleased.or'))!
    expect(query.searchParams.get('unreleased.or')).toBe('(is_draft.eq.true,released_at.gte.2026-10-03T12:00:00.124Z)')
    expect(query.searchParams.get('feature_visibility')).toBe('eq.{}')
    await expect(fixture({ member: true, unreleased: [{ ...hidden, classroom_id: otherId }] }).read()).rejects.toMatchObject({ statusCode: 503 })
  })

  it.each([false, true])('proves root authority on every payload and terminal query (member=%s)', async member => {
    const f = fixture({ member, docs: [doc(1, member)] })
    const result = await f.read()
    expect(result.assignments).toHaveLength(1)
    expect(f.urls).toHaveLength(member ? 5 : 4)
    expect(f.urls[0].searchParams.get('select')?.includes('assignments:')).toBe(!member)
    if (member) {
      expect(f.urls.map(url => url.pathname)).toEqual(['/rest/v1/classrooms', memberPagePath, memberPagePath, memberDocsPath, '/rest/v1/classrooms'])
      expect(f.rpcBodies(memberPagePath)).toStrictEqual([memberScope, { ...memberScope, p_after_id: id(1) }])
      expect(f.rpcBodies(memberDocsPath)).toStrictEqual([{ ...memberScope, p_assignment_ids: [id(1)] }])
    }
    for (const [index, url] of f.urls.entries()) {
      if (url.pathname === memberPagePath || url.pathname === memberDocsPath) {
        expect(member).toBe(true)
        expect(url.search).toBe('')
        expect(f.fetcher.mock.calls[index][1]?.method).toBe('POST')
        expect(f.fetcher.mock.calls[index][1]?.signal).toBeInstanceOf(AbortSignal)
        expect(f.fetcher.mock.calls[index][1]?.signal).toBe(f.fetcher.mock.calls[0][1]?.signal)
        continue
      }
      if (url.pathname === summaryPath) {
        expect(member).toBe(false)
        continue
      }
      expect(url.searchParams.get('teacher_id')).toBe(`${member ? 'neq' : 'eq'}.${actorId}`)
      expect(url.searchParams.get('id')).toBe(`eq.${classroomId}`)
      expect(url.searchParams.get('select')).not.toContain('*')
      if (member) {
        expect(url.searchParams.get('membership.classroom_id')).toBe(`eq.${classroomId}`)
        expect(url.searchParams.get('membership.student_id')).toBe(`eq.${actorId}`)
        expect(url.searchParams.get('archived_at')).toBe('is.null')
        if (index > 0) expect(url.searchParams.get('feature_visibility')).toBe('eq.{}')
      }
    }
    if (member) expect(result.assignments[0]).toMatchObject({ status: 'submitted_on_time', doc: { score_completion: null, graded_at: null, feedback: null } })
    else expect(result.assignments[0]).toMatchObject({ instructions_markdown: 'Hello', stats: { total_students: 1 }, submission_requirements: [] })
  })
  it.each([false, true])('only classifies a missing first root and never retries it (member=%s)', async member => {
    for (const [probe, statusCode] of [[[], 404], [[{ id: classroomId }], 403], [[{ id: otherId }], 503],
      [[{ id: classroomId, teacher_id: actorId }], 503], [new Response('', { status: 404 }), 503]] as const) {
      const f = fixture({ member, intercept: (_row, _url, n) => n === 0 ? [] : probe })
      await expect(f.read()).rejects.toMatchObject({ statusCode })
      expect(f.urls).toHaveLength(2)
      expect(Object.fromEntries(f.urls[1].searchParams)).toEqual({ id: `eq.${classroomId}`, select: 'id' })
      expect(f.fetcher.mock.calls[1][1]?.signal).toBe(f.fetcher.mock.calls[0][1]?.signal)
    }
  })
  it.each([false, true])('never probes an SDK error or malformed first root (member=%s)', async member => {
    for (const malformed of [new Response('', { status: 404 }), Response.json({ message: 'private' }, { status: 500 }), [{}]]) {
      const f = fixture({ member, intercept: () => malformed })
      await expect(f.read()).rejects.toMatchObject({ statusCode: 503 })
      expect(f.urls).toHaveLength(1)
    }
  })
  it('aborts a stalled denial probe at the original assignment deadline', async () => {
    vi.useFakeTimers()
    try {
      const f = fixture()
      f.fetcher.mockImplementationOnce(async () => {
        vi.advanceTimersByTime(19_000)
        return Response.json([])
      }).mockImplementationOnce(() => new Promise<Response>(() => {}))
      const result = expect(f.read()).rejects.toMatchObject({ statusCode: 503 })
      await vi.advanceTimersByTimeAsync(1_000)
      await result
      expect(f.fetcher).toHaveBeenCalledTimes(2)
      expect(f.fetcher.mock.calls[1][1]?.signal?.aborted).toBe(true)
    } finally { vi.useRealTimers() }
  })
  it('rejects a substituted owner on the first page without an existence lookup', async () => {
    const f = fixture({ intercept: row => ({ ...Object(row), teacher_id: otherId }) })
    await expect(f.read()).rejects.toMatchObject({ statusCode: 503 })
    expect(f.urls).toHaveLength(1)
  })
  it.each([1, 2, 3])('discards the response on owner terminal, summary or final revocation at statement %s', async index => {
    const f = fixture({ intercept: (row, _url, n) => n === index ? null : row })
    await expect(f.read()).rejects.toMatchObject({ statusCode: 403 })
    expect(f.urls).toHaveLength(index + 1)
  })
  it.each([false, true])('reads through short pages until an authorized empty page (member=%s)', async member => {
    const f = fixture({ member, assignments: [assignment(1), assignment(2)], intercept: (row, url) => {
      if (url.pathname !== memberPagePath && !url.searchParams.get('select')?.includes('instructions_markdown')) return row
      const page = row as { assignments: unknown[] }
      return { ...page, assignments: page.assignments.slice(0, 1) }
    } })
    expect((await f.read()).assignments.map(row => row.id)).toEqual([id(1), id(2)])
    if (member) {
      expect(f.rpcBodies(memberPagePath)).toStrictEqual([memberScope, { ...memberScope, p_after_id: id(1) }, { ...memberScope, p_after_id: id(2) }])
    } else {
      const pages = f.urls.filter(url => url.searchParams.get('select')?.includes('instructions_markdown'))
      expect(pages.map(page => page.searchParams.get('assignments.id'))).toEqual([null, `gt.${id(1)}`, `gt.${id(2)}`])
    }
  })
  it('returns saved owner order without reading enrollments, documents, or requirements for a summary', async () => {
    const f = fixture({ assignments: [{ ...assignment(1), position: 5 }, { ...assignment(2), position: 1 }] })
    const read = () => readContextualAssignmentList({ supabase: f.supabase, actorId, classroomId, permission: 'owner', ownerSummary: true, now })
    const result = await read()
    expect(result.assignments.map((row) => row.id)).toEqual([id(2), id(1)])
    expect(result.assignments[0]).not.toHaveProperty('stats')
    expect(result.assignments[0]).not.toHaveProperty('submission_requirements')
    expect(f.urls).toHaveLength(3)
    expect(f.urls.some(url => url.pathname === summaryPath)).toBe(false)
    expect(f.urls.some((url) => /enrollments:|docs:|requirements:/.test(url.searchParams.get('select') ?? ''))).toBe(false)
    expect(f.urls.at(-1)?.searchParams.get('teacher_id')).toBe(`eq.${actorId}`)
  })

  it('uses one scoped request per 50 parents and matches the old public result including ordered requirements', async () => {
    const assignments = Array.from({ length: 51 }, (_, i) => assignment(i + 1))
    const requirements = [requirement(1), requirement(2)]
    const original = fixture({ oldSchema: true, assignments, requirements, docs: [doc(1)] })
    const f = fixture({ assignments, summaryResponse: ids => Response.json({
      ...summary(ids), assignments: ids.map(key => key === id(1)
        ? { ...summaryRow(key), submitted: 1, progress: { ...emptyProgress, submitted: 1, review: 1 }, requirements: [...requirements].reverse(), requirement_count: 2 }
        : summaryRow(key)),
    }) })
    expect(await f.read()).toStrictEqual(await original.read())
    const calls = f.fetcher.mock.calls.filter(([request]) => new URL(String(request)).pathname === summaryPath)
    expect(calls).toHaveLength(2)
    for (const [index, [, init]] of calls.entries()) {
      expect(init?.method).toBe('POST')
      expect(init?.signal).toBeInstanceOf(AbortSignal)
      expect(JSON.parse(String(init?.body))).toEqual({
        p_actor_id: actorId, p_classroom_id: classroomId, p_assignment_ids: assignments.slice(index * 50, index * 50 + 50).map(a => a.id),
      })
    }
    expect(f.urls.some(url => /enrollments:|docs:|requirements:/.test(url.searchParams.get('select') ?? ''))).toBe(false)
    expect(f.urls.at(-1)?.searchParams.get('teacher_id')).toBe(`eq.${actorId}`)
  })
  it('returns an empty list with a final owner check and no child reads', async () => {
    const f = fixture({ assignments: [] })
    expect(await f.read()).toEqual({ assignments: [] })
    expect(f.urls).toHaveLength(2)
    expect(f.urls.at(-1)?.searchParams.get('teacher_id')).toBe(`eq.${actorId}`)
  })
  it.each([
    { teacher_id: otherId }, { classroom_id: otherId }, { total_students: -1 }, { total_students: 10001 },
    { assignments: [] }, { assignments: [summaryRow(otherId)] }, { assignments: [summaryRow(id(1)), summaryRow(id(1))] },
    { docs: [] },
  ])('fails closed for wrong owner, classroom, batch or roster %#', async patch => {
    const f = fixture({ summaryResponse: ids => Response.json({ ...summary(ids), ...patch }) })
    await expect(f.read()).rejects.toMatchObject({ statusCode: 503 })
    expect(f.urls.at(-1)?.pathname).toBe(summaryPath)
  })
  it.each([
    { updated_at: '2026-10-01T12:00:00.000001Z' }, { due_at: '2026-10-02T12:00:00Z' },
    { submitted: 2 }, { late: 2 }, { submitted: 0.1 }, { late: -1 }, { student_id: otherId },
    { progress: undefined }, { progress: { ...emptyProgress, submitted: 2 } },
    { progress: { ...emptyProgress, review: 1 } }, { progress: { ...emptyProgress, returned: 1 } },
    { submitted: 1, progress: { ...emptyProgress, submitted: 1, ready: 1, resubmitted: 1 } },
    { progress: { ...emptyProgress, student_id: otherId } }, { progress: { ...emptyProgress, returned: -1 } },
    { requirement_count: 1 }, { requirements: null },
    { requirement_count: 1, requirements: [{ ...requirement(1), assignment_id: otherId }] },
    { requirement_count: 2, requirements: [requirement(1), requirement(1)] },
    { requirement_count: 1, requirements: [{ ...requirement(1), content: 'private' }] },
  ])('rejects changed parent, impossible counts or incomplete or widened requirements %#', async patch => {
    const f = fixture({ summaryResponse: ids => Response.json({ ...summary(ids), assignments: [{ ...summaryRow(id(1)), ...patch }] }) })
    await expect(f.read()).rejects.toMatchObject({ statusCode: 503 })
    expect(f.urls.at(-1)?.pathname).toBe(summaryPath)
  })
  it.each(['missing', 'roster change'])('discards earlier batches on a later %s', async failure => {
    const assignments = Array.from({ length: 51 }, (_, i) => assignment(i + 1))
    const f = fixture({ assignments, summaryResponse: ids => {
      if (ids.length === 50) return Response.json(summary(ids))
      return failure === 'missing' ? Response.json(missingFunction, { status: 404 }) : Response.json({ ...summary(ids), total_students: 2 })
    } })
    await expect(f.read()).rejects.toMatchObject({ statusCode: 503 })
    expect(f.urls.at(-1)?.pathname).toBe(summaryPath)
  })
  it.each([
    { code: '42501', message: 'denied' }, { code: '57014', message: 'timeout' },
    { code: 'PGRST202', message: 'Missing public.another_function()' },
    { code: '42883', message: missingFunction.message },
    { ...missingFunction, message: missingFunction.message.replace('owner_v2', 'owner_v1') },
  ])('does not fall back on ambiguous, unrelated or denied errors %#', async error => {
    const f = fixture({ summaryResponse: () => Response.json(error, { status: 404 }) })
    await expect(f.read()).rejects.toMatchObject({ statusCode: 503 })
    expect(f.urls.at(-1)?.pathname).toBe(summaryPath)
  })

  it('on an old schema fully paginates >1000 assignments, enrollments, docs and requirements', async () => {
    const f = fixture({ oldSchema: true, assignments: Array.from({ length: 1001 }, (_, n) => assignment(n + 1)), docs: Array.from({ length: 1001 }, (_, n) => doc(n + 1)), requirements: Array.from({ length: 1001 }, (_, n) => requirement(n + 1)) })
    const result = await f.read()
    expect(f.urls.filter(url => url.pathname === summaryPath)).toHaveLength(1)
    expect(result.assignments).toHaveLength(1001)
    expect(result.assignments[0]).toMatchObject({ stats: { total_students: 1001, submitted: 1001 }, submission_requirements: expect.any(Array) })
    expect((result.assignments[0] as any).submission_requirements).toHaveLength(1001)
  })
  it('pins every Gradebook page and returns only visible work through the member proof', async () => {
    const unreleased = Array.from({ length: 1001 }, (_, n) => ({
      id: id(n + 2), classroom_id: classroomId, position: 0, title: 'Hidden draft',
    }))
    const f = fixture({ member: true, unreleased })
    const proof = assignmentListProofRequests({
      actorId, classroomId, permission: 'member', expectedStatus: '200', label: 'member_student', assignmentIds: [id(1)],
    }, f.fetcher, now.toISOString())
    const result = await readContextualAssignmentList({ supabase: offlineClient(proof.send), actorId, classroomId, permission: 'member', now })
    proof.verifyComplete()
    expect(result.assignments.map(row => row.id)).toEqual([id(1)])
    expect(JSON.stringify(result)).not.toContain('Hidden draft')
    expect(f.urls.at(-1)?.searchParams.get('unreleased.id')).toBe('gt.' + id(1001))
  })
  it('checks the empty member page and final authority without a document request', async () => {
    const f = fixture({ member: true, assignments: [] })
    const proof = assignmentListProofRequests({
      actorId, classroomId, permission: 'member', expectedStatus: '200', label: 'member_student', assignmentIds: [],
    }, f.fetcher, now.toISOString())
    const result = await readContextualAssignmentList({ supabase: offlineClient(proof.send), actorId, classroomId, permission: 'member', now })
    proof.verifyComplete()
    expect(result).toStrictEqual({ assignments: [] })
    expect(f.urls.map(url => url.pathname)).toEqual(['/rest/v1/classrooms', memberPagePath, '/rest/v1/classrooms'])
    expect(f.rpcBodies(memberPagePath)).toStrictEqual([memberScope])
  })
  it('pins raw visibility and the same cutoff across pages and 50-parent document batches', async () => {
    const feature = { classwork: true, calendar: false }
    const scope = { ...memberScope, p_feature_visibility: feature }
    const assignments = Array.from({ length: 51 }, (_, i) => assignment(i + 1))
    const f = fixture({ member: true, feature, assignments })
    expect((await f.read()).assignments.map(row => row.id)).toEqual(assignments.map(a => a.id))
    expect(f.rpcBodies(memberPagePath)).toStrictEqual([scope, { ...scope, p_after_id: id(51) }])
    expect(f.rpcBodies(memberDocsPath)).toStrictEqual([
      { ...scope, p_assignment_ids: assignments.slice(0, 50).map(a => a.id) },
      { ...scope, p_assignment_ids: [id(51)] },
    ])
    expect(f.urls.at(-1)?.searchParams.get('feature_visibility')).toBe(`eq.${JSON.stringify(feature)}`)
  })
  it.each([memberPagePath, memberDocsPath])('never retries or falls back on missing, malformed or changed member evidence at %s', async path => {
    const missing = Response.json({ code: 'PGRST202', message: `Could not find the function public.${path.split('/').at(-1)}()` }, { status: 404 })
    for (const invalid of [missing, new Response(null, { status: 204 }), [], { feature_visibility: { calendar: false } }, { membership: [] }]) {
      const f = fixture({ member: true, intercept: (row, url) => {
        if (url.pathname !== path) return row
        return invalid instanceof Response || Array.isArray(invalid) ? invalid : { ...Object(row), ...invalid }
      } })
      await expect(f.read()).rejects.toMatchObject({ statusCode: 503 })
      expect(f.urls.at(-1)?.pathname).toBe(path)
      expect(f.rpcBodies(path)).toHaveLength(1)
    }
  })
  it('discards the entire member list if a document batch loses a parent or its publication', async () => {
    const parent = { id: id(1), classroom_id: classroomId, is_draft: false, released_at: null, docs: [] }
    for (const assignments of [[], [{ ...parent, id: otherId }], [{ ...parent, is_draft: true }], [{ ...parent, released_at: memberScope.p_release_exclusive }]]) {
      const f = fixture({ member: true, intercept: (row, url) => url.pathname === memberDocsPath ? { ...Object(row), assignments } : row })
      await expect(f.read()).rejects.toMatchObject({ statusCode: 503 })
      expect(f.urls.at(-1)?.pathname).toBe(memberDocsPath)
    }
  })
  it.each([{ student_id: otherId }, { feedback: 'private' }, { score_completion: 0 }, { authenticity_flags: [] }])(
    'rejects peer or widened base documents before any released projection %#', async patch => {
      const f = fixture({ member: true, docs: [{ ...doc(1, true), returned_at: stamp, ...patch }] })
      await expect(f.read()).rejects.toMatchObject({ statusCode: 503 })
      expect(f.urls.at(-1)?.pathname).toBe(memberDocsPath)
    },
  )
  it('reads 50 member documents and released projections once per batch', async () => {
    const assignments = Array.from({ length: 50 }, (_, n) => assignment(n + 1))
    const docs = assignments.map((a, n) => ({ ...doc(n + 1, true), assignment_id: a.id, returned_at: stamp }))
    const grades = docs.map(d => ({ id: d.id, assignment_id: d.assignment_id, student_id: actorId, returned_at: stamp,
      score_completion: 0, score_thinking: 2, score_workflow: null, graded_at: stamp, graded_by: otherId }))
    const feedback = docs.map(d => ({ id: d.id, assignment_id: d.assignment_id, student_id: actorId,
      returned_at: stamp, feedback_returned_at: null, feedback: 'Released' }))
    let documentCopies = 0
    const f = fixture({ member: true, assignments, docs, grades, feedback, intercept: (row, url) => {
      if (url.pathname === memberDocsPath || url.searchParams.get('select')?.includes('docs:')) {
        documentCopies += (row as { assignments: Array<{ docs: unknown[] }> }).assignments.reduce((sum, parent) => sum + parent.docs.length, 0)
      }
      return row
    } })
    const proof = assignmentListProofRequests({
      actorId, classroomId, permission: 'member', expectedStatus: '200', label: 'member_student', assignmentIds: assignments.map(a => a.id),
    }, f.fetcher, now.toISOString())
    const result = await readContextualAssignmentList({ supabase: offlineClient(proof.send), actorId, classroomId, permission: 'member', now })
    proof.verifyComplete()
    expect(result.assignments).toHaveLength(50)
    for (const [index, row] of result.assignments.entries()) {
      expect(row).toMatchObject({ id: assignments[index].id, doc: { id: docs[index].id, score_completion: 0, score_thinking: 2, feedback: 'Released' } })
    }
    const documentReads = f.urls.filter(url => url.searchParams.get('select')?.includes('docs:'))
    expect(f.rpcBodies(memberDocsPath)).toStrictEqual([{ ...memberScope, p_assignment_ids: assignments.map(a => a.id) }])
    expect(documentReads).toHaveLength(2)
    expect(documentReads[0].searchParams.get('select')).toContain('score_completion')
    expect(documentReads[1].searchParams.get('select')).toContain(',feedback)')
    expect(documentCopies).toBe(150)
    expect(documentReads.every(url => url.searchParams.get('assignments.docs.student_id') === `eq.${actorId}`)).toBe(true)
    expect(documentReads.every(url => !url.searchParams.has('assignments.docs.id'))).toBe(true)
  })
  it('rejects duplicate member documents in a singleton projection', async () => {
    await expect(fixture({ member: true, docs: [doc(1, true), doc(2, true)] }).read()).rejects.toMatchObject({ statusCode: 503 })
  })
  it('allows archived owner reads; denies archived/hidden member and self-owner participation', async () => {
    await expect(fixture({ archived: stamp }).read()).resolves.toHaveProperty('assignments')
    await expect(fixture({ member: true, archived: stamp }).read()).rejects.toMatchObject({ statusCode: 403 })
    const hidden = fixture({ member: true, feature: { classwork: false } })
    await expect(hidden.read()).rejects.toMatchObject({ statusCode: 403, message: 'Classwork is not available' })
    expect(hidden.urls).toHaveLength(1)
    expect(hidden.urls[0].searchParams.get('select')).not.toContain('assignments:')
    const f = fixture()
    await expect(readContextualAssignmentList({ supabase: f.supabase, actorId, classroomId, permission: 'member' })).rejects.toMatchObject({ statusCode: 403 })
  })
  it.each([{ classroom_id: otherId }, { is_draft: true }, { released_at: '2026-10-04T12:00:00Z' }, { ai_grading_review: {} }])('rejects wrong-scope/unpublished/widened assignment DTO %#', async patch => {
    await expect(fixture({ member: true, assignments: [{ ...assignment(1), ...patch }] }).read()).rejects.toMatchObject({ statusCode: 503 })
  })
  it('rejects noncurrent student stats before using the payload', async () => {
    await expect(fixture({ oldSchema: true, docs: [{ ...doc(1), participant: { id: id(50001), enrollment: [{ classroom_id: otherId, student_id: id(50001) }] } }] }).read()).rejects.toMatchObject({ statusCode: 503 })
  })
  it('never invokes schedule projection for a member even if opted in', async () => {
    const f = fixture({ member: true })
    const result = await readContextualAssignmentList({ supabase: f.supabase, actorId, classroomId, permission: 'member', includeReleaseSchedule: true })
    expect(result.assignments).toHaveLength(1)
    expect(f.urls.filter(url => url.pathname.includes('/rpc/')).map(url => url.pathname)).toEqual([memberPagePath, memberPagePath, memberDocsPath])
  })
  it('rejects ownership transfer while the schedule lookup is in flight', async () => {
    let transferred = false
    const f = fixture({ assignments: [{ ...assignment(1), is_draft: true }], intercept: row => transferred ? null : row })
    const baseFetch = f.fetcher.getMockImplementation()!
    let reached!: () => void; let resume!: () => void
    const rpcReached = new Promise<void>(resolve => { reached = resolve })
    const releaseRpc = new Promise<void>(resolve => { resume = resolve })
    f.fetcher.mockImplementation(async (request: RequestInfo | URL, init?: RequestInit) => {
      if (String(request).includes('/rpc/get_assignment_release_states_for_owner_v1')) {
        reached(); await releaseRpc
        return new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } })
      }
      return baseFetch(request, init)
    })
    const pending = readContextualAssignmentList({ supabase: f.supabase, actorId, classroomId, permission: 'owner', includeReleaseSchedule: true })
    await rpcReached
    transferred = true; resume()
    await expect(pending).rejects.toMatchObject({ statusCode: 403 })
  })
  it.each([memberPagePath, memberDocsPath, summaryPath, '/rest/v1/rpc/get_assignment_release_states_for_owner_v1'].flatMap(path =>
    ['stalled', 'oversized'].map(mode => ({ path, mode }))))('bounds $mode requests to $path', async ({ path, mode }) => {
    vi.useFakeTimers()
    try {
      const member = path === memberPagePath || path === memberDocsPath
      const f = fixture({ member, assignments: [{ ...assignment(1), is_draft: !member }] })
      const baseFetch = f.fetcher.getMockImplementation()!
      let reached!: () => void
      const rpcReached = new Promise<void>(resolve => { reached = resolve })
      let signal: AbortSignal | undefined
      f.fetcher.mockImplementation(async (request: RequestInfo | URL, init?: RequestInit) => {
        if (new URL(String(request)).pathname === path) {
          signal = init?.signal ?? undefined; reached()
          if (mode === 'stalled') return new Promise<Response>(() => {})
          return new Response(JSON.stringify([{ junk: 'x'.repeat(9 * 1024 * 1024) }]), { status: 200 })
        }
        return baseFetch(request, init)
      })
      const pending = member ? f.read() : readContextualAssignmentList({ supabase: f.supabase, actorId, classroomId, permission: 'owner', includeReleaseSchedule: true })
      const rejected = expect(pending).rejects.toMatchObject({ statusCode: 503 })
      await rpcReached
      if (mode === 'stalled') await vi.advanceTimersByTimeAsync(20_000)
      await rejected
      if (mode === 'stalled') expect(signal?.aborted).toBe(true)
      if (member) expect(f.urls).toHaveLength(path === memberPagePath ? 1 : 3)
      else expect(f.urls.length).toBeGreaterThan(1)
    } finally { vi.useRealTimers() }
  })
  it('fails uncertain transport without retry or query fallback', async () => {
    const f = fixture(); f.fetcher.mockRejectedValue(new Error('private backend detail'))
    await expect(f.read()).rejects.toMatchObject({ statusCode: 503 })
    expect(f.fetcher).toHaveBeenCalledTimes(1)
  })
  it.each([true, false])('repeats current publication and precise captured cutoff on every member parent page (returned=%s)', async returned => {
    const base = { ...doc(1, true), returned_at: returned ? stamp : null }
    const grade = { id: base.id, assignment_id: id(1), student_id: actorId, returned_at: stamp, score_completion: 0, score_thinking: null, score_workflow: null, graded_at: stamp, graded_by: otherId }
    const feedback = { id: base.id, assignment_id: id(1), student_id: actorId, returned_at: stamp, feedback_returned_at: null, feedback: 'Released' }
    const f = fixture({ member: true, docs: [base], grades: [grade], feedback: [feedback] })
    const result = await f.read()
    expect(result.assignments[0]).toMatchObject({ doc: { score_completion: returned ? 0 : null, score_thinking: null, feedback: returned ? 'Released' : null, authenticity_flags: null, ai_feedback_suggestion: null } })
    expect(f.rpcBodies(memberPagePath)).toStrictEqual([memberScope, { ...memberScope, p_after_id: id(1) }])
    expect(f.rpcBodies(memberDocsPath)).toStrictEqual([{ ...memberScope, p_assignment_ids: [id(1)] }])
    const projections = f.urls.filter(url => url.searchParams.get('select')?.includes('assignments:'))
    expect(projections).toHaveLength(returned ? 2 : 0)
    for (const url of projections) {
      expect(url.searchParams.get('feature_visibility')).toBe('eq.{}')
      expect(url.searchParams.get('assignments.is_draft')).toBe('eq.false')
      expect(url.searchParams.get('assignments.or')).toContain('released_at.lt.2026-10-03T12:00:00.124Z')
      if (url.searchParams.get('select')?.includes('score_completion')) expect(url.searchParams.get('assignments.docs.returned_at')).toBe('not.is.null')
      expect(url.searchParams.get('select')).not.toMatch(/authenticity_score|authenticity_flags|ai_feedback|teacher_feedback|ai_grading/)
    }
  })
  it.each(['teacher', otherId, null, 'deepseek'])('reads canonical returned attribution %s without disclosing unreturned grades', async gradedBy => {
    // Return clears submission state but retains its submission timestamp and canonical attribution.
    const returned = { ...doc(1, true), is_submitted: false, returned_at: stamp, teacher_cleared_at: stamp, updated_at: stamp }
    const unreturned = { ...doc(2, true), assignment_id: id(2) }
    const grade = { id: returned.id, assignment_id: id(1), student_id: actorId, returned_at: stamp,
      score_completion: 0, score_thinking: 2, score_workflow: null, graded_at: stamp, graded_by: gradedBy }
    const feedback = { id: returned.id, assignment_id: id(1), student_id: actorId, returned_at: stamp, feedback_returned_at: null, feedback: 'Released' }
    const f = fixture({ member: true, assignments: [assignment(1), assignment(2)], docs: [returned, unreturned],
      grades: [grade, { ...grade, id: unreturned.id, assignment_id: id(2), score_completion: 99 }], feedback: [feedback] })
    const result = await f.read()
    expect(result.assignments[0]).toMatchObject({ doc: { is_submitted: false, submitted_at: stamp, returned_at: stamp,
      teacher_cleared_at: stamp, score_completion: 0, score_thinking: 2, score_workflow: null, graded_at: stamp, graded_by: gradedBy, feedback: 'Released' } })
    expect(result.assignments[1]).toMatchObject({ doc: { returned_at: null, score_completion: null, score_thinking: null,
      score_workflow: null, graded_at: null, graded_by: null, feedback: null, authenticity_score: null, authenticity_flags: null, ai_feedback_suggestion: null } })
    const gradeQueries = f.urls.filter(url => url.searchParams.get('select')?.includes('score_completion'))
    expect(gradeQueries).not.toHaveLength(0)
    for (const url of gradeQueries) {
      expect(url.searchParams.get('assignments.id')).toBe(`in.(${id(1)})`)
      expect(url.searchParams.get('assignments.docs.student_id')).toBe(`eq.${actorId}`)
      expect(url.searchParams.get('assignments.docs.returned_at')).toBe('not.is.null')
    }
  })
  it.each([{ graded_by: {} }, { graded_by: 42 }, { private_feedback: 'private' }, { student_id: otherId }])('rejects malformed, widened or peer returned grades %#', async patch => {
    const returned = { ...doc(1, true), is_submitted: false, returned_at: stamp, teacher_cleared_at: stamp }
    const grade = { id: returned.id, assignment_id: id(1), student_id: actorId, returned_at: stamp,
      score_completion: 0, score_thinking: null, score_workflow: null, graded_at: stamp, graded_by: 'teacher', ...patch }
    await expect(fixture({ member: true, docs: [returned], grades: [grade] }).read()).rejects.toMatchObject({ statusCode: 503 })
  })
  it('releases feedback independently while leaving blank unreturned rubric fields null', async () => {
    const base = { ...doc(1, true), feedback_returned_at: stamp }
    const f = fixture({ member: true, docs: [base], feedback: [{ id: base.id, assignment_id: id(1), student_id: actorId, returned_at: null, feedback_returned_at: stamp, feedback: 'Comment' }] })
    expect((await f.read()).assignments[0]).toMatchObject({ doc: { feedback: 'Comment', score_completion: null, graded_at: null } })
    expect(f.urls.some(url => url.searchParams.get('select')?.includes('score_completion'))).toBe(false)
  })
  it('rejects return retraction and grade-document substitution before disclosure', async () => {
    const base = { ...doc(1, true), returned_at: stamp }
    const grade = { id: base.id, assignment_id: id(1), student_id: actorId, returned_at: stamp, score_completion: 0, score_thinking: 0, score_workflow: 0, graded_at: stamp, graded_by: otherId }
    for (const grades of [[], [{ ...grade, id: id(999) }], [{ ...grade, returned_at: null }]]) {
      await expect(fixture({ member: true, docs: [base], grades }).read()).rejects.toMatchObject({ statusCode: 503 })
    }
  })
  it.each([1, 2, 3, 4])('rejects member revocation on page/empty-terminal/collection/final query %s', async index => {
    const f = fixture({ member: true, docs: [doc(1, true)], intercept: (row, _url, n) => n === index ? null : row })
    await expect(f.read()).rejects.toMatchObject({ statusCode: 403 })
    expect(f.urls).toHaveLength(index + 1)
  })
  it.each([{ membership: [] }, { membership: [{ classroom_id: otherId, student_id: actorId }] }, { membership: [{ classroom_id: classroomId, student_id: otherId }] }, { teacher_id: actorId }, { archived_at: stamp }])('rejects substituted member relationship %#', async patch => {
    await expect(fixture({ member: true, intercept: (row, _url, n) => n === 1 ? { ...Object(row), ...patch } : row }).read()).rejects.toMatchObject({ statusCode: 503 })
  })
  it.each([null, undefined, {}, { feedback: 'private' }])('rejects absent or malformed child collection %#', async docs => {
    await expect(fixture({ oldSchema: true, intercept: (row, url) => url.searchParams.get('select')?.includes('docs:') ? { ...Object(row), assignments: [{ id: id(1), classroom_id: classroomId, is_draft: false, released_at: null, docs }] } : row }).read()).rejects.toMatchObject({ statusCode: 503 })
  })
  it('binds every requirement to its parent and excludes owner self-enrollment docs', async () => {
    await expect(fixture({ oldSchema: true, requirements: [{ ...requirement(1), assignment_id: id(2) }], intercept: (row, url) => {
      if (url.searchParams.get('select')?.includes('requirements:')) return { ...Object(row), assignments: [{ id: id(1), classroom_id: classroomId, is_draft: false, released_at: null, requirements: [{ ...requirement(1), assignment_id: id(2) }] }] }
      return row
    } }).read()).rejects.toMatchObject({ statusCode: 503 })
    const bad = { ...doc(1), student_id: actorId, participant: { id: actorId, enrollment: [{ classroom_id: classroomId, student_id: actorId }] } }
    await expect(fixture({ oldSchema: true, docs: [bad] }).read()).rejects.toMatchObject({ statusCode: 503 })
  })
  it.each([false, true])('rejects same-page duplicate or backward assignment identities (member=%s)', async member => {
    for (const rows of [[assignment(1), assignment(1)], [assignment(2), assignment(1)]]) {
      await expect(fixture({ member, assignments: rows }).read()).rejects.toMatchObject({ statusCode: 503 })
    }
  })
  it('aborts transports ignoring cancellation at the bounded deadline', async () => {
    vi.useFakeTimers()
    try {
      const f = fixture(); f.fetcher.mockImplementation(() => new Promise<Response>(() => {}))
      const result = expect(f.read()).rejects.toMatchObject({ statusCode: 503 })
      await vi.advanceTimersByTimeAsync(20000); await result
      expect(f.fetcher).toHaveBeenCalledTimes(1)
    } finally { vi.useRealTimers() }
  })
  it('denies foreign owners and grants no membership to a cohort-only actor', async () => {
    const owner = fixture({ member: true })
    await expect(readContextualAssignmentList({ supabase: owner.supabase, actorId, classroomId, permission: 'owner' })).rejects.toMatchObject({ statusCode: 403 })
    await expect(fixture({ member: true, intercept: (row, _url, n) => n === 0 ? null : row }).read()).rejects.toMatchObject({ statusCode: 403 })
  })
  it('rejects malformed identity/clock before any database query', async () => {
    const f = fixture()
    await expect(readContextualAssignmentList({ supabase: f.supabase, actorId: 'bad', classroomId, permission: 'owner' })).rejects.toMatchObject({ statusCode: 400 })
    await expect(readContextualAssignmentList({ supabase: f.supabase, actorId, classroomId, permission: 'owner', now: new Date('invalid') })).rejects.toMatchObject({ statusCode: 503 })
    expect(f.fetcher).not.toHaveBeenCalled()
  })
})

describe('assignment calendar projection', () => {
  const item = { id: id(1), classroom_id: classroomId, position: 1, title: 'Essay', due_at: stamp,
    updated_at: stamp, is_draft: false, released_at: null }
  const calendar = (f: ReturnType<typeof fixture>, member = true) => readContextualAssignmentList({
    supabase: f.supabase, actorId, classroomId, permission: member ? 'member' : 'owner', now, calendarOnly: true,
  })

  it.each([true, false])('authorizes malformed modes without fetching assignments (member=%s)', async member => {
    const read = (f: ReturnType<typeof fixture>) => readContextualAssignmentList({
      supabase: f.supabase, actorId, classroomId, permission: member ? 'member' : 'owner', authorizeOnly: true,
    })
    const f = fixture({ member })
    expect(await read(f)).toEqual({ assignments: [] })
    expect(f.urls).toHaveLength(1)
    expect(f.urls[0].searchParams.get('select')).not.toContain('assignments:')
    expect(f.urls[0].searchParams.get(member ? 'membership.student_id' : 'teacher_id')).toBe('eq.' + actorId)
    for (const [probe, statusCode] of [[[{ id: classroomId }], 403], [[], 404]] as const) {
      const denied = fixture({ member, intercept: (_row, _url, i) => i === 0 ? [] : probe })
      await expect(read(denied)).rejects.toMatchObject({ statusCode })
      expect(denied.urls).toHaveLength(2)
      expect(denied.urls[0].searchParams.get('select')).not.toContain('assignments:')
      expect(denied.urls[1].searchParams.get('select')).toBe('id')
    }
  })

  it.each([true, false])('keeps the bound read and sorting without fetching student work (member=%s)', async member => {
    const second = { ...item, id: id(2), title: 'First due', due_at: '2026-09-26T12:00:00Z', is_draft: !member, position: 2 }
    const f = fixture({ member, assignments: [item, second] })
    const firstRow = { id: item.id, title: item.title, due_at: stamp, is_draft: false }
    const secondRow = { id: second.id, title: second.title, due_at: second.due_at, is_draft: !member }
    expect((await calendar(f, member)).assignments).toEqual(member ? [secondRow, firstRow] : [firstRow, secondRow])
    expect(f.urls).toHaveLength(member ? 4 : 3)
    expect(f.urls[0].searchParams.get('select')?.includes('assignments:')).toBe(!member)
    for (const url of f.urls) {
      expect(url.pathname).toBe('/rest/v1/classrooms')
      expect(url.searchParams.get('select')).not.toMatch(/instructions|description|docs:|requirements:|enrollments:|unreleased:/)
      if (member) expect(url.searchParams.get('membership.student_id')).toBe('eq.' + actorId)
      else expect(url.searchParams.get('teacher_id')).toBe('eq.' + actorId)
    }
    expect(f.urls[member ? 2 : 1].searchParams.get('assignments.id')).toBe('gt.' + second.id)
    if (member) expect(f.urls[1].searchParams.get('assignments.is_draft')).toBe('eq.false')
  })
  it.each([{ is_draft: true }, { released_at: '2027-01-01T00:00:00Z' }, { classroom_id: otherId }, { content: 'extra' }])(
    'rejects inaccessible or unexpected rows %j', async overrides => {
      await expect(calendar(fixture({ member: true, assignments: [{ ...item, ...overrides }] }))).rejects.toMatchObject({ statusCode: 503 })
    })
  it.each([true, false])('discards calendar rows on final revocation without probing (member=%s)', async member => {
    const finalIndex = member ? 3 : 2
    const f = fixture({ member, assignments: [item], intercept: (row, _url, i) => i === finalIndex ? [] : row })
    await expect(calendar(f, member)).rejects.toMatchObject({ statusCode: 403 })
    expect(f.urls).toHaveLength(finalIndex + 1)
  })
  it('rejects hidden Classwork before requesting assignment content', async () => {
    const f = fixture({ member: true, feature: { classwork: false }, assignments: [item] })
    await expect(calendar(f)).rejects.toMatchObject({ statusCode: 403 })
    expect(f.urls).toHaveLength(1)
    expect(f.urls[0].searchParams.get('select')).not.toContain('assignments:')
  })
  it('rejects a narrow row on a full read', async () => {
    await expect(fixture({ member: true, assignments: [item] }).read()).rejects.toMatchObject({ statusCode: 503 })
  })
})
