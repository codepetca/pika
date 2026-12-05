import { z } from 'zod'
import { getAssignmentFeedbackDraft } from '@/lib/assignment-feedback-draft'
import { normalizeGitHubLogin } from '@/lib/contracts/repolight/engine/repo'
import { normalizeGitHubLogin as normalizeStudentGitHubLogin } from '@/lib/github-repos'
import { hasRepoLightCommentBlock, repoLightCommentFormat, repoLightCommentSummary } from '@/lib/repolight-comment-summary'
import { fetchJSON, fetchJSONWithCache } from '@/lib/request-cache'
import { repoLightContextReplySchema, repoLightImportResultSchema, repoLightReportReplySchema, repoLightRunReplySchema } from '@/lib/validations/repolight'
import { contextualAssignmentStudentDetailDocSchema } from '@/lib/validations/contextual-assignment-student-detail-read'

const draftReplySchema = z.object({doc: contextualAssignmentStudentDetailDocSchema.pick({
  assignment_id:true, student_id:true, updated_at:true, teacher_feedback_draft:true,
  teacher_feedback_draft_updated_at:true, feedback:true, feedback_returned_at:true,
  returned_at:true, ai_feedback_suggestion:true, ai_feedback_suggested_at:true,
}).strip().nullable()})

export type RepoLightBatchStudent = { studentId: string; expectedDocUpdatedAt: string | null }
export type RepoLightBatchResult = {
  studentId: string
  status: 'imported' | 'skipped' | 'failed' | 'cancelled' | 'deferred'
  reason: string
  quotaResetsAt?: string
  stoppedBeforeWrite?: true
}
export type RepoLightBatchProgress = { studentId: string; index: number; total: number; phase: 'checking' | 'analyzing' | 'importing' | 'finished'; result?: RepoLightBatchResult }

type Request = (url: string, init: RequestInit) => Promise<unknown>
type Options = {
  assignmentId: string
  assignmentTitle?: string
  students: RepoLightBatchStudent[]
  signal: AbortSignal
  resume?: { beforeWrite: (studentId: string) => boolean }
  onProgress?: (progress: RepoLightBatchProgress) => void
  request?: Request
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>
  newId?: () => string
  now?: () => number
}

const defaultRequest: Request = (url, init) => init.method === 'POST'
  ? fetchJSON(url, { init, errorMessage: 'Repository operation failed.' })
  : fetchJSONWithCache(`repolight-batch:${url}`, () => fetchJSON(url, { init, errorMessage: 'Repository operation failed.' }), 0)

const activeRunStatuses = ['queued', 'submitting', 'running']
const quotaDeferredReason = 'Deferred by the daily analysis limit.'

function sameRevision(latest: string, expected: string) {
  // Postgres can return sub-millisecond revisions. Preserve that precision as
  // well as allowing equivalent timezone and trailing-zero representations.
  const fraction = (value: string) => value.match(/\.(\d+)(?:Z|[+-]\d{2}:\d{2})$/)?.[1].replace(/0+$/, '') ?? ''
  return Date.parse(latest) === Date.parse(expected) && fraction(latest) === fraction(expected)
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new DOMException('Cancelled', 'AbortError'))
    const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve() }, ms)
    const abort = () => { clearTimeout(timer); reject(new DOMException('Cancelled', 'AbortError')) }
    signal.addEventListener('abort', abort, { once: true })
  })
}

/** Advances and imports one report at a time while the owning page remains open.
 * The server validates access, freshness and the captured document revision on every write.
 * An interrupted or failed POST is not retried: the teacher must reconcile it individually.
 */
export async function executeRepoLightBatch(options: Options): Promise<RepoLightBatchResult[]> {
  const { assignmentId, assignmentTitle, students, signal, onProgress, resume } = options
  const request = options.request ?? defaultRequest
  const wait = options.sleep ?? sleep
  const newId = options.newId ?? (() => crypto.randomUUID())
  const now = options.now ?? Date.now
  const results: RepoLightBatchResult[] = []
  if (students.length > 100) throw new Error('Select at most 100 students at a time.')
  const seen = new Set<string>()
  let quotaPause: { quotaResetsAt?: string } | null = null

  for (let index = 0; index < students.length; index++) {
    const { studentId, expectedDocUpdatedAt } = students[index]
    const progress = (phase: RepoLightBatchProgress['phase'], result?: RepoLightBatchResult) => onProgress?.({ studentId, index, total: students.length, phase, result })
    const finish = (status: RepoLightBatchResult['status'], reason: string, details?: Pick<RepoLightBatchResult, 'quotaResetsAt' | 'stoppedBeforeWrite'>) => {
      const result = { studentId, status, reason, ...details }
      results.push(result)
      progress('finished', result)
    }
    if (signal.aborted) { finish('cancelled', 'Stopped before this student was processed.', { stoppedBeforeWrite: true }); continue }
    if (seen.has(studentId)) { finish('skipped', 'Duplicate student selection.'); continue }
    seen.add(studentId)
    if (!expectedDocUpdatedAt || !Number.isFinite(Date.parse(expectedDocUpdatedAt))) { finish('skipped', 'The student work revision is unavailable.'); continue }
    if (quotaPause) { finish('deferred', quotaDeferredReason, quotaPause); continue }
    const studentSignal = AbortSignal.any([signal, AbortSignal.timeout(180_000)])
    const studentWorkUrl = `/api/teacher/assignments/${encodeURIComponent(assignmentId)}/students/${encodeURIComponent(studentId)}`
    const base = `${studentWorkUrl}/repolight/runs`
    const get = (url: string, headers?: HeadersInit) => request(url, { method: 'GET', cache: 'no-store', signal: studentSignal, headers })
    const post = (url: string, body: unknown) => {
      studentSignal.throwIfAborted()
      return request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: studentSignal })
    }
    const readCurrentDraft = async () => {
      const { doc } = draftReplySchema.parse(await get(studentWorkUrl))
      if (!doc || doc.assignment_id !== assignmentId || doc.student_id !== studentId ||
          !sameRevision(doc.updated_at, expectedDocUpdatedAt) || doc.returned_at || doc.feedback_returned_at) {
        finish('skipped', 'Student work changed. Open Comments to review the draft.')
        return null
      }
      const storedDraft = doc.teacher_feedback_draft ?? ''
      if (getAssignmentFeedbackDraft(doc).value !== storedDraft) {
        finish('skipped', 'Save the current comment text before adding the repository summary.')
        return null
      }
      return storedDraft
    }
    let writeStarted = false
    let rowClaimed = false
    const claimRow = () => {
      if (rowClaimed || !resume) return true
      studentSignal.throwIfAborted()
      rowClaimed = resume.beforeWrite(studentId)
      if (!rowClaimed) finish('failed', 'Resume could not be saved in this tab. No request was sent for this student.')
      return rowClaimed
    }
    try {
      progress('checking')
      const context = repoLightContextReplySchema.parse(await get(`${base}?batch=1`))
      const login = normalizeGitHubLogin(context.source.githubUsername)
      if (context.state !== 'ready') { finish('skipped', 'RepoLight is unavailable for this teacher.'); continue }
      if (!context.source.available || !context.source.repositoryUrl) { finish('skipped', 'A single eligible repository is required.'); continue }
      if (!login || !normalizeStudentGitHubLogin(context.source.githubUsername)) { finish('skipped', 'A valid GitHub username is required.'); continue }
      if (context.run && activeRunStatuses.includes(context.run.status)) { finish('skipped', 'An analysis is already in progress. Open Repository in the student’s work to continue it.'); continue }
      const savedRun = context.canReuseSavedReport === true && context.run?.status === 'completed' &&
        context.run.sourceCurrent && context.run.reportAvailable && context.run.canImport ? context.run : null
      let run = savedRun
      if (!run) {
        if (resume && await readCurrentDraft() === null) continue
        if (!claimRow()) continue
        progress('analyzing')
        writeStarted = true
        run = repoLightRunReplySchema.parse(await post(base, { requestId: newId(), ...(context.source.requirementId ? { requirementId: context.source.requirementId } : {}) })).run
        writeStarted = false
      }
      const runId = run.id
      const deadline = now() + 180_000
      let polls = 0
      let pollDelay = 2000
      while (activeRunStatuses.includes(run.status)) {
        if (studentSignal.aborted) throw new DOMException('Cancelled', 'AbortError')
        if (++polls > 90 || now() >= deadline) { finish('failed', 'Analysis is still running. Open Repository in the student’s work to continue it.'); break }
        await wait(pollDelay, studentSignal)
        pollDelay = Math.min(15_000, Math.round(pollDelay * 1.5))
        run = repoLightRunReplySchema.parse(await get(`${base}/${runId}`)).run
        if (run.id !== runId) throw new Error('Run changed')
        if (run.canAdvance && activeRunStatuses.includes(run.status)) {
          writeStarted = true
          run = repoLightRunReplySchema.parse(await post(`${base}/${runId}/advance?batch=1`, {})).run
          writeStarted = false
          if (run.id !== runId) throw new Error('Run changed')
        }
      }
      if (results.length > index) continue
      if (run.status === 'failed' && run.errorCode === 'repolight_daily_limit') {
        quotaPause = run.quotaResetsAt ? { quotaResetsAt: run.quotaResetsAt } : {}
        finish('deferred', quotaDeferredReason, quotaPause)
        continue
      }
      if (run.status !== 'completed' || !run.sourceCurrent || !run.reportAvailable || !run.canImport) { finish('failed', 'Analysis failed or the submission changed. Check Repository in the student’s work.'); continue }
      const reply = repoLightReportReplySchema.parse(await get(`${base}/${runId}/report${savedRun ? '?batch=1' : ''}`, {
        [repoLightCommentFormat.header]:repoLightCommentFormat.inline,
      }))
      const { summary, reason } = repoLightCommentSummary(reply.report, assignmentTitle)
      if (reply.run.id !== runId || !reply.run.sourceCurrent || !reply.run.canImport || reply.report.bundle.selection.requestedGithubLogin !== login) {
        finish('skipped', 'A current matching student summary is unavailable.'); continue
      }
      if (savedRun && reply.report.alreadyImported) {
        finish('skipped', 'This report was already added to the private comments.'); continue
      }
      if (!summary) { finish('skipped', reason); continue }
      const storedDraft = await readCurrentDraft()
      if (storedDraft === null) continue
      if (hasRepoLightCommentBlock(storedDraft, summary)) {
        finish('skipped', 'Summary already in the private comment draft.'); continue
      }
      if (!claimRow()) continue
      progress('importing')
      writeStarted = true
      const imported = repoLightImportResultSchema.parse(await post(`${base}/${runId}/import`, { requestId: newId(), scopeKey: summary.scopeKey, expectedDocUpdatedAt, expectedReportDigest: reply.report.reportDigest, feedbackText: summary.text }))
      writeStarted = false
      if (imported.doc.assignment_id !== assignmentId || imported.doc.student_id !== studentId) throw new Error('Wrong import target')
      finish('imported', 'Added to the private comment draft.')
    } catch {
      if (signal.aborted) {
        if (resume && !rowClaimed) finish('cancelled', 'Stopped before this student was processed.', { stoppedBeforeWrite: true })
        else finish('cancelled', writeStarted ? 'Stopped during a request. Check this student before retrying.' : 'Stopped. Check this student before retrying.')
      } else finish('failed', writeStarted ? 'Request outcome is uncertain. Check this student before retrying.' : 'Could not complete this student. Check Repository in their work.')
    }
  }
  return results
}
