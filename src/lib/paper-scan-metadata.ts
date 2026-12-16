export type PaperScanMetadata = { url: string; page_count: number
  questions?: { question_id: string; question_text: string; options: string[] }[]
}

export type TeacherPaperMetadata = PaperScanMetadata | { changed: true } | { retired: true; questions: NonNullable<PaperScanMetadata['questions']> }

/** Students can read ordinary results without a scan. Teachers must distinguish
 * a confirmed absence from a failure to check which wording was printed. */
export function loadPaperScanMetadata(url: string): Promise<PaperScanMetadata | null>
export function loadPaperScanMetadata(url: string, teacherPreview: true, responseIds?: string): Promise<TeacherPaperMetadata | null>
export async function loadPaperScanMetadata(url: string, teacherPreview = false, responseIds?: string): Promise<TeacherPaperMetadata | null> {
  try {
    const headers = new Headers({ 'X-Pika-Scan-Viewer': '1' })
    if (teacherPreview && responseIds !== undefined) {
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(responseIds))
      headers.set('X-Pika-Response-Set', Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join(''))
    }
    const response = teacherPreview
      ? await fetch(url, { headers, cache: 'no-store' })
      : await fetch(url)
    if (teacherPreview && response.status === 409 && (await response.json()).changed === true) return { changed: true }
    if (!response.ok) throw new Error('Scan lookup failed')
    const data = await response.json()
    const scan = data?.paper_scan
    if (teacherPreview && scan !== null && (!scan?.url || !Number.isInteger(scan.page_count) || scan.page_count < 1)) {
      throw new Error('Incomplete scan metadata')
    }
    if (teacherPreview && scan === null && data.printed_questions !== undefined) {
      return { retired: true, questions: data.printed_questions }
    }
    return scan ?? null
  } catch (error) {
    if (teacherPreview) throw error
    return null
  }
}

// Never infer online-only from a setting loaded before the selected submission.
// A fresh negative check keeps an online Test usable during a scan outage.
export async function confirmOnlineOnly(testId: string): Promise<boolean> {
  try {
    const response = await fetch(`/api/teacher/tests/${encodeURIComponent(testId)}/paper/review`, { cache: 'no-store' })
    return response.ok && (await response.json())?.has_paper === false
  } catch {
    return false
  }
}
