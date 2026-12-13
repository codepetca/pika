import { createHash } from 'node:crypto'
import { openPaperScanPdf } from '@/lib/paper-scan-pdf'
import { storeVerifiedPaperPageIndex } from '@/lib/server/paper-scan-page-ranges'
import { ApiError } from '@/lib/api-error'
import { buildPaperScanReview, canResolveScan, canUndoScanDecision, type PaperScanPageEvidence, type ScanAction } from '@/lib/paper-scan'
import { assertDirectUploadMatchesReservation, createManagedUploadAuthorization } from '@/lib/server/direct-storage-delivery'
import {
  getPaperScanBatch, getPaperScanContext, PAPER_SCAN_BUCKET, preparePaperScanUpload,
  savePaperScanBatch, updatePaperScanBatch, type PaperScanAccess,
} from '@/lib/server/paper-scan-store'

type BatchAccess = PaperScanAccess & { batchId: string }
type Upload = { hash: string; size: number }

export async function preparePaperScan(access: PaperScanAccess, upload: Upload) {
  const context = await getPaperScanContext(access)
  const existing = context.batches.find(batch => batch.sha256 === upload.hash)
  if (existing) return { batchId: existing.id, uploadUrl: null }
  if (!context.forms.length) throw new ApiError(409, 'Print answer sheets for this Test before importing a scan.')

  const reserved = await preparePaperScanUpload({ ...access, sha256: upload.hash, byteSize: upload.size })
  if (reserved.uploaded) return { batchId: null, uploadUrl: null }
  const { signedUrl } = await createManagedUploadAuthorization({
    supabase: access.supabase, bucket: PAPER_SCAN_BUCKET, path: reserved.path,
  })
  return { batchId: null, uploadUrl: signedUrl }
}

export function verifyPaperScanBytes(bytes: Uint8Array, upload: Upload, pageCount: number) {
  if (bytes.byteLength !== upload.size || createHash('sha256').update(bytes).digest('hex') !== upload.hash) {
    throw new ApiError(422, 'The uploaded file differs from the selected PDF. Choose the file again.')
  }
  let count = 0
  try {
    count = openPaperScanPdf(bytes).pageCount
  } catch {
    // Parsing errors may contain document text. Return a content-free error below.
  }
  if (!count || count !== pageCount) throw new ApiError(422, 'Use an unlocked PDF with a reading for every page.')
}

export async function acceptPaperScan(access: PaperScanAccess, upload: Upload & { pages: PaperScanPageEvidence[] }) {
  const context = await getPaperScanContext(access)
  const existing = context.batches.find(batch => batch.sha256 === upload.hash)
  if (existing) return buildPaperScanReview(await getPaperScanBatch({ ...access, batchId: existing.id }), context)

  // The browser reads pixels locally. Only a verified immutable upload can
  // back these teacher-supplied observations. No student response is created.
  const reservation = await preparePaperScanUpload({ ...access, sha256: upload.hash, byteSize: upload.size })
  if (!reservation.uploaded) throw new ApiError(409, 'The scan upload expired or is incomplete. Choose the PDF again.')
  const path = reservation.path
  await assertDirectUploadMatchesReservation({
    supabase: access.supabase, bucket: PAPER_SCAN_BUCKET, path,
    expectedByteSize: upload.size, expectedContentType: 'application/pdf',
  })
  const { data, error } = await access.supabase.storage.from(PAPER_SCAN_BUCKET).download(path)
  if (error || !data) throw new ApiError(503, 'The uploaded scan could not be read. Retry the import.')
  const bytes = new Uint8Array(await data.arrayBuffer())
  verifyPaperScanBytes(bytes, upload, upload.pages.length)
  const batch = await savePaperScanBatch({ ...access, sha256: upload.hash, storagePath: path, pages: upload.pages })
  await storeVerifiedPaperPageIndex({ ...access, storagePath: path, sha256: upload.hash }, bytes)
  return buildPaperScanReview(batch, context)
}

export async function loadPaperScanReview(access: BatchAccess) {
  const [context, batch] = await Promise.all([getPaperScanContext(access), getPaperScanBatch(access)])
  return buildPaperScanReview(batch, context)
}

export async function resolvePaperScan(access: BatchAccess, input: { version: number; action: ScanAction }) {
  const [context, batch] = await Promise.all([getPaperScanContext(access), getPaperScanBatch(access)])
  const review = buildPaperScanReview(batch, context)
  const action = input.action
  const allowed = action.kind === 'undo' ? canUndoScanDecision(review, action.index) : canResolveScan(review, context, action)
  if (batch.version !== input.version || !allowed) {
    throw new ApiError(409, 'This scan or its roster changed. Reopen the batch to review the current pages.')
  }
  // Imported decisions stay with their receipt after roster removal. Drop stale
  // unimported decisions so a teacher can correct the remaining booklets.
  const previous = batch.resolutions.filter((decision, index) => {
    if (action.kind === 'undo' && index === action.index) return false
    if (decision.kind === 'student') {
      if (batch.importedBooklets?.some(receipt => receipt.form === decision.form &&
        receipt.booklet === decision.booklet && receipt.studentId === decision.studentId)) return true
      return context.roster.some(student => student.id === decision.studentId) &&
        !(action.kind === 'student' && action.form === decision.form && action.booklet === decision.booklet)
    }
    // Locating a previously unreadable page changes the set of candidates.
    // An earlier choice must not silently discard this newly identified copy.
    if (action.kind === 'locate' && (decision.kind === 'duplicate' || decision.kind === 'missing')) {
      return decision.form !== action.form || decision.booklet !== action.booklet || decision.page !== action.page
    }
    return true
  })
  const updated = await updatePaperScanBatch({
    ...access, expectedVersion: input.version, resolutions: action.kind === 'undo' ? previous : [...previous, action],
  })
  return buildPaperScanReview(updated, context)
}
