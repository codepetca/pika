import { describe, expect, it, vi } from 'vitest'
import { getPaperScanContext, getPaperScanBatch, preparePaperScanUpload, updatePaperScanBatch, deletePaperScanBatch, type PaperScanAccess } from '@/lib/server/paper-scan-store'

const actorId='ab350000-0000-4000-8000-000000000001'
const testId='ab350000-0000-4000-8000-000000000020'
const batchId='ab350000-0000-4000-8000-000000000030'
const metadata={id:batchId,sha256:'a'.repeat(64),pageCount:1,version:2,createdAt:'2026-12-12T10:00:00Z',updatedAt:'2026-12-12T10:00:00Z'}
function fixture(data:unknown,error:unknown=null) {
  const rpc=vi.fn().mockResolvedValue({data,error})
  const access={actorId,testId,actorMode:'shared',supabase:{rpc}} as unknown as PaperScanAccess
  return {access,rpc}
}
describe('paper scan persistence boundary',()=>{
  it('passes the current actor mode and only exposes the limited context DTO',async()=>{
    const context={forms:[{code:'SCANFORM0001',copies:2,pageCount:1}],roster:[{id:actorId,name:'Synthetic Learner'}],batches:[metadata]}
    const {access,rpc}=fixture(context)
    expect(await getPaperScanContext(access)).toEqual(context)
    expect(rpc).toHaveBeenCalledWith('paper_scan_intake_v1',{p_actor_id:actorId,p_actor_mode:'shared',p_test_id:testId,p_operation:'context',p_input:{}})
  })
  it('fails closed when source keys or a storage path appear in a context response',async()=>{
    const {access}=fixture({forms:[],roster:[],batches:[],source:{answerKey:'secret'}})
    await expect(getPaperScanContext(access)).rejects.toMatchObject({statusCode:503})
  })
  it('round-trips evidence and numeric booklet resolutions without a source snapshot',async()=>{
    const batch={...metadata,storagePath:testId+'/'+metadata.sha256+'/'+batchId+'.pdf',pages:[{ordinal:1,barcode:'P1|SCANFORM0001|001|1|1',name:null}],resolutions:[{kind:'student',form:'SCANFORM0001',booklet:1,studentId:actorId}]}
    const {access}=fixture(batch)
    expect(await getPaperScanBatch({...access,batchId})).toEqual(batch)
  })
  it.each(['other-test','other-hash'])('rejects a signed-upload target scoped to %s',async defect=>{
    const path=(defect==='other-test'?actorId:testId)+'/'+(defect==='other-hash'?'b'.repeat(64):metadata.sha256)+'/'+batchId+'.pdf'
    const {access}=fixture({path,uploaded:false})
    await expect(preparePaperScanUpload({...access,sha256:metadata.sha256,byteSize:100})).rejects.toMatchObject({statusCode:503})
  })
  it.each(['other-test','other-hash'])('rejects a batch whose private path points to %s',async defect=>{
    const storagePath=(defect==='other-test'?actorId:testId)+'/'+(defect==='other-hash'?'b'.repeat(64):metadata.sha256)+'/'+batchId+'.pdf'
    const {access}=fixture({...metadata,storagePath,pages:[{ordinal:1,barcode:null,name:null}],resolutions:[]})
    await expect(getPaperScanBatch({...access,batchId})).rejects.toMatchObject({statusCode:503})
  })
  it('passes the expected version and maps concurrent-save rejection to409',async()=>{
    const {access,rpc}=fixture(null,{code:'PT409',message:'private database details'})
    await expect(updatePaperScanBatch({...access,batchId,expectedVersion:1,resolutions:[]})).rejects.toMatchObject({statusCode:409})
    expect(rpc.mock.calls[0][1].p_input).toEqual({batchId,expectedVersion:1,resolutions:[]})
  })
  it('does not disclose an unavailable cross-owner batch',async()=>{
    const {access}=fixture(null,{code:'PT403',message:'sensitive query'})
    await expect(getPaperScanBatch({...access,batchId})).rejects.toMatchObject({statusCode:403})
  })
  it('routes explicit packet removal through the same authorized transaction',async()=>{
    const {access,rpc}=fixture({deleted:true})
    expect(await deletePaperScanBatch({...access,batchId})).toEqual({deleted:true})
    expect(rpc.mock.calls[0][1]).toMatchObject({p_operation:'delete',p_input:{batchId}})
    await deletePaperScanBatch({...access,batchId},true)
    expect(rpc.mock.calls[1][1]).toMatchObject({p_operation:'delete',p_input:{batchId,retireImported:true}})
  })
})
