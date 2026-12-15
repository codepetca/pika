import { z } from 'zod'
import { ApiError } from '@/lib/api-error'
import { paperScanDecisionSchema, paperScanPageEvidenceSchema } from '@/lib/validations/paper-scan'
import type { PaperScanPageEvidence, ScanDecision } from '@/lib/paper-scan'
import type { getServiceRoleClient } from '@/lib/supabase'
import type { Json } from '@/types/database.generated'

export const PAPER_SCAN_BUCKET = 'paper-test-scans' as const
export interface PaperScanAccess {
  supabase: ReturnType<typeof getServiceRoleClient>
  testId: string
  actorId: string
  actorMode: 'existing' | 'shared'
  gradingRead?: boolean
}
const metadataSchema = z.object({
  id: z.string().uuid(), sha256: z.string().regex(/^[a-f0-9]{64}$/),
  pageCount: z.number().int().min(1).max(600), version: z.number().int().positive(),
  createdAt: z.string().datetime({offset:true}), updatedAt: z.string().datetime({offset:true}),
}).strict()
const importedBookletsSchema = z.array(z.object({
  form: z.string().regex(/^[\w-]{12}$/), booklet: z.number().int().min(1).max(100), studentId: z.string().uuid(),
}).strict()).max(600)
const batchSchema = metadataSchema.extend({ storagePath:z.string().regex(/^[a-f0-9-]{36}\/[a-f0-9]{64}\/[a-f0-9-]{36}\.pdf$/), pages:z.array(paperScanPageEvidenceSchema).min(1).max(600), resolutions:z.array(paperScanDecisionSchema).max(2400), importedBooklets:importedBookletsSchema.optional() }).strict()
const contextSchema = z.object({
  forms:z.array(z.object({code:z.string().regex(/^[\w-]{12}$/),copies:z.number().int().min(1).max(100),pageCount:z.number().int().min(1).max(600)}).strict()),
  roster:z.array(z.object({id:z.string().uuid(),name:z.string(),label:z.string().optional()}).strict()),
  batches:z.array(metadataSchema),
}).strict()
export type PaperScanBatch = z.infer<typeof batchSchema>
export type PaperScanContext = z.infer<typeof contextSchema>

async function command(access:PaperScanAccess, operation:'context'|'batch'|'grading_index'|'grading_batch'|'grading_context'|'prepare'|'save'|'update'|'delete', input:Json = {}) {
  const {data,error} = await access.supabase.rpc('paper_scan_intake_v1', {
    p_actor_id:access.actorId,p_actor_mode:access.actorMode,p_test_id:access.testId,p_operation:operation,p_input:input,
  })
  if (error) {
    if (error.code==='PT403') throw new ApiError(403,'You no longer have access to this Test.')
    if (error.code==='PT404') throw new ApiError(404,'Scan batch unavailable.')
    if (error.code==='PT409' && error.message==='paper_batch_has_submissions') {
      throw new ApiError(409,'This batch contains scans attached to saved tests. Confirm that you want to remove those scans.')
    }
    if (error.code==='PT409' && error.message==='paper_booklet_already_imported') {
      throw new ApiError(409,'This decision belongs to a booklet with saved marks and cannot be changed.')
    }
    if (error.code==='PT409') throw new ApiError(409,'The scan, Test, or roster changed. Reopen the scan review and try again.')
    if (error.code==='PT400') throw new ApiError(400,'Invalid scan request.')
    throw new ApiError(503,'Paper scans could not be saved or read. Please try again.')
  }
  return data
}
function decoded<T>(schema:z.ZodType<T>,value:unknown):T {
  const result=schema.safeParse(value)
  if (!result.success) throw new ApiError(503,'The paper scan record is unavailable. Please try again.')
  return result.data
}
function assertStorageScope(testId:string,sha256:string,path:string) {
  const [test,hash,file,...extra]=path.split('/')
  if (extra.length || test!==testId.toLowerCase() || hash!==sha256
    || !file?.endsWith('.pdf') || !z.string().uuid().safeParse(file.slice(0,-4)).success) {
    throw new ApiError(503,'The paper scan record is unavailable. Please try again.')
  }
}
function decodedBatch(access:PaperScanAccess & {batchId?:string;sha256?:string},value:unknown):PaperScanBatch {
  const batch=decoded(batchSchema,value)
  if ((access.batchId && batch.id!==access.batchId) || (access.sha256 && batch.sha256!==access.sha256)) {
    throw new ApiError(503,'The paper scan record is unavailable. Please try again.')
  }
  assertStorageScope(access.testId,batch.sha256,batch.storagePath)
  return batch
}

const gradingIndexSchema = contextSchema.extend({
  batches: z.array(batchSchema.pick({ id: true, version: true, pages: true, resolutions: true, importedBooklets: true })),
})
export async function getPaperGradingIndex(access: PaperScanAccess) {
  return decoded(gradingIndexSchema, await command(access, 'grading_index'))
}

export async function getPaperScanContext(access:PaperScanAccess):Promise<PaperScanContext> {
  return decoded(contextSchema,await command(access,access.gradingRead ? 'grading_context' : 'context'))
}
export async function getPaperScanBatch(access:PaperScanAccess & {batchId:string}):Promise<PaperScanBatch> {
  return decodedBatch(access,await command(access,access.gradingRead ? 'grading_batch' : 'batch',{batchId:access.batchId}))
}
/** Reserve immutable bytes before issuing a signed upload. Existing uploads may
 * be finished again; a committed hash always returns its original batch. */
export async function preparePaperScanUpload(access:PaperScanAccess & {sha256:string;byteSize:number}) {
  const upload=decoded(z.object({path:z.string(),uploaded:z.boolean()}).strict(),await command(access,'prepare',{sha256:access.sha256,byteSize:access.byteSize}))
  assertStorageScope(access.testId,access.sha256,upload.path)
  return upload
}
/** Caller verifies PDF bytes, digest and decoded page count before this write.
 * The transaction independently checks stored size/MIME, ownership and forms. */
export async function savePaperScanBatch(access:PaperScanAccess & {sha256:string;storagePath:string;pages:PaperScanPageEvidence[]}):Promise<PaperScanBatch> {
  assertStorageScope(access.testId,access.sha256,access.storagePath)
  return decodedBatch(access,await command(access,'save',{sha256:access.sha256,storagePath:access.storagePath,pages:access.pages.map(page=>({...page}))}))
}
export async function updatePaperScanBatch(access:PaperScanAccess & {batchId:string;expectedVersion:number;resolutions:ScanDecision[]}):Promise<PaperScanBatch> {
  return decodedBatch(access,await command(access,'update',{batchId:access.batchId,expectedVersion:access.expectedVersion,resolutions:access.resolutions.map(resolution=>({...resolution}))}))
}
/** Whole packets may contain several students. Removing one queues the existing
 * managed-storage cleanup, and never alters marks or online Test responses. */
export async function deletePaperScanBatch(access:PaperScanAccess & {batchId:string}, retireImported=false) {
  const input = retireImported ? {batchId:access.batchId,retireImported:true} : {batchId:access.batchId}
  return decoded(z.object({deleted:z.literal(true)}).strict(),await command(access,'delete',input))
}
