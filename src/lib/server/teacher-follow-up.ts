import { createHash, randomUUID } from 'node:crypto'
import { z } from 'zod'
import { ApiError } from '@/lib/api-error'
import { isTeacherTodayEnabled } from '@/lib/server/teacher-today'
import { loadFollowUpFacts, type FollowUpFact } from '@/lib/server/teacher-follow-up-facts'
import { deduplicateFollowUpAddresses, resolveFollowUpRecipient } from '@/lib/server/teacher-follow-up-email'
import { followUpDraftPayloadSchema, followUpUuidSchema, type FollowUpCommand, type FollowUpSelection } from '@/lib/validations/teacher-follow-up'
import type { getServiceRoleClient } from '@/lib/supabase'
import type { AuthenticatedUser } from '@/types'

// Rollout: apply migration 363 manually through the production migration procedure;
// grant access only to service_role before enabling PIKA_TEACHER_FOLLOW_UP_ENABLED.
// Rollback: disable the flag first; retain data and use the reviewed migration procedure.
const unavailable = () => new ApiError(503, 'Follow-up unavailable')
const conflict = () => new ApiError(409, 'Follow-up changed; reload')
type Client = ReturnType<typeof getServiceRoleClient>
const rowSchema = z.object({ id: followUpUuidSchema, teacher_id: followUpUuidSchema, revision: followUpUuidSchema, enrollment_ids: z.array(followUpUuidSchema).min(1).max(300), payload: followUpDraftPayloadSchema, updated_at: z.string().datetime({ offset: true }) }).strict()

export function checkTeacherFollowUpAccess(user: AuthenticatedUser, expected: string | null) {
  if (!isTeacherTodayEnabled(user) || process.env.PIKA_TEACHER_FOLLOW_UP_ENABLED !== 'true') throw new ApiError(404, 'Not found')
  const header = followUpUuidSchema.safeParse(expected)
  if (!header.success || header.data !== user.id.toLowerCase()) throw new ApiError(403, 'Account changed')
}
function validRow(value: unknown, teacher: string) {
  const result = rowSchema.safeParse(value)
  if (!result.success || result.data.teacher_id !== teacher.toLowerCase() || Buffer.byteLength(JSON.stringify(result.data.payload)) > 65536) throw unavailable()
  const row = result.data
  if (new Set(row.enrollment_ids).size !== row.enrollment_ids.length || row.enrollment_ids.slice().sort().join() !== row.payload.selection.enrollmentIds.slice().sort().join()) throw unavailable()
  if (row.payload.targets.length !== row.enrollment_ids.length || new Set(row.payload.targets.map(target => target.enrollmentId)).size !== row.enrollment_ids.length || row.payload.targets.some(target => !row.enrollment_ids.includes(target.enrollmentId))) throw unavailable()
  return row
}
async function readDraft(client: Client, teacher: string, id: string) {
  const result = await client.from('teacher_follow_up_drafts').select('id,teacher_id,revision,enrollment_ids,payload,updated_at').eq('teacher_id', teacher).eq('id', id).maybeSingle()
  if (result.error) throw unavailable()
  if (!result.data) throw new ApiError(404, 'Draft not found')
  return validRow(result.data, teacher)
}
function select(facts: FollowUpFact[], selection: FollowUpSelection) {
  if (selection.audience === 'guardian' && (selection.enrollmentIds.length !== 1 || !selection.classroomId)) throw new ApiError(400, 'Invalid guardian selection')
  if (selection.classroomId && facts.some(row => selection.enrollmentIds.includes(row.enrollment_id) && row.classroom_id !== selection.classroomId)) throw new ApiError(400, 'Invalid classroom selection')
  const selected = facts.filter(row => selection.enrollmentIds.includes(row.enrollment_id) && row.reasons.length && (!selection.classroomId || row.classroom_id === selection.classroomId) && (!selection.reason || row.reasons.includes(selection.reason)))
  if (selected.length !== selection.enrollmentIds.length) throw conflict()
  return selected
}
function targets(facts: FollowUpFact[], selection: FollowUpSelection) {
  return select(facts, selection).map(fact => {
    const recipient = resolveFollowUpRecipient(fact, selection.audience)
    if (!recipient) throw new ApiError(409, 'Recipient unavailable; review selection')
    return { enrollmentId: fact.enrollment_id, ...recipient }
  })
}
function verifyTargets(current: ReturnType<typeof targets>, stored: { enrollmentId: string; binding: string }[]) {
  if (current.length !== stored.length || current.some(target => !stored.some(old => old.enrollmentId === target.enrollmentId && old.binding === target.binding))) throw conflict()
}
async function recheckRooms(user: AuthenticatedUser, client: Client, facts: FollowUpFact[]) {
  // Re-read current scope, visibility, evidence and recipient bindings just before release.
  const current = await loadFollowUpFacts(user, client, undefined, [...new Set(facts.map(row => row.classroom_id))])
  for (const old of facts) {
    const row = current.facts.find(item => item.enrollment_id === old.enrollment_id)
    if (!row || row.classroom_id !== old.classroom_id || row.student_id !== old.student_id || JSON.stringify(row.reasons) !== JSON.stringify(old.reasons)) throw conflict()
    for (const audience of ['student', 'guardian'] as const) {
      if (resolveFollowUpRecipient(row, audience)?.binding !== resolveFollowUpRecipient(old, audience)?.binding) throw conflict()
    }
  }
}
export async function readFollowUpSummary(user: AuthenticatedUser, client: Client, signal?: AbortSignal) {
  const { facts } = await loadFollowUpFacts(user, client, signal)
  const drafts = await client.from('teacher_follow_up_drafts').select('id,teacher_id,revision,enrollment_ids,payload,updated_at').eq('teacher_id', user.id).limit(301)
  if (drafts.error || !drafts.data || drafts.data.length > 300) throw unavailable()
  const available = new Set(facts.filter(row => row.reasons.length).map(row => row.enrollment_id))
  const saved = drafts.data.map(row => validRow(row, user.id))
  return { count: new Set(facts.filter(row => row.reasons.length).map(row => row.student_id)).size, drafts: saved.map(row => ({ id: row.id, revision: row.revision, updatedAt: row.updated_at, stale: !row.enrollment_ids.every(id => available.has(id)) })) }
}
export async function runFollowUpCommand(user: AuthenticatedUser, client: Client, command: FollowUpCommand, signal?: AbortSignal) {
  const teacher = user.id.toLowerCase()
  if (command.action === 'delete') {
    const result = await client.from('teacher_follow_up_drafts').delete().eq('teacher_id', teacher).eq('id', command.id).eq('revision', command.revision).select('id').maybeSingle()
    if (result.error) throw unavailable()
    if (!result.data) throw conflict()
    return { deleted: true }
  }
  const { facts, rooms } = await loadFollowUpFacts(user, client, signal)
  if (command.action === 'details') return {
    classrooms: rooms.map(room => ({ id: room.id, title: room.title })),
    enrollments: facts
      .filter(row => row.reasons.length)
      .sort((a, b) => (a.last_contact ? Date.parse(a.last_contact.contacted_at) : -Infinity) - (b.last_contact ? Date.parse(b.last_contact.contacted_at) : -Infinity))
      .map(row => ({
        enrollmentId: row.enrollment_id,
        classroomId: row.classroom_id,
        studentId: row.student_id,
        firstName: row.first_name,
        lastName: row.last_name,
        reasons: row.reasons,
        missing: row.missing,
        missed: row.missed,
        finalPercent: row.finalPercent,
        guardianAvailable: !!resolveFollowUpRecipient(row, 'guardian'),
        lastContact: row.last_contact,
      })),
  }
  if (command.action === 'prepare') {
    const resolved = targets(facts, command.selection)
    await recheckRooms(user, client, select(facts, command.selection))
    return { targets: resolved.map(({ enrollmentId, binding }) => ({ enrollmentId, binding })), addresses: deduplicateFollowUpAddresses(resolved.map(row => row.email)) }
  }
  if (command.action === 'undo') {
    // Only remove contacts whose enrollments are still authorized.
    const existing = await client.from('teacher_follow_up_contacts').select('enrollment_id').eq('teacher_id', teacher).eq('batch_id', command.batchId)
    if (existing.error || !existing.data) throw unavailable()
    const ids = existing.data.map(row => row.enrollment_id)
    if (ids.some(id => !facts.some(fact => fact.enrollment_id === id))) throw conflict()
    await recheckRooms(user, client, facts.filter(fact => ids.includes(fact.enrollment_id)))
    const removed = await client.from('teacher_follow_up_contacts').delete().eq('teacher_id', teacher).eq('batch_id', command.batchId)
    if (removed.error) throw unavailable()
    return { undone: true }
  }
  if (command.action === 'save') {
    if ((command.id === null) !== (command.revision === null)) throw new ApiError(400, 'Invalid draft revision')
    if (Buffer.byteLength(JSON.stringify(command.payload)) > 65536) throw new ApiError(400, 'Draft too large')
    const selected = select(facts, command.payload.selection)
    if ((command.payload.selection.audience === 'guardian' && !command.payload.personalized) || (command.payload.personalized && new Set(selected.map(row => row.student_id)).size !== 1)) throw new ApiError(400, 'Invalid personalized selection')
    const current = targets(facts, command.payload.selection)
    verifyTargets(current, command.payload.targets)
    if (command.id) {
      const previous = await readDraft(client, teacher, command.id)
      if (previous.revision !== command.revision) throw conflict()
      const before = previous.payload.selection, after = command.payload.selection
      if (before.classroomId !== after.classroomId || before.reason !== after.reason || before.audience !== after.audience) throw conflict()
      // An existing draft may narrow but never gain targets; personalized text cannot lose identities.
      if ((previous.payload.personalized || command.payload.personalized) && command.payload.targets.length !== previous.payload.targets.length) throw conflict()
      if (command.payload.targets.some(target => !previous.payload.targets.some(old => old.enrollmentId === target.enrollmentId && old.binding === target.binding))) throw conflict()
    }
    await recheckRooms(user, client, select(facts, command.payload.selection))
    const revision = randomUUID(), updated_at = new Date().toISOString()
    const values = { revision, enrollment_ids: command.payload.selection.enrollmentIds, payload: command.payload, updated_at }
    const result = command.id
      ? await client.from('teacher_follow_up_drafts').update(values).eq('teacher_id', teacher).eq('id', command.id).eq('revision', command.revision!).select('id,teacher_id,revision,enrollment_ids,payload,updated_at').maybeSingle()
      : await client.from('teacher_follow_up_drafts').insert({ ...values, teacher_id: teacher }).select('id,teacher_id,revision,enrollment_ids,payload,updated_at').single()
    if (result.error) throw unavailable()
    if (!result.data) throw conflict()
    const row = validRow(result.data, teacher)
    return { id: row.id, revision: row.revision, updatedAt: row.updated_at }
  }
  const draft = await readDraft(client, teacher, command.id)
  if (command.action === 'open') {
    const selection = draft.payload.selection
    if (selection.audience === 'guardian' && (selection.enrollmentIds.length !== 1 || !selection.classroomId || !draft.payload.personalized)) throw new ApiError(409, 'Draft identities changed; delete this draft')
    const retained = facts.filter(row => selection.enrollmentIds.includes(row.enrollment_id) && row.reasons.length && (!selection.classroomId || row.classroom_id === selection.classroomId) && (!selection.reason || row.reasons.includes(selection.reason))).flatMap(row => {
      const recipient = resolveFollowUpRecipient(row, selection.audience)
      const prior = draft.payload.targets.find(target => target.enrollmentId === row.enrollment_id)
      if (!recipient || prior?.binding !== recipient.binding) throw new ApiError(409, 'Draft identities changed; delete this draft')
      return [{ fact: row, ...recipient }]
    })
    const stale = retained.length !== selection.enrollmentIds.length
    if (!retained.length || (draft.payload.personalized && (stale || new Set(retained.map(row => row.fact.student_id)).size !== 1))) throw new ApiError(409, 'Draft identities changed; delete this draft')
    await recheckRooms(user, client, retained.map(row => row.fact))
    const payload = { ...draft.payload, selection: { ...selection, enrollmentIds: retained.map(row => row.fact.enrollment_id) }, targets: retained.map(row => ({ enrollmentId: row.fact.enrollment_id, binding: row.binding })) }
    return { id: draft.id, revision: draft.revision, payload, stale, removedCount: selection.enrollmentIds.length - retained.length, addresses: deduplicateFollowUpAddresses(retained.map(row => row.email)) }
  }
  const resolved = targets(facts, draft.payload.selection)
  verifyTargets(resolved, draft.payload.targets)
  await recheckRooms(user, client, select(facts, draft.payload.selection))
  if (draft.revision !== command.revision) throw conflict()
  if ((await readDraft(client, teacher, draft.id)).revision !== draft.revision) throw conflict()
  // A revision has exactly one deterministic batch, so concurrent retries cannot widen it.
  const hex = createHash('sha256').update(JSON.stringify([teacher, draft.id, draft.revision])).digest('hex')
  const batchId = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`
  const rows = resolved.map(row => ({ teacher_id: teacher, enrollment_id: row.enrollmentId, batch_id: batchId, audience: draft.payload.selection.audience, contacted_at: new Date().toISOString() }))
  const previous = await client.from('teacher_follow_up_contacts').select('enrollment_id,audience').eq('teacher_id', teacher).eq('batch_id', batchId)
  if (previous.error || !previous.data) throw unavailable()
  if (previous.data.length) {
    if (previous.data.length !== rows.length || previous.data.some(row => row.audience !== draft.payload.selection.audience || !rows.some(item => item.enrollment_id === row.enrollment_id))) throw conflict()
    return { marked: true, batchId }
  }
  const result = await client.from('teacher_follow_up_contacts').insert(rows)
  if (result.error) {
    // A concurrent identical request may have completed first.
    const retry = await client.from('teacher_follow_up_contacts').select('enrollment_id,audience').eq('teacher_id', teacher).eq('batch_id', batchId)
    if (retry.error || !retry.data || retry.data.length !== rows.length || retry.data.some(row => row.audience !== draft.payload.selection.audience || !rows.some(item => item.enrollment_id === row.enrollment_id))) throw unavailable()
  }
  return { marked: true, batchId }
}
