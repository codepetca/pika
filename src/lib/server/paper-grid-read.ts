import { z } from 'zod'
import { ApiError } from '@/lib/api-error'
import type { PaperGrid } from '@/lib/paper-grid'
import { readPaperBubbles, type PaperBubbleRead } from '@/lib/paper-bubble-read'
import type { ScanBooklet } from '@/lib/paper-scan'
import type { PaperQrObservation } from '@/lib/paper-scan-read'
import type { PaperScanAccess, PaperScanBatch } from '@/lib/server/paper-scan-store'
import { loadPaperPageRanges } from '@/lib/server/paper-scan-page-ranges'
import { observeIndexedPaperPage } from '@/lib/server/paper-submission-pdf'

const issued = z.object({
  pageCount: z.number().int().min(1).max(600),
  pages: z.array(z.object({
    page: z.number().int().positive(),
    grid: z.object({
      version: z.literal(2),
      rows: z.array(z.object({
        questionId: z.string().uuid(), x: z.number().min(1).max(611), y: z.number().min(1).max(791),
        step: z.number().min(12).max(32), labels: z.string().regex(/^(?:TF|FT|AB|ABC|ABCD|ABCDE|ABCDEF)$/),
      }).strict()).min(1).max(100),
    }).strict(),
  }).strict()).min(1).max(4),
}).strict()

/** Call only after the teacher booklet or returned student binding has been authorized.
 * An unrecognized or legacy version means no overlay and manual teacher entry. */
export async function getPrintedGrids(
  db: PaperScanAccess['supabase'], testId: string, form: string, booklet: number, attemptId?: string,
): Promise<Map<string, PaperGrid> | null> {
  const { data, error } = await db.rpc('paper_test_grid_v1', {
    p_test_id: testId, p_form_code: form, p_booklet: booklet, ...(attemptId ? { p_attempt_id: attemptId } : {}),
  })
  const parsed = issued.safeParse(data)
  if (error || !parsed.success) return null
  const map = new Map<string, PaperGrid>()
  const seen = new Set<string>()
  for (const { page, grid } of parsed.data.pages) {
    const key = `P1|${form}|${String(booklet).padStart(3, '0')}|${page}|${parsed.data.pageCount}`
    if (page > parsed.data.pageCount || map.has(key)) return null
    for (const row of grid.rows) {
      if (seen.has(row.questionId) || row.x + row.step * (row.labels.length - 1) >= 612) return null
      seen.add(row.questionId)
    }
    map.set(key, grid)
  }
  return map
}

export function serializePaperGrid(rows: PaperBubbleRead[]) {
  // No selected answers, key or storage identifiers. Under 7 KiB at 100 rows.
  return JSON.stringify(rows.map(({ questionId, x, y, dx, dy, r }) =>
    [questionId, ...[x, y, dx, dy, r].map(number => Math.round(number * 10000))]))
}

export async function returnedGridHeader(
  db: PaperScanAccess['supabase'], testId: string, attemptId: string, observation: PaperQrObservation,
) {
  const { barcode, pixels, corners } = observation
  const [, form, booklet] = barcode.split('|')
  const grids = await getPrintedGrids(db, testId, form, Number(booklet), attemptId)
  const grid = grids?.get(barcode)
  if (!grid) return null
  const rows = readPaperBubbles(pixels, grid, corners)
  return rows ? serializePaperGrid(rows) : null
}

export function expectedPageCode(booklet: ScanBooklet, page: number) {
  return `P1|${booklet.form}|${String(booklet.booklet).padStart(3, '0')}|${page}|${booklet.pages.length}`
}

type PrintedQuestion = { id: string; question_type: string; options: string[]; pages: number[] }
type Suggestion = Pick<PaperBubbleRead, 'state' | 'selectedOption'>

/** Restrict optical work to selected MC pages of one resolved booklet.
 * Never let an uploaded OCR layer, a manual location decision or another
 * booklet substitute for a matching code in the visible page pixels. */
export async function readBookletSuggestions(
  access: PaperScanAccess, batch: PaperScanBatch, booklet: ScanBooklet, questions: PrintedQuestion[],
  options?: { indexedOnly: boolean },
) {
  const suggestions = new Map<string, Suggestion>()
  if (!booklet.ready || booklet.imported || !questions.some(q => q.question_type === 'multiple_choice')) return suggestions
  const grids = await getPrintedGrids(access.supabase, access.testId, booklet.form, booklet.booklet)
  if (!grids) return suggestions
  const selected = booklet.pages.flatMap(({ page, selected }) => {
    if (!selected) return []
    const barcode = expectedPageCode(booklet, page)
    const grid = grids.get(barcode)
    if (!grid || !grid.rows.every(row => questions.some(q => q.id === row.questionId &&
      q.question_type === 'multiple_choice' && q.pages.includes(page) && q.options.length === row.labels.length))) return []
    return [{ ordinal: selected, barcode, grid }]
  })
  if (!selected.length) return suggestions
  const { pages, readRange } = await loadPaperPageRanges({
    supabase: access.supabase, testId: access.testId, storagePath: batch.storagePath, sha256: batch.sha256,
  }, selected.map(s => s.ordinal), options)
  for (const [index, { barcode, grid }] of selected.entries()) {
    const observation = await observeIndexedPaperPage(pages[index], readRange, barcode)
    if (!observation) continue
    if (observation.barcode !== barcode) throw new ApiError(409, 'The printed code conflicts with the selected page. Check the booklet and page number before importing.')
    const readings = readPaperBubbles(observation.pixels, grid, observation.corners)
    for (const { questionId, state, selectedOption } of readings ?? []) {
      suggestions.set(questionId, { state, selectedOption })
    }
  }
  return suggestions
}
