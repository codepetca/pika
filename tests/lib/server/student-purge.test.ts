vi.mock('@/lib/server/repolight-decommission-database', () => ({ advanceReservedRepoLightCleanup: vi.fn().mockResolvedValue(true) }))
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  assertStudentPurgeOperationTarget,
  deleteStudentPurgeStorageObject,
  getStudentPurgeEnabledStudentIds,
  isMissingStudentPurgeSchemaError,
  runStudentPurgeSafetyNet,
  shouldRequeueStudentPurgeSafetyNet,
  startStudentPurge,
} from '@/lib/server/student-purge'

const serviceClient = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn(), storage: { from: vi.fn() } }))
vi.mock('@/lib/supabase', () => ({ getServiceRoleClient: vi.fn(() => serviceClient) }))

const status = {
  operation_id: '10000000-0000-4000-8000-000000000001',
  classroom_id: '20000000-0000-4000-8000-000000000001',
  status: 'deleting_objects' as const,
  retryable: true,
  error_code: null,
  attempt_count: 1,
  resource_counts: {},
  storage_object_counts: { pending: 1 },
  completed_at: null,
}

describe('student purge server boundaries', () => {
  afterEach(() => vi.clearAllMocks())

  it('reports a shared-paper-packet race as an actionable nonretryable409', async () => {
    serviceClient.rpc.mockResolvedValueOnce({data:null,error:{code:'55000',message:'paper_scan_packets_require_removal_before_student_purge'}})
    await expect(startStudentPurge({teacherId:'teacher',classroomId:'classroom',studentId:'student',operationId:'operation',
      confirmation:'student@example.invalid',expectedSourceRevision:1,expectedStorageInventorySha256:'a'.repeat(64),expectedRelationalInventorySha256:'b'.repeat(64)}))
      .rejects.toMatchObject({code:'paper_scan_packets_require_removal_before_student_purge',status:409,retryable:false,
        message:expect.stringContaining('Remove paper scan batches')})
    expect(serviceClient.from).not.toHaveBeenCalled()
  })

  it('treats only missing schema/RPC errors as pre-migration compatibility', () => {
    expect(isMissingStudentPurgeSchemaError({ code: 'PGRST205' })).toBe(true)
    expect(isMissingStudentPurgeSchemaError({ code: '42P01' })).toBe(true)
    expect(isMissingStudentPurgeSchemaError({ code: 'PGRST202' })).toBe(true)
    expect(isMissingStudentPurgeSchemaError({ code: '42501' })).toBe(false)
  })

  it('keeps rollout absent when migration 123 has not been applied', async () => {
    serviceClient.from.mockReturnValue({
      select: vi.fn(() => ({ maybeSingle: vi.fn().mockResolvedValue({
        data: null, error: { code: 'PGRST205', message: 'missing' },
      }) })),
    })
    await expect(getStudentPurgeEnabledStudentIds('teacher', 'classroom', ['student']))
      .resolves.toEqual([])
  })

  it('allows only the exact canary triple', async () => {
    serviceClient.from.mockReturnValue({
      select: vi.fn(() => ({ maybeSingle: vi.fn().mockResolvedValue({ data: {
        rollout_mode: 'canary',
        canary_teacher_id: '10000000-0000-4000-8000-000000000001',
        canary_classroom_id: '20000000-0000-4000-8000-000000000001',
        canary_student_id: '30000000-0000-4000-8000-000000000001',
      }, error: null }) })),
    })
    await expect(getStudentPurgeEnabledStudentIds(
      '10000000-0000-4000-8000-000000000001',
      '20000000-0000-4000-8000-000000000001',
      ['30000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001'],
    )).resolves.toEqual(['30000000-0000-4000-8000-000000000001'])
  })

  it('deletes one exact leased object and accepts authoritative absence', async () => {
    const remove = vi.fn().mockResolvedValue({ error: { statusCode: 404, code: 'NoSuchKey' } })
    const storage = { from: vi.fn(() => ({ remove })) }
    await expect(deleteStudentPurgeStorageObject(
      storage,
      'submission-images',
      'classroom/student/image.png',
    )).resolves.toBeUndefined()
    expect(remove).toHaveBeenCalledWith(['classroom/student/image.png'])
  })

  it('authorizes a completed operation through its retained target binding', async () => {
    serviceClient.from.mockReturnValue({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          eq: vi.fn(() => ({
            maybeSingle: vi.fn().mockResolvedValue({
              data: {
                id: '10000000-0000-4000-8000-000000000001',
                classroom_id: '20000000-0000-4000-8000-000000000001',
                teacher_id: '40000000-0000-4000-8000-000000000001',
                student_id: null,
                student_binding_sha256: 'aa2ef9bbd3f18edd16cfb5ed18f70bacde1e55210357b136233644bbd8d72c64',
                status: 'completed', retryable: false, error_code: null,
                resource_counts: {}, attempt_count: 2, completed_at: '2026-08-12T12:00:00.000Z',
              },
              error: null,
            }),
          })),
        })),
      })),
    })

    await expect(assertStudentPurgeOperationTarget(
      '40000000-0000-4000-8000-000000000001',
      '10000000-0000-4000-8000-000000000001',
      '20000000-0000-4000-8000-000000000001',
      '30000000-0000-4000-8000-000000000001',
    )).resolves.toBeUndefined()
  })

  it('does not hot-loop failed or unadvanced operations', () => {
    expect(shouldRequeueStudentPurgeSafetyNet(status, true)).toBe(true)
    expect(shouldRequeueStudentPurgeSafetyNet(status, false)).toBe(false)
    expect(shouldRequeueStudentPurgeSafetyNet({
      ...status,
      status: 'failed',
      storage_object_counts: { failed: 1 },
    }, true)).toBe(false)
  })

  it('never selects provider-pending operations for the ordinary safety net', async () => {
    const selectStates = vi.fn(() => query)
    const query = { in: selectStates, or: vi.fn(() => query), order: vi.fn(() => query),
      limit: vi.fn().mockResolvedValue({ data: [], error: null }) }
    serviceClient.from.mockReturnValue({ select: vi.fn(() => query) })
    await expect(runStudentPurgeSafetyNet()).resolves.toEqual({ processed: 0, completed: 0, failed: 0 })
    expect(selectStates).toHaveBeenCalledWith('status', ['deleting_objects', 'finalizing', 'failed'])
    expect(serviceClient.rpc).not.toHaveBeenCalled()
    expect(serviceClient.storage.from).not.toHaveBeenCalled()
  })

  it('is a safe no-op before migration 123 exists', async () => {
    serviceClient.from.mockReturnValue({
      select: vi.fn(() => ({
        in: vi.fn(() => ({
          or: vi.fn(() => ({
            order: vi.fn(() => ({
              limit: vi.fn().mockResolvedValue({ data: null, error: { code: '42P01' } }),
            })),
          })),
        })),
      })),
    })
    await expect(runStudentPurgeSafetyNet()).resolves.toEqual({ processed: 0, completed: 0, failed: 0 })
    expect(serviceClient.storage.from).not.toHaveBeenCalled()
  })
})
