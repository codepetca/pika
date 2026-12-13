import { describe, expect, it } from 'vitest'
import { measurePilot, type PilotLabels, type PilotRead } from '../../scripts/paper-scan-sim/copier/measure'

function labels(): { bubbles: PilotLabels['bubbles'][number][]; writing: PilotLabels['writing'][number][] } {
  return {
    bubbles: Array.from({ length: 45 }, (_, index) => ({ booklet: 1, question: index + 1, mark: 'A' })),
    writing: [
      { booklet: 1, question: 46, language: 'java', text: 'if (score <= 3) count++;', note: 'Original answer' },
      { booklet: 1, question: 47, language: 'java', text: 'if (score == 3) print("a b");', note: 'Original answer' },
      { booklet: 1, question: 48, language: 'python', text: 'if ready:\n    send()', note: 'Indentation matters' },
    ],
  }
}

function page(ordinal: number, printedPage: number, booklet = 1): PilotRead['pages'][number] {
  return { ordinal, barcode: `P1|xz7FOxz6SjzU|00${booklet}|${printedPage}|3`, name: null }
}

describe('paper copier pilot measures', () => {
  it('counts shadow choices before comparing labels and keeps unsafe erasures visible', () => {
    const truth = labels()
    truth.bubbles[2].mark = 'erasure'
    truth.bubbles[3].mark = 'blank'
    truth.bubbles[4].mark = 'double'
    const read: PilotRead = {
      pages: [page(1, 3), page(2, 1), page(3, 2)],
      bubbles: [
        { booklet: 1, question: 1, state: 'single', selection: 'A' },
        { booklet: 1, question: 2, state: 'single', selection: 'B' },
        { booklet: 1, question: 3, state: 'single', selection: 'A' },
        { booklet: 1, question: 4, state: 'blank', selection: null },
        { booklet: 1, question: 5, state: 'multiple', selection: null },
        { booklet: 1, question: 6, state: 'uncertain', selection: null },
        { booklet: 1, question: 7, state: 'single', selection: 'X' },
      ],
      writing: [],
    }
    const report = measurePilot(truth, read, [1], false)
    const book = report.booklets[0]
    expect(report.intake).toMatchObject({ missingPages: 0, unknownPages: 0, rosterReviewBooklets: 1 })
    expect(book.workload).toMatchObject({
      mcShadowSingles: 3, mcReview: 42, mcBlankReview: 1, mcMultipleReview: 1,
      mcUncertainReview: 1, mcUnavailable: 39, writingReview: 3, wrongShadowSingles: 2,
      wrongLetterShadowSingles: 1, unsafeErasureShadowSingles: 1,
    })
    expect(book.bubbles[2]).toMatchObject({
      question: 3, page: 1, ordinals: [2], selection: 'A', expectedMark: 'erasure',
      disposition: 'shadow-single', shadowEvaluation: 'unsafe-erasure',
    })
    expect(book.bubbles[4]).toMatchObject({ disposition: 'review', reviewReason: 'multiple' })
    expect(book.writing[0]).toMatchObject({ disposition: 'review', readingStatus: 'not-run', rawExact: null })

    truth.bubbles[2].mark = 'A'
    const repeated = measurePilot(truth, read, [1], false).booklets[0]
    expect(repeated.bubbles.map(row => row.disposition)).toEqual(book.bubbles.map(row => row.disposition))
    expect(repeated.workload.mcShadowSingles).toBe(book.workload.mcShadowSingles)
    expect(repeated.workload.wrongShadowSingles).toBe(1)
  })

  it('withholds ambiguous page evidence and counts missing slots, extras and roster work separately', () => {
    const truth = labels()
    truth.bubbles.push(...truth.bubbles.map(label => ({ ...label, booklet: 2 as const })))
    truth.writing.push(...truth.writing.map(label => ({ ...label, booklet: 2 as const })))
    const read: PilotRead = {
      pages: [page(1, 1), page(2, 2), page(3, 1), { ordinal: 4, barcode: null, name: null }],
      bubbles: [{ booklet: 1, question: 1, state: 'single', selection: 'A' }],
      writing: [{ booklet: 1, question: 48, raw: 'if ready:\n    send()', contrast: null }],
    }
    const report = measurePilot(truth, read, [1, 2], true)
    expect(report.intake).toMatchObject({
      scannedPages: 4, missingPages: 4, duplicatePages: 1, duplicatePageSlots: 1,
      unknownPages: 1, incompleteBooklets: 2, unseenBooklets: 1, rosterReviewBooklets: 1,
    })
    expect(report.intake.unknownPageOrdinals).toEqual([4])
    expect(report.booklets[0].bubbles[0]).toMatchObject({
      ordinals: [1, 3], disposition: 'review', reviewReason: 'duplicate-page', shadowEvaluation: null,
    })
    expect(report.booklets[0].writing[2]).toMatchObject({ readingStatus: 'missing-page', raw: null, rawExact: null })
    expect(report.booklets[1]).toMatchObject({ rosterStatus: 'unseen', workload: { mcShadowSingles: 0, mcUnavailable: 45 } })
    expect(measurePilot(truth, { ...read, pages: [...read.pages, page(5, 1, 2)] }, [1], true).intake)
      .toMatchObject({ unselectedPages: 1, unknownPages: 1 })
  })

  it('keeps the exact OCR, protects Java operators, identifiers and strings, and checks Python indentation', () => {
    const truth = labels()
    const read: PilotRead = {
      pages: [page(1, 1), page(2, 2), page(3, 3)],
      bubbles: [],
      writing: [
        { booklet: 1, question: 46, raw: 'if (score < 3) count++;', contrast: 'if(score<=3) count ++;' },
        { booklet: 1, question: 47, raw: 'if (score = 3) print("a b");', contrast: 'if (sc0re == 3) print("ab");' },
        { booklet: 1, question: 48, raw: 'if ready:\nsend()', contrast: 'if ready:\n    send()' },
      ],
    }
    const report = measurePilot(truth, read, [1], true).booklets[0]
    expect(report.writing).toMatchObject([
      { page: 2, ordinals: [2], rawExact: false, rawJavaTokensMatch: false, contrastExact: false, contrastJavaTokensMatch: true },
      { rawExact: false, rawJavaTokensMatch: false, contrastJavaTokensMatch: false },
      { page: 3, ordinals: [3], rawExact: false, contrastExact: true, rawJavaTokensMatch: null },
    ])
    expect(report.workload).toMatchObject({ writingReview: 3, rawExactWriting: 0, contrastExactWriting: 1 })

    read.writing[0].contrast = 'if(score<=3) count + +;'
    read.writing[1].contrast = 'if (score == 3) print("ab");'
    expect(measurePilot(truth, read, [1], true).booklets[0].writing.slice(0, 2)
      .map(answer => answer.contrastJavaTokensMatch)).toEqual([false, false])
    read.writing[1].contrast = 'if (sc0re == 3) print("a b");'
    expect(measurePilot(truth, read, [1], true).booklets[0].writing[1].contrastJavaTokensMatch).toBe(false)
    const nbsp = measurePilot(truth, { ...read, writing: [
      { booklet: 1, question: 46, raw: 'if\u00a0(score <= 3) count++;', contrast: null },
    ] }, [1], true)
    expect(nbsp.booklets[0].writing[0]).toMatchObject({ rawExact: false, rawJavaTokensMatch: null })
  })

  it('rejects missing and duplicate adjudication labels before reporting accuracy', () => {
    const truth = labels()
    const read = { pages: [], bubbles: [], writing: [] }
    const removed = truth.bubbles.pop()!
    expect(() => measurePilot(truth, read, [1], false)).toThrow('Missing bubble label: booklet 1 question 45')
    truth.bubbles.push(removed, removed)
    expect(() => measurePilot(truth, read, [1], false)).toThrow('Duplicate bubble label: booklet 1 question 45')
    expect(() => measurePilot(labels(), read, [1, 1], false)).toThrow('unique selection')
  })

  it('records falsely accepted blank and double marks, and preserves a completed blank OCR pass', () => {
    const truth = labels()
    truth.bubbles[0].mark = 'blank'
    truth.bubbles[1].mark = 'double'
    truth.writing[0].text = ''
    const report = measurePilot(truth, {
      pages: [page(1, 1), page(2, 2), page(3, 3)],
      bubbles: [
        { booklet: 1, question: 1, state: 'single', selection: 'A' },
        { booklet: 1, question: 2, state: 'single', selection: 'B' },
      ],
      writing: [
        { booklet: 1, question: 46, raw: '', contrast: null },
        { booklet: 1, question: 47, raw: 'first candidate', contrast: null },
        { booklet: 1, question: 47, raw: 'second candidate', contrast: null },
      ],
    }, [1], true).booklets[0]

    expect(report.workload).toMatchObject({
      mcShadowSingles: 2, wrongShadowSingles: 2, unsafeBlankShadowSingles: 1, unsafeDoubleShadowSingles: 1,
      rawObservedWriting: 1, rawExactWriting: 1, contrastObservedWriting: 0, writingReview: 3,
    })
    expect(report.writing[0]).toMatchObject({ raw: '', rawExact: true, contrastExact: null, disposition: 'review' })
    expect(report.writing[1]).toMatchObject({
      readingStatus: 'duplicate-reading', raw: null, rawExact: null,
      withheldReadings: [{ raw: 'first candidate' }, { raw: 'second candidate' }],
    })
  })
})
