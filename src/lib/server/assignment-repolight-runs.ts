import { ApiError } from '@/lib/api-error'
import { getServiceRoleClient } from '@/lib/supabase'
import { repoLightRunRowSchema, repoLightSourceResponseSchema, repoLightTargetSchema, type RepoLightRunRow, type RepoLightTarget, type BeginRepoLightRequest, type RepoLightRunView, type RepoLightContextReply } from '@/lib/validations/repolight'
import { resolveAssignmentRepoLightSource, assignmentRepoLightRepositoryChoices, defaultRepoLightPeriod, hasConfirmedRepoLightSchedule, repoLightAssignmentPeriod, repoLightClassDates, type RepoLightSourceSummary } from './assignment-repolight-source'
import { parseRepoLightConfig, resolveRepoLightConnection, type RepoLightConfig } from './repolight-config'
import { createRepoLightClient, prepareRepoLightCreate, canonicalRepoLightJson, digestRepoLightJson, RepoLightClientError } from './repolight-client'
import { readRepoLightClassroomQuotaSecret, repoLightClassroomQuotaHeader, signRepoLightClassroomQuota } from './repolight-classroom-quota'
import type { RepoLightRpcSourceContract } from '@/types/database'
import type { Json } from '@/types/database.generated'
import { assignmentSummary } from './repolight-assignment-summary'
import { ensureRepoLightConnection, readRepoLightQuotaConnection, resolveSavedRepoLightConnection, shouldUseManagedRepoLightConnection, type RepoLightConnectionDependencies } from './repolight-connections'
import { ManagedRepoLightError } from './repolight-managed'

type Contract = RepoLightRpcSourceContract
type Reply = PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>
export type RepoLightDatabase = {
  source(args: Contract['get_assignment_repolight_source_v1']['Args']): Reply
  assignmentCreation(args: { assignmentId: string; classroomId: string; actorId: string; dueAt: string }): Reply
  begin(args: Contract['begin_assignment_repolight_run_v1']['Args']): Reply
  read(args: Contract['read_assignment_repolight_run_v1']['Args']): Reply
  advance(args: Contract['advance_assignment_repolight_run_v1']['Args']): Reply
  importFeedback(args: Contract['import_assignment_repolight_feedback_v1']['Args']): Reply
  readFeedbackImport?(input: { actorId: string; target: RepoLightTarget; runId: string; scopeKey: string; reportDigest: string }): Reply
  findMatchingSavedRun?(input: { actorId: string; target: RepoLightTarget; sourceFingerprint: string; request: RepoLightRunRow['request_json'] }): Reply
}
export type RepoLightDependencies = RepoLightConnectionDependencies & { database?: RepoLightDatabase; config?: () => RepoLightConfig; clientFactory?: typeof createRepoLightClient; fetchImpl?: typeof fetch; now?: () => Date }
export function repoLightDatabase(deps: RepoLightDependencies): RepoLightDatabase {
  if (deps.database) return deps.database
  const db = getServiceRoleClient()
  return {
    source: args => db.rpc('get_assignment_repolight_source_v1', args),
    assignmentCreation: ({assignmentId, classroomId, actorId, dueAt}) => db.from('assignments')
      .select('created_at,classrooms!assignments_classroom_id_fkey!inner(teacher_id)')
      .eq('id', assignmentId).eq('classroom_id', classroomId).eq('classrooms.teacher_id', actorId)
      .eq('is_draft', false).is('released_at', null).eq('due_at', dueAt).maybeSingle(),
    begin: args => db.rpc('begin_assignment_repolight_run_v1', args),
    read: args => db.rpc('read_assignment_repolight_run_v1', args),
    advance: args => db.rpc('advance_assignment_repolight_run_v1', args),
    importFeedback: args => db.rpc('import_assignment_repolight_feedback_v1', { ...args, p_feedback_text: args.p_feedback_text ?? undefined }),
    readFeedbackImport: ({ actorId, target, runId, scopeKey, reportDigest }) => db.from('assignment_repolight_feedback_imports')
      .select('id').eq('actor_id', actorId).eq('assignment_id', target.assignmentId).eq('student_id', target.studentId)
      .eq('run_id', runId).eq('scope_key', scopeKey).eq('report_digest', reportDigest).limit(1).maybeSingle(),
    findMatchingSavedRun: ({ actorId, target, sourceFingerprint, request }) => db.from('assignment_repolight_runs')
      .select('*').eq('actor_id', actorId).eq('assignment_id', target.assignmentId).eq('student_id', target.studentId)
      .eq('detached', false).eq('status', 'completed').eq('source_fingerprint', sourceFingerprint)
      .eq('request_json', canonicalRepoLightJson(request)).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(1).maybeSingle(),
  }
}
export function toRepoLightRpcJson(value: unknown): Json {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (Array.isArray(value)) return value.map(toRepoLightRpcJson)
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).filter(([, child]) => child !== undefined).map(([key, child]) => [key, toRepoLightRpcJson(child)]))
  throw new ApiError(503, 'repolight_invalid_storage')
}
export async function repoLightRpc(reply: Reply | Awaited<Reply>): Promise<unknown> {
  const { data, error } = await reply
  if (error) {
    if (error.code === 'P2961') throw new ApiError(403, 'repolight_analysis_access_required')
    const status = error.code === '42501' ? 403 : error.code === 'P0002' ? 404 : ['40001', '55000'].includes(error.code ?? '') ? 409 : error.code === '22023' ? 400 : 503
    throw new ApiError(status, status === 403 ? 'Forbidden' : status === 404 ? 'repolight_unavailable' : status === 409 ? 'repolight_state_changed' : 'repolight_unavailable')
  }
  return data
}
const same = (a: unknown, b: unknown) => canonicalRepoLightJson(a) === canonicalRepoLightJson(b)
export function parseRepoLightRun(value: unknown, actorId: string, target: RepoLightTarget, runId?: string): RepoLightRunRow {
  const parsed = repoLightRunRowSchema.safeParse(value)
  if (!parsed.success) throw new ApiError(503, 'repolight_invalid_storage')
  const row = parsed.data
  if (row.actor_id !== actorId || row.assignment_id !== target.assignmentId || row.student_id !== target.studentId || (runId && row.id !== runId)) throw new ApiError(403, 'Forbidden')
  // Portable snapshots retain historical source IDs and fingerprints. Only the
  // restored relational row is rebound to the currently authorized target.
  if (!row.detached && (row.source_json.classroom.teacher_id !== actorId || row.source_json.assignment.id !== target.assignmentId || row.source_json.assignment.classroom_id !== row.classroom_id
    || (row.source_json.enrollment && (row.source_json.enrollment.student_id !== target.studentId || row.source_json.enrollment.classroom_id !== row.classroom_id))
    || row.source_json.artifacts.some(artifact => artifact.student_id !== target.studentId || artifact.assignment_doc_id !== row.source_json.doc?.id))) throw new ApiError(403, 'Forbidden')
  if ((row.source_json.enrollment && row.source_json.enrollment.classroom_id !== row.source_json.assignment.classroom_id)
    || row.source_json.artifacts.some(artifact => artifact.assignment_doc_id !== row.source_json.doc?.id
      || (row.source_json.enrollment !== null && artifact.student_id !== row.source_json.enrollment.student_id))) throw new ApiError(503, 'repolight_invalid_storage')
  let prepared
  try { prepared = prepareRepoLightCreate(row.create_envelope) } catch { throw new ApiError(503, 'repolight_invalid_storage') }
  if (row.source_fingerprint !== digestRepoLightJson(row.source_json) || row.request_fingerprint !== prepared.requestFingerprint
    || !same(row.request_json, prepared.envelope.request) || prepared.envelope.clientBinding.sourceRevisionRef !== row.source_fingerprint
    || prepared.envelope.clientBinding.installationRef !== row.connection_json.installationRef || (!row.detached && row.idempotency_key !== `pika-${row.id}`)) throw new ApiError(503, 'repolight_invalid_storage')
  return row
}
function writesAllowed(source: RepoLightRunRow['source_json']) {
  return !!source.enrollment && !source.classroom.archived_at && !source.assignment.blueprint_archived_at && !source.assignment.is_draft
}

/** Fetch the creation time after the owner-bound RPC, outside the saved source fingerprint. */
async function readAssignmentCreation(actorId: string, assignment: RepoLightRunRow['source_json']['assignment'], deps: RepoLightDependencies) {
  if (assignment.released_at !== null || !assignment.due_at || assignment.is_draft) return null
  const row = await repoLightRpc(repoLightDatabase(deps).assignmentCreation({
    assignmentId:assignment.id, classroomId:assignment.classroom_id, actorId, dueAt:assignment.due_at,
  }))
  return row && typeof row === 'object' && 'created_at' in row && typeof row.created_at === 'string' ? row.created_at : null
}
export function repoLightRunView(row: RepoLightRunRow, sourceCurrent: boolean, now = new Date()): RepoLightRunView {
  const active = ['queued', 'submitting', 'running'].includes(row.status)
  const ready = (!row.next_retry_at || Date.parse(row.next_retry_at) <= now.getTime()) && (!row.lease_expires_at || Date.parse(row.lease_expires_at) <= now.getTime())
  const analysisAllowed = row.analysis_id !== null || (row.connection_json.connectionRef.startsWith('pika_managed_')
    ? row.analysis_access?.allowed === true : !row.analysis_access?.enforced || row.analysis_access.allowed)
  return { id: row.id, status: sourceCurrent ? row.status : 'stale' as const, sourceCurrent,
    canAdvance: analysisAllowed && !row.detached && sourceCurrent && writesAllowed(row.source_json) && active && ready,
    canImport: !row.detached && sourceCurrent && writesAllowed(row.source_json) && row.status === 'completed',
    reportAvailable: row.status === 'completed', errorCode: row.error_code, nextRetryAt: row.next_retry_at }
}
export type { RepoLightRunView } from '@/lib/validations/repolight'
export async function loadAssignmentRepoLightSource(actorId: string, target: RepoLightTarget, deps: RepoLightDependencies = {}) {
  repoLightTargetSchema.parse(target)
  const value = await repoLightRpc(repoLightDatabase(deps).source({ p_actor_id: actorId, p_assignment_id: target.assignmentId, p_student_id: target.studentId }))
  const parsed = repoLightSourceResponseSchema.safeParse(value)
  if (!parsed.success) throw new ApiError(503, 'repolight_invalid_storage')
  const source = parsed.data.source
  if (source.classroom.teacher_id !== actorId || source.assignment.id !== target.assignmentId
    || (source.enrollment && (source.enrollment.student_id !== target.studentId || source.enrollment.classroom_id !== source.assignment.classroom_id))
    || source.artifacts.some(artifact => artifact.student_id !== target.studentId || artifact.assignment_doc_id !== source.doc?.id)) throw new ApiError(403, 'Forbidden')
  if (parsed.data.source_fingerprint !== digestRepoLightJson(source)) throw new ApiError(503, 'repolight_invalid_storage')
  return parsed.data
}
export async function getAssignmentRepoLightContext(actorId: string, target: RepoLightTarget, deps: RepoLightDependencies = {},
  options: { includeQuota?: boolean; includeBatchReuse?: boolean } = {}) {
  const loaded = await loadAssignmentRepoLightSource(actorId, target, deps)
  let state: RepoLightContextReply['state'] = 'not_configured'
  let config: RepoLightConfig | undefined
  try {
    config = (deps.config ?? parseRepoLightConfig)()
    if (!config.enabled) state = 'disabled'
    else if (shouldUseManagedRepoLightConnection(config, actorId, deps)) {
      state = loaded.analysis_access?.allowed === true ? 'ready' : 'access_required'
    } else state = (resolveRepoLightConnection(config, actorId), 'ready')
  } catch { state = 'not_configured' }
  if (state === 'ready' && loaded.analysis_access?.enforced && !loaded.analysis_access.allowed) state = 'access_required'
  let source: RepoLightSourceSummary
  let defaultRequest: RepoLightRunRow['request_json'] | undefined
  try {
    const createdAt = state === 'ready' && writesAllowed(loaded.source) ? await readAssignmentCreation(actorId, loaded.source.assignment, deps) : null
    const now = deps.now?.() ?? new Date()
    const resolved = resolveAssignmentRepoLightSource(loaded.source, {}, now, createdAt)
    // Batch begin supplies the displayed requirement ID for exact server-side selection.
    source = resolved.summary
    if (options.includeBatchReuse) {
      const input = source.requirementId ? { requirementId: source.requirementId } : {}
      defaultRequest = resolveAssignmentRepoLightSource(loaded.source, input, now, createdAt).request
    }
  }
  catch (error) { source = { repositoryChoices: assignmentRepoLightRepositoryChoices(loaded.source), available: false, repositoryUrl: null, githubUsername: null, usernameProvenance: 'none', requirementId: null, period: null, periodDefaulted: false, notice: error instanceof ApiError && error.statusCode === 400 ? error.message : 'repolight_source_unavailable' } }
  if (!writesAllowed(loaded.source)) source = { ...source, available: false, notice: 'repolight_source_read_only' }
  const latest = loaded.latest_run ? parseRepoLightRun({ ...loaded.latest_run, ...(loaded.analysis_access ? { analysis_access: loaded.analysis_access } : {}) }, actorId, target) : null
  let run = latest ? repoLightRunView(latest, same(latest.source_json, loaded.source), deps.now?.()) : null
  let canReuseSavedReport = false
  if (options.includeBatchReuse && state === 'ready' && latest && run && defaultRequest && !['queued', 'submitting', 'running'].includes(run.status)) {
    canReuseSavedReport = run.canImport && same(latest.request_json, defaultRequest)
    if (!canReuseSavedReport) {
      const findSaved = repoLightDatabase(deps).findMatchingSavedRun
      const row = findSaved ? await repoLightRpc(findSaved({
        actorId, target, sourceFingerprint: loaded.source_fingerprint, request: defaultRequest,
      })) : null
      if (row) {
        const saved = parseRepoLightRun(row, actorId, target)
        const savedView = repoLightRunView(saved, same(saved.source_json, loaded.source), deps.now?.())
        if (savedView.canImport && same(saved.request_json, defaultRequest)) {
          run = savedView
          canReuseSavedReport = true
        }
      }
    }
  }
  let quota: RepoLightContextReply['quota']
  if (options.includeQuota && state === 'ready' && config && writesAllowed(loaded.source)) {
    try {
      const connected = await readRepoLightQuotaConnection(config, actorId, deps)
      if (connected) {
        const client = (deps.clientFactory ?? createRepoLightClient)(connected.connection, { apiOrigin: connected.apiOrigin, fetchImpl: deps.fetchImpl })
        quota = await client.getAdmissionQuota(loaded.analysis_access?.allowed === true, loaded.analysis_access?.access_ends_at)
      }
    } catch { /* An older or unavailable service can omit this advisory snapshot. */ }
  }
  return { state, source, run, ...(quota ? { quota } : {}), ...(canReuseSavedReport ? { canReuseSavedReport } : {}) } satisfies RepoLightContextReply
}
export async function beginAssignmentRepoLightRun(actorId: string, target: RepoLightTarget, input: BeginRepoLightRequest, deps: RepoLightDependencies = {}) {
  const loaded = await loadAssignmentRepoLightSource(actorId, target, deps)
  if (!writesAllowed(loaded.source)) throw new ApiError(409, 'repolight_source_read_only')
  let config: RepoLightConfig
  try { config = (deps.config ?? parseRepoLightConfig)(); if (!config.enabled) throw new Error() } catch { throw new ApiError(503, 'repolight_not_configured') }
  let managed: boolean
  try { managed = shouldUseManagedRepoLightConnection(config, actorId, deps) } catch { throw new ApiError(503, 'repolight_not_configured') }
  if (managed && loaded.analysis_access?.allowed !== true) throw new ApiError(403, 'repolight_analysis_access_required')
  const createdAt = input.analysisOptions?.period ? null : await readAssignmentCreation(actorId, loaded.source.assignment, deps)
  const usesCreationDefault = repoLightAssignmentPeriod(loaded.source.assignment, createdAt)?.startFromCreation === true
  const now = deps.now?.() ?? new Date()
  const readCurrentIntent = async () => {
    const saved = await readAssignmentRepoLightRun(actorId, target, input.requestId, false, deps).catch(error => {
      if (error instanceof ApiError && [403, 404].includes(error.statusCode)) return null
      throw error
    })
    return saved?.source_current && !saved.detached && same(saved.source_json, loaded.source) ? saved : null
  }
  const usesOldPeriod = (saved: RepoLightRunRow) => usesCreationDefault &&
    same(saved.request_json.period, defaultRepoLightPeriod(new Date(saved.created_at)))
  let request: ReturnType<typeof resolveAssignmentRepoLightSource>['request']
  let priorIntent: RepoLightRunRow | null = null
  try {
    request = resolveAssignmentRepoLightSource(loaded.source, input, now, createdAt).request
  } catch (error) {
    // A selected project date can fall in the previous default but outside the new one.
    if (!usesCreationDefault || !(error instanceof ApiError) || error.message !== 'repolight_schedule_unavailable') throw error
    priorIntent = await readCurrentIntent()
    if (!priorIntent || !usesOldPeriod(priorIntent)) throw error
    const priorPeriod = {...priorIntent.request_json.period, timezone:'America/Toronto' as const}
    const priorOptions = {...input.analysisOptions, period:priorPeriod}
    const expected = resolveAssignmentRepoLightSource(loaded.source,{...input,analysisOptions:priorOptions},now).request
    if (!same(expected, priorIntent.request_json)) throw error
    request = priorIntent.request_json
  }
  let connection
  try { ({ connection } = await ensureRepoLightConnection(config, actorId, deps)) }
  catch (error) {
    if (error instanceof ManagedRepoLightError && error.code === 'repolight_managed_ineligible') throw new ApiError(403, 'repolight_analysis_access_required')
    throw new ApiError(503, 'repolight_not_configured')
  }
  const connectionBinding = { connectionRef: connection.connectionRef, workspaceRef: connection.workspaceRef, installationRef: connection.installationRef }
  if (priorIntent && !same(priorIntent.connection_json, connectionBinding)) throw new ApiError(409, 'repolight_state_changed')
  const db = repoLightDatabase(deps)
  const begin = (resolved: typeof request) => db.begin({ p_actor_id: actorId, p_assignment_id: target.assignmentId, p_student_id: target.studentId, p_request_id: input.requestId,
    p_connection: connectionBinding, p_request: toRepoLightRpcJson(resolved), p_expected_source: toRepoLightRpcJson(loaded.source) })
  let reply = await begin(request)
  // A lost response may be a replay of an intent created with older defaults.
  const canReplayOldSchedule = input.analysisOptions?.scheduledProjectDates === undefined && loaded.source.class_days.length > 0
  if (!priorIntent && reply.error?.code === '40001' && reply.error.message === 'repolight_intent_conflict' &&
      (canReplayOldSchedule || usesCreationDefault)) {
    const saved = await readCurrentIntent()
    if (saved && same(saved.connection_json, connectionBinding)) {
      const period = usesOldPeriod(saved) ? saved.request_json.period : request.period
      const historicalRequest = {...request, period}
      const matchesOldSchedule = canReplayOldSchedule &&
        same(saved.request_json, {...historicalRequest, scheduledProjectDates:repoLightClassDates(loaded.source, period)})
      if (same(saved.request_json, historicalRequest) || matchesOldSchedule) {
        request = saved.request_json
        reply = await begin(request)
      }
    }
  }
  const row = parseRepoLightRun(await repoLightRpc(reply), actorId, target, input.requestId)
  if (!same(row.request_json, request) || !same(row.source_json, loaded.source) || !same(row.connection_json, connectionBinding)) throw new ApiError(503, 'repolight_invalid_storage')
  return repoLightRunView({ ...row, analysis_access: loaded.analysis_access }, true, deps.now?.())
}
export async function readAssignmentRepoLightRun(actorId: string, target: RepoLightTarget, runId: string, includeReport: boolean, deps: RepoLightDependencies = {}) {
  const value = await repoLightRpc(repoLightDatabase(deps).read({ p_actor_id: actorId, p_assignment_id: target.assignmentId, p_student_id: target.studentId, p_run_id: runId, p_include_report: includeReport }))
  const row = parseRepoLightRun(value, actorId, target, runId)
  if (typeof row.source_current !== 'boolean') throw new ApiError(503, 'repolight_invalid_storage')
  return row
}
export async function getAssignmentRepoLightRun(actorId: string, target: RepoLightTarget, runId: string, deps: RepoLightDependencies = {}) {
  const row = await readAssignmentRepoLightRun(actorId, target, runId, false, deps)
  return repoLightRunView(row, row.source_current!, deps.now?.())
}
export async function getAssignmentRepoLightReport(actorId: string, target: RepoLightTarget, runId: string, deps: RepoLightDependencies = {},
  options: { includeImportReceipt?: boolean } = {}) {
  const row = await readAssignmentRepoLightRun(actorId, target, runId, true, deps)
  const result = row.report
  if (!result || !row.analysis_id) throw new ApiError(404, 'repolight_report_unavailable')
  if (result.analysisId !== row.analysis_id || result.requestFingerprint !== row.request_fingerprint || !same(result.clientBinding, row.create_envelope.clientBinding) || digestRepoLightJson(result.bundle) !== result.reportDigest) throw new ApiError(503, 'repolight_invalid_storage')
  const assignment = row.source_json.assignment
  const current = row.source_current && !row.detached
  // A failed supplemental read still leaves the digest-checked report available.
  const createdAt = current ? await readAssignmentCreation(actorId, assignment, deps).catch(() => null) : null
  const summary = current ? assignmentSummary(result.bundle, row.request_json, {
    ...assignment, created_at:createdAt, late_submitted_at:row.source_json.doc?.late_submitted_at,
  },
    hasConfirmedRepoLightSchedule(row.source_json, row.request_json)) : null
  const readImport = options.includeImportReceipt && summary ? repoLightDatabase(deps).readFeedbackImport : undefined
  const alreadyImported = readImport && summary
    ? !!await repoLightRpc(readImport({ actorId, target, runId, scopeKey: summary.scopeKey, reportDigest: result.reportDigest })) : false
  const assignmentDate = (value: string | null) => value && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null
  const assignmentDates = { releasedAt: assignmentDate(row.source_json.assignment.released_at), dueAt: assignmentDate(row.source_json.assignment.due_at) }
  return { run: repoLightRunView(row, row.source_current!, deps.now?.()), report: { reportDigest: result.reportDigest, bundle: result.bundle,
    assignmentSummary: summary, ...(summary ? { assignmentDates } : {}), ...(alreadyImported ? { alreadyImported: true as const } : {}) } }
}
export async function advanceAssignmentRepoLightRun(actorId: string, target: RepoLightTarget, runId: string, deps: RepoLightDependencies = {},
  options: { includeQuotaReset?: boolean } = {}) {
  const prior = await readAssignmentRepoLightRun(actorId, target, runId, false, deps)
  if (prior.detached) throw new ApiError(409, 'repolight_detached_read_only')
  let resolved
  try { resolved = await resolveSavedRepoLightConnection(actorId, prior.connection_json.connectionRef, deps) }
  catch { throw new ApiError(503, 'repolight_not_configured') }
  const { connection, apiOrigin } = resolved
  if (connection.workspaceRef !== prior.connection_json.workspaceRef || connection.installationRef !== prior.connection_json.installationRef) throw new ApiError(503, 'repolight_not_configured')
  let enabled = false
  try { const config = (deps.config ?? parseRepoLightConfig)(); enabled = config.enabled }
  catch { if (!prior.analysis_id) throw new ApiError(503, 'repolight_not_configured') }
  const requireManagedAccess = prior.connection_json.connectionRef.startsWith('pika_managed_')
  const quotaSecret = enabled ? readRepoLightClassroomQuotaSecret() : null
  let analysisAccess = prior.analysis_access
  let quotaResetsAt: string | undefined
  const checkAnalysisAccess = (current: RepoLightRunRow) => {
    const access = current.analysis_access
    const now = deps.now?.().getTime() ?? Date.now()
    if (!current.analysis_id && (requireManagedAccess || access?.enforced) &&
        (access?.allowed !== true || (access.access_ends_at && Date.parse(access.access_ends_at) <= now))) {
      throw new ApiError(403, 'repolight_analysis_access_required')
    }
  }
  checkAnalysisAccess(prior)
  if (!enabled && !prior.analysis_id && prior.attempt_count === 0) throw new ApiError(503, 'repolight_disabled')
  const db = repoLightDatabase(deps)
  const args = { p_actor_id: actorId, p_assignment_id: target.assignmentId, p_student_id: target.studentId, p_run_id: runId }
  let row = parseRepoLightRun(await repoLightRpc(db.advance({ ...args, p_action: 'claim', p_payload: {} })), actorId, target, runId)
  if (!row.lease_token || ['completed', 'failed', 'stale'].includes(row.status)) return repoLightRunView({ ...row, analysis_access: analysisAccess }, prior.source_current!, deps.now?.())
  const lease = { leaseToken: row.lease_token, leaseGeneration: row.lease_generation }
  const transition = async (action: Contract['advance_assignment_repolight_run_v1']['Args']['p_action'], payload: Record<string, unknown> = {}) => {
    row = parseRepoLightRun(await repoLightRpc(db.advance({ ...args, p_action: action, p_payload: toRepoLightRpcJson({ ...lease, ...payload }) })), actorId, target, runId)
    return row
  }
  const authorize = async (checkClassroomQuota = false) => {
    const authorized = await transition('authorize')
    // The transition RPC returns the persisted row, while the owner-bound read
    // adds current eligibility. Do not mistake missing transition metadata for
    // an access grant (or make all managed creates permanently unavailable).
    if (!authorized.analysis_id && (requireManagedAccess || checkClassroomQuota)) {
      const current = await readAssignmentRepoLightRun(actorId, target, runId, false, deps)
      analysisAccess = current.analysis_access
      checkAnalysisAccess(current)
      const leaseCurrent = current.lease_token === lease.leaseToken && current.lease_generation === lease.leaseGeneration &&
        Date.parse(current.lease_expires_at ?? '') > (deps.now?.().getTime() ?? Date.now())
      if (current.detached || !current.source_current || (checkClassroomQuota && !leaseCurrent)) {
        throw new ApiError(409, 'repolight_state_changed')
      }
    }
    return authorized
  }
  const transport = (deps.clientFactory ?? createRepoLightClient)(connection, { apiOrigin, enabled,
    fetchImpl: async (input, init) => {
      const isCreate = input === `${apiOrigin}/api/v2/analyses` && init?.method === 'POST'
      await authorize(isCreate && !!quotaSecret)
      if (isCreate && quotaSecret && analysisAccess?.allowed === true) {
        const proof = signRepoLightClassroomQuota(connection, quotaSecret, row.idempotency_key, row.request_fingerprint, analysisAccess.access_ends_at)
        if (proof) {
          const headers = new Headers(init?.headers)
          headers.set(repoLightClassroomQuotaHeader, proof)
          return (deps.fetchImpl ?? fetch)(input, { ...init, headers })
        }
      }
      return (deps.fetchImpl ?? fetch)(input, init)
    } })
  try {
    await authorize()
    const prepared = prepareRepoLightCreate(row.create_envelope)
    if (!row.analysis_id) {
      const submit = { ...prepared, idempotencyKey: row.idempotency_key }
      const status = prior.attempt_count > 0 ? await transport.reconcileAnalysis(submit) : await transport.createAnalysis(submit)
      await transition('record_remote', { analysisId: status.analysisId })
      await transition('poll_pending')
    } else {
      const expected = { analysisId: row.analysis_id, requestFingerprint: row.request_fingerprint, clientBinding: prepared.envelope.clientBinding, request: row.request_json }
      const status = await transport.getStatus(expected)
      if (status.status === 'succeeded') { await authorize(); const result = await transport.getResult(expected); await transition('complete', { result }) }
      else if (status.status === 'failed') await transition('retry', { errorCode: status.error?.code ?? 'repolight_remote_failed', retryable: false })
      else await transition('poll_pending')
    }
  } catch (error) {
    if (!(error instanceof RepoLightClientError)) throw error
    await transition('retry', { errorCode: error.code, retryable: error.retryable })
    if (options.includeQuotaReset) quotaResetsAt = error.quotaResetsAt
  }
  return { ...repoLightRunView({ ...row, analysis_access: analysisAccess }, true, deps.now?.()), ...(quotaResetsAt ? { quotaResetsAt } : {}) }
}

/** Bound untrusted teacher request bytes after authentication/ownership, before schema parsing. */
export async function readRepoLightRequestJson(request: Request): Promise<unknown> {
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') throw new ApiError(415, 'JSON required')
  const reader = request.body?.getReader()
  if (!reader) throw new ApiError(400, 'Invalid JSON')
  const chunks: Uint8Array[] = []; let bytes = 0
  try {
    while (true) { const next = await reader.read(); if (next.done) break; bytes += next.value.byteLength; if (bytes > 65536) { await reader.cancel(); throw new ApiError(413, 'Request too large') }; chunks.push(next.value) }
    try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))) } catch { throw new ApiError(400, 'Invalid JSON') }
  } finally { reader.releaseLock() }
}
