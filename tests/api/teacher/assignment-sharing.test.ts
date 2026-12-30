import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ owner: vi.fn(), create: vi.fn(), rpc: vi.fn() }))
vi.mock('@/lib/server/contextual-assignment-owner-mutation-access', () => ({ authorizeContextualAssignmentOwnerMutationRequest: mocks.owner }))
vi.mock('@/lib/server/contextual-classwork-creation-access', () => ({ authorizeContextualClassworkCreationRequest: mocks.create }))
vi.mock('@/lib/supabase', () => ({ getServiceRoleClient: () => ({ rpc: mocks.rpc }) }))
import { AuthorizationError } from '@/lib/auth'
import { ApiError } from '@/lib/api-error'
import { POST } from '@/app/api/teacher/assignment-sharing/route'

const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
const user = { id: id(1), role: 'teacher' }
const sourceRevision = 'a'.repeat(64)
const base = { sourceId: id(2), sourceRevision }
const content = { title: 'Loops', instructions_markdown: 'Trace five guesses.', submission_requirements: [] }
const local = { ...content, fields: ['instructions_markdown'], due_at: '2030-04-01T15:00:00Z' }
function section(n: number) {
  return {
    classroomTitle: 'P' + n, sourceRevision, submitted: 0, total: 26, locked: false, hasDraft: false,
    item: { ...content, id: id(n), classroom_id: id(n + 10), instructions_markdown: 'Trace three guesses.',
      description: '', rich_instructions: null, is_draft: false, due_at: '2030-04-02T15:00:00Z' },
  }
}
const post = (body: unknown) => POST(new Request('http://localhost/api/teacher/assignment-sharing', {
  method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' },
}) as never)
const source = section(2)
let p5 = section(5)
const preview = () => post({ ...base, action: 'preview' })
async function target() {
  const response = await preview()
  expect(response.status).toBe(200)
  const { targets: [row] } = await response.json()
  return { id: row.id, classroom_id: row.classroom_id, revision: row.revision }
}
const apply = (ref: object, revision = id(7)) => post({ ...base, action: 'apply', revision, targets: [{ content, ...ref }] })
beforeEach(() => {
  vi.resetAllMocks()
  p5 = section(5)
  mocks.owner.mockResolvedValue({ user })
  mocks.create.mockResolvedValue({ user })
  mocks.rpc.mockImplementation(async (name, { p_input: input }) => {
    if (name === 'read_classwork_authoring_draft') return { data: { draft: { revision: id(7), content: local } } }
    if (input.action === 'preview') return { data: { source, targets: [p5] } }
    if (input.action === 'apply') return { data: { source } }
    return { data: { target: { sourceRevision, item: { ...p5.item, id: id(9), is_draft: true } } } }
  })
})

describe('assignment sharing', () => {
  it('respects admission before reading the body and rejects fields that could change another section’s schedule', async () => {
    mocks.owner.mockRejectedValueOnce(new ApiError(403, 'Forbidden'))
    expect((await post({})).status).toBe(403)
    expect(mocks.rpc).not.toHaveBeenCalled()
    expect((await apply({ ...await target(), content: local })).status).toBe(400)
  })

  it('uses classroom ownership for an admitted contextual user even with a historical student role', async () => {
    mocks.owner.mockImplementation(async resolve => ({
      user: { ...user, role: 'student' }, mode: 'contextual',
      assignmentId: typeof resolve === 'function' ? await resolve() : resolve,
    }))
    expect((await apply(await target())).status).toBe(200)
    expect(mocks.owner).toHaveBeenCalledWith(p5.item.id)
    mocks.rpc.mockResolvedValueOnce({ data: { source: null, targets: [] } })
    expect(await (await preview()).json()).toEqual({ section: '', targets: [] })
  })

  it('omits a denied pilot destination without hiding another or swallowing admission failures', async () => {
    const contextual = { user: { ...user, role: 'student' }, mode: 'contextual' }
    const p7 = section(7)
    mocks.rpc.mockResolvedValue({ data: { source, targets: [p7, p5] } })
    mocks.owner.mockResolvedValue(contextual)
    const deny = (error: Error) => mocks.owner.mockResolvedValueOnce(contextual).mockRejectedValueOnce(error)
    deny(new AuthorizationError('Forbidden'))
    const result = await (await preview()).json()
    expect(result.targets).toMatchObject([{ id: p5.item.id }])
    deny(new ApiError(503, 'Configuration unavailable'))
    expect((await preview()).status).toBe(503)
    mocks.owner.mockResolvedValueOnce(contextual).mockResolvedValueOnce({ user: { ...user, id: id(8) } })
    expect((await preview()).status).toBe(403)
  })

  it('preserves an existing P5 image and rejects new references from another room', async () => {
    const image = (n: number) => '![](/api/storage/authoring-images?object_id=' + id(n) + ')'
    p5.item.instructions_markdown += image(9)
    const withImage = async (n: number) => apply({ ...await target(), content: {
      ...content, instructions_markdown: content.instructions_markdown + image(n),
    } })
    expect((await withImage(9)).status).toBe(200)
    expect((await withImage(8)).status).toBe(400)
  })

  it('checks both owners and projects only changed fields against the saved source', async () => {
    const ref = await target()
    expect((await apply(ref)).status).toBe(200)
    expect(mocks.owner).toHaveBeenCalledWith(p5.item.id)
    const { p_input: input } = mocks.rpc.mock.lastCall![1]
    expect(input.sourceProjection.source).toEqual(local)
    expect(input.targets[0].targetProjection.instructions_markdown).toEqual(content.instructions_markdown)
    for (const key of ['due_at', 'is_draft', 'title', 'submission_requirements']) {
      expect(input.targets[0].targetProjection).not.toHaveProperty(key)
    }
    mocks.owner.mockResolvedValueOnce({ user }).mockResolvedValueOnce({ user: { ...user, id: id(8) } })
    expect((await apply(ref)).status).toBe(403)
  })

  it.each([{ locked: true }, { hasDraft: true }, { submitted: 1 }, { classroomTitle: 'P7' }, { sourceRevision: 'b'.repeat(64) }])(
    'rejects changes after preview %o', async change => {
      const ref = await target()
      Object.assign(p5, change)
      expect((await apply(ref)).status).toBe(409)
      expect(mocks.rpc.mock.calls.every(([, args]) => args.p_input?.action === 'preview')).toBe(true)
    })

  it('rejects stale or duplicated selections and another source draft', async () => {
    const ref = await target()
    expect((await apply({ ...ref, id: id(4) })).status).toBe(409)
    expect((await apply(ref, id(6))).status).toBe(409)
    const row = { ...ref, content }
    expect((await post({ ...base, action: 'apply', revision: id(7), targets: [row, row] })).status).toBe(409)
    expect(mocks.rpc.mock.calls.some(([, args]) => args.p_input?.action === 'apply')).toBe(false)
  })

  it('requires protected work and creation access for a separate private draft', async () => {
    const body = { ...base, action: 'follow_up', target: await target(), requestId: id(6), content }
    expect((await post(body)).status).toBe(409)
    p5.locked = true
    mocks.create.mockResolvedValueOnce({ user: { ...user, id: id(8) } })
    expect((await post(body)).status).toBe(403)
    expect(await (await post(body)).json()).toEqual({ id: id(9) })
    expect(mocks.create).toHaveBeenCalledWith(p5.item.classroom_id)
    expect(mocks.rpc.mock.lastCall![1].p_input.targetProjection).not.toHaveProperty('due_at')
  })
})
