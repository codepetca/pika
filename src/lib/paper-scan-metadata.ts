export type PaperScanMetadata = { url: string; page_count: number
  questions?: { question_id: string; question_text: string; options: string[] }[]
}

/** Scan availability is optional and must never block the normal results view. */
export async function loadPaperScanMetadata(url: string, teacherPreview = false): Promise<PaperScanMetadata | null> {
  try {
    const response = teacherPreview
      ? await fetch(url, { headers: { 'X-Pika-Scan-Viewer': '1' }, cache: 'no-store' })
      : await fetch(url)
    if (!response.ok) return null
    const data = await response.json()
    return data?.paper_scan ?? null
  } catch {
    return null
  }
}
