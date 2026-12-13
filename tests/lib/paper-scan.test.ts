import { describe, expect, it } from 'vitest'
import { buildPaperScanReview, canResolveScan, type PaperScanPageEvidence, type ScanDecision } from '@/lib/paper-scan'
import { paperScanPagesSchema } from '@/lib/validations/paper-scan'

const form = 'AaBb12CcDd34'
const forms = [{ code: form, copies: 10, pageCount: 3 }]
const roster = [{ id: 's1', name: 'Alex Ng' }, { id: 's2', name: 'Sam Rivera' }]
function sheet(copy: number, page: number, name: string | null) {
  return { barcode: 'P1|' + form + '|' + String(copy).padStart(3, '0') + '|' + page + '|3', name }
}
function makeReview(entries: Omit<PaperScanPageEvidence, 'ordinal'>[], resolutions: ScanDecision[] = [], currentRoster = roster) {
  return buildPaperScanReview({ id: 'batch', version: 1, pages: entries.map((entry, i) => ({ ...entry, ordinal: i + 1 })), resolutions }, { forms, roster: currentRoster })
}
describe('paper Test scan intake', () => {
  it('regroups two shuffled copies, ignores unreturned spares and matches unique complete names', () => {
    const review = makeReview([sheet(2, 3, 'Sam Rivera'), sheet(1, 2, null), sheet(2, 1, ' SAM  RIVERA '),
    sheet(1, 3, 'Alex Ng'), sheet(1, 1, 'Alex Ng'), sheet(2, 2, null)])
    expect(review.readyCount).toBe(2)
    expect(review.booklets.map(booklet => booklet.pages.map(p => p.selected))).toEqual([[5, 2, 4], [3, 6, 1]])
    expect(review.booklets.map(booklet => booklet.studentId)).toEqual(['s1', 's2'])
  })
  it('lets a teacher correct a ready auto-match even when no exception was flagged', () => {
    const pages = [sheet(1, 3, 'Alex Ng'), sheet(1, 2, 'Alex Ng'), sheet(1, 1, 'Alex Ng')]
    const automatic = makeReview(pages)
    expect(automatic.booklets[0]).toMatchObject({ studentId: 's1', ready: true, needsStudent: false })
    const correction: ScanDecision = { kind: 'student', form, booklet: 1, studentId: 's2' }
    expect(canResolveScan(automatic, { forms, roster }, correction)).toBe(true)
    expect(canResolveScan(automatic, { forms, roster }, { ...correction, studentId: 's1' })).toBe(false)
    expect(makeReview(pages, [correction]).booklets[0]).toMatchObject({ studentId: 's2', ready: true, names: ['Alex Ng'] })
  })
  it('keeps duplicate candidates and missing pages separate until each exception is resolved', () => {
    const pages = [sheet(1, 3, 'Alex Ng'), sheet(1, 1, 'Alex Ng'), sheet(1, 1, 'Sam Rivera')]
    const review = makeReview(pages)
    expect(review.booklets[0]).toMatchObject({ needsStudent: true, ready: false })
    const keep: ScanDecision = { kind: 'duplicate', form, booklet: 1, page: 1, ordinal: 2 }
    const missing: ScanDecision = { kind: 'missing', form, booklet: 1, page: 2 }
    expect(canResolveScan(review, { forms, roster }, keep)).toBe(true)
    expect(canResolveScan(review, { forms, roster }, { ...keep, ordinal: 1 })).toBe(false)
    const resolved = makeReview(pages, [keep, missing])
    expect(resolved.booklets[0]).toMatchObject({ needsStudent: false, studentId: 's1', ready: true })
    expect(resolved.booklets[0].pages[1]).toMatchObject({ selected: null, missingAccepted: true })
    expect(canResolveScan(resolved, { forms, roster }, missing)).toBe(false)
  })
  it('requires review for same-name students, conflicts across pages, initials and double claims', () => {
    expect(makeReview([sheet(1, 1, 'Alex Ng')], [], [...roster, { id: 's3', name: 'Alex Ng' }]).booklets[0].needsStudent).toBe(true)
    expect(makeReview([sheet(1, 1, 'Alex Ng'), sheet(1, 2, 'Sam Rivera')]).booklets[0].needsStudent).toBe(true)
    expect(makeReview([sheet(1, 1, 'Alex')]).booklets[0].needsStudent).toBe(true)
    const review = makeReview([sheet(1, 1, 'Alex Ng'), sheet(2, 1, 'Alex Ng')])
    expect(review.booklets.map(group => group.needsStudent)).toEqual([true, true])
    const assign: ScanDecision = { kind: 'student', form, booklet: 2, studentId: 's2' }
    expect(canResolveScan(review, { forms, roster }, assign)).toBe(true)
    expect(canResolveScan(review, { forms, roster }, { ...assign, studentId: 'foreign' })).toBe(false)
    expect(makeReview([sheet(1, 1, 'Alex Ng'), sheet(2, 1, 'Alex Ng')], [assign]).booklets.map(g => g.needsStudent)).toEqual([false, false])
  })
  it('links a blank spare and flags a surviving original until the teacher chooses which to keep', () => {
    const evidence = [sheet(1, 1, 'Alex Ng'), sheet(3, 1, null)]
    const link: ScanDecision = { kind: 'student', form, booklet: 3, studentId: 's1' }
    const discard: ScanDecision = { kind: 'discardBooklet', form, booklet: 1 }
    expect(canResolveScan(makeReview(evidence), { forms, roster }, link)).toBe(true)
    expect(canResolveScan(makeReview(evidence), { forms, roster }, discard)).toBe(false)
    const conflict = makeReview(evidence, [link])
    expect(conflict.booklets.map(b => b.studentConflict)).toEqual([true, true])
    expect(canResolveScan(conflict, { forms, roster }, discard)).toBe(true)
    const kept = makeReview(evidence, [link, discard])
    expect(kept.booklets).toHaveLength(1)
    expect(kept.booklets[0]).toMatchObject({ booklet: 3, studentId: 's1', studentConflict: false })
    expect(kept.pageCount).toBe(2)
  })
  it('requires current roster membership even for a saved teacher resolution', () => {
    const review = makeReview([sheet(1, 1, null)], [{ kind: 'student', form, booklet: 1, studentId: 'removed' }])
    expect(review.booklets[0]).toMatchObject({ studentId: null, needsStudent: true })
  })
  it('can locate unreadable pages but never silently relabels a readable foreign form', () => {
    const pages = [{ barcode: null, name: null }, { barcode: 'P1|Foreign00000|001|1|3', name: 'Alex Ng' }, sheet(11, 1, null)]
    const review = makeReview(pages)
    expect(review.unassigned.map(p => p.ordinal)).toEqual([1, 2, 3])
    const locate: ScanDecision = { kind: 'locate', ordinal: 1, form, booklet: 2, page: 3 }
    expect(canResolveScan(review, { forms, roster }, locate)).toBe(true)
    expect(canResolveScan(review, { forms, roster }, { ...locate, ordinal: 2 })).toBe(false)
    expect(canResolveScan(review, { forms, roster }, { ...locate, booklet: 11 })).toBe(false)
    expect(makeReview(pages, [locate, { kind: 'exclude', ordinal: 2 }]).unassigned).toEqual([{ ordinal: 3, barcode: pages[2].barcode }])
  })
  it('accepts each physical page exactly once and preserves its original ordinal', () => {
    const first = { ...sheet(1, 1, null), ordinal: 1 }
    expect(paperScanPagesSchema.safeParse([first, { ...first, ordinal: 2 }]).success).toBe(true)
    expect(paperScanPagesSchema.safeParse([first, first]).success).toBe(false)
    expect(paperScanPagesSchema.safeParse([{ ...first, ordinal: 2 }]).success).toBe(false)
  })
})
