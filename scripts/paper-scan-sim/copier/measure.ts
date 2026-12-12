import { buildPaperScanReview, type PaperScanPageEvidence } from '../../../src/lib/paper-scan'

export const PILOT_FORM = 'xz7FOxz6SjzU'
export type PilotBooklet = 1 | 2
type BubbleMark = 'A' | 'B' | 'C' | 'D' | 'blank' | 'double' | 'erasure'
type BubbleState = 'single' | 'multiple' | 'blank' | 'uncertain'
type RowIdentity = { booklet: number; question: number }
type BubbleLabel = RowIdentity & { mark: BubbleMark }
type WritingLabel = RowIdentity & { language: 'java' | 'python'; text: string; note?: string }
type BubbleRead = RowIdentity & { state: BubbleState; selection: string | null }
type WritingRead = RowIdentity & { raw: string | null; contrast: string | null }

export type PilotLabels = { bubbles: readonly BubbleLabel[]; writing: readonly WritingLabel[] }
export type PilotRead = { pages: PaperScanPageEvidence[]; bubbles: readonly BubbleRead[]; writing: readonly WritingRead[] }

const BOOKLETS = [1, 2] as const
const PAGES = [1, 2, 3] as const
const BUBBLE_QUESTIONS = Array.from({ length: 45 }, (_, index) => index + 1)
const WRITING_QUESTIONS = [46, 47, 48] as const
const LETTERS = ['A', 'B', 'C', 'D'] as const

const rowKey = ({ booklet, question }: RowIdentity) => `${booklet}/${question}`

function indexLabels<T extends RowIdentity>(kind: string, labels: readonly T[], booklets: readonly PilotBooklet[], questions: readonly number[]) {
  const rows = new Map<string, T>()
  for (const label of labels) {
    const { booklet, question } = label
    if ((booklet !== 1 && booklet !== 2) || !questions.includes(question)) {
      throw new Error(`Unexpected ${kind} label: booklet ${booklet} question ${question}`)
    }
    const key = rowKey(label)
    if (rows.has(key)) throw new Error(`Duplicate ${kind} label: booklet ${booklet} question ${question}`)
    rows.set(key, label)
  }
  for (const booklet of booklets) {
    for (const question of questions) {
      if (!rows.has(rowKey({ booklet, question }))) throw new Error(`Missing ${kind} label: booklet ${booklet} question ${question}`)
    }
  }
  return rows
}

function indexReadings<T extends RowIdentity>(readings: readonly T[]) {
  const rows = new Map<string, T[]>()
  for (const reading of readings) {
    const key = rowKey(reading)
    const candidates = rows.get(key) ?? []
    candidates.push(reading)
    rows.set(key, candidates)
  }
  return rows
}

type PageRef = { page: number; ordinals: number[] }
type ReadingStatus = 'read' | 'missing-page' | 'duplicate-page' | 'missing-reading' | 'duplicate-reading' | 'not-run'

function readingStatus(ordinals: readonly number[], candidates: readonly RowIdentity[], enabled = true): ReadingStatus {
  if (ordinals.length === 0) return 'missing-page'
  if (ordinals.length > 1) return 'duplicate-page'
  if (!enabled) return 'not-run'
  if (candidates.length === 0) return 'missing-reading'
  if (candidates.length > 1) return 'duplicate-reading'
  return 'read'
}

function assessBubble(page: PageRef, candidates: readonly BubbleRead[]) {
  const status = readingStatus(page.ordinals, candidates)
  const reading = status === 'read' ? candidates[0] : null
  const state = reading?.state ?? null
  const selection = reading?.selection ?? null
  const letter = LETTERS.find(option => option === selection)

  // This policy sees only reading evidence. A single is eligible in shadow
  // mode, without applying a key, attributing a student, or saving a grade.
  const shadowChoice = state === 'single' ? letter ?? null : null
  const reviewReason = status !== 'read' ? status
    : shadowChoice !== null ? null
    : state === 'single' || selection !== null ? 'invalid-reading' : state
  return {
    ...page, state, selection, shadowChoice, reviewReason,
    disposition: shadowChoice === null ? 'review' as const : 'shadow-single' as const,
    withheldReadings: reading === null ? candidates : [],
  }
}

function compareShadowChoice(choice: (typeof LETTERS)[number] | null, mark: BubbleMark) {
  if (choice === null) return null
  if (choice === mark) return 'correct'
  if (mark === 'erasure') return 'unsafe-erasure'
  if (mark === 'double') return 'unsafe-double'
  if (mark === 'blank') return 'unsafe-blank'
  return 'wrong-letter'
}

// Longest operators come first, so `++` differs from `+ +` and `<=` differs
// from `< =`. Keep comments and literal contents as tokens for a conservative
// lexical comparison. Unsupported tokens abstain and exact comparison remains.
const JAVA_TOKENS = [
  /[ \t\f\r\n]+/, /\/\/[^\r\n]*|\/\*[\s\S]*?\*\//,
  /"""(?:\\[\s\S]|(?!""")[^\\])*"""/,
  /"(?:\\[^\r\n]|[^"\\\r\n])*"|'(?:\\[^\r\n]|[^'\\\r\n])*'/,
  /[$_\p{ID_Start}][$\p{ID_Continue}]*/u,
  /(?:0[xX][\da-fA-F_]+(?:\.[\da-fA-F_]*)?|0[xX]\.[\da-fA-F_]+)[pP][+-]?[\d_]+[fFdD]?/,
  /0[xX][\da-fA-F_]+[lL]?|0[bB][01_]+[lL]?/,
  /(?:\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?[\d_]+)?[fFdDlL]?/,
  />>>=|<<=|>>=|>>>|<<|>>|\.\.\.|::|->|\+\+|--|<=|>=|==|!=|&&|\|\||[+\-*/%&|^]=/,
  /[(){}\[\];,.@=><!~?:+*/%&|^\-]/,
]

function javaTokens(text: string): string[] | null {
  // Java resolves Unicode escapes before tokenization, including in comments.
  if (/\\u+[\da-fA-F]{4}/.test(text)) return null
  const lexer = new RegExp(JAVA_TOKENS.map(token => `(?:${token.source})`).join('|'), 'uy')
  const tokens: string[] = []
  while (lexer.lastIndex < text.length) {
    const position = lexer.lastIndex
    const token = lexer.exec(text)?.[0]
    if (!token || (text.startsWith('/*', position) && !token.startsWith('/*')) ||
      (text.startsWith('"""', position) && !token.startsWith('"""'))) return null
    if (!/^[ \t\f\r\n]+$/.test(token)) tokens.push(token)
  }
  return tokens
}

function compareJavaTokens(reference: string[] | null, reading: string | null): boolean | null {
  if (reference === null || reading === null) return null
  const tokens = javaTokens(reading)
  return tokens === null ? null : tokens.length === reference.length && tokens.every((token, index) => token === reference[index])
}

function measureWriting(label: WritingLabel, page: PageRef, candidates: readonly WritingRead[], vision: boolean) {
  const candidateStatus = readingStatus(page.ordinals, candidates, vision)
  const reading = candidateStatus === 'read' ? candidates[0] : null
  const raw = reading?.raw ?? null
  const contrast = reading?.contrast ?? null
  const expectedTokens = label.language === 'java' ? javaTokens(label.text) : null
  return {
    ...page,
    question: label.question,
    language: label.language,
    expectedText: label.text,
    note: label.note ?? null,
    raw,
    contrast,
    rawExact: raw === null ? null : raw === label.text,
    contrastExact: contrast === null ? null : contrast === label.text,
    rawJavaTokensMatch: compareJavaTokens(expectedTokens, raw),
    contrastJavaTokensMatch: compareJavaTokens(expectedTokens, contrast),
    readingStatus: candidateStatus === 'read' && raw === null && contrast === null ? 'missing-reading' : candidateStatus,
    disposition: 'review' as const,
    withheldReadings: reading === null ? candidates : [],
  }
}

/** Compare against adjudication only after fixing the shadow dispositions. The
 * report counts decisions and exceptions, without producing test scores. */
export function measurePilot(labels: PilotLabels, read: PilotRead, booklets: readonly PilotBooklet[], vision: boolean) {
  if (booklets.length === 0 || booklets.some(booklet => !BOOKLETS.includes(booklet)) || new Set(booklets).size !== booklets.length) {
    throw new Error('Choose a nonempty, unique selection of pilot booklets 1 and 2.')
  }

  const bubbleLabels = indexLabels('bubble', labels.bubbles, booklets, BUBBLE_QUESTIONS)
  const writingLabels = indexLabels('writing', labels.writing, booklets, WRITING_QUESTIONS)
  const bubbleReadings = indexReadings(read.bubbles)
  const writingReadings = indexReadings(read.writing)
  const intakeReview = buildPaperScanReview({ id: 'copier-pilot', version: 1, pages: read.pages, resolutions: [] }, {
    forms: [{ code: PILOT_FORM, copies: BOOKLETS.length, pageCount: PAGES.length }],
    roster: [],
  })

  const measuredBooklets = booklets.map(booklet => {
    const group = intakeReview.booklets.find(item => item.booklet === booklet)
    const pages = PAGES.map(page => ({ page, ordinals: group?.pages[page - 1].ordinals ?? [] }))
    const bubbles = BUBBLE_QUESTIONS.map(question => {
      const key = rowKey({ booklet, question })
      const shadow = assessBubble(pages[0], bubbleReadings.get(key) ?? [])
      const mark = bubbleLabels.get(key)!.mark
      return { ...shadow, question, expectedMark: mark, shadowEvaluation: compareShadowChoice(shadow.shadowChoice, mark) }
    })
    const writing = WRITING_QUESTIONS.map(question => {
      const key = rowKey({ booklet, question })
      return measureWriting(writingLabels.get(key)!, pages[question === 48 ? 2 : 1], writingReadings.get(key) ?? [], vision)
    })
    const reviewed = bubbles.filter(row => row.disposition === 'review')
    const wrong = bubbles.filter(row => row.shadowEvaluation !== null && row.shadowEvaluation !== 'correct')
    const mcBlankReview = reviewed.filter(row => row.reviewReason === 'blank').length
    const mcMultipleReview = reviewed.filter(row => row.reviewReason === 'multiple').length
    const mcUncertainReview = reviewed.filter(row => row.reviewReason === 'uncertain').length
    return {
      booklet, pages, bubbles, writing,
      pageReviewRequired: pages.some(page => page.ordinals.length !== 1),
      rosterStatus: group ? 'review' as const : 'unseen' as const,
      rosterReviewRequired: group?.needsStudent ?? false,
      workload: {
        mcShadowSingles: bubbles.length - reviewed.length,
        mcReview: reviewed.length,
        mcBlankReview,
        mcMultipleReview,
        mcUncertainReview,
        // Includes missing/duplicate pages and missing/duplicate/invalid reads.
        mcUnavailable: reviewed.length - mcBlankReview - mcMultipleReview - mcUncertainReview,
        correctShadowSingles: bubbles.filter(row => row.shadowEvaluation === 'correct').length,
        wrongShadowSingles: wrong.length,
        wrongLetterShadowSingles: wrong.filter(row => row.shadowEvaluation === 'wrong-letter').length,
        unsafeErasureShadowSingles: wrong.filter(row => row.shadowEvaluation === 'unsafe-erasure').length,
        unsafeBlankShadowSingles: wrong.filter(row => row.shadowEvaluation === 'unsafe-blank').length,
        unsafeDoubleShadowSingles: wrong.filter(row => row.shadowEvaluation === 'unsafe-double').length,
        writingReview: writing.length,
        rawObservedWriting: writing.filter(row => row.raw !== null).length,
        contrastObservedWriting: writing.filter(row => row.contrast !== null).length,
        rawExactWriting: writing.filter(row => row.rawExact === true).length,
        contrastExactWriting: writing.filter(row => row.contrastExact === true).length,
        rawJavaTokensMatch: writing.filter(row => row.rawJavaTokensMatch === true).length,
        contrastJavaTokensMatch: writing.filter(row => row.contrastJavaTokensMatch === true).length,
      },
    }
  })

  const measuredPages = measuredBooklets.flatMap(booklet => booklet.pages)
  const unselectedPageOrdinals = intakeReview.booklets
    .filter(group => !booklets.some(booklet => booklet === group.booklet))
    .flatMap(group => group.pages.flatMap(page => page.ordinals))
  const unknownPageOrdinals = intakeReview.unassigned.map(page => page.ordinal)
  return {
    form: PILOT_FORM,
    vision,
    intake: {
      scannedPages: intakeReview.pageCount,
      expectedPages: measuredPages.length,
      missingPages: measuredPages.filter(page => page.ordinals.length === 0).length,
      duplicatePageSlots: measuredPages.filter(page => page.ordinals.length > 1).length,
      duplicatePages: measuredPages.reduce((sum, page) => sum + Math.max(0, page.ordinals.length - 1), 0),
      unknownPages: unknownPageOrdinals.length,
      unknownPageOrdinals,
      unselectedPages: unselectedPageOrdinals.length,
      unselectedPageOrdinals,
      incompleteBooklets: measuredBooklets.filter(booklet => booklet.pageReviewRequired).length,
      unseenBooklets: measuredBooklets.filter(booklet => booklet.rosterStatus === 'unseen').length,
      rosterReviewBooklets: measuredBooklets.filter(booklet => booklet.rosterReviewRequired).length,
      rosterBasis: 'no-roster' as const,
    },
    booklets: measuredBooklets,
  }
}
