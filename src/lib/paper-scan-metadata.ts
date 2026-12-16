export type PaperScanMetadata = { url: string; page_count: number
  questions?: { question_id: string; question_text: string; options: string[] }[]
}

/** Students can read ordinary results without a scan. Teachers must distinguish
 * a confirmed absence from a failure to check which wording was printed. */
export async function loadPaperScanMetadata(url: string, teacherPreview = false): Promise<PaperScanMetadata | null> {
  try {
    const response = teacherPreview
      ? await fetch(url, { headers: { 'X-Pika-Scan-Viewer': '1' }, cache: 'no-store' })
      : await fetch(url)
    if (!response.ok) throw new Error('Scan lookup failed')
    const data = await response.json()
    const scan = data?.paper_scan
    if (teacherPreview && scan !== null && (!scan?.url || !Number.isInteger(scan.page_count) || scan.page_count < 1)) {
      throw new Error('Incomplete scan metadata')
    }
    return scan ?? null
  } catch (error) {
    if (teacherPreview) throw error
    return null
  }
}
