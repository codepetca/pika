import { PDFDocument, StandardFonts, rgb as pdfRgb, type PDFFont, type PDFPage } from 'pdf-lib'
import { renderCode128 } from 'pdfnative'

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

type Fonts = { regular: PDFFont; bold: PDFFont; mono: PDFFont }
type Line = { text: string; font: keyof Fonts; size: number; indent: number }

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

// Supported Markdown is intentionally bounded: preserve code verbatim and reject
// constructs we cannot faithfully print instead of silently dropping content.
function markdownLines(source: string): Line[] {
  const out: Line[] = []
  let fenced = false
  for (const raw of source.replace(/\r\n?/g, '\n').split('\n')) {
    if (/^\s*```/.test(raw)) { fenced = !fenced; continue }
    if (fenced) { out.push({ text: raw.replace(/\t/g, '    '), font: 'mono', size: 9, indent: 12 }); continue }
    if (/!\[|\]\(|<\/?(?:div|span|p|img|a|table|script|style|br|strong|em)\b[^>]*>|^\s*\|/i.test(raw.replace(/`[^`]*`/g, ''))) throw new PaperTestPrintError('Images, links, HTML and tables cannot be printed yet')
    if (/^\s*~~~/.test(raw)) throw new PaperTestPrintError('Unsupported Markdown code fence')
    const heading = raw.match(/^\s{0,3}#{1,6}\s+(.+)$/)
    const bullet = raw.match(/^(\s*)([-*+] |\d+\. )(.*)$/)
    const text = heading ? heading[1] : bullet ? `${bullet[2]}${bullet[3]}` : raw
    // Inline code and emphasis are represented without delimiters; content stays literal.
    if ((text.match(/`/g)?.length ?? 0) % 2) throw new PaperTestPrintError('Unclosed inline code')
    const clean = text.split('`').map((part, index) => index % 2 ? part : part.replace(/\*\*([^*]+)\*\*/g, '$1')).join('')
    out.push({ text: clean, font: heading ? 'bold' : 'regular', size: heading ? 12 : 10, indent: bullet ? Math.min(bullet[1].length * 4 + 10, 50) : 0 })
  }
  if (fenced) throw new PaperTestPrintError('Unclosed Markdown code fence')
  return out
}

function wrap(line: Line, fonts: Fonts): Line[] {
  const font = fonts[line.font]
  const max = RIGHT - LEFT - line.indent
  const result: Line[] = []
  let rest = line.text
  // Check encoding up front: pdf-lib's standard fonts reject unsupported glyphs.
  try { font.encodeText(rest) } catch { throw new PaperTestPrintError('Content contains characters unsupported by the printable font') }
  if (!rest) return [line]
  while (rest.length) {
    let low = 0, high = Math.min(rest.length, 1024)
    while (low < high) {
      const mid = Math.ceil((low + high) / 2)
      if (font.widthOfTextAtSize(rest.slice(0, mid), line.size) <= max) low = mid
      else high = mid - 1
    }
    let end = low
    if (!end) throw new PaperTestPrintError('Content cannot fit on a printable line')
    if (end < rest.length && line.font !== 'mono') {
      const space = rest.lastIndexOf(' ', end)
      if (space > 0) end = space + 1
    }
    result.push({ ...line, text: rest.slice(0, end) })
    rest = rest.slice(end)
  }
  return result
}

async function fontsFor(pdf: PDFDocument): Promise<Fonts> {
  return { regular: await pdf.embedFont(StandardFonts.Helvetica), bold: await pdf.embedFont(StandardFonts.HelveticaBold), mono: await pdf.embedFont(StandardFonts.Courier) }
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
  const nextPage = () => { qPage = questions.addPage([WIDTH, HEIGHT]); y = HEIGHT - 50 }
  const write = (lines: Line[]) => {
    for (const line of lines.flatMap(item => wrap(item, qFonts))) {
      if (y < 55) nextPage()
      text(qPage, line.text, LEFT + line.indent, y, qFonts[line.font], line.size)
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
    write([{ text: `${index + 1}. (${q.points} ${q.points === 1 ? 'mark' : 'marks'})`, font: 'bold', size: 11, indent: 0 }, ...markdownLines(q.text)])
    if (q.questionType === 'multiple_choice') q.options.forEach((option, i) => {
      if (y < 80) nextPage()
      const lines = markdownLines(option).map(line => ({ ...line, indent: line.indent + 12 }))
      lines[0] = { ...lines[0], text: `${String.fromCharCode(65 + i)}. ${lines[0].text}` }
      write(lines)
    })
    y -= 10
  })
  for (const reference of input.references ?? []) {
    if (!reference.title.trim()) throw new PaperTestPrintError('Reference title is required')
    write([{ text: `Reference: ${reference.title}`, font: 'bold', size: 13, indent: 0 }, ...markdownLines(reference.content)])
    y -= 10
  }
  questions.getPages().forEach((page, index) => text(page, `Questions - Page ${index + 1} of ${questions.getPageCount()}`, LEFT, 30, qFonts.regular, 9))
  const answer = await PDFDocument.create()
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
