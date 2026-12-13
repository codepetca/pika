export interface PaperScanGridRow {
  questionId: string
  x: number
  y: number
  dx: number
  dy: number
  r: number
}

/** Placement metadata is untrusted; answers and marks always come from results. */
export function parsePaperScanGrid(header: string | null, optionCounts: ReadonlyMap<string, number>): PaperScanGridRow[] {
  if (!header || header.length > 50000) return []
  try {
    const rows: unknown = JSON.parse(header)
    if (!Array.isArray(rows) || rows.length > optionCounts.size) return []
    const seen = new Set<string>()
    const parsed: PaperScanGridRow[] = []
    for (const row of rows) {
      if (!Array.isArray(row) || row.length !== 6) return []
      const [questionId, x, y, dx, dy, r] = row
      const count = typeof questionId === 'string' ? optionCounts.get(questionId) : undefined
      if (!count || seen.has(questionId) || ![x, y, dx, dy, r].every(Number.isSafeInteger) || r <= 0 || r > 10000) return []
      for (let i = 0; i < count; i++) {
        const cx = x + i * dx
        const cy = y + i * dy
        if (cx < 0 || cx > 10000 || cy < 0 || cy > 10000 || cx - r < 0 || cx + r > 10000) return []
      }
      seen.add(questionId)
      parsed.push({ questionId, x, y, dx, dy, r })
    }
    return parsed
  } catch {
    return []
  }
}
