import { isAssignmentAiGradable } from '@/lib/server/assignment-ai-grading-scope'
import { getAssignmentFullReturnAt } from '@/lib/assignments'
import { createHash, randomUUID } from 'node:crypto'
import { z } from 'zod'
import { AIOutboundDisabledError } from '@/lib/grading/providers/ai-outbound-gate'
import { getGradingModel } from '@/lib/ai-grading-provider'
import {
  AssignmentAiGradingError,
  gradeStudentWork,
  hasGradableAssignmentSubmission,
  isBlankAssignmentSubmission,
  isRetryableAssignmentAiGradingError,
} from '@/lib/ai-grading'
import {
  buildProcessReminders,
  scoreWorkflow,
  summarizeWorkProcess,
} from '@/lib/assignment-workflow-process'
import { getAssignmentInstructionsMarkdown } from '@/lib/assignment-instructions'
import { submissionArtifactsToAssignmentArtifacts } from '@/lib/assignment-submission-requirements'
import { analyzeAuthenticity } from '@/lib/authenticity'
import { apiErrors } from '@/lib/api-handler'
import { limitedMarkdownToPlainText } from '@/lib/limited-markdown'
import type { AiSanitizationContext } from '@/lib/ai-sanitization'
import { loadClassroomAiSanitizationContext } from '@/lib/server/ai-sanitization'
import {
  AssignmentAiGradingLeaseLostError,
  patchAssignmentAiGradingItemWithLease,
  patchAssignmentAiGradingRunWithLease,
} from '@/lib/server/assignment-ai-grading-lease'
import {
  finalizeAssignmentAiGradingItemAtomic,
  saveAssignmentAiGradeAtomic,
} from '@/lib/server/assignment-grades'
import {
  loadAssignmentSubmissionArtifactsForDoc,
  loadAssignmentSubmissionArtifactsForDocs,
} from '@/lib/server/assignment-submission-artifacts'
import {
  GRADEX_ASSIGNMENT_RUN_MODEL,
  isGradexAssignmentGradingEnabled,
  isGradexAssignmentRun,
  submitOrPollGradexAssignmentRun,
} from '@/lib/server/gradex-assignment-grading'
import { getServiceRoleClient } from '@/lib/supabase'
import { loadPagedRows } from '@/lib/server/query-chunks'
import type { TableRow } from '@/types/database'
import {
  assertAssignmentAiGradingUsageContract,
  failAssignmentAiGradingItemUsage,
  failAssignmentAiGradingRunUsage,
  getAssignmentAiUsageFailureReason,
  isAssignmentAiGradingUsageMeteringEnabledForTeacher,
  reserveAssignmentAiGradingItemUsage,
  skipAssignmentAiGradingItemUsage,
  throwAssignmentAiUsageError,
  type AssignmentAiUsageFailureReason,
} from '@/lib/server/assignment-ai-grading-usage'
import type { Json } from '@/types/database.generated'
import { parseContentField } from '@/lib/tiptap-content'
import type {
  Assignment,
  AssignmentAiGradingRun,
  AssignmentAiGradingRunErrorSample,
  AssignmentAiGradingRunItem,
  AssignmentAiGradingRunStatus,
  AssignmentAiGradingRunSummary,
  AssignmentSubmissionArtifact,
  AssignmentDocHistoryEntry,
} from '@/types'

const RETRY_BACKOFF_SECONDS = [15, 60, 180]
const TIMEOUT_RETRY_BACKOFF_SECONDS = [7, 20, 45]
const MISSING_ASSIGNMENT_GRADE_FEEDBACK = 'Missing'
const gradingTimestampSchema = z.string().datetime({ offset: true })
const activeAssignmentAiGradingRunEvidenceSchema = z.object({
  id: z.string().min(1),
  assignment_id: z.string().min(1),
  status: z.enum(['queued', 'running']),
  model: z.string().nullable(),
  requested_count: z.number().int().nonnegative(),
  gradable_count: z.number().int().nonnegative(),
  processed_count: z.number().int().nonnegative(),
  completed_count: z.number().int().nonnegative(),
  skipped_missing_count: z.number().int().nonnegative(),
  skipped_empty_count: z.number().int().nonnegative(),
  failed_count: z.number().int().nonnegative(),
  error_samples_json: z.array(z.unknown()),
  started_at: gradingTimestampSchema.nullable(),
  completed_at: gradingTimestampSchema.nullable(),
  created_at: gradingTimestampSchema,
}).passthrough()
const assignmentAiGradingRunItemEvidenceSchema = z.object({
  run_id: z.string().min(1),
  assignment_id: z.string().min(1),
  status: z.enum(['queued', 'processing', 'completed', 'skipped', 'failed']),
  next_retry_at: gradingTimestampSchema.nullable(),
}).passthrough()

// Run one concurrent wave. Provider attempts share a four-minute deadline to
// leave time for persistence and the response within the 300-second tick route.
export const ASSIGNMENT_AI_GRADING_RUN_CHUNK_SIZE = 2
export const ASSIGNMENT_AI_GRADING_ITEM_CONCURRENCY = 2
export const ASSIGNMENT_AI_GRADING_REQUEST_TIMEOUT_MS = 60_000
export const ASSIGNMENT_AI_GRADING_PROVIDER_BUDGET_MS = 240_000
export const ASSIGNMENT_AI_GRADING_MAX_ATTEMPTS = 3
export const ASSIGNMENT_AI_GRADING_LEASE_SECONDS = 330

type ServiceRoleSupabase = ReturnType<typeof getServiceRoleClient>

type CreateAssignmentAiGradingRunResult =
  | { kind: 'created'; run: AssignmentAiGradingRunSummary }
  | { kind: 'resumed'; run: AssignmentAiGradingRunSummary }
  | { kind: 'conflict'; run: AssignmentAiGradingRunSummary }

type GradeAssignmentDocWithAiOptions = {
  supabase: ServiceRoleSupabase
  assignment: Assignment
  assignmentDoc: {
    id: string
    student_id: string
    content: unknown
    feedback: string | null
    authenticity_score: number | null
    updated_at: string
    is_submitted?: boolean | null
    submitted_at?: string | null
  }
  expectedDocUpdatedAt?: string
  gradedBy?: string | null
  requestTimeoutMs?: number
  deadlineMs?: number
  sanitizationContext?: AiSanitizationContext | null
  runItem?: {
    id: string
    attemptCount: number
    leaseToken: string
    leaseFencingEnabled: boolean
  }
  telemetry?: {
    operation?: string
    requestedStrategy?: string | null
    resolvedStrategy?: string | null
    runId?: string | null
    studentId?: string | null
    attempt?: number | null
  }
}

type TickAssignmentAiGradingRunResult = {
  run: AssignmentAiGradingRunSummary
  claimed: boolean
}

type SupabaseSchemaError = {
  code?: string
  message?: string
  details?: string | null
  hint?: string | null
}

function getModelAlias(): string {
  return getGradingModel()
}

function getAssignmentRunModelAlias(): string {
  return isGradexAssignmentGradingEnabled() ? GRADEX_ASSIGNMENT_RUN_MODEL : getModelAlias()
}

function normalizeStudentIds(studentIds: string[]): string[] {
  return Array.from(
    new Set(studentIds.filter((studentId) => typeof studentId === 'string' && studentId.trim()).map((studentId) => studentId.trim())),
  )
}

function buildSelectionHash(studentIds: string[]): string {
  return createHash('sha256').update(normalizeStudentIds(studentIds).join('|')).digest('hex')
}

function getAssignmentInstructionsText(assignment: Assignment): string {
  return limitedMarkdownToPlainText(
    getAssignmentInstructionsMarkdown(assignment).markdown,
  )
}

function mapErrorSamples(rawSamples: unknown): AssignmentAiGradingRunErrorSample[] {
  if (!Array.isArray(rawSamples)) return []

  return rawSamples
    .map((sample) => {
      if (!sample || typeof sample !== 'object') return null
      const record = sample as Record<string, unknown>
      const message = typeof record.message === 'string' ? record.message.trim() : ''
      if (!message) return null

      return {
        student_id: typeof record.student_id === 'string' ? record.student_id : null,
        code: typeof record.code === 'string' ? record.code : null,
        message,
      } satisfies AssignmentAiGradingRunErrorSample
    })
    .filter((sample): sample is AssignmentAiGradingRunErrorSample => !!sample)
}

function isAssignmentAiGradingSchemaError(error: unknown): error is SupabaseSchemaError {
  if (!error || typeof error !== 'object') return false

  const record = error as SupabaseSchemaError
  if (record.code === 'PGRST205' || record.code === '42P01') {
    return true
  }

  const combined = `${record.message ?? ''} ${record.details ?? ''} ${record.hint ?? ''}`.toLowerCase()
  return combined.includes('assignment_ai_grading_run')
}

function isAssignmentAiGradingCreateRpcError(error: unknown): error is SupabaseSchemaError {
  if (!error || typeof error !== 'object') return false

  const record = error as SupabaseSchemaError
  if (record.code === 'PGRST202' || record.code === '42883') {
    return true
  }

  const combined = `${record.message ?? ''} ${record.details ?? ''} ${record.hint ?? ''}`.toLowerCase()
  return combined.includes('create_assignment_ai_grading_run_atomic')
}

function getSummaryNextRetryAt(items: AssignmentAiGradingRunItem[]): string | null {
  if (items.length === 0) return null

  const now = Date.now()
  let earliestFutureRetryAt: number | null = null

  for (const item of items) {
    if (item.status !== 'queued' && item.status !== 'processing') {
      continue
    }

    if (!item.next_retry_at) {
      return null
    }

    const retryAt = new Date(item.next_retry_at).getTime()
    if (!Number.isFinite(retryAt) || retryAt <= now) {
      return null
    }

    earliestFutureRetryAt =
      earliestFutureRetryAt == null ? retryAt : Math.min(earliestFutureRetryAt, retryAt)
  }

  return earliestFutureRetryAt == null
    ? null
    : new Date(earliestFutureRetryAt).toISOString()
}

export function toAssignmentAiGradingRunSummary(
  run: Partial<AssignmentAiGradingRun> & Pick<AssignmentAiGradingRun, 'id' | 'assignment_id' | 'status' | 'created_at'>,
  options?: { items?: AssignmentAiGradingRunItem[] },
): AssignmentAiGradingRunSummary {
  const requestedCount = Number(run.requested_count ?? 0)
  const processedCount = Number(run.processed_count ?? 0)

  return {
    id: run.id,
    assignment_id: run.assignment_id,
    status: run.status,
    model: run.model ?? null,
    requested_count: requestedCount,
    gradable_count: Number(run.gradable_count ?? 0),
    processed_count: processedCount,
    completed_count: Number(run.completed_count ?? 0),
    skipped_missing_count: Number(run.skipped_missing_count ?? 0),
    skipped_empty_count: Number(run.skipped_empty_count ?? 0),
    failed_count: Number(run.failed_count ?? 0),
    pending_count: Math.max(requestedCount - processedCount, 0),
    next_retry_at: options?.items ? getSummaryNextRetryAt(options.items) : null,
    error_samples: mapErrorSamples(run.error_samples_json),
    started_at: run.started_at ?? null,
    completed_at: run.completed_at ?? null,
    created_at: run.created_at,
  }
}

async function fetchAssignmentAiGradingRunRow(
  supabase: ServiceRoleSupabase,
  runId: string,
): Promise<AssignmentAiGradingRun | null> {
  const { data, error } = await supabase
    .from('assignment_ai_grading_runs')
    .select('*')
    .eq('id', runId)
    .maybeSingle()

  if (error) {
    if (isAssignmentAiGradingSchemaError(error)) {
      return null
    }
    throw new Error('Failed to load assignment AI grading run')
  }

  return (data as AssignmentAiGradingRun | null) ?? null
}

async function fetchAssignmentAiGradingRunItems(
  supabase: ServiceRoleSupabase,
  runId: string,
  options: { requireEvidence?: boolean; assignmentId?: string } = {},
): Promise<AssignmentAiGradingRunItem[]> {
  const { data, error } = await supabase
    .from('assignment_ai_grading_run_items')
    .select('*')
    .eq('run_id', runId)
    .order('queue_position', { ascending: true })

  if (error) {
    if (isAssignmentAiGradingSchemaError(error) && !options.requireEvidence) {
      return []
    }
    throw new Error('Failed to load assignment AI grading run items')
  }

  if (options.requireEvidence && !Array.isArray(data)) {
    throw new Error('Failed to verify assignment AI grading run items')
  }

  if (options.requireEvidence) {
    const parsed = z.array(assignmentAiGradingRunItemEvidenceSchema).safeParse(data)
    if (
      !options.assignmentId
      || !parsed.success
      || parsed.data.some((item) => (
        item.run_id !== runId || item.assignment_id !== options.assignmentId
      ))
    ) {
      throw new Error('Failed to verify assignment AI grading run items')
    }
  }

  return (data as AssignmentAiGradingRunItem[]) ?? []
}

async function fetchLatestActiveRun(
  supabase: ServiceRoleSupabase,
  assignmentId: string,
  options: { requireEvidence?: boolean } = {},
): Promise<AssignmentAiGradingRun | null> {
  const { data, error } = await supabase
    .from('assignment_ai_grading_runs')
    .select('*')
    .eq('assignment_id', assignmentId)
    .in('status', ['queued', 'running'])
    .order('created_at', { ascending: false })
    .limit(1)

  if (error) {
    if (isAssignmentAiGradingSchemaError(error) && !options.requireEvidence) {
      return null
    }
    throw new Error('Failed to load active assignment AI grading run')
  }

  if (options.requireEvidence && !Array.isArray(data)) {
    throw new Error('Failed to verify active assignment AI grading run')
  }

  if (options.requireEvidence) {
    const parsed = z.array(activeAssignmentAiGradingRunEvidenceSchema).max(1).safeParse(data)
    if (!parsed.success || parsed.data.some((run) => run.assignment_id !== assignmentId)) {
      throw new Error('Failed to verify active assignment AI grading run')
    }
  }

  return ((data as AssignmentAiGradingRun[] | null) ?? [])[0] ?? null
}

type AssignmentGradingHistoryMetric = Pick<
  TableRow<'assignment_doc_history'>,
  'id' | 'word_count' | 'paste_word_count' | 'created_at'
> & Pick<AssignmentDocHistoryEntry, 'trigger'>

const gradingHistoryMetricsSchema: z.ZodType<AssignmentGradingHistoryMetric[]> = z.array(z.object({
  id: z.string().min(1),
  word_count: z.number().int(),
  paste_word_count: z.number().int().nullable(),
  trigger: z.enum(['autosave', 'blur', 'submit', 'baseline', 'restore']),
  created_at: gradingTimestampSchema,
}))

class AssignmentGradingHistoryUnavailableError extends Error {
  readonly kind = 'history_unavailable'

  constructor() {
    // Never retain database messages or student history in the run error.
    super('Assignment grading history is temporarily unavailable')
    this.name = 'AssignmentGradingHistoryUnavailableError'
  }
}

// Read the complete metric collection once, before usage reservation/provider work.
// The ID tie-break keeps equal-timestamp rows on deterministic page boundaries.
async function loadGradingHistoryMetrics(
  supabase: ServiceRoleSupabase,
  assignmentDocId: string,
): Promise<AssignmentGradingHistoryMetric[]> {
  try {
    const result = await loadPagedRows<AssignmentGradingHistoryMetric>(() => supabase
      .from('assignment_doc_history')
      .select('id, word_count, paste_word_count, trigger, created_at')
      .eq('assignment_doc_id', assignmentDocId)
      .order('created_at', { ascending: true }), 1000, 'id', true)
    if (result.error) throw new AssignmentGradingHistoryUnavailableError()
    return gradingHistoryMetricsSchema.parse(result.rows)
  } catch {
    // A successful empty array is legitimate missing history; an unavailable
    // page must never become the generous missing-history scoring fallback.
    throw new AssignmentGradingHistoryUnavailableError()
  }
}

async function maybeScoreAuthenticity(
  supabase: ServiceRoleSupabase,
  assignmentDocId: string,
  historyEntries: AssignmentGradingHistoryMetric[],
): Promise<void> {
  if (historyEntries.length <= 1) return

  const authResult = analyzeAuthenticity(historyEntries as AssignmentDocHistoryEntry[])
  if (authResult.score === null) return

  await supabase
    .from('assignment_docs')
    .update({
      authenticity_score: authResult.score,
      authenticity_flags: authResult.flags,
    })
    .eq('id', assignmentDocId)
}

export async function markAssignmentDocMissingGrade(opts: {
  supabase: ServiceRoleSupabase
  assignmentId: string
  studentId: string
  teacherId: string
  gradedBy?: string | null
  expectedDocUpdatedAt: string | null
}): Promise<void> {
  const now = new Date().toISOString()
  try {
    await saveAssignmentAiGradeAtomic({
      supabase: opts.supabase,
      assignmentId: opts.assignmentId,
      studentId: opts.studentId,
      teacherId: opts.teacherId,
      expectedDocUpdatedAt: opts.expectedDocUpdatedAt,
      scoreCompletion: 0,
      scoreThinking: 0,
      scoreWorkflow: 0,
      feedback: MISSING_ASSIGNMENT_GRADE_FEEDBACK,
      aiFeedbackSuggestion: null,
      aiFeedbackModel: null,
      gradedBy: opts.gradedBy,
      now,
    })
  } catch {
    throw new Error(`Failed to save missing grade for student ${opts.studentId}`)
  }
}

export async function gradeAssignmentDocWithAi({
  supabase,
  assignment,
  assignmentDoc,
  expectedDocUpdatedAt,
  gradedBy,
  requestTimeoutMs,
  deadlineMs,
  sanitizationContext,
  telemetry,
  runItem,
}: GradeAssignmentDocWithAiOptions): Promise<void> {
  const studentWork = parseContentField(assignmentDoc.content)
  const submissionArtifacts = submissionArtifactsToAssignmentArtifacts(
    await loadAssignmentSubmissionArtifactsForDoc(supabase, assignmentDoc.id)
  )
  if (!hasGradableAssignmentSubmission(studentWork, submissionArtifacts)) {
    if (runItem?.leaseFencingEnabled) {
      await skipAssignmentAiGradingItemUsage({ supabase, itemId: runItem.id,
        leaseToken: runItem.leaseToken, attemptCount: runItem.attemptCount, skipReason: 'empty_doc' })
      return
    }
    if (runItem) {
      await finalizeAssignmentAiGradingItemAtomic({
        supabase,
        itemId: runItem.id,
        leaseToken: runItem.leaseToken,
        leaseFencingEnabled: runItem.leaseFencingEnabled,
        teacherId: gradedBy ?? assignment.created_by,
        grade: {
          scoreCompletion: 0,
          scoreThinking: 0,
          scoreWorkflow: 0,
          feedback: MISSING_ASSIGNMENT_GRADE_FEEDBACK,
          aiFeedbackSuggestion: null,
          aiFeedbackModel: null,
          gradedBy,
        },
        attemptCount: runItem.attemptCount,
        itemStatus: 'skipped',
        skipReason: 'empty_doc',
      })
      return
    }

    await markAssignmentDocMissingGrade({
      supabase,
      assignmentId: assignment.id,
      studentId: assignmentDoc.student_id,
      teacherId: gradedBy ?? assignment.created_by,
      gradedBy,
      expectedDocUpdatedAt: assignmentDoc.updated_at,
    })
    return
  }

  const resolvedSanitizationContext =
    sanitizationContext ??
    await loadClassroomAiSanitizationContext(supabase, assignment.classroom_id)

  const historyMetrics = await loadGradingHistoryMetrics(supabase, assignmentDoc.id)
  const workProcess = historyMetrics.length === 0 ? null : summarizeWorkProcess(historyMetrics, {
    dueAt: assignment.due_at,
    isSubmitted: assignmentDoc.is_submitted ?? false,
    submittedAt: assignmentDoc.submitted_at ?? null,
  })

  if (runItem?.leaseFencingEnabled) {
    await reserveAssignmentAiGradingItemUsage({ supabase, itemId: runItem.id,
      leaseToken: runItem.leaseToken, teacherId: gradedBy ?? assignment.created_by })
  }

  const result = await gradeStudentWork({
    assignmentTitle: assignment.title,
    instructions: getAssignmentInstructionsText(assignment),
    studentWork,
    submissionArtifacts,
    requestTimeoutMs,
    deadlineMs,
    sanitizationContext: resolvedSanitizationContext,
    telemetry: {
      feature: 'assignment_auto_grade',
      operation: telemetry?.operation ?? 'single_grade',
      promptProfile: 'default',
      requestedStrategy: telemetry?.requestedStrategy ?? 'single',
      resolvedStrategy: telemetry?.resolvedStrategy ?? 'single',
      runId: telemetry?.runId ?? null,
      studentId: telemetry?.studentId ?? assignmentDoc.student_id,
      attempt: telemetry?.attempt ?? null,
    },
  })

  // The grader scores presentation only; timeliness and authenticity are ours.
  const scoreWorkflowTotal = scoreWorkflow({
    presentation: result.score_workflow,
    process: workProcess,
  }).total
  const feedback = [result.feedback, ...buildProcessReminders(workProcess)].join('\n')

  const now = new Date().toISOString()
  if (runItem) {
    await finalizeAssignmentAiGradingItemAtomic({
      supabase,
      itemId: runItem.id,
      leaseToken: runItem.leaseToken,
      leaseFencingEnabled: runItem.leaseFencingEnabled,
      teacherId: gradedBy ?? assignment.created_by,
      grade: {
        scoreCompletion: result.score_completion,
        scoreThinking: result.score_thinking,
        scoreWorkflow: scoreWorkflowTotal,
        feedback,
        aiFeedbackSuggestion: feedback,
        aiFeedbackModel: result.model,
        aiGradingProvenance: result.provenance,
        gradedBy,
      },
      attemptCount: runItem.attemptCount,
      itemStatus: 'completed',
      now,
    })
  } else {
    await saveAssignmentAiGradeAtomic({
      supabase,
      assignmentId: assignment.id,
      studentId: assignmentDoc.student_id,
      teacherId: gradedBy ?? assignment.created_by,
      expectedDocUpdatedAt: expectedDocUpdatedAt ?? assignmentDoc.updated_at,
      scoreCompletion: result.score_completion,
      scoreThinking: result.score_thinking,
      scoreWorkflow: scoreWorkflowTotal,
      feedback,
      aiFeedbackSuggestion: feedback,
      aiFeedbackModel: result.model,
      aiGradingProvenance: result.provenance,
      gradedBy,
      now,
    })
  }

  if (assignmentDoc.authenticity_score == null) {
    try {
      await maybeScoreAuthenticity(supabase, assignmentDoc.id, historyMetrics)
    } catch {
      // Non-fatal: authenticity scoring failure should not block grade persistence.
    }
  }
}

async function refreshAssignmentAiGradingRun(
  supabase: ServiceRoleSupabase,
  runId: string,
  leaseToken: string,
  leaseFencingEnabled: boolean,
  options?: { clearLease?: boolean },
): Promise<AssignmentAiGradingRunSummary> {
  const run = await fetchAssignmentAiGradingRunRow(supabase, runId)
  if (!run) {
    throw new Error('Assignment AI grading run not found')
  }

  const items = await fetchAssignmentAiGradingRunItems(supabase, runId)
  let completedCount = 0
  let skippedMissingCount = 0
  let skippedEmptyCount = 0
  let failedCount = 0
  let hasPending = false

  for (const item of items) {
    if (item.status === 'completed') {
      completedCount += 1
      continue
    }
    if (item.status === 'skipped') {
      if (item.skip_reason === 'missing_doc') {
        skippedMissingCount += 1
      } else if (item.skip_reason === 'empty_doc') {
        skippedEmptyCount += 1
      }
      continue
    }
    if (item.status === 'failed') {
      failedCount += 1
      continue
    }
    hasPending = true
  }

  const processedCount = completedCount + skippedMissingCount + skippedEmptyCount + failedCount
  let nextStatus: AssignmentAiGradingRunStatus = run.status

  if (hasPending) {
    nextStatus = 'running'
  } else if (failedCount > 0) {
    nextStatus = 'completed_with_errors'
  } else {
    nextStatus = 'completed'
  }

  const errorSamples = items
    .filter((item) => item.status === 'failed' && item.last_error_message)
    .slice(0, 3)
    .map((item) => ({
      student_id: item.student_id,
      code: item.last_error_code,
      message: item.last_error_message || 'AI grading failed',
    }))

  const updates = {
    status: nextStatus,
    processed_count: processedCount,
    completed_count: completedCount,
    skipped_missing_count: skippedMissingCount,
    skipped_empty_count: skippedEmptyCount,
    failed_count: failedCount,
    error_samples_json: errorSamples,
    completed_at: hasPending ? null : run.completed_at ?? new Date().toISOString(),
    lease_token: options?.clearLease ? null : run.lease_token,
    lease_expires_at: options?.clearLease ? null : run.lease_expires_at,
  }

  const data = await patchAssignmentAiGradingRunWithLease({
    supabase,
    runId,
    leaseToken,
    leaseFencingEnabled,
    patch: updates,
  })

  return toAssignmentAiGradingRunSummary(data as AssignmentAiGradingRun, { items })
}

async function claimAssignmentAiGradingRun(
  supabase: ServiceRoleSupabase,
  runId: string,
): Promise<string | null> {
  const leaseToken = randomUUID()
  const { data, error } = await supabase.rpc('claim_assignment_ai_grading_run', {
    p_run_id: runId,
    p_lease_token: leaseToken,
    p_lease_seconds: ASSIGNMENT_AI_GRADING_LEASE_SECONDS,
  })

  if (error) {
    if (isAssignmentAiGradingSchemaError(error)) {
      throw new Error('Assignment AI grading run tables are unavailable. Apply migration 054.')
    }
    throw new Error('Failed to claim assignment AI grading run lease')
  }

  if (Array.isArray(data)) {
    return data.length > 0 ? leaseToken : null
  }

  return data ? leaseToken : null
}

async function loadAssignmentForRun(
  supabase: ServiceRoleSupabase,
  assignmentId: string,
): Promise<Assignment> {
  const { data, error } = await supabase
    .from('assignments')
    .select('*')
    .eq('id', assignmentId)
    .single()

  if (error || !data) {
    throw new Error('Assignment not found for AI grading run')
  }

  return data as Assignment
}

function getNextRetryAt(
  attemptCount: number,
  errorKind?: string | null,
): string {
  const backoffSchedule =
    errorKind === 'timeout' ? TIMEOUT_RETRY_BACKOFF_SECONDS : RETRY_BACKOFF_SECONDS
  const seconds = backoffSchedule[Math.min(attemptCount - 1, backoffSchedule.length - 1)]
  return new Date(Date.now() + seconds * 1000).toISOString()
}

async function updateRunItem(
  supabase: ServiceRoleSupabase,
  itemId: string,
  leaseToken: string,
  leaseFencingEnabled: boolean,
  payload: Record<string, unknown>,
  releaseReason: AssignmentAiUsageFailureReason = 'internal_failure',
): Promise<void> {
  if (leaseFencingEnabled && payload.status === 'failed') {
    await failAssignmentAiGradingItemUsage({ supabase, itemId, leaseToken,
      attemptCount: Number(payload.attempt_count), releaseReason })
    return
  }
  await patchAssignmentAiGradingItemWithLease({
    supabase,
    itemId,
    leaseToken,
    leaseFencingEnabled,
    patch: payload as Json,
  })
}

async function processAssignmentAiRunItem(opts: {
  supabase: ServiceRoleSupabase
  assignment: Assignment
  run: AssignmentAiGradingRun
  item: AssignmentAiGradingRunItem
  leaseToken: string
  leaseFencingEnabled: boolean
  providerDeadlineMs: number
  sanitizationContext?: AiSanitizationContext | null
}): Promise<void> {
  const { supabase, assignment, run, item, leaseToken, leaseFencingEnabled, sanitizationContext } = opts
  const attemptCount = item.attempt_count + 1
  const now = new Date().toISOString()

  async function markMissingGradeAndSkip(skipReason: 'missing_doc' | 'empty_doc'): Promise<void> {
    if (leaseFencingEnabled) {
      await skipAssignmentAiGradingItemUsage({ supabase, itemId: item.id, leaseToken,
        attemptCount, skipReason })
      return
    }
    try {
      await finalizeAssignmentAiGradingItemAtomic({
        supabase,
        itemId: item.id,
        leaseToken,
        leaseFencingEnabled,
        teacherId: run.triggered_by,
        grade: {
          scoreCompletion: 0,
          scoreThinking: 0,
          scoreWorkflow: 0,
          feedback: MISSING_ASSIGNMENT_GRADE_FEEDBACK,
          aiFeedbackSuggestion: null,
          aiFeedbackModel: null,
          gradedBy: run.triggered_by,
        },
        attemptCount,
        itemStatus: 'skipped',
        skipReason,
        now,
      })
    } catch (error) {
      await updateRunItem(supabase, item.id, leaseToken, leaseFencingEnabled, {
        status: 'failed',
        skip_reason: null,
        attempt_count: attemptCount,
        last_error_code: 'save_missing_grade_failed',
        last_error_message:
          error instanceof Error
            ? error.message
            : 'Failed to save missing grade for skipped submission',
        completed_at: now,
      })
      return
    }

  }

  if (!item.assignment_doc_id) {
    await markMissingGradeAndSkip('missing_doc')
    return
  }

  await updateRunItem(supabase, item.id, leaseToken, leaseFencingEnabled, {
    status: 'processing',
    started_at: item.started_at ?? now,
    next_retry_at: null,
  })

  const { data: assignmentDoc, error: assignmentDocError } = await supabase
    .from('assignment_docs')
    .select('id, student_id, content, feedback, authenticity_score, updated_at, is_submitted, submitted_at')
    .eq('id', item.assignment_doc_id)
    .maybeSingle()

  if (assignmentDocError) {
    await updateRunItem(supabase, item.id, leaseToken, leaseFencingEnabled, {
      status: 'failed',
      attempt_count: attemptCount,
      last_error_code: 'load_doc_failed',
      last_error_message: 'Failed to load assignment submission',
      completed_at: now,
    })
    return
  }

  if (!assignmentDoc) {
    await markMissingGradeAndSkip('missing_doc')
    return
  }

  const studentWork = parseContentField(assignmentDoc.content)
  const submissionArtifacts = submissionArtifactsToAssignmentArtifacts(
    await loadAssignmentSubmissionArtifactsForDoc(supabase, assignmentDoc.id)
  )
  if (
    !hasGradableAssignmentSubmission(studentWork, submissionArtifacts)
    || isBlankAssignmentSubmission(studentWork, submissionArtifacts)
  ) {
    await markMissingGradeAndSkip('empty_doc')
    return
  }

  try {
    await gradeAssignmentDocWithAi({
      supabase,
      assignment,
      assignmentDoc,
      expectedDocUpdatedAt: item.assignment_doc_updated_at ?? assignmentDoc.updated_at,
      gradedBy: run.triggered_by,
      requestTimeoutMs: ASSIGNMENT_AI_GRADING_REQUEST_TIMEOUT_MS,
      deadlineMs: opts.providerDeadlineMs,
      sanitizationContext,
      telemetry: {
        operation: 'background_batch_item',
        requestedStrategy: 'background_chunked',
        resolvedStrategy: 'background_chunked',
        runId: run.id,
        studentId: item.student_id,
        attempt: attemptCount,
      },
      runItem: {
        id: item.id,
        attemptCount,
        leaseToken,
        leaseFencingEnabled,
      },
    })
  } catch (error) {
    if (error instanceof AssignmentAiGradingLeaseLostError) throw error
    if (error instanceof AIOutboundDisabledError) {
      // Preserve the reservation and attempt count while the operator stop is active.
      await updateRunItem(supabase, item.id, leaseToken, leaseFencingEnabled, {
        status: 'queued',
        attempt_count: item.attempt_count,
        last_error_code: 'ai_outbound_disabled',
        last_error_message: 'Outbound AI requests are disabled',
        next_retry_at: new Date(Date.now() + 30_000).toISOString(),
      })
      return
    }
    const message = leaseFencingEnabled ? 'AI grading failed'
      : error instanceof Error ? error.message : 'AI grading failed'

    if (
      (isRetryableAssignmentAiGradingError(error) || error instanceof AssignmentGradingHistoryUnavailableError) &&
      attemptCount < ASSIGNMENT_AI_GRADING_MAX_ATTEMPTS
    ) {
      await updateRunItem(supabase, item.id, leaseToken, leaseFencingEnabled, {
        status: 'queued',
        attempt_count: attemptCount,
        last_error_code: error.kind,
        last_error_message: message,
        next_retry_at: getNextRetryAt(attemptCount, error.kind),
      })
      return
    }

    await updateRunItem(supabase, item.id, leaseToken, leaseFencingEnabled, {
      status: 'failed',
      attempt_count: attemptCount,
      last_error_code:
        error instanceof Error && 'kind' in error && typeof error.kind === 'string'
          ? error.kind
          : 'internal',
      last_error_message: message,
      completed_at: now,
    }, error instanceof AssignmentAiGradingError && error.kind !== 'config'
      ? 'provider_failed' : getAssignmentAiUsageFailureReason(error))
  }
}

async function mapWithConcurrency<T>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<void>,
  waitForWorkersOnFailure = false,
): Promise<void> {
  let index = 0

  async function processNext() {
    while (index < items.length) {
      const currentIndex = index
      index += 1
      await worker(items[currentIndex])
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => processNext())
  if (waitForWorkersOnFailure) {
    // Do not release another item's reservation while its provider call is in flight.
    const results = await Promise.allSettled(workers)
    const failure = results.find((result) => result.status === 'rejected')
    if (failure?.status === 'rejected') throw failure.reason
  } else {
    await Promise.all(workers)
  }
}

export async function createOrResumeAssignmentAiGradingRun(opts: {
  assignmentId: string
  teacherId: string
  studentIds: string[]
  reviewGroup?: 'review' | 'resubmitted' | 'return' | 'all'
  revisions?: Record<string, string>
}): Promise<CreateAssignmentAiGradingRunResult> {
  const supabase = getServiceRoleClient()
  const normalizedStudentIds = normalizeStudentIds(opts.studentIds)
  const selectionHash = buildSelectionHash(normalizedStudentIds)
  const metered = isAssignmentAiGradingUsageMeteringEnabledForTeacher(opts.teacherId)
  if (metered && !opts.reviewGroup) {
    await assertAssignmentAiGradingUsageContract(supabase)
  }
  let activeRun: AssignmentAiGradingRun | null
  try {
    activeRun = await fetchLatestActiveRun(supabase, opts.assignmentId, { requireEvidence: metered })
  } catch (error) {
    if (metered) throwAssignmentAiUsageError()
    throw error
  }

  if (activeRun && !opts.reviewGroup) {
    const items = await fetchAssignmentAiGradingRunItems(supabase, activeRun.id)
    const summary = toAssignmentAiGradingRunSummary(activeRun, { items })
    if (activeRun.selection_hash === selectionHash && (!metered || activeRun.worker_contract_version === 1)) {
      return { kind: 'resumed', run: summary }
    }
    return { kind: 'conflict', run: summary }
  }

  const { data: docs, error: docsError } = await supabase
    .from('assignment_docs')
    .select('id, student_id, content, updated_at, is_submitted, submitted_at, returned_at, teacher_cleared_at')
    .eq('assignment_id', opts.assignmentId)
    .in('student_id', normalizedStudentIds)

  if (docsError) {
    throw new Error('Failed to load assignment submissions for AI grading run')
  }

  const docByStudentId = new Map(
    ((docs as Array<{ id: string; student_id: string; content: unknown; updated_at: string; is_submitted?: boolean; submitted_at?: string | null; returned_at?: string | null; teacher_cleared_at?: string | null }> | null) ?? []).map((doc) => [doc.student_id, doc]),
  )
  const docIds = Array.from(docByStudentId.values()).map((doc) => doc.id)
  const rawSubmissionArtifacts = await loadAssignmentSubmissionArtifactsForDocs(supabase, docIds)
  const submissionArtifactsByDocId = new Map<string, AssignmentSubmissionArtifact[]>()
  for (const artifact of rawSubmissionArtifacts) {
    const current = submissionArtifactsByDocId.get(artifact.assignment_doc_id) || []
    current.push(artifact)
    submissionArtifactsByDocId.set(artifact.assignment_doc_id, current)
  }

  // Group actions are confirmed against a roster snapshot. Unlike manual
  // selections, they must never reach the legacy missing-grade RPC path.
  if (opts.reviewGroup) {
    for (const studentId of normalizedStudentIds) {
      const doc = docByStudentId.get(studentId)
      const revision = opts.revisions?.[studentId]
      if (!doc || !revision || revision !== doc.updated_at
        || !(doc.is_submitted || (doc.submitted_at && getAssignmentFullReturnAt(doc)))
        || !isAssignmentAiGradable(doc.content, submissionArtifactsToAssignmentArtifacts(
          submissionArtifactsByDocId.get(doc.id) || [],
        ))) {
        throw apiErrors.conflict('Assignment review group changed; refresh and try again')
      }
    }
    if (metered) await assertAssignmentAiGradingUsageContract(supabase)
    if (activeRun) {
      const items = await fetchAssignmentAiGradingRunItems(supabase, activeRun.id)
      const summary = toAssignmentAiGradingRunSummary(activeRun, { items })
      if (activeRun.selection_hash === selectionHash && (!metered || activeRun.worker_contract_version === 1)) {
        return { kind: 'resumed', run: summary }
      }
      return { kind: 'conflict', run: summary }
    }
  }

  let gradableCount = 0
  let skippedMissingCount = 0
  let skippedEmptyCount = 0

  const itemRows = normalizedStudentIds.map((studentId, index) => {
    const doc = docByStudentId.get(studentId)
    if (!doc) {
      skippedMissingCount += 1
      return {
        student_id: studentId,
        assignment_doc_id: null,
        assignment_doc_updated_at: null,
        assignment_doc_revision_provided: true,
        queue_position: index,
        status: 'skipped',
        skip_reason: 'missing_doc',
        attempt_count: 0,
        next_retry_at: null,
        last_error_code: null,
        last_error_message: null,
        started_at: null,
        completed_at: new Date().toISOString(),
      }
    }

    const parsed = parseContentField(doc.content)
    const submissionArtifacts = submissionArtifactsToAssignmentArtifacts(
      submissionArtifactsByDocId.get(doc.id) || [],
    )
    if (
      !hasGradableAssignmentSubmission(parsed, submissionArtifacts)
      || isBlankAssignmentSubmission(parsed, submissionArtifacts)
    ) {
      skippedEmptyCount += 1
      return {
        student_id: studentId,
        assignment_doc_id: doc.id,
        assignment_doc_updated_at: doc.updated_at,
        assignment_doc_revision_provided: true,
        queue_position: index,
        status: 'skipped',
        skip_reason: 'empty_doc',
        attempt_count: 0,
        next_retry_at: null,
        last_error_code: null,
        last_error_message: null,
        started_at: null,
        completed_at: new Date().toISOString(),
      }
    }

    gradableCount += 1
    return {
      student_id: studentId,
      assignment_doc_id: doc.id,
      assignment_doc_updated_at: doc.updated_at,
      assignment_doc_revision_provided: true,
      queue_position: index,
      status: 'queued',
      skip_reason: null,
      attempt_count: 0,
      next_retry_at: null,
      last_error_code: null,
      last_error_message: null,
      started_at: null,
      completed_at: null,
    }
  })

  const now = new Date().toISOString()
  const { data: run, error: runError } = await supabase.rpc(
    metered ? 'create_metered_assignment_ai_grading_run_v2' : 'create_assignment_ai_grading_run_atomic', {
    p_assignment_id: opts.assignmentId,
    p_teacher_id: opts.teacherId,
    p_model: getAssignmentRunModelAlias(),
    p_requested_student_ids: normalizedStudentIds,
    p_selection_hash: selectionHash,
    p_gradable_count: gradableCount,
    p_skipped_missing_count: skippedMissingCount,
    p_skipped_empty_count: skippedEmptyCount,
    p_item_rows: itemRows,
    p_now: now,
  })

  if (runError || !run) {
    if ((runError as SupabaseSchemaError | null | undefined)?.code === '23505') {
      const concurrentRun = await fetchLatestActiveRun(supabase, opts.assignmentId)
      if (concurrentRun) {
        const items = await fetchAssignmentAiGradingRunItems(supabase, concurrentRun.id)
        const summary = toAssignmentAiGradingRunSummary(concurrentRun, { items })
        if (concurrentRun.selection_hash === selectionHash && (!metered || concurrentRun.worker_contract_version === 1)) {
          return { kind: 'resumed', run: summary }
        }
        return { kind: 'conflict', run: summary }
      }
    }
    if (metered) throwAssignmentAiUsageError(runError)
    if ((runError as SupabaseSchemaError | null | undefined)?.code === '40001') {
      throw apiErrors.conflict('Assignment changed while AI grading started; reload and retry')
    }
    if (isAssignmentAiGradingCreateRpcError(runError)) {
      throw new Error('Assignment AI grading run transaction is unavailable. Apply migration 055.')
    }
    if (isAssignmentAiGradingSchemaError(runError)) {
      throw new Error('Assignment AI grading run tables are unavailable. Apply migration 054.')
    }
    throw new Error('Failed to create assignment AI grading run')
  }

  if (metered && (run.worker_contract_version !== 1 || run.assignment_id !== opts.assignmentId
    || run.triggered_by !== opts.teacherId || run.selection_hash !== selectionHash)) {
    throwAssignmentAiUsageError()
  }

  return {
    kind: 'created',
    run: toAssignmentAiGradingRunSummary(run as AssignmentAiGradingRun),
  }
}

export async function getAssignmentAiGradingRunSummary(opts: {
  assignmentId: string
  runId: string
}): Promise<AssignmentAiGradingRunSummary | null> {
  const supabase = getServiceRoleClient()
  const run = await fetchAssignmentAiGradingRunRow(supabase, opts.runId)
  if (!run || run.assignment_id !== opts.assignmentId) {
    return null
  }

  const items = await fetchAssignmentAiGradingRunItems(supabase, run.id)
  return toAssignmentAiGradingRunSummary(run, { items })
}

export async function getActiveAssignmentAiGradingRunSummary(
  assignmentId: string,
  options: { supabase?: ServiceRoleSupabase; requireEvidence?: boolean } = {},
): Promise<AssignmentAiGradingRunSummary | null> {
  const supabase = options.supabase ?? getServiceRoleClient()
  const run = await fetchLatestActiveRun(supabase, assignmentId, {
    requireEvidence: options.requireEvidence,
  })
  if (!run) return null

  const items = await fetchAssignmentAiGradingRunItems(supabase, run.id, {
    requireEvidence: options.requireEvidence,
    assignmentId,
  })
  return toAssignmentAiGradingRunSummary(run, { items })
}

export async function tickAssignmentAiGradingRun(opts: {
  assignmentId: string
  runId: string
}): Promise<TickAssignmentAiGradingRunResult> {
  const providerDeadlineMs = performance.now() + ASSIGNMENT_AI_GRADING_PROVIDER_BUDGET_MS
  const supabase = getServiceRoleClient()
  const run = await fetchAssignmentAiGradingRunRow(supabase, opts.runId)
  if (!run || run.assignment_id !== opts.assignmentId) {
    throw new Error('Assignment AI grading run not found')
  }

  if (!['queued', 'running'].includes(run.status)) {
    const items = await fetchAssignmentAiGradingRunItems(supabase, run.id)
    return { run: toAssignmentAiGradingRunSummary(run, { items }), claimed: false }
  }

  if (run.worker_contract_version === 1) {
    // A persisted metered run must never execute against the incomplete M203
    // contract during a rolling deploy.
    await assertAssignmentAiGradingUsageContract(supabase)
  }

  const leaseToken = await claimAssignmentAiGradingRun(supabase, run.id)
  if (!leaseToken) {
    const latest = await fetchAssignmentAiGradingRunRow(supabase, run.id)
    if (!latest) {
      throw new Error('Assignment AI grading run not found after lease claim')
    }
    const items = await fetchAssignmentAiGradingRunItems(supabase, latest.id)
    return { run: toAssignmentAiGradingRunSummary(latest, { items }), claimed: false }
  }

  try {
    const claimedRun = await fetchAssignmentAiGradingRunRow(supabase, run.id)
    if (!claimedRun) {
      throw new Error('Assignment AI grading run disappeared during processing')
    }
    const leaseFencingEnabled = claimedRun.worker_contract_version === 1

    const assignment = await loadAssignmentForRun(supabase, claimedRun.assignment_id)
    const allItems = await fetchAssignmentAiGradingRunItems(supabase, claimedRun.id)
    const sourceReadyItems: AssignmentAiGradingRunItem[] = []
    for (const item of allItems) {
      const isPending = item.status === 'queued' || item.status === 'processing'
      if (isPending && item.assignment_doc_id && !item.assignment_doc_updated_at) {
        await updateRunItem(supabase, item.id, leaseToken, leaseFencingEnabled, {
          status: 'failed',
          attempt_count: item.attempt_count + 1,
          last_error_code: 'source_revision_unavailable',
          last_error_message: 'AI grading source revision is unavailable; start a new grading run',
          completed_at: new Date().toISOString(),
        }, 'stale')
        continue
      }
      sourceReadyItems.push(item)
    }

    if (isGradexAssignmentRun(claimedRun)) {
      await submitOrPollGradexAssignmentRun({
        supabase,
        assignment,
        run: claimedRun,
        items: sourceReadyItems,
        leaseToken,
        leaseFencingEnabled,
      })

      return {
        run: await refreshAssignmentAiGradingRun(
          supabase,
          claimedRun.id,
          leaseToken,
          leaseFencingEnabled,
          { clearLease: true },
        ),
        claimed: true,
      }
    }

    const now = Date.now()
    const dueItems = sourceReadyItems
      .filter((item) => {
        if (item.status !== 'queued' && item.status !== 'processing') return false
        if (!item.next_retry_at) return true
        return new Date(item.next_retry_at).getTime() <= now
      })
      .slice(0, ASSIGNMENT_AI_GRADING_RUN_CHUNK_SIZE)

    if (dueItems.length > 0) {
      const sanitizationContext = await loadClassroomAiSanitizationContext(supabase, assignment.classroom_id)

      await mapWithConcurrency(
        dueItems,
        ASSIGNMENT_AI_GRADING_ITEM_CONCURRENCY,
        async (item) => {
          await processAssignmentAiRunItem({
            supabase,
            assignment,
            run: claimedRun,
            item,
            leaseToken,
            leaseFencingEnabled,
            providerDeadlineMs,
            sanitizationContext,
          })
        },
        leaseFencingEnabled,
      )
    }

    return {
      run: await refreshAssignmentAiGradingRun(
        supabase,
        claimedRun.id,
        leaseToken,
        leaseFencingEnabled,
        { clearLease: true },
      ),
      claimed: true,
    }
  } catch (error) {
    if (error instanceof AssignmentAiGradingLeaseLostError) {
      const latest = await fetchAssignmentAiGradingRunRow(supabase, run.id)
      if (!latest) throw error
      const items = await fetchAssignmentAiGradingRunItems(supabase, run.id)
      return {
        run: toAssignmentAiGradingRunSummary(latest, { items }),
        claimed: false,
      }
    }

    let failedRun: AssignmentAiGradingRun | null = null
    try {
      failedRun = run.worker_contract_version === 1
        ? await failAssignmentAiGradingRunUsage({ supabase, runId: run.id, leaseToken,
          releaseReason: getAssignmentAiUsageFailureReason(error) })
        : await patchAssignmentAiGradingRunWithLease({
        supabase,
        runId: run.id,
        leaseToken,
        leaseFencingEnabled: run.worker_contract_version === 1,
        patch: {
          status: 'failed',
          lease_token: null,
          lease_expires_at: null,
          completed_at: new Date().toISOString(),
          error_samples_json: [
            {
              student_id: null,
              code: 'run_failed',
              message: error instanceof Error ? error.message : 'Assignment AI grading run failed',
            },
          ],
        },
      })
    } catch (patchError) {
      if (patchError instanceof AssignmentAiGradingLeaseLostError) {
        const latest = await fetchAssignmentAiGradingRunRow(supabase, run.id)
        if (!latest) throw patchError
        const items = await fetchAssignmentAiGradingRunItems(supabase, run.id)
        return {
          run: toAssignmentAiGradingRunSummary(latest, { items }),
          claimed: false,
        }
      }
      throw patchError
    }

    if (failedRun) {
      const items = await fetchAssignmentAiGradingRunItems(supabase, run.id)
      return {
        run: toAssignmentAiGradingRunSummary(failedRun as AssignmentAiGradingRun, { items }),
        claimed: true,
      }
    }

    throw error
  }
}

export async function listRunnableAssignmentAiGradingRuns(
  limit: number,
): Promise<AssignmentAiGradingRunSummary[]> {
  const supabase = getServiceRoleClient()
  const { data, error } = await supabase
    .from('assignment_ai_grading_runs')
    .select('*')
    .in('status', ['queued', 'running'])
    .order('created_at', { ascending: true })
    .limit(limit)

  if (error) {
    if (isAssignmentAiGradingSchemaError(error)) {
      return []
    }
    throw new Error('Failed to list runnable assignment AI grading runs')
  }

  return ((data as AssignmentAiGradingRun[] | null) ?? []).map((run) => toAssignmentAiGradingRunSummary(run))
}
