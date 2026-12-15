import type { PaperGradingDraftIndex } from '@/lib/paper-grading-preview'
import { buildPaperScanReview } from '@/lib/paper-scan'
import { getPaperScanBatch, getPaperScanContext, type PaperScanAccess } from '@/lib/server/paper-scan-store'

/** Roster discovery needs no PDFs, writing, answer keys or extracted names.
 * Never guess which copy to grade when a student or code spans batches. */
export async function listPaperGradingDrafts(access: PaperScanAccess): Promise<PaperGradingDraftIndex> {
  const context = await getPaperScanContext(access)
  const { batches } = context
  const groups = []
  let needsReview = false
  for (let i = 0; i < batches.length; i += 3) {
    const chunk = await Promise.all(batches.slice(i, i + 3).map(({ id }) => getPaperScanBatch({ ...access, batchId: id })))
    for (const batch of chunk) {
      const review = buildPaperScanReview(batch, context)
      if (review.unassigned.length) needsReview = true
      for (const booklet of review.booklets) groups.push({ batchId: batch.id, version: batch.version, booklet })
    }
  }
  const counts = new Map<string, number>()
  for (const { booklet } of groups) {
    for (const key of [booklet.form + '.' + booklet.booklet, booklet.studentId]) {
      if (key) counts.set(key, (counts.get(key) ?? 0) + 1)
    }
  }
  const drafts = groups.flatMap(({ batchId, version, booklet }) => {
    if (booklet.imported) return []
    const { form, studentId, pages } = booklet
    if (!booklet.ready || !studentId || counts.get(studentId) !== 1 || counts.get(form + '.' + booklet.booklet) !== 1) {
      needsReview = true
      return []
    }
    return [{ batchId, version, studentId, form, booklet: booklet.booklet,
      pages: pages.map(({ page, selected }) => ({ page, selected })) }]
  })
  return { drafts, needsReview }
}
