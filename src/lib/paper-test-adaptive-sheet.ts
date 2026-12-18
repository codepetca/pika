import { fill, grayscale, rectangle, setFillingColor, type PDFFont, type PDFPage } from 'pdf-lib'
import qrcode from 'qrcode-generator'
import { PAPER_GRID_BUBBLE_RADIUS, PAPER_GRID_LEFT, PAPER_GRID_QR, PAPER_GRID_WIDTH, type PaperBubblePage } from '@/lib/paper-grid'

const BASE64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
const RIGHT = PAPER_GRID_LEFT + PAPER_GRID_WIDTH
const BLACK = grayscale(0)
type Fonts = { regular: PDFFont; bold: PDFFont }

/** All pages of one issued form share an encoding and header layout. */
export function hasCompactPaperSheetIds(formId: string, bookletIds: string[]): boolean {
  return formId.length === 12 && /^[A-Za-z0-9_-]{12}$/.test(formId)
    && bookletIds.every(id => id.length === 3 && /^[0-9]{3}$/.test(id) && id !== '000')
}

/** A paper label only. Scanning and storage use the full, case-sensitive form ID. */
export function printedFormLabel(formId: string): string {
  return formId.replace(/[-_]/g, '').slice(0, 4).toUpperCase().padEnd(4, 'X')
}

function compactPayload(formId: string, booklet: string, page: number, count: number): string {
  let form = BigInt(0)
  for (const char of formId) form = (form << BigInt(6)) | BigInt(BASE64URL.indexOf(char))
  return `1${form.toString().padStart(22, '0')}${booklet}${String(page).padStart(3, '0')}${String(count).padStart(3, '0')}`
}

function text(page: PDFPage, value: string, x: number, y: number, font: PDFFont, size: number, align = 0, gray = 0) {
  page.drawText(value, { x: x - font.widthOfTextAtSize(value, size) * align, y: page.getHeight() - y, font, size, color: grayscale(gray) })
}

function line(page: PDFPage, x: number, y: number, width: number, height = 0, thickness = 0.7, gray = 0) {
  const top = page.getHeight()
  page.drawLine({ start: { x, y: top - y }, end: { x: x + width, y: top - y - height }, thickness, color: grayscale(gray) })
}

function fit(value: string, font: PDFFont, size: number, width: number): string {
  if (font.widthOfTextAtSize(value, size) <= width) return value
  let prefix = value
  while (font.widthOfTextAtSize(`${prefix}…`, size) > width) prefix = prefix.slice(0, -1)
  return `${prefix.trimEnd()}…`
}

function drawQr(page: PDFPage, value: string) {
  const qr = qrcode(1, 'M')
  qr.addData(value, 'Numeric')
  qr.make()
  const count = qr.getModuleCount()
  const { x, y, size } = PAPER_GRID_QR
  const moduleWidth = size / count
  const rectangles = []
  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      if (qr.isDark(row, col)) {
        rectangles.push(rectangle(x + col * moduleWidth, page.getHeight() - y - (row + 1) * moduleWidth, moduleWidth, moduleWidth))
      }
    }
  }
  page.pushOperators(setFillingColor(BLACK), ...rectangles, fill())
}

export function drawAdaptivePaperSheetChrome(page: PDFPage, fonts: Fonts, title: string, formId: string, booklet: string, pageNumber: number, count: number) {
  const displayTitle = title.trim().replace(/\s+/g, ' ')
  // Keep the course code intact inside the scanner's fixed title area.
  const courseCode = displayTitle.match(/^[A-Z]{3}[1-4][A-Z]\b/i)?.[0]
  const shortTitle = fit(courseCode ?? displayTitle, fonts.bold, 13, 49)
  text(page, shortTitle, PAPER_GRID_LEFT, 50.5, fonts.bold, 13)
  text(page, 'First', 89, 50.5, fonts.regular, 10.5)
  line(page, 113, 52, 80)
  text(page, 'Last', 202, 50.5, fonts.regular, 10.5)
  line(page, 225, 52, 86)
  text(page, 'ID', 323, 50.5, fonts.regular, 10.5)
  line(page, 338, 36.5, 114)
  line(page, 338, 56.5, 114)
  for (let box = 0; box <= 9; box++) line(page, 338 + box * 114 / 9, 36.5, 0, 20)
  const bookletCenter = (452 + PAPER_GRID_QR.x) / 2
  // Keep wide labels and three-digit page counts clear of the ID grid and QR.
  const bookletLine = (value: string, y: number, font: PDFFont, maxSize: number) => {
    const size = Math.min(maxSize, 60 / font.widthOfTextAtSize(value, 1))
    text(page, value, bookletCenter, y, font, size, 0.5)
  }
  bookletLine(`${printedFormLabel(formId)}-${booklet}`, 44, fonts.bold, 13)
  bookletLine(`Page ${pageNumber} of ${count}`, 58, fonts.regular, 10)
  drawQr(page, compactPayload(formId, booklet, pageNumber, count))
  line(page, PAPER_GRID_LEFT, 73, PAPER_GRID_WIDTH, 0, 0.7, 0.25)
  text(page, fit(displayTitle, fonts.regular, 8, 410), PAPER_GRID_LEFT, 766, fonts.regular, 8, 0, 0.35)
  text(page, 'Letter    /    Print at 100%', RIGHT, 766, fonts.regular, 8, 1, 0.35)
}

function pageChoices(rows: PaperBubblePage['grid']['rows']): string {
  const labels = rows[0].labels
  if (rows.every(row => row.labels === 'TF' || row.labels === 'FT')) return 'True or false'
  if (rows.every(row => row.labels === labels)) return `A–${labels.at(-1)}`
  return 'Mixed'
}

export function drawAdaptivePaperBubbles(page: PDFPage, fonts: Fonts, layout: PaperBubblePage, questionNumbers: ReadonlyMap<string, number>) {
  const rows = layout.grid.rows
  const count = `${rows.length} ${rows.length === 1 ? 'question' : 'questions'}`
  text(page, 'Fill one circle completely for each question.', PAPER_GRID_LEFT, 91, fonts.bold, 10.5)
  text(page, `${count}    /    ${pageChoices(rows)}`, RIGHT, 91, fonts.regular, 10, 1, 0.25)
  const columns = Math.ceil(rows.length / layout.rowsPerColumn)
  for (let column = 1; column < columns; column++) {
    line(page, PAPER_GRID_LEFT + column * layout.columnWidth, 105, 0, Math.min(641, layout.rowsPerColumn * layout.rowPitch), 0.5, 0.79)
  }
  for (const [index, row] of rows.entries()) {
    const rowInColumn = index % layout.rowsPerColumn
    if (rowInColumn > 0 && rowInColumn % 5 === 0) {
      line(page, row.x - 33, row.y - 4.4 - layout.rowPitch / 2, layout.groupWidth - 19, 0, 0.45, 0.72)
    }
    text(page, `${questionNumbers.get(row.questionId)}.`, row.x - 14, row.y + 3.3, fonts.bold, 9.5, 1)
    for (const [option, label] of [...row.labels].entries()) {
      const x = row.x + option * row.step
      text(page, label, x, row.y - 7.5, fonts.regular, 7.3, 0.5)
      page.drawCircle({ x, y: page.getHeight() - row.y, size: PAPER_GRID_BUBBLE_RADIUS, borderColor: BLACK, borderWidth: 0.8 })
    }
  }
}
