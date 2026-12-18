import type { WritingReview } from '@/lib/paper-draft-session'
import type { PaperAnswerEdit, PaperReviewQuestion } from '@/lib/paper-grading-preview'
import { SAVED_WRITING_BATCH_LIMIT } from '@/lib/paper-scan'

export type Writing = WritingReview & { images: string[] }
type Result = { answer?: Partial<PaperAnswerEdit>; reading: Writing }
type ResponseBody = { error: string } | { uncached: true; images: string[] } | {
  responseText: string; score: number | null; feedback: string; reason: string | null; retryable?: boolean; images: string[]
}

// Never paint an earlier group if access was lost while opening the panel.
class SavedWritingUnavailable extends Error {}

function checkSavedAccess(response: Response) {
  if ([401, 403, 404].includes(response.status) ||
      (response.status === 409 && response.headers.get('X-Pika-Paper-Conflict') !== 'page-code')) {
    throw new SavedWritingUnavailable('Reload the grading roster to see this submission.')
  }
}

function failure(cause: unknown): Result {
  return { reading: { reason: cause instanceof Error ? cause.message : 'Could not read this answer.', images: [], resolved: false, failed: true } }
}

function decode(body: ResponseBody): Result {
  if ('error' in body) return failure(new Error(body.error))
  if ('uncached' in body) return { reading: { reason: 'No saved reading. Grade by hand or read the writing.', images: body.images, resolved: false, uncached: true } }
  return {
    answer: { responseText: body.responseText, score: body.score == null ? '' : String(body.score), feedback: body.feedback },
    reading: { reason: body.reason, images: body.images, resolved: !body.reason && body.score != null && !body.retryable, failed: Boolean(body.retryable) },
  }
}

function post(url: string, body: object, signal?: AbortSignal) {
  return fetch(url.replace(/\/import$/, '/writing'), {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, signal, body: JSON.stringify(body),
  })
}

export async function fetchWriting(url: string, version: number, studentId: string, questionId: string, mode: { cacheOnly: true; signal: AbortSignal } | { cacheOnly: false }): Promise<Result> {
  try {
    const response = await post(url, { version, studentId, questionId, ...(mode.cacheOnly && { cacheOnly: true }) }, mode.cacheOnly ? mode.signal : undefined)
    if (mode.cacheOnly) checkSavedAccess(response)
    const body = await response.json()
    if (!response.ok) throw new Error(body.error || 'Could not read this answer.')
    return decode(body)
  } catch (cause) {
    if (cause instanceof SavedWritingUnavailable) throw cause
    return failure(cause)
  }
}

// Only group neighbors that can share the last page of the previous answer.
// Page hints never leave the client. The server uses the issued print layout.
export function savedWritingGroups(questions: PaperReviewQuestion[]) {
  const groups: string[][] = []
  let lastPage: number | undefined
  for (const q of questions) {
    if (q.question_type !== 'open_response') continue
    const group = groups.at(-1)
    if (group && group.length < SAVED_WRITING_BATCH_LIMIT && lastPage && lastPage === q.pageOrdinals?.[0]) {
      group.push(q.id)
    } else {
      groups.push([q.id])
    }
    lastPage = q.pageOrdinals?.at(-1)
  }
  return groups
}

export async function loadSavedWriting(url: string, version: number, studentId: string, questions: PaperReviewQuestion[], signal: AbortSignal) {
  const saved = new Map<string, Result>()
  for (const questionIds of savedWritingGroups(questions)) {
    if (signal.aborted) break
    if (questionIds.length > 1) {
      try {
        const response = await post(url, { version, studentId, questionIds, cacheOnly: true }, signal)
        checkSavedAccess(response)
        // A large set of crops can exceed the combined response budget.
        if (response.status !== 413) {
          const body = await response.json()
          if (!response.ok) throw new Error(body.error || 'Could not read this answer.')
          const rows: { questionId: string; result: ResponseBody }[] = body.readings
          if (!Array.isArray(rows) || rows.length !== questionIds.length ||
              rows.some((row, i) => row.questionId !== questionIds[i])) throw new Error('Could not match saved readings.')
          for (const row of rows) saved.set(row.questionId, decode(row.result))
          continue
        }
      } catch (cause) {
        if (cause instanceof SavedWritingUnavailable) throw cause
        for (const id of questionIds) saved.set(id, failure(cause))
        continue
      }
    }
    for (const id of questionIds) {
      if (signal.aborted) break
      saved.set(id, await fetchWriting(url, version, studentId, id, { cacheOnly: true, signal }))
    }
  }
  return saved
}
