/** Immutable bubble centers, in Letter PDF points from the top-left corner. */
export type PaperGrid = {
  version: 2
  rows: Array<{ questionId: string; x: number; y: number; step: number; labels: string }>
}

export const PAPER_GRID_BUBBLE_RADIUS = 4.375
export const PAPER_GRID_QR = { x: 530.98, y: 31.73, size: 30.33 } as const
export const PAPER_GRID_LEFT = 34
export const PAPER_GRID_WIDTH = 544

const OPTION_STEP = 18
const FIRST_ROW_Y = 122
const LAST_ROW_Y = 736.4

type BubbleQuestion = { questionId: string; labels: string }
export type PaperBubblePage = {
  grid: PaperGrid
  rowsPerColumn: number
  rowPitch: number
  columnWidth: number
  groupWidth: number
}

export function paperChoiceLabels(options: string[]): string {
  if (options.length === 2) {
    const [first, second] = options.map(option => option.trim().toLowerCase())
    if (first === 'true' && second === 'false') return 'TF'
    if (first === 'false' && second === 'true') return 'FT'
  }
  return 'ABCDEF'.slice(0, options.length)
}

function bubblePage(questions: BubbleQuestion[]): PaperBubblePage {
  const columns = questions.length <= 10 ? 1 : questions.length <= 40 ? 2 : questions.length <= 75 ? 3 : 4
  const rowsPerColumn = Math.ceil(questions.length / columns)
  const rowPitch = Math.min(34, (LAST_ROW_Y - FIRST_ROW_Y) / Math.max(1, rowsPerColumn - 1))
  const columnWidth = PAPER_GRID_WIDTH / columns
  const sixChoices = questions.some(row => row.labels.length === 6)
  const groupWidth = sixChoices ? 154 : 136
  const origin = PAPER_GRID_LEFT + (columnWidth - groupWidth) / 2 + 42.5
  const rows = questions.map((question, index) => ({
    ...question,
    x: origin + columnWidth * Math.floor(index / rowsPerColumn),
    y: FIRST_ROW_Y + rowPitch * (index % rowsPerColumn),
    step: OPTION_STEP,
  }))
  return { grid: { version: 2, rows }, rowsPerColumn, rowPitch, columnWidth, groupWidth }
}

export function layoutPaperBubblePages(questions: BubbleQuestion[]): PaperBubblePage[] {
  const pages: PaperBubblePage[] = []
  for (let index = 0; index < questions.length;) {
    const candidates = questions.slice(index, index + 100)
    const sixChoiceIndex = candidates.findIndex(row => row.labels.length === 6)
    // Four columns fit up to five options. Keep the longest ordered prefix
    // that fits, with no more than 25 rows per column.
    const limit = sixChoiceIndex === -1 ? 100 : Math.max(75, sixChoiceIndex)
    const sheet = candidates.slice(0, limit)
    pages.push(bubblePage(sheet))
    index += sheet.length
  }
  return pages
}
