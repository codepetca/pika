import { createHash } from 'node:crypto'
import { PDFDocument } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import { verifyPaperScanBytes } from '@/lib/server/paper-scan-intake'

describe('scan file verification before staging page readings', () => {
  it('ties every observation to the physical pages and bytes of the reserved PDF', async () => {
    const document = await PDFDocument.create()
    document.addPage()
    document.addPage()
    const bytes = await document.save()
    const receipt = { hash: createHash('sha256').update(bytes).digest('hex'), size: bytes.length }
    expect(() => verifyPaperScanBytes(bytes, receipt, 2)).not.toThrow()
    expect(() => verifyPaperScanBytes(bytes, receipt, 1)).toThrow(/every page/)
    expect(() => verifyPaperScanBytes(bytes, { ...receipt, hash: '0'.repeat(64) }, 2)).toThrow(/differs/)
    expect(() => verifyPaperScanBytes(bytes, { ...receipt, size: 1 }, 2)).toThrow(/differs/)
  })
})
