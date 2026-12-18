import { PDFDocument, StandardFonts, Duplex, PrintScaling, rgb as pdfRgb, type PDFFont, type PDFPage } from 'pdf-lib'
import { renderCode128 } from 'pdfnative'
import { findNextInlineToken, parseLimitedMarkdownBlocks, type MarkdownBlock } from '@/lib/limited-markdown'
import { layoutPaperBubblePages, paperChoiceLabels, PAPER_GRID_BUBBLE_RADIUS, type PaperBubblePage, type PaperGrid } from '@/lib/paper-grid'
import { drawAdaptivePaperBubbles, drawAdaptivePaperSheetChrome, hasCompactPaperSheetIds, printedFormLabel } from '@/lib/paper-test-adaptive-sheet'
import { isSafeLinkHref } from '@/lib/tiptap-content'

/** Only student-visible content belongs in this contract. */
export interface PaperTestPrintInput {
  title: string
  formId: string
  bookletIds: string[]
  questions: Array<{
    id: string
    questionType: 'multiple_choice' | 'open_response'
    text: string
    options: string[]
    points: number
    answerLines?: number
  }>
  references?: Array<{ title: string; content: string }>
}

const WIDTH = 612
const HEIGHT = 792
const LEFT = 45
const RIGHT = 567
const BLACK = pdfRgb(0, 0, 0)
const GREY = pdfRgb(0.65, 0.65, 0.65)
export class PaperTestPrintError extends Error {
  constructor(message: string) { super(message); this.name = 'PaperTestPrintError' }
}

const BUBBLE_DIAMETER = 12
const TOKEN = /^[A-Za-z0-9_-]{1,12}$/

type Fonts = { regular: PDFFont; bold: PDFFont; italic: PDFFont; boldItalic: PDFFont; mono: PDFFont }
type Span = { text: string; font: keyof Fonts }
type Line = { context?: string; questionLabel?: string; optionLabel?: string; text: string; font: keyof Fonts; size: number; indent: number; spans?: Span[]; preserve?: boolean }

function validate(input: PaperTestPrintInput) {
  if (!TOKEN.test(input.formId) || !input.bookletIds.length || input.bookletIds.some(id => !TOKEN.test(id))) throw new PaperTestPrintError('Form and booklet codes must be 1-12 letters, digits, underscores or hyphens')
  if (new Set(input.bookletIds).size !== input.bookletIds.length) throw new PaperTestPrintError('Booklet codes must be unique')
  if (input.title.length > 500 || input.questions.length > 200 || input.bookletIds.length > 600 || (input.references?.length ?? 0) > 30) throw new PaperTestPrintError('Print input exceeds the supported size')
  if (input.questions.some(q => q.text.length > 30000 || q.options.some(o => o.length > 5000)) || (input.references ?? []).some(r => r.content.length > 50000 || r.title.length > 500)) throw new PaperTestPrintError('Print content exceeds the supported size')
  const content = [input.title, ...input.questions.flatMap(q => [q.text, ...q.options]), ...(input.references ?? []).flatMap(r => [r.title, r.content])].join('\n')
  if (content.length > 30000 || (content.match(/\n/g)?.length ?? 0) > 3000) throw new PaperTestPrintError('Print content exceeds the supported size')
  if (!input.title.trim() || !input.questions.length) throw new PaperTestPrintError('A title and at least one question are required')
  if (new Set(input.questions.map(q => q.id)).size !== input.questions.length || input.questions.some(q => !q.id)) throw new PaperTestPrintError('Question IDs must be present and unique')
  for (const q of input.questions) {
    if (!q.text.trim() || !Number.isFinite(q.points) || q.points < 0) throw new PaperTestPrintError('Each question needs text and valid points')
    if (q.questionType !== 'multiple_choice' && q.questionType !== 'open_response') throw new PaperTestPrintError('Unsupported question type')
    if (q.questionType === 'multiple_choice' && (q.options.length < 2 || q.options.length > 6 || q.options.some(o => !o.trim()))) throw new PaperTestPrintError('Multiple choice questions need 2-6 non-empty options')
    if (q.answerLines !== undefined && (!Number.isInteger(q.answerLines) || q.answerLines < 1 || q.answerLines > 100)) throw new PaperTestPrintError('Answer lines must be an integer from 1 to 100')
  }
}

// The same block and inline parser used by the online question preview owns
// the grammar. Print treats images as unsupported until they can be embedded.
function inlineSpans(value: string, bold = false, italic = false, depth = 0): Span[] {
  const spans: Span[] = []
  const style = bold ? (italic ? 'boldItalic' : 'bold') : (italic ? 'italic' : 'regular')
  let rest = value.replace(/\t/g, '    ')
  while (rest) {
    const token = depth > 6 ? null : findNextInlineToken(rest)
    if (!token) { spans.push({ text: rest, font: style }); break }
    if (token.index) spans.push({ text: rest.slice(0, token.index), font: style })
    if (token.type === 'image') throw new PaperTestPrintError('Images cannot be printed yet')
    if (token.type === 'code') spans.push({ text: token.match[1], font: 'mono' })
    else if (token.type === 'link') {
      const target = token.match[2].trim()
      if (!isSafeLinkHref(target)) throw new PaperTestPrintError('Start this link with https://, http:// or mailto: to print its destination')
      const destination = new URL(target)
      if (destination.username || destination.password) throw new PaperTestPrintError('Use a link without embedded credentials')
      const label = token.match[1]
      spans.push({ text: label === target ? target : `${label} (${destination.href})`, font: style })
    } else spans.push(...inlineSpans(token.match[1], bold || token.type === 'bold', italic || token.type === 'italic', depth + 1))
    rest = rest.slice(token.index + token.match[0].length)
  }
  return spans
}

function expandCodeTabs(value: string): string {
  let result = ''
  let column = 0
  for (const glyph of value) {
    if (glyph === '\t') {
      const count = 8 - column % 8
      result += ' '.repeat(count)
      column += count
    } else {
      result += glyph
      column += 1
    }
  }
  return result
}

function markdownLines(blocks: MarkdownBlock[]): Line[] {
  const lines: Line[] = []
  const add = (value: string, indent = 0, bold = false, italic = false) => {
    for (const part of value.split('\n')) {
      lines.push({ text: part, font: 'regular', size: bold ? 12 : 10, indent, spans: inlineSpans(part, bold, italic) })
    }
  }
  for (const block of blocks) {
    if (block.type === 'code') {
      for (const code of block.code.split('\n')) lines.push({ text: expandCodeTabs(code), font: 'mono', size: 9, indent: 12, preserve: true })
    } else if (block.type === 'heading') add(block.text, 0, true)
    else if (block.type === 'paragraph') add(block.text)
    else if (block.type === 'blockquote') add(block.text, 12, false, true)
    else block.items.forEach((item, index) => add(`${block.type === 'ordered-list' ? `${index + 1}.` : '-'} ${item}`, 12))
    lines.push({ text: '', font: 'regular', size: 5, indent: 0 })
  }
  // The enclosing question/option supplies its own spacing.
  if (lines.length) lines.pop()
  return lines
}

function checkedWidth(font: PDFFont, value: string, size: number, context: string): number {
  for (const glyph of value) {
    try { font.encodeText(glyph) } catch {
      throw new PaperTestPrintError(`${context}: unsupported character ${JSON.stringify(glyph)} (U+${glyph.codePointAt(0)!.toString(16).toUpperCase()})`)
    }
  }
  return font.widthOfTextAtSize(value, size)
}

function wrap(line: Line, fonts: Fonts, context: string, availableWidth: number): Line[] {
  const max = availableWidth - line.indent
  const spans = line.spans ?? [{ text: line.text, font: line.font }]
  if (line.preserve) {
    const total = spans.reduce((sum, span) => sum + checkedWidth(fonts[span.font], span.text, line.size, context), 0)
    if (total > max) {
      throw new PaperTestPrintError(`${context}: code line is too long to print without changing its meaning`)
    }
    return [line]
  }
  const result: Line[] = []
  let current: Span[] = []
  let width = 0
  const flush = () => {
    if (current.length) result.push({ ...line, spans: current })
    current = []
    width = 0
  }
  const append = (value: string, font: keyof Fonts, pieceWidth: number) => {
    const last = current[current.length - 1]
    if (last?.font === font) last.text += value
    else current.push({ text: value, font })
    width += pieceWidth
  }
  for (const span of spans) {
    // Keep an inline code span together if it can fit on a fresh line.
    const pieces = span.font === 'mono' ? [span.text] : (span.text.match(/\s+|\S+/g) ?? [])
    for (const piece of pieces) {
      const pieceWidth = checkedWidth(fonts[span.font], piece, line.size, context)
      const whitespace = /^\s+$/.test(piece) && span.font !== 'mono'
      if (width + pieceWidth > max && current.length) flush()
      if (whitespace && !current.length) continue
      if (pieceWidth <= max) {
        append(piece, span.font, pieceWidth)
        continue
      }
      // A single oversized word or inline token cannot fit intact.
      for (const glyph of piece) {
        const glyphWidth = checkedWidth(fonts[span.font], glyph, line.size, context)
        if (width + glyphWidth > max && current.length) flush()
        append(glyph, span.font, glyphWidth)
      }
    }
  }
  flush()
  if (!result.length) result.push({ ...line, spans: [] })
  for (const continuation of result.slice(1)) {
    continuation.questionLabel = undefined
    continuation.optionLabel = undefined
  }
  return result
}

async function fontsFor(pdf: PDFDocument): Promise<Fonts> {
  return {
    regular: await pdf.embedFont(StandardFonts.Helvetica),
    bold: await pdf.embedFont(StandardFonts.HelveticaBold),
    italic: await pdf.embedFont(StandardFonts.HelveticaOblique),
    boldItalic: await pdf.embedFont(StandardFonts.HelveticaBoldOblique),
    mono: await pdf.embedFont(StandardFonts.Courier),
  }
}

function text(page: PDFPage, value: string, x: number, y: number, font: PDFFont, size = 10) {
  try { page.drawText(value, { x, y, size, font, color: BLACK }) } catch { throw new PaperTestPrintError('Content contains characters unsupported by the printable font') }
}

const BODY_WIDTH = RIGHT - LEFT
const COLUMN_GAP = 24
const COLUMN_WIDTH = (BODY_WIDTH - COLUMN_GAP) / 2
const PAGE_TOP = HEIGHT - 50
const PAGE_BOTTOM = 55
const QUESTION_GAP = 10
const SECTION_HEIGHT = 17

function contentLines(source: string | MarkdownBlock[], context: string): Line[] {
  try {
    return markdownLines(typeof source === 'string' ? parseLimitedMarkdownBlocks(source) : source).map(line => ({ ...line, context }))
  } catch (error) {
    if (error instanceof PaperTestPrintError) throw new PaperTestPrintError(`${context}: ${error.message}`)
    throw error
  }
}

function questionLines(question: PaperTestPrintInput['questions'][number], number: number, fonts: Fonts, adaptive: boolean): Line[] {
  const context = `Question ${number}`
  const label = `${number}.`
  const gutter = fonts.bold.widthOfTextAtSize(label, 10) + 3
  const lines = contentLines(question.text, context)
  for (const line of lines) {
    // Fenced code retains its full printable width and its common origin.
    if (!line.preserve) line.indent += gutter
  }
  const first = lines.find(line => line.text.trim())
  if (!first) throw new PaperTestPrintError(`${context}: a printable prompt is required`)
  first.questionLabel = label
  if (question.points !== 1) {
    const marks = `(${question.points} marks)`
    const last = lines[lines.length - 1]
    if (last.preserve) lines.push({ text: marks, font: 'bold', size: 10, indent: gutter })
    else last.spans = [...(last.spans ?? [{ text: last.text, font: last.font }]), { text: ` ${marks}`, font: 'bold' }]
  }
  if (question.questionType === 'multiple_choice') {
    const labels = adaptive ? paperChoiceLabels(question.options) : 'ABCDEF'
    question.options.forEach((option, index) => {
      const letter = labels[index]
      const optionLines = contentLines(option, `${context}, option ${letter}`)
      for (const [i, line] of optionLines.entries()) {
        lines.push({ ...line, indent: line.indent + 26, optionLabel: i === 0 ? letter : undefined })
      }
    })
  }
  return lines
}

function bookletDirections(questions: PaperTestPrintInput['questions'], adaptive: boolean, cover: boolean): Line[] {
  const multipleChoice = questions.filter(q => q.questionType === 'multiple_choice')
  const written = questions.filter(q => q.questionType === 'open_response')
  // Stored point values have two decimal places. Sum in hundredths so the
  // printed total agrees with the individual question weights.
  const sum = (items: typeof questions) => items.reduce((total, q) => total + Math.round(q.points * 100), 0)
  const marks = (hundredths: number) => `${hundredths / 100} ${hundredths === 100 ? 'mark' : 'marks'}`
  const mcPoints = sum(multipleChoice)
  const writtenPoints = sum(written)
  const summary = [`${marks(mcPoints + writtenPoints)} total`]
  // An authored cover can divide the same responses into different sections.
  if (!cover && multipleChoice.length && written.length) {
    summary.push(`Multiple choice: ${marks(mcPoints)}`, `Written response: ${marks(writtenPoints)}`)
  }
  const directions = [adaptive ? 'Write your first and last name and student ID on every answer page.' : 'Write your first and last name on every answer page.']
  if (multipleChoice.length) directions.push('Fill one circle per multiple-choice question.')
  if (written.length) directions.push('Write each written response in its numbered space.')
  if (questions.some(q => q.points === 1)) directions.push('Questions are worth 1 mark unless another value is shown.')
  return [
    { text: summary.join('   |   '), font: 'bold', size: 11, indent: 0 },
    { text: 'Instructions', font: 'bold', size: 12, indent: 0 },
    { text: directions.join(' '), font: 'regular', size: 10, indent: 0 },
  ]
}

function isInstructionReference(title: string): boolean {
  return /^(?:(?:general|test|exam|student)\s+)?(?:instructions(?: for students)?(?:\s+(?:and|&)\s+marking scheme)?|directions|marking scheme):?$/i.test(title.trim())
}

type ColumnQuestion = { lines: Line[]; height: number }

// Pack the longest ordered prefix that fits on this page, then balance that
// prefix so the next full-width section can start below both columns.
function splitColumns(blocks: ColumnQuestion[], start: number, available: number) {
  let middle = start
  let leftHeight = 0
  while (middle < blocks.length && leftHeight + blocks[middle].height <= available) {
    leftHeight += blocks[middle].height
    middle++
  }
  let end = middle
  let rightHeight = 0
  while (end < blocks.length && rightHeight + blocks[end].height <= available) {
    rightHeight += blocks[end].height
    end++
  }
  while (middle > start + 1) {
    const transfer = blocks[middle - 1].height
    if (rightHeight + transfer >= leftHeight) break
    middle--
    leftHeight -= transfer
    rightHeight += transfer
  }
  return { middle, end, height: Math.max(leftHeight, rightHeight) }
}

async function renderQuestionBooklet(input: PaperTestPrintInput, adaptive: boolean): Promise<PDFDocument> {
  const pdf = await PDFDocument.create()
  const fonts = await fontsFor(pdf)
  let page = pdf.addPage([WIDTH, HEIGHT])
  let y = PAGE_TOP
  let heading: string | undefined
  const nextPage = () => {
    page = pdf.addPage([WIDTH, HEIGHT])
    y = PAGE_TOP
  }
  const draw = (line: Line, left: number, baseline: number) => {
    if (line.questionLabel) {
      const numberWidth = fonts.bold.widthOfTextAtSize(line.questionLabel, 10)
      const x = left + Math.min(0, line.indent - numberWidth - 3)
      text(page, `${line.questionLabel} `, x, baseline, fonts.bold, 10)
    }
    if (line.optionLabel) text(page, `${line.optionLabel}.`, left + 10, baseline, fonts.bold, 10)
    let x = left + line.indent
    for (const span of line.spans ?? [{ text: line.text, font: line.font }]) {
      text(page, span.text, x, baseline, fonts[span.font], line.size)
      x += fonts[span.font].widthOfTextAtSize(span.text, line.size)
    }
  }
  const fit = (lines: Line[], width: number, context: string) =>
    lines.flatMap(line => wrap(line, fonts, line.context ?? context, width))
  const lineWidth = (line: Line) => (line.spans ?? [{ text: line.text, font: line.font }]).reduce(
    (sum, span) => sum + fonts[span.font].widthOfTextAtSize(span.text, line.size), 0)
  const writeFull = (lines: Line[], options: { number?: number; centered?: boolean; leading?: number } = {}) => {
    const { number, centered, leading = 4 } = options
    for (const line of lines) {
      if (y < PAGE_BOTTOM) {
        nextPage()
        if (number !== undefined) {
          text(page, `Question ${number} (continued)`, LEFT, y, fonts.bold, 10)
          y -= 18
        }
      }
      const width = centered ? lineWidth(line) : BODY_WIDTH
      draw(line, LEFT + (BODY_WIDTH - width) / 2, y)
      y -= line.size + leading
    }
  }
  const writeCoverBody = (body: MarkdownBlock[]) => {
    const lines = (blocks: MarkdownBlock[]) => fit(contentLines(blocks, 'Reference Instructions'), BODY_WIDTH, 'Instructions')
    // Only a closing code block and caption on a dedicated cover form a card.
    // Validate at normal print width first so oversized notes can still flow.
    if (body.at(-2)?.type !== 'code' || body.at(-1)?.type !== 'paragraph') {
      writeFull(lines(body), { leading: 7 })
      return
    }
    const intro = lines(body.slice(0, -2))
    const code = lines(body.slice(-2, -1)).map(line => ({ ...line, indent: 0, size: 10 }))
    const caption = lines(body.slice(-1))
    const width = 456
    const height = 36 + 14 * (code.length + caption.length)
    const available = y - PAGE_BOTTOM - intro.reduce((sum, line) => sum + line.size + 7, 0)
    const codeWidth = Math.max(...code.map(lineWidth))
    if (height + 10 > available || codeWidth > width - 36 || caption.some(line => lineWidth(line) > width - 36)) {
      writeFull(lines(body), { leading: 7 })
      return
    }

    writeFull(intro, { leading: 7 })
    const top = y - Math.min(28, (available - height) / 2)
    const left = (WIDTH - width) / 2
    const bottom = top - height
    page.drawSvgPath(
      `M8 0 H${width - 8} Q${width} 0 ${width} 8 V${height - 8} Q${width} ${height} ${width - 8} ${height} H8 Q0 ${height} 0 ${height - 8} V8 Q0 0 8 0 Z`,
      { x: left, y: top, borderWidth: 0.8, borderColor: GREY })
    // A single origin preserves the indentation and ASCII artwork.
    code.forEach((line, i) => draw(line, (WIDTH - codeWidth) / 2, top - 20 - 14 * i))
    const divider = top - 16 - 14 * code.length
    page.drawLine({ start: { x: left + 20, y: divider }, end: { x: left + width - 20, y: divider }, thickness: 0.5, color: GREY })
    caption.forEach((line, i) => draw(line, (WIDTH - lineWidth(line)) / 2, divider - 18 - 14 * i))
    y = bottom - QUESTION_GAP
  }
  const beginSection = (bodyHeight: number) => {
    if (y - bodyHeight - (heading ? SECTION_HEIGHT : 0) < PAGE_BOTTOM) nextPage()
    if (heading) {
      text(page, heading, LEFT, y, fonts.bold, 13)
      y -= SECTION_HEIGHT
      heading = undefined
    }
  }

  const pending: ColumnQuestion[] = []
  const flushColumns = () => {
    let start = 0
    while (start < pending.length) {
      beginSection(pending[start].height)
      const { middle, end, height } = splitColumns(pending, start, y - PAGE_BOTTOM)
      let baseline = y
      for (let i = start; i < end; i++) {
        if (i === middle) baseline = y
        const left = i < middle ? LEFT : LEFT + COLUMN_WIDTH + COLUMN_GAP
        for (const line of pending[i].lines) {
          draw(line, left, baseline)
          baseline -= line.size + 4
        }
        baseline -= QUESTION_GAP
      }
      y -= height
      start = end
    }
    pending.length = 0
  }

  const writeReference = (reference: { title: string; content: string }, front: boolean) => {
    if (!reference.title.trim()) throw new PaperTestPrintError('Reference title is required')
    const context = `Reference ${reference.title}`
    const lines = contentLines(reference.content, context)
    if (!front || reference.title.trim().toLowerCase() !== 'instructions') {
      lines.unshift({ text: front ? reference.title : `Reference: ${reference.title}`, font: 'bold', size: 13, indent: 0 })
    }
    beginSection(40)
    writeFull(fit(lines, BODY_WIDTH, context))
    y -= QUESTION_GAP
  }
  // Teachers opt in with a visible heading in Instructions. Regular tests
  // keep their compact first page, regardless of the test title.
  const instructions = input.references?.find(ref => ref.title.trim().toLowerCase() === 'instructions')
  const blocks = parseLimitedMarkdownBlocks(instructions?.content ?? '')
  const [first, details] = blocks
  const cover = first?.type === 'heading' && first.level === 1 && /^question booklet$/i.test(first.text)
  const [marks, ...directions] = bookletDirections(input.questions, adaptive, cover)
  if (cover) {
    const hasDetails = details?.type === 'paragraph'
    const masthead: Line[] = [
      { text: input.title, font: 'bold', size: 21, indent: 0 },
      { text: first.text, font: 'bold', size: 14, indent: 0 },
      { text: '', font: 'regular', size: 4, indent: 0 },
      ...(hasDetails ? contentLines([details], 'Reference Instructions').map(line => ({ ...line, size: 11 })) : []),
    ]
    writeFull(fit(masthead, BODY_WIDTH, 'Test title'), { centered: true, leading: 7 })
    y -= 10
    writeFull(fit([marks], BODY_WIDTH, 'Marks'), { centered: true })
    if (y >= PAGE_BOTTOM) page.drawLine({ start: { x: LEFT, y }, end: { x: RIGHT, y }, thickness: 0.6, color: GREY })
    y -= 25
    writeFull(fit(directions, BODY_WIDTH, 'Instructions'), { leading: 7 })
    y -= 8
    writeCoverBody(blocks.slice(hasDetails ? 2 : 1))
    y -= QUESTION_GAP
  } else {
    writeFull(fit([{ text: input.title, font: 'bold', size: 16, indent: 0 },
      marks, ...directions], BODY_WIDTH, 'Test title'))
  }
  const remainingReferences = []
  for (const reference of input.references ?? []) {
    if (cover && reference === instructions) continue
    if (isInstructionReference(reference.title)) writeReference(reference, true)
    else remainingReferences.push(reference)
  }
  if (cover) nextPage()
  else y -= QUESTION_GAP

  let previousType: PaperTestPrintInput['questions'][number]['questionType'] | undefined
  input.questions.forEach((question, i) => {
    if (previousType !== question.questionType) {
      flushColumns()
      heading = question.questionType === 'multiple_choice' ? 'Multiple choice' : 'Written response'
      previousType = question.questionType
    }
    const context = `Question ${i + 1}`
    const lines = questionLines(question, i + 1, fonts, adaptive)
    if (question.questionType === 'multiple_choice') {
      // Wide source lines need the whole booklet width to preserve indentation.
      const needsFullWidth = lines.some(line => {
        const code = line.preserve ? [{ font: line.font, text: line.text }] : line.spans ?? []
        return code.some(span => span.font === 'mono' &&
          checkedWidth(fonts.mono, span.text, line.size, line.context ?? context) > COLUMN_WIDTH - line.indent)
      })
      if (!needsFullWidth) {
        const narrow = fit(lines, COLUMN_WIDTH, context)
        const height = narrow.reduce((sum, line) => sum + line.size + 4, QUESTION_GAP)
        // Use the space under the title for a first question that would
        // otherwise displace the entire section to the next page.
        const startHeight = i === 0 ? y : PAGE_TOP
        if (height <= startHeight - PAGE_BOTTOM - SECTION_HEIGHT) {
          pending.push({ lines: narrow, height })
          return
        }
      }
    }
    flushColumns()
    beginSection(40)
    writeFull(fit(lines, BODY_WIDTH, context), { number: i + 1 })
    y -= QUESTION_GAP
  })
  flushColumns()
  for (const reference of remainingReferences) writeReference(reference, false)
  const formLabel = adaptive ? printedFormLabel(input.formId) : input.formId
  pdf.getPages().forEach((sheet, i) => text(sheet, `Form ${formLabel} - Questions - Page ${i + 1} of ${pdf.getPageCount()}`, LEFT, 30, fonts.regular, 9))
  return pdf
}

export interface PaperAnswerPageMap {
  page: number
  grid?: PaperGrid
  regions: Array<{ questionId: string; kind: 'bubble' | 'written'; x: number; y: number; width: number; height: number; optionCount?: number; firstLine?: number; lineCount?: number }>
}

type LegacyBubble = { index: number; options: number }
type WrittenSpace = { index: number; start: number; count: number; offset: number }
type AnswerPage =
  | { kind: 'adaptive'; layout: PaperBubblePage }
  | { kind: 'legacy'; rows: LegacyBubble[] }
  | { kind: 'written'; spaces: WrittenSpace[] }

function legacyBubbleCenter(index: number) {
  return { x: 75 + Math.floor(index / 15) * 170, y: 602 - (index % 15) * 32 }
}

function answerMap(input: PaperTestPrintInput, layout: AnswerPage, page: number): PaperAnswerPageMap {
  // RPC regions use PDF points measured from the lower-left corner of a Letter page.
  if (layout.kind === 'adaptive') {
    const diameter = 2 * PAPER_GRID_BUBBLE_RADIUS
    const grid = layout.layout.grid
    return { page, grid, regions: grid.rows.map(row => ({
      questionId: row.questionId,
      kind: 'bubble',
      x: row.x - PAPER_GRID_BUBBLE_RADIUS,
      y: HEIGHT - row.y - PAPER_GRID_BUBBLE_RADIUS,
      width: (row.labels.length - 1) * row.step + diameter,
      height: diameter,
      optionCount: row.labels.length,
    })) }
  }
  if (layout.kind === 'legacy') {
    return { page, regions: layout.rows.map((row, index) => {
      const center = legacyBubbleCenter(index)
      return { questionId: input.questions[row.index].id, kind: 'bubble', x: center.x - 6, y: center.y - 6, width: (row.options - 1) * 21 + BUBBLE_DIAMETER, height: BUBBLE_DIAMETER, optionCount: row.options }
    }) }
  }
  return { page, regions: layout.spaces.map(open => ({
    questionId: input.questions[open.index].id,
    kind: 'written',
    x: LEFT, y: 596 - (open.offset + open.count - 1) * 26,
    width: BODY_WIDTH, height: open.count * 26,
    firstLine: open.start + 1, lineCount: open.count,
  })) }
}

function drawLegacyHeader(page: PDFPage, input: PaperTestPrintInput, fonts: Fonts, booklet: string, pageNumber: number, count: number) {
  const code = `P1|${input.formId}|${booklet}|${pageNumber}|${count}`
  let header = input.title
  try { fonts.bold.encodeText(header) } catch { header = 'Test' }
  while (header.length && fonts.bold.widthOfTextAtSize(header, 13) > BODY_WIDTH) header = header.slice(0, -1)
  if (header !== input.title) header = `${header.slice(0, -3)}...`
  text(page, header, LEFT, 753, fonts.bold, 13)
  text(page, `Form ${input.formId}   Booklet ${booklet}   Page ${pageNumber} of ${count}`, LEFT, 735, fonts.regular, 10)
  text(page, 'First name: __________________________   Last name: __________________________', LEFT, 714, fonts.regular, 10)
  // pdfnative computes Code 128 checksums; draw its vector rectangles with pdf-lib.
  const bars = renderCode128(code, 0, 0, 400, 28)
  for (const match of bars.matchAll(/([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+) re f/g)) page.drawRectangle({ x: 106 + Number(match[1]), y: 664 + Number(match[2]), width: Number(match[3]), height: Number(match[4]), color: BLACK })
  text(page, code, 106, 650, fonts.mono, 8)
}

function drawLegacyBubbles(page: PDFPage, rows: LegacyBubble[], fonts: Fonts) {
  text(page, 'Fill one circle completely for each question.', LEFT, 628, fonts.bold, 10)
  rows.forEach((row, rowIndex) => {
    const center = legacyBubbleCenter(rowIndex)
    text(page, `${row.index + 1}.`, center.x - 28, center.y - 3, fonts.bold, 9)
    for (let option = 0; option < row.options; option++) {
      const x = center.x + option * 21
      page.drawCircle({ x, y: center.y, size: 6, borderColor: BLACK, borderWidth: 0.8 })
      text(page, String.fromCharCode(65 + option), x - 3, center.y + 9, fonts.regular, 7)
    }
  })
}

function drawWrittenSpaces(page: PDFPage, spaces: WrittenSpace[], fonts: Fonts) {
  for (const open of spaces) {
    const top = 625 - open.offset * 26
    text(page, `Question ${open.index + 1} - written answer${open.start ? ' (continued)' : ''}`, LEFT, top, fonts.bold, 11)
    for (let line = 0; line < open.count; line++) {
      // Keep the issued crop and every registration anchor fixed. Only a
      // multi-line answer has a final rule that isn't itself an anchor.
      const lift = open.count > 1 && line === open.count - 1 ? 7 : 0
      const lineY = 596 - (open.offset + line) * 26 + lift
      page.drawLine({ start: { x: LEFT + 12, y: lineY }, end: { x: RIGHT - 12, y: lineY }, thickness: 0.5, color: GREY })
    }
  }
}

export async function generatePaperTestPdfs(input: PaperTestPrintInput): Promise<{ questionsPdf: Uint8Array; answerBookletsPdf: Uint8Array; answerPageMap: PaperAnswerPageMap[] }> {
  validate(input)
  const adaptive = hasCompactPaperSheetIds(input.formId, input.bookletIds)
  const mc = input.questions.flatMap((q, index) => q.questionType === 'multiple_choice' ? [{ index, options: q.options.length }] : [])
  const layouts: AnswerPage[] = adaptive
    ? layoutPaperBubblePages(mc.map(row => {
      const question = input.questions[row.index]
      return { questionId: question.id, labels: paperChoiceLabels(question.options) }
    })).map(layout => ({ kind: 'adaptive', layout }))
    : []
  if (!adaptive) {
    for (let i = 0; i < mc.length; i += 45) layouts.push({ kind: 'legacy', rows: mc.slice(i, i + 45) })
  }
  input.questions.forEach((q, index) => {
    if (q.questionType !== 'open_response') return
    const count = q.answerLines ?? (q.points <= 5 ? 9 : 20)
    for (let start = 0; start < count;) {
      let page = layouts[layouts.length - 1]
      let used = page?.kind === 'written' ? page.spaces.reduce((sum, item) => sum + item.count + 1, 0) : 20
      if (page?.kind !== 'written' || used >= 20) {
        page = { kind: 'written', spaces: [] }
        layouts.push(page)
        used = 0
      }
      const available = 20 - used
      const part = Math.min(available, count - start)
      page.spaces.push({ index, start, count: part, offset: used })
      start += part
    }
  })
  if (layouts.length * input.bookletIds.length > 520) throw new PaperTestPrintError('This batch exceeds the answer-page print limit')
  const questions = await renderQuestionBooklet(input, adaptive)
  const answer = await PDFDocument.create()
  const prefs = answer.catalog.getOrCreateViewerPreferences()
  prefs.setDuplex(Duplex.Simplex)
  prefs.setPrintScaling(PrintScaling.None)
  const aFonts = await fontsFor(answer)
  const questionNumbers = new Map(input.questions.map((question, index) => [question.id, index + 1]))
  const answerPageMap = layouts.map((layout, i) => answerMap(input, layout, i + 1))
  for (const booklet of input.bookletIds) for (const [i, layout] of layouts.entries()) {
    const page = answer.addPage([WIDTH, HEIGHT])
    if (adaptive) drawAdaptivePaperSheetChrome(page, aFonts, input.title, input.formId, booklet, i + 1, layouts.length)
    else drawLegacyHeader(page, input, aFonts, booklet, i + 1, layouts.length)
    if (layout.kind === 'adaptive') drawAdaptivePaperBubbles(page, aFonts, layout.layout, questionNumbers)
    else if (layout.kind === 'legacy') drawLegacyBubbles(page, layout.rows, aFonts)
    else drawWrittenSpaces(page, layout.spaces, aFonts)
  }
  return { questionsPdf: await questions.save(), answerBookletsPdf: await answer.save(), answerPageMap }
}
