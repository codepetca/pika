import {
  dictGetName, getMaxInflateOutputSize, isDict, openPdf, setMaxInflateOutputSize, type PdfValue,
} from 'pdfnative'
import { PAPER_SCAN_MAX_PAGES } from '@/lib/paper-scan'

/** Inspect the page tree before pdfnative flattens it. The count printed in a
 * PDF's tree is advisory. Budget work against the actual reachable pages. */
export function openPaperScanPdf(bytes: Uint8Array) {
  const previous = getMaxInflateOutputSize()
  try {
    setMaxInflateOutputSize(Math.min(previous, 16 * 1024 * 1024))
    const reader = openPdf(bytes)
    if (reader.encryption) throw new Error('Unlock the PDF before importing it.')
    const root = reader.getCatalog().get('Pages')
    const invalid = () => new Error('Choose a PDF with a readable page tree.')
    if (!root) throw invalid()
    const pending: Array<{ value: PdfValue; depth: number }> = [{ value: root, depth: 0 }]
    const seen = new Set<PdfValue>()
    let pageCount = 0
    while (pending.length) {
      const { value, depth } = pending.pop()!
      const node = reader.resolveValue(value)
      if (!isDict(node) || depth > 40 || seen.has(node)) throw invalid()
      seen.add(node)
      if (dictGetName(node, 'Type') === 'Page') {
        if (++pageCount > PAPER_SCAN_MAX_PAGES) throw new Error(`Choose a PDF with at most ${PAPER_SCAN_MAX_PAGES} pages.`)
      } else {
        const children = node.get('Kids')
        if (!Array.isArray(children) || children.length + pending.length + seen.size > 3 * PAPER_SCAN_MAX_PAGES) {
          throw invalid()
        }
        for (const child of children) pending.push({ value: child, depth: depth + 1 })
      }
    }
    if (!pageCount) throw invalid()
    return { reader, pageCount }
  } finally {
    setMaxInflateOutputSize(previous)
  }
}
