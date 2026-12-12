export type PaperScanMetadata = { url: string; page_count: number }

/** Scan availability is optional and must never block the normal results view. */
export async function loadPaperScanMetadata(url: string): Promise<PaperScanMetadata | null> {
  try {
    const response = await fetch(url)
    if (!response.ok) return null
    const data = await response.json()
    return data?.paper_scan ?? null
  } catch {
    return null
  }
}
