import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthenticatedUser } from '@/types'
import type { FollowUpFact } from '@/lib/server/teacher-follow-up-facts'

const mocks = vi.hoisted(() => ({ load: vi.fn(), enabled: vi.fn(() => true), rooms: vi.fn(), actor: vi.fn(), gradebook: vi.fn() }))
vi.mock('@/lib/server/teacher-follow-up-facts', () => ({ loadFollowUpFacts: mocks.load }))
vi.mock('@/lib/server/teacher-today', () => ({ isTeacherTodayEnabled: mocks.enabled, loadAuthorizedTodayRooms: mocks.rooms }))
vi.mock('@/lib/server/contextual-gradebook', () => ({ authorizeSharedGradebookActor: mocks.actor, readContextualGradebookOwner: mocks.gradebook }))
vi.mock('@/lib/server/gradebook', () => ({ loadTeacherGradebook: mocks.gradebook }))
import { checkTeacherFollowUpAccess, readFollowUpSummary, runFollowUpCommand } from '@/lib/server/teacher-follow-up'
import { resolveFollowUpRecipient } from '@/lib/server/teacher-follow-up-email'
import { followUpCommandSchema } from '@/lib/validations/teacher-follow-up'

const teacher = '00000000-0000-4000-8000-000000000001'
const enrollment = '00000000-0000-4000-8000-000000000002'
const classroom = '00000000-0000-4000-8000-000000000003'
const student = '00000000-0000-4000-8000-000000000004'
const roster = '00000000-0000-4000-8000-000000000005'
const user = { id: teacher, role: 'teacher' } as AuthenticatedUser
const fact: FollowUpFact = { enrollment_id: enrollment, classroom_id: classroom, student_id: student, first_name: 'Example', last_name: null, email: 'Student@example.test', guardians: [{ roster_id: roster, counselor_email: 'Guardian@example.test' }], missing: [], missed: [], last_contact: null, finalPercent: null, reasons: ['missing'] }
const selection = { enrollmentIds: [enrollment], classroomId: classroom, reason: 'missing' as const, audience: 'guardian' as const }

describe('follow-up server safety', () => {
  beforeEach(() => { mocks.load.mockReset(); mocks.load.mockResolvedValue({ facts: [fact], rooms: [] }) })
  it('requires matching authenticated teacher header', () => {
    vi.stubEnv('PIKA_TEACHER_FOLLOW_UP_ENABLED', 'true')
    expect(() => checkTeacherFollowUpAccess(user, teacher)).not.toThrow()
    expect(() => checkTeacherFollowUpAccess(user, student)).toThrow('Account changed')
    vi.unstubAllEnvs()
  })
  it('requires one valid guardian binding and changes binding when identity changes', () => {
    const recipient = resolveFollowUpRecipient(fact, 'guardian')!
    expect(recipient.email).toBe('Guardian@example.test')
    expect(resolveFollowUpRecipient({ ...fact, guardians: [] }, 'guardian')).toBeNull()
    expect(resolveFollowUpRecipient({ ...fact, guardians: [...fact.guardians, fact.guardians[0]] }, 'guardian')).toBeNull()
    expect(resolveFollowUpRecipient({ ...fact, email: 'a@example.test,b@example.test' }, 'student')).toBeNull()
    expect(resolveFollowUpRecipient({ ...fact, guardians: [{ ...fact.guardians[0], counselor_email: 'other@example.test' }] }, 'guardian')!.binding).not.toBe(recipient.binding)
  })
  it('prepares only current matching enrollment and rechecks authorization before returning addresses', async () => {
    const result = await runFollowUpCommand(user, {} as never, { action: 'prepare', selection })
    expect(result).toMatchObject({ addresses: ['Guardian@example.test'] })
    expect(mocks.load).toHaveBeenCalledTimes(2)
    expect(mocks.load).toHaveBeenLastCalledWith(user, expect.anything(), undefined, [classroom])
    mocks.load.mockResolvedValueOnce({ facts: [fact] }).mockResolvedValueOnce({ facts: [] })
    await expect(runFollowUpCommand(user, {} as never, { action: 'prepare', selection })).rejects.toThrow('changed')
    await expect(runFollowUpCommand(user, {} as never, { action: 'prepare', selection: { ...selection, reason: 'missed' } })).rejects.toThrow('changed')
  })
  it('rejects guardian groups, mismatched classrooms, and personalized groups', async () => {
    const second = '00000000-0000-4000-8000-000000000008'
    const other = { ...fact, enrollment_id: second, student_id: second }
    mocks.load.mockResolvedValue({ facts: [fact, other], rooms: [] })
    await expect(runFollowUpCommand(user, {} as never, { action: 'prepare', selection: { ...selection, enrollmentIds: [enrollment, second] } })).rejects.toMatchObject({ statusCode: 400 })
    await expect(runFollowUpCommand(user, {} as never, { action: 'prepare', selection: { ...selection, classroomId: second } })).rejects.toMatchObject({ statusCode: 400 })
    await expect(runFollowUpCommand(user, {} as never, { action: 'prepare', selection: { ...selection, classroomId: null } })).rejects.toMatchObject({ statusCode: 400 })
    const group = { ...selection, audience: 'student' as const, enrollmentIds: [enrollment, second] }
    const targets = [fact, other].map(row => ({ enrollmentId: row.enrollment_id, binding: resolveFollowUpRecipient(row, 'student')!.binding }))
    await expect(runFollowUpCommand(user, {} as never, { action: 'save', id: null, revision: null, payload: { selection: group, targets, subject: '', body: '', personalized: true } })).rejects.toMatchObject({ statusCode: 400 })
    await expect(runFollowUpCommand(user, {} as never, { action: 'save', id: null, revision: null, payload: { selection, targets: [], subject: '', body: '', personalized: false } })).rejects.toMatchObject({ statusCode: 400 })
  })
  it('rejects unrecognized fields and duplicate target identifiers', () => {
    expect(followUpCommandSchema.safeParse({ action: 'prepare', selection: { ...selection, enrollmentIds: [enrollment, enrollment] } }).success).toBe(false)
    expect(followUpCommandSchema.safeParse({ action: 'details', teacherId: teacher }).success).toBe(false)
  })
})

describe('manual contacts', () => {
  it('treats a failed atomic revision check as a conflict', async () => {
    mocks.load.mockResolvedValue({ facts: [fact], rooms: [] })
    const id = '00000000-0000-4000-8000-000000000006'
    const revision = '00000000-0000-4000-8000-000000000007'
    const binding = resolveFollowUpRecipient(fact, 'guardian')!.binding
    const draft = { id, teacher_id: teacher, revision, enrollment_ids: [enrollment], payload: { selection, targets: [{ enrollmentId: enrollment, binding }], subject: '', body: '', personalized: true }, updated_at: '2026-12-28T12:00:00Z' }
    const rpc = vi.fn().mockResolvedValue({ data: false, error: null })
    const client = { rpc, from: () => { const query = { select: () => query, eq: () => query, limit: async () => ({ data: [], error: null }), maybeSingle: async () => ({ data: draft, error: null }) }; return query } }
    await expect(runFollowUpCommand(user, client as never, { action: 'mark', id, revision })).rejects.toMatchObject({ statusCode: 409 })
    expect(rpc).toHaveBeenCalledOnce()
  })
  it('scopes writes and undo to the teacher and makes repeated marks idempotent', async () => {
    mocks.load.mockResolvedValue({ facts: [fact], rooms: [] })
    const id = '00000000-0000-4000-8000-000000000006'
    const revision = '00000000-0000-4000-8000-000000000007'
    const binding = resolveFollowUpRecipient(fact, 'guardian')!.binding
    let draft: { id: string; teacher_id: string; revision: string; enrollment_ids: string[]; payload: unknown; updated_at: string } | null = { id, teacher_id: teacher, revision, enrollment_ids: [enrollment], payload: { selection, targets: [{ enrollmentId: enrollment, binding }], subject: 'Hello', body: 'Example', personalized: true }, updated_at: '2026-12-28T12:00:00Z' }
    let contacts: Array<{ teacher_id: string; enrollment_id: string; batch_id: string; audience: string }> = []
    const filters: Array<[string, string]> = []
    const client = { from(table: string) {
      let action = 'select'
      const query = {
        select() { return query },
        eq(key: string, value: string) { filters.push([key, value]); return query },
        maybeSingle: async () => ({ data: table === 'teacher_follow_up_drafts' ? draft : null, error: null }),
        limit: async () => ({ data: contacts, error: null }),
        delete() { action = 'delete'; return query },
        then(resolve: (value: unknown) => void) {
          if (action === 'delete') { contacts = []; resolve({ error: null }); return }
          resolve({ data: contacts, error: null })
        },
      }
      return query
    }, rpc: async (_name: string, args: { p_batch_id: string }) => { contacts.push({ teacher_id: teacher, enrollment_id: enrollment, batch_id: args.p_batch_id, audience: 'guardian' }); draft = null; return { data: true, error: null } } }
    const command = { action: 'mark' as const, id, revision }
    const first = await runFollowUpCommand(user, client as never, command) as { batchId: string }
    const second = await runFollowUpCommand(user, client as never, command) as { batchId: string }
    expect(first.batchId).toBe(second.batchId)
    expect(contacts).toHaveLength(1)
    expect(contacts[0]).toMatchObject({ teacher_id: teacher, enrollment_id: enrollment, audience: 'guardian' })
    await runFollowUpCommand(user, client as never, { action: 'undo', batchId: first.batchId })
    expect(contacts).toHaveLength(0)
    expect(filters).toContainEqual(['teacher_id', teacher])
    expect(filters).toContainEqual(['batch_id', first.batchId])
  })
})


describe('facts loader', () => {
  it('reads changed guardian and enrollment facts after delayed gradebook work', async () => {
    const { loadFollowUpFacts } = await vi.importActual<typeof import('@/lib/server/teacher-follow-up-facts')>('@/lib/server/teacher-follow-up-facts')
    mocks.rooms.mockResolvedValue({ rooms: [{ id: classroom, feature_visibility: { gradebook: true } }], limited: false })
    mocks.actor.mockResolvedValue({ mode: 'existing' })
    let release!: () => void
    mocks.gradebook.mockImplementation(() => new Promise(resolve => { release = () => resolve({ students: [] }) }))
    const { reasons: _reasons, finalPercent: _finalPercent, ...raw } = fact
    const client = { rpc: vi.fn().mockResolvedValueOnce({ data: [raw], error: null }).mockResolvedValueOnce({ data: [{ ...raw, guardians: [] }], error: null }) }
    const loading = loadFollowUpFacts(user, client as never)
    await vi.waitFor(() => expect(release).toBeDefined())
    release()
    expect((await loading).facts[0].guardians).toEqual([])
    expect(client.rpc).toHaveBeenCalledTimes(2)
  })
  it('excludes an enrollment removed during the gradebook read', async () => {
    const { loadFollowUpFacts } = await vi.importActual<typeof import('@/lib/server/teacher-follow-up-facts')>('@/lib/server/teacher-follow-up-facts')
    mocks.rooms.mockResolvedValue({ rooms: [{ id: classroom, feature_visibility: { gradebook: true } }], limited: false })
    mocks.actor.mockResolvedValue({ mode: 'existing' })
    let release!: () => void
    mocks.gradebook.mockImplementation(() => new Promise(resolve => { release = () => resolve({ students: [] }) }))
    const { reasons: _reasons, finalPercent: _finalPercent, ...raw } = fact
    const client = { rpc: vi.fn().mockResolvedValueOnce({ data: [raw], error: null }).mockResolvedValueOnce({ data: [], error: null }) }
    const loading = loadFollowUpFacts(user, client as never)
    await vi.waitFor(() => expect(release).toBeDefined())
    release()
    expect((await loading).facts).toEqual([])
  })
  it('applies room visibility and canonical gradebook while rejecting out-of-scope facts', async () => {
    const { loadFollowUpFacts } = await vi.importActual<typeof import('@/lib/server/teacher-follow-up-facts')>('@/lib/server/teacher-follow-up-facts')
    mocks.rooms.mockResolvedValue({ rooms: [{ id: classroom, feature_visibility: { classwork: false, tests: true, gradebook: true } }], limited: false })
    mocks.actor.mockResolvedValue({ mode: 'existing' })
    mocks.gradebook.mockResolvedValue({ students: [{ student_id: student, final_percent: 59.9 }] })
    const raw = { ...fact, missing: [{ id: roster, title: 'Example', due_at: '2026-12-28T12:00:00Z' }], missed: [{ id: roster, title: 'Test' }] }
    const { reasons: _reasons, finalPercent: _finalPercent, ...rpcFact } = raw
    const client = { rpc: vi.fn(async () => ({ data: [rpcFact], error: null })) }
    const result = await loadFollowUpFacts(user, client as never)
    expect(result.facts[0].reasons).toEqual(['missed', 'below60'])
    expect(result.facts[0].missing).toEqual([])
    expect(result.facts[0].finalPercent).toBe(59.9)
    expect(mocks.gradebook).toHaveBeenCalledWith({ teacherId: teacher, classroomId: classroom, selectedStudentId: null })
    client.rpc.mockResolvedValueOnce({ data: [{ ...rpcFact, classroom_id: student }], error: null })
    await expect(loadFollowUpFacts(user, client as never)).rejects.toThrow('unavailable')
    mocks.rooms.mockResolvedValueOnce({ rooms: [], limited: true })
    await expect(loadFollowUpFacts(user, client as never)).rejects.toThrow('unavailable')
  })
})

describe('stale drafts', () => {
  it('narrows non-personalized drafts but blocks personalized drafts after a recipient changes', async () => {
    const second = '00000000-0000-4000-8000-000000000008'
    const other = { ...fact, enrollment_id: second }
    const original = [fact, other]
    const groupSelection = { ...selection, audience: 'student' as const }
    const draft = { id: '00000000-0000-4000-8000-000000000006', teacher_id: teacher, revision: '00000000-0000-4000-8000-000000000007', enrollment_ids: [enrollment, second], payload: { selection: { ...groupSelection, enrollmentIds: [enrollment, second] }, targets: original.map(row => ({ enrollmentId: row.enrollment_id, binding: resolveFollowUpRecipient(row, 'student')!.binding })), subject: '', body: '', personalized: false }, updated_at: '2026-12-28T12:00:00Z' }
    const client = { from: () => { const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: draft, error: null }) }; return query } }
    const extra = { ...fact, enrollment_id: '00000000-0000-4000-8000-000000000009' }
    mocks.load.mockResolvedValue({ facts: [fact, { ...other, reasons: [] }, extra], rooms: [] })
    const result = await runFollowUpCommand(user, client as never, { action: 'open', id: draft.id }) as { stale: boolean; payload: { selection: { enrollmentIds: string[] }; targets: Array<{ enrollmentId: string }> } }
    expect(result.stale).toBe(true)
    expect(result).toMatchObject({ id: draft.id, revision: draft.revision, removedCount: 1, addresses: ['Student@example.test'] })
    expect(result.payload.selection.enrollmentIds).toEqual([enrollment])
    expect(result.payload.targets.map(target => target.enrollmentId)).toEqual([enrollment])
    expect(mocks.load).toHaveBeenLastCalledWith(user, expect.anything(), undefined, [classroom])
    mocks.load.mockResolvedValue({ facts: [{ ...fact, email: 'changed@example.test' }, other], rooms: [] })
    await expect(runFollowUpCommand(user, client as never, { action: 'open', id: draft.id })).rejects.toThrow('identities changed')
    mocks.load.mockResolvedValue({ facts: [fact], rooms: [] })
    draft.payload.personalized = true
    await expect(runFollowUpCommand(user, client as never, { action: 'open', id: draft.id })).rejects.toThrow('delete this draft')
  })
})


describe('draft boundaries and projections', () => {
  it('deduplicates addresses when reopening multiple retained recipients', async () => {
    const other = { ...fact, enrollment_id: '00000000-0000-4000-8000-000000000008', student_id: '00000000-0000-4000-8000-000000000009' }
    const rows = [fact, other]
    const group = { ...selection, audience: 'student' as const, enrollmentIds: rows.map(row => row.enrollment_id) }
    const draft = { id: '00000000-0000-4000-8000-000000000006', teacher_id: teacher, revision: '00000000-0000-4000-8000-000000000007', enrollment_ids: group.enrollmentIds, payload: { selection: group, targets: rows.map(row => ({ enrollmentId: row.enrollment_id, binding: resolveFollowUpRecipient(row, 'student')!.binding })), subject: '', body: '', personalized: false }, updated_at: '2026-12-28T12:00:00Z' }
    const client = { from: () => { const query = { select: () => query, eq: () => query, order: () => query, maybeSingle: async () => ({ data: draft, error: null }), limit: async () => ({ data: [draft], error: null }) }; return query } }
    mocks.load.mockResolvedValue({ facts: rows, rooms: [] })
    const opened = await runFollowUpCommand(user, client as never, { action: 'open', id: draft.id })
    expect(opened).toMatchObject({ addresses: ['Student@example.test'], stale: false, removedCount: 0 })
    const summary = await readFollowUpSummary(user, client as never)
    expect(summary.drafts).toHaveLength(1)
    expect(JSON.stringify(summary)).not.toContain('example.test')
    expect(JSON.stringify(summary)).not.toContain('addresses')
  })
  it('exposes the below-60 projection without recipient identities in details or summary', async () => {
    const graded = { ...fact, reasons: ['below60'] as FollowUpFact['reasons'], finalPercent: 59.9 }
    mocks.load.mockResolvedValue({ facts: [graded], rooms: [{ id: classroom, title: 'Example' }] })
    const client = { from: () => { const query = { select: () => query, eq: () => query, order: () => query, limit: async () => ({ data: [], error: null }) }; return query } }
    const details = await runFollowUpCommand(user, client as never, { action: 'details' })
    expect(details).toMatchObject({ enrollments: [{ enrollmentId: enrollment, reasons: ['below60'], finalPercent: 59.9, guardianAvailable: true }] })
    const summary = await readFollowUpSummary(user, client as never)
    expect(summary).toMatchObject({ count: 1, drafts: [] })
    for (const value of [details, summary]) {
      expect(JSON.stringify(value)).not.toContain('example.test')
      expect(JSON.stringify(value)).not.toContain('addresses')
      expect(JSON.stringify(value)).not.toContain('binding')
    }
  })

  it('returns the newest 300 metadata-only drafts and reports overflow', async () => {
    mocks.load.mockResolvedValue({ facts: [fact], rooms: [] })
    const rows = Array.from({ length: 301 }, (_, i) => ({ id: String(i), revision: 'revision', enrollment_ids: [enrollment], updated_at: '2026-12-28T12:00:00Z' }))
    const select = vi.fn()
    const order = vi.fn()
    const client = { from: () => { const query = { select: (value: string) => { select(value); return query }, eq: () => query, order: (...args: unknown[]) => { order(...args); return query }, limit: async () => ({ data: rows, error: null }) }; return query } }
    const summary = await readFollowUpSummary(user, client as never)
    expect(summary.drafts).toHaveLength(300)
    expect(summary.hasMoreDrafts).toBe(true)
    expect(select).toHaveBeenCalledWith('id,revision,enrollment_ids,updated_at')
    expect(order).toHaveBeenCalledTimes(2)
  })
  it('allows a revision-scoped deletion even when oversized data cannot be read or saved', async () => {
    const id = '00000000-0000-4000-8000-000000000006'
    const revision = '00000000-0000-4000-8000-000000000007'
    const studentSelection = { ...selection, audience: 'student' as const }
    const payload = { selection: studentSelection, targets: [{ enrollmentId: enrollment, binding: resolveFollowUpRecipient(fact, 'student')!.binding }], subject: '', body: '😀'.repeat(20000), personalized: false }
    const draft = { id, teacher_id: teacher, revision, enrollment_ids: [enrollment], payload, updated_at: '2026-12-28T12:00:00Z' }
    const filters: Array<[string, string]> = []
    let deleted = false
    const client = { from: () => { const query = {
      select: () => query,
      eq: (key: string, value: string) => { filters.push([key, value]); return query },
      delete: () => { deleted = true; return query },
      maybeSingle: async () => ({ data: deleted ? { id } : draft, error: null }),
    }; return query } }
    mocks.load.mockResolvedValue({ facts: [fact], rooms: [] })
    await expect(runFollowUpCommand(user, client as never, { action: 'open', id })).rejects.toThrow('unavailable')
    await expect(runFollowUpCommand(user, client as never, { action: 'save', id, revision, payload })).rejects.toThrow('Draft too large')
    await expect(runFollowUpCommand(user, client as never, { action: 'delete', id, revision })).resolves.toEqual({ deleted: true })
    expect(filters).toContainEqual(['teacher_id', teacher])
    expect(filters).toContainEqual(['id', id])
    expect(filters).toContainEqual(['revision', revision])
  })
})
