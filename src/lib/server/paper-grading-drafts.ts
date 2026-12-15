import type { PaperGradingDraftIndex } from '@/lib/paper-grading-preview'
import { buildPaperScanReview } from '@/lib/paper-scan'
import { getPaperGradingIndex, type PaperScanAccess } from '@/lib/server/paper-scan-store'

/** Only the server resolves OCR names. The roster receives no names, scans or answers.
 * Never guess which copy to grade when a student or code spans batches. */
export async function listPaperGradingDrafts(access: PaperScanAccess): Promise<PaperGradingDraftIndex> {
  return projectPaperGradingDrafts(await getPaperGradingIndex(access))
}

export function projectPaperGradingDrafts(context: Awaited<ReturnType<typeof getPaperGradingIndex>>): PaperGradingDraftIndex {
  const groups = []
  let needsReview = false
  for (const batch of context.batches) {
    const review = buildPaperScanReview(batch, context)
    if (review.unassigned.length) needsReview = true
    for (const booklet of review.booklets) groups.push({ batchId: batch.id, version: batch.version, booklet })
  }
  const counts = new Map<string, number>()
  for (const { booklet } of groups) {
    for (const key of [booklet.form + '.' + booklet.booklet, booklet.studentId]) {
      if (key) counts.set(key, (counts.get(key) ?? 0) + 1)
    }
  }
  const overlaps: string[] = []
  const drafts = groups.flatMap(({ batchId, version, booklet }) => {
    if (booklet.imported) return []
    const { form, studentId, pages } = booklet
    if (!booklet.ready || !studentId || counts.get(studentId) !== 1 || counts.get(form + '.' + booklet.booklet) !== 1) {
      if (booklet.ready && studentId) overlaps.push([batchId, form, booklet.booklet].join(':'))
      needsReview = true
      return []
    }
    return [{ batchId, version, studentId, form, booklet: booklet.booklet,
      pages: pages.map(({ page, selected }) => ({ page, selected })) }]
  })
  return { drafts, needsReview, overlaps }
}
