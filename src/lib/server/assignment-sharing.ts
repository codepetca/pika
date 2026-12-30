import { createHash } from 'node:crypto'
import { z } from 'zod'
import { ApiError } from '@/lib/api-error'
import { AuthorizationError } from '@/lib/auth'
import { getAssignmentInstructionsMarkdown } from '@/lib/assignment-instructions'
import type { ShareContent, SharePreview, ShareTarget } from '@/lib/assignment-sharing'
import { normalizeAssignmentSubmissionRequirementDrafts } from '@/lib/assignment-submission-requirements'
import { getServiceRoleClient } from '@/lib/supabase'
import { classworkAuthoringContent } from '@/lib/validations/classwork-authoring-drafts'
import { assignmentSubmissionContentSchema } from '@/lib/validations/assignment-doc-submissions'
import { assignmentSubmissionRequirementDraftSchema } from '@/lib/validations/assignment-authoring'
import { authorizeContextualAssignmentOwnerMutationRequest } from '@/lib/server/contextual-assignment-owner-mutation-access'
import { authorizeContextualClassworkCreationRequest } from '@/lib/server/contextual-classwork-creation-access'
import { classworkDraftResponse, classworkItemResponse, prepareClassworkContent, throwClassworkDraftError } from '@/lib/server/classwork-authoring-drafts'
import { labelKey, labelSections } from '@/lib/server/linked-section-labels'

const uuid = z.string().uuid().toLowerCase()
const fingerprint = z.string().regex(/^[0-9a-f]{64}$/)
const source = z.object({ sourceId: uuid, sourceRevision: fingerprint }).strict()
const reference = z.object({ id: uuid, classroom_id: uuid, revision: fingerprint }).strict()
const content = classworkAuthoringContent.assignment.omit({ due_at: true, fields: true })
const request = z.discriminatedUnion('action', [
  source.extend({ action: z.literal('preview') }),
  source.extend({
    action: z.literal('apply'), revision: uuid,
    targets: z.array(reference.extend({ content })).min(1).max(8),
  }),
  source.extend({ action: z.literal('follow_up'), target: reference, requestId: uuid, content }),
])

const section = z.object({
  classroomTitle: z.string(), sourceRevision: fingerprint,
  submitted: z.number().int().nonnegative(), total: z.number().int().nonnegative(),
  locked: z.boolean(), hasDraft: z.boolean(),
  item: z.object({
    id: uuid, classroom_id: uuid, title: z.string(), is_draft: z.boolean(), due_at: z.string().datetime({ offset: true }),
    instructions_markdown: z.string().nullable(), description: z.string(),
    rich_instructions: assignmentSubmissionContentSchema.nullable(),
    submission_requirements: z.array(assignmentSubmissionRequirementDraftSchema.strip().extend({
      id: uuid, source_artifact_id: uuid.nullish(), source_blueprint_version_id: uuid.nullish(),
    })).max(50),
  }),
})
const previewSchema = z.object({ source: section.nullable(), targets: z.array(section).max(50) })
const conflict = () => new ApiError(409, 'The assignment or section changed. Reopen the assignment to review it.')
const unavailable = () => new ApiError(503, 'Unable to verify linked assignments.')

type Context = { db: ReturnType<typeof getServiceRoleClient>; actorId: string; sourceId: string }
async function call({ db, actorId, sourceId }: Context, input: unknown) {
  const { data, error } = await db.rpc('share_assignment_edit', {
    p_actor_id: actorId, p_source_id: sourceId, p_input: z.json().parse(input),
  })
  if (error) throwClassworkDraftError(error)
  return data
}

async function verifyOwner(id: string, actorId: string) {
  const { user } = await authorizeContextualAssignmentOwnerMutationRequest(id)
  if (user.id !== actorId) throw new ApiError(403, 'Forbidden')
}

async function destinations(ctx: Context, sourceRevision: string) {
  const result = previewSchema.safeParse(await call(ctx, { action: 'preview' }))
  if (!result.success) throw unavailable()
  const { source, targets } = result.data
  if (!source) return { sourceRoom: '', section: '', eligible: [] }
  if (source.item.id !== ctx.sourceId || source.sourceRevision !== sourceRevision || source.item.is_draft) throw conflict()
  const sourceRoom = source.item.classroom_id
  const rows = await labelSections(ctx.db, ctx.actorId, [source, ...targets].map(row => ({
    classroom_id: row.item.classroom_id, title: row.classroomTitle, row,
  })))
  const eligible: { target: ShareTarget; fingerprint: string }[] = []
  for (const entry of rows.slice(1)) {
    const { row, title: name } = entry
    const { item, submitted, total, hasDraft, locked } = row
    if (!labelKey(name) || rows.some(other => other !== entry &&
      (labelKey(other.title) === labelKey(name) || other.classroom_id === entry.classroom_id || other.row.item.id === item.id))) continue
    if (!locked && (source.locked || submitted > 0)) continue
    const instructions = getAssignmentInstructionsMarkdown(item)
    if (instructions.hasLossyConversion) continue
    // Bind the teacher's choice to both the displayed section and the stored content.
    const revision = createHash('sha256').update(JSON.stringify([row.sourceRevision, name, rows[0].title])).digest('hex')
    const requirementLinks: Record<string, string> = {}
    for (const row of [...source.item.submission_requirements, ...item.submission_requirements]) {
      if (row.source_blueprint_version_id || row.source_artifact_id) {
        requirementLinks[row.id] = row.source_blueprint_version_id && row.source_artifact_id
          ? [row.source_blueprint_version_id, row.source_artifact_id].join(':') : row.id
      }
    }
    eligible.push({
      fingerprint: row.sourceRevision,
      target: {
        id: item.id, classroom_id: item.classroom_id, title: item.title, instructions_markdown: instructions.markdown,
        submission_requirements: item.submission_requirements.map(({ source_artifact_id: _artifact, source_blueprint_version_id: _version, ...values }) => values),
        requirementLinks, section: name, due_at: item.due_at,
        revision, is_draft: item.is_draft, submitted, total, locked, hasDraft,
      },
    })
  }
  return { sourceRoom, section: rows[0].title, eligible }
}

function project(values: ShareContent, target: ShareTarget, followUp: boolean) {
  const imageIds = (markdown: string) => Array.from(
    markdown.matchAll(/\/api\/storage\/authoring-images\?object_id=([0-9a-fA-F-]+)/g), match => match[1].toLowerCase())
  const localImages = new Set(followUp ? [] : imageIds(target.instructions_markdown))
  if (imageIds(values.instructions_markdown).some(id => !localImages.has(id))) {
    throw new ApiError(400, 'Upload classroom images separately in the other section.')
  }
  const requirements = values.submission_requirements
  if (requirements.some(row => row.id && (followUp || !target.submission_requirements.some(original => original.id === row.id)))) throw conflict()
  const fields: ('title' | 'instructions_markdown' | 'submission_requirements')[] = []
  if (followUp || values.title !== target.title) fields.push('title')
  if (followUp || values.instructions_markdown !== target.instructions_markdown) fields.push('instructions_markdown')
  const key = (input: ShareContent) => JSON.stringify(normalizeAssignmentSubmissionRequirementDrafts(input.submission_requirements))
  if (followUp || key(values) !== key(target)) fields.push('submission_requirements')
  if (!fields.length) throw new ApiError(400, 'Choose a change to share.')
  return prepareClassworkContent('assignment', { ...values, fields, due_at: target.due_at }, 'apply').projection
}

export async function shareAssignment(load: () => Promise<unknown>) {
  // Authentication and cohort admission precede reading the body. The contextual
  // helper decides role compatibility, and the RPC checks actual ownership.
  let parsed: z.infer<typeof request> | undefined
  const read = async () => parsed ??= request.parse(await load())
  const { user } = await authorizeContextualAssignmentOwnerMutationRequest(async () => (await read()).sourceId)
  const input = await read()
  const { sourceId, sourceRevision } = input
  const actorId = user.id
  const db = getServiceRoleClient()
  const ctx = { db, actorId, sourceId }
  const { sourceRoom, section, eligible } = await destinations(ctx, sourceRevision)
  if (input.action === 'preview') {
    const targets: ShareTarget[] = []
    for (const { target } of eligible) {
      // Exact-pair pilots can exclude one of the owner's other assignments.
      if (user.role !== 'teacher') {
        try {
          await verifyOwner(target.id, actorId)
        } catch (error) {
          if (error instanceof AuthorizationError) continue
          throw error
        }
      }
      targets.push(target)
    }
    return { section, targets } satisfies SharePreview
  }

  async function resolve(ref: z.infer<typeof reference>, values: ShareContent, followUp: boolean) {
    const match = eligible.find(({ target }) => target.id === ref.id && target.classroom_id === ref.classroom_id &&
      target.revision === ref.revision && target.locked === followUp && (followUp || !target.hasDraft))
    if (!match) throw conflict()
    await verifyOwner(ref.id, actorId)
    return { targetId: ref.id, targetRevision: match.fingerprint, targetProjection: project(values, match.target, followUp) }
  }

  if (input.action === 'follow_up') {
    const target = await resolve(input.target, input.content, true)
    const access = await authorizeContextualClassworkCreationRequest(input.target.classroom_id)
    if (access.user.id !== actorId) throw new ApiError(403, 'Forbidden')
    const result = z.object({ target: classworkItemResponse }).safeParse(await call(ctx, {
      action: input.action, sourceRevision, ...target, requestId: input.requestId,
    }))
    if (!result.success || result.data.target.item.classroom_id !== input.target.classroom_id ||
        result.data.target.item.is_draft !== true || result.data.target.item.id === input.target.id) throw unavailable()
    return { id: result.data.target.item.id }
  }

  if (new Set(input.targets.map(row => row.id)).size !== input.targets.length) throw conflict()
  const targets = await Promise.all(input.targets.map(row => resolve(row, row.content, false)))
  const { data, error } = await db.rpc('read_classwork_authoring_draft', {
    p_actor_id: actorId, p_classroom_id: sourceRoom, p_kind: 'assignment', p_item_id: sourceId,
  })
  if (error) throwClassworkDraftError(error)
  const { draft } = classworkDraftResponse.parse(data)
  if (!draft || draft.stale || draft.revision !== input.revision) throw conflict()
  const values = prepareClassworkContent('assignment', draft.content, 'apply').projection
  const result = z.object({ source: classworkItemResponse }).safeParse(await call(ctx, {
    action: input.action, sourceRevision, draftRevision: draft.revision,
    sourceProjection: { source: draft.content, values }, targets,
  }))
  if (!result.success || result.data.source.item.id !== sourceId || result.data.source.item.classroom_id !== sourceRoom) throw unavailable()
  return { item: result.data.source.item }
}
