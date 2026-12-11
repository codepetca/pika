import { PDFDocument, StandardFonts, Duplex, PrintScaling, rgb as pdfRgb, type PDFFont, type PDFPage } from 'pdf-lib'
import { renderCode128 } from 'pdfnative'
import { findNextInlineToken, parseLimitedMarkdownBlocks } from '@/lib/limited-markdown'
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
type Line = { text: string; font: keyof Fonts; size: number; indent: number; spans?: Span[]; preserve?: boolean }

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

function markdownLines(source: string): Line[] {
  const lines: Line[] = []
  const add = (value: string, indent = 0, bold = false, italic = false) => {
    for (const part of value.split('\n')) {
      lines.push({ text: part, font: 'regular', size: bold ? 12 : 10, indent, spans: inlineSpans(part, bold, italic) })
    }
  }
  for (const block of parseLimitedMarkdownBlocks(source)) {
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

function wrap(line: Line, fonts: Fonts, context: string): Line[] {
  const max = RIGHT - LEFT - line.indent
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

export interface PaperAnswerPageMap {
  page: number
  regions: Array<{ questionId: string; kind: 'bubble' | 'written'; x: number; y: number; width: number; height: number; optionCount?: number; firstLine?: number; lineCount?: number }>
}

export async function generatePaperTestPdfs(input: PaperTestPrintInput): Promise<{ questionsPdf: Uint8Array; answerBookletsPdf: Uint8Array; answerPageMap: PaperAnswerPageMap[] }> {
  validate(input)
  type AnswerPage = { rows: Array<{ index: number; options: number }>; open: Array<{ index: number; start: number; count: number; offset: number }> }
  const layouts: AnswerPage[] = []
  const mc = input.questions.flatMap((q, index) => q.questionType === 'multiple_choice' ? [{ index, options: q.options.length }] : [])
  for (let i = 0; i < mc.length; i += 45) layouts.push({ rows: mc.slice(i, i + 45), open: [] })
  input.questions.forEach((q, index) => {
    if (q.questionType !== 'open_response') return
    const count = q.answerLines ?? (q.points <= 5 ? 9 : 20)
    for (let start = 0; start < count;) {
      let page = layouts[layouts.length - 1]
      let used = page && !page.rows.length ? page.open.reduce((sum, item) => sum + item.count + 1, 0) : 21
      if (used >= 20) { page = { rows: [], open: [] }; layouts.push(page); used = 0 }
      const available = 20 - used
      const part = Math.min(available, count - start)
      page.open.push({ index, start, count: part, offset: used })
      start += part
    }
  })
  if (layouts.length * input.bookletIds.length > 520) throw new PaperTestPrintError('This batch exceeds the answer-page print limit')
  const questions = await PDFDocument.create()
  const qFonts = await fontsFor(questions)
  let qPage = questions.addPage([WIDTH, HEIGHT])
  let y = HEIGHT - 50
  let continuedQuestion: number | undefined
  const nextPage = () => {
    qPage = questions.addPage([WIDTH, HEIGHT])
    y = HEIGHT - 50
    if (continuedQuestion !== undefined) {
      text(qPage, `Question ${continuedQuestion} (continued)`, LEFT, y, qFonts.bold, 10)
      y -= 18
    }
  }
  const write = (lines: Line[], context = 'Test title') => {
    for (const line of lines.flatMap(item => wrap(item, qFonts, context))) {
      if (y < 55) nextPage()
      let x = LEFT + line.indent
      for (const span of line.spans ?? [{ text: line.text, font: line.font }]) {
        text(qPage, span.text, x, y, qFonts[span.font], line.size)
        x += qFonts[span.font].widthOfTextAtSize(span.text, line.size)
      }
      y -= line.size + 4
    }
  }
  write([{ text: input.title, font: 'bold', size: 16, indent: 0 }, { text: `Form ${input.formId} - Questions`, font: 'regular', size: 10, indent: 0 }, { text: '', font: 'regular', size: 10, indent: 0 }])
  let previousType: PaperTestPrintInput['questions'][number]['questionType'] | undefined
  input.questions.forEach((q, index) => {
    if (q.questionType !== previousType) {
      if (y < 110) nextPage()
      write([{ text: q.questionType === 'multiple_choice' ? 'Multiple choice' : 'Written response', font: 'bold', size: 13, indent: 0 }])
      previousType = q.questionType
    }
    if (y < 95) nextPage()
    continuedQuestion = index + 1
    try {
      write([{ text: `${index + 1}. (${q.points} ${q.points === 1 ? 'mark' : 'marks'})`, font: 'bold', size: 11, indent: 0 }, ...markdownLines(q.text)], `Question ${index + 1}`)
    } catch (error) {
      if (error instanceof PaperTestPrintError && !error.message.startsWith(`Question ${index + 1}:`)) throw new PaperTestPrintError(`Question ${index + 1}: ${error.message}`)
      throw error
    }
    if (q.questionType === 'multiple_choice') q.options.forEach((option, i) => {
      if (y < 80) nextPage()
      const letter = String.fromCharCode(65 + i)
      const context = `Question ${index + 1}, option ${letter}`
      try {
        // Keep the label outside the content so every source line shares an origin.
        const lines = markdownLines(option).map(line => ({ ...line, indent: line.indent + 26 }))
        text(qPage, `${letter}.`, LEFT + 10, y, qFonts.bold, 10)
        write(lines, context)
      } catch (error) {
        if (error instanceof PaperTestPrintError && !error.message.startsWith(`${context}:`)) throw new PaperTestPrintError(`${context}: ${error.message}`)
        throw error
      }
    })
    continuedQuestion = undefined
    y -= 10
  })
  for (const reference of input.references ?? []) {
    if (!reference.title.trim()) throw new PaperTestPrintError('Reference title is required')
    const context = `Reference ${reference.title}`
    try {
      write([{ text: `Reference: ${reference.title}`, font: 'bold', size: 13, indent: 0 }, ...markdownLines(reference.content)], context)
    } catch (error) {
      if (error instanceof PaperTestPrintError && !error.message.startsWith(`${context}:`)) throw new PaperTestPrintError(`${context}: ${error.message}`)
      throw error
    }
    y -= 10
  }
  questions.getPages().forEach((page, index) => text(page, `Form ${input.formId} - Questions - Page ${index + 1} of ${questions.getPageCount()}`, LEFT, 30, qFonts.regular, 9))
  const answer = await PDFDocument.create()
  const prefs = answer.catalog.getOrCreateViewerPreferences()
  prefs.setDuplex(Duplex.Simplex)
  prefs.setPrintScaling(PrintScaling.None)
  const aFonts = await fontsFor(answer)
  // Coordinates use PDF points measured from the lower-left corner of a Letter page.
  const answerPageMap: PaperAnswerPageMap[] = layouts.map((layout, i) => ({
    page: i + 1,
    regions: layout.rows.length ? layout.rows.map((row, rowIndex) => {
      const column = Math.floor(rowIndex / 15), rowY = 602 - (rowIndex % 15) * 32
      return { questionId: input.questions[row.index].id, kind: 'bubble' as const, x: 69 + column * 170, y: rowY - 6, width: (row.options - 1) * 21 + 12, height: BUBBLE_DIAMETER, optionCount: row.options }
    }) : layout.open.map(open => ({ questionId: input.questions[open.index].id, kind: 'written' as const, x: LEFT, y: 596 - (open.offset + open.count - 1) * 26, width: RIGHT - LEFT, height: open.count * 26, firstLine: open.start + 1, lineCount: open.count })),
  }))
  for (const booklet of input.bookletIds) for (let i = 0; i < layouts.length; i++) {
    const page = answer.addPage([WIDTH, HEIGHT])
    const code = `P1|${input.formId}|${booklet}|${i + 1}|${layouts.length}`
    let header = input.title
    try { aFonts.bold.encodeText(header) } catch { header = 'Test' }
    while (header.length && aFonts.bold.widthOfTextAtSize(header, 13) > RIGHT - LEFT) header = header.slice(0, -1)
    if (header !== input.title) header = `${header.slice(0, -3)}...`
    text(page, header, LEFT, 753, aFonts.bold, 13)
    text(page, `Form ${input.formId}   Booklet ${booklet}   Page ${i + 1} of ${layouts.length}`, LEFT, 735, aFonts.regular, 10)
    text(page, 'First name: __________________________   Last name: __________________________', LEFT, 714, aFonts.regular, 10)
    // pdfnative computes Code 128 checksums; draw its vector rectangles with pdf-lib.
    const bars = renderCode128(code, 0, 0, 400, 28)
    for (const match of bars.matchAll(/([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+) re f/g)) page.drawRectangle({ x: 106 + Number(match[1]), y: 664 + Number(match[2]), width: Number(match[3]), height: Number(match[4]), color: BLACK })
    text(page, code, 106, 650, aFonts.mono, 8)
    const layout = layouts[i]
    if (layout.rows.length) {
      text(page, 'Fill one circle completely for each question.', LEFT, 628, aFonts.bold, 10)
      layout.rows.forEach((row, rowIndex) => {
        const column = Math.floor(rowIndex / 15), rowY = 602 - (rowIndex % 15) * 32
        const base = 75 + column * 170
        text(page, `${row.index + 1}.`, base - 28, rowY - 3, aFonts.bold, 9)
        for (let option = 0; option < row.options; option++) {
          const x = base + option * 21
          page.drawCircle({ x, y: rowY, size: 6, borderColor: BLACK, borderWidth: 0.8 })
          text(page, String.fromCharCode(65 + option), x - 3, rowY + 9, aFonts.regular, 7)
        }
      })
    } else {
      for (const open of layout.open) {
        const top = 625 - open.offset * 26
        text(page, `Question ${open.index + 1} - written answer${open.start ? ' (continued)' : ''}`, LEFT, top, aFonts.bold, 11)
        for (let line = 0; line < open.count; line++) {
          const lineY = 596 - (open.offset + line) * 26
          page.drawLine({ start: { x: LEFT, y: lineY }, end: { x: RIGHT, y: lineY }, thickness: 0.5, color: GREY })
        }
      }
    }
  }
  return { questionsPdf: await questions.save(), answerBookletsPdf: await answer.save(), answerPageMap }
}
