import { advanceReservedRepoLightCleanup } from '@/lib/server/repolight-decommission-database'
vi.mock('@/lib/server/repolight-decommission-database', () => ({ advanceReservedRepoLightCleanup: vi.fn().mockResolvedValue(true) }))
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  advanceClassroomPurge,
  startClassroomPurge,
  countClassroomStudents,
  deleteClassroomPurgeStorageObject,
  isMissingClassroomPurgeSchemaError,
  mergeClassroomPurgeResourceCounts,
  getClassroomPurgeStatus,
  runClassroomPurgeSafetyNet,
  shouldRequeueClassroomPurgeSafetyNet,
} from '@/lib/server/classroom-purge'

const serviceClient = vi.hoisted(() => ({
  from: vi.fn(),
  rpc: vi.fn(),
  storage: { from: vi.fn() },
}))

vi.mock('@/lib/supabase', () => ({
  getServiceRoleClient: vi.fn(() => serviceClient),
}))

const operation = {
  operation_id: 'b1800000-0000-4000-8000-000000000200',
  classroom_id: 'b1800000-0000-4000-8000-000000000010',
  status: 'deleting_objects' as const,
  retryable: null,
  error_code: null,
  attempt_count: 1,
  resource_counts: {},
  storage_object_counts: { pending: 1 },
  completed_at: null,
}

function storageAdapter(removeError?: unknown) {
  const remove = vi.fn().mockResolvedValue({ error: removeError || null })
  const from = vi.fn(() => ({ remove }))
  return { adapter: { from }, from, remove }
}

function operationListQuery(
  sourceRows: Array<Record<string, unknown>>,
  columns: string,
) {
  let rows = [...sourceRows]
  const selected = columns.split(',')
  const query = {
    eq: vi.fn((column: string, value: string) => {
      rows = rows.filter((row) => row[column] === value)
      return query
    }),
    in: vi.fn((column: string, values: string[]) => {
      rows = rows.filter((row) => values.includes(String(row[column])))
      return query
    }),
    or: vi.fn(() => {
      rows = rows.filter((row) => row.status !== 'failed' || row.retryable !== false)
      return query
    }),
    order: vi.fn(() => query),
    limit: vi.fn(async (count: number) => ({
      data: rows.slice(0, count).map((row) => Object.fromEntries(
        selected.map((column) => [column, row[column]]),
      )),
      error: null,
    })),
  }
  return query
}

describe('classroom purge helpers', () => {
  beforeEach(() => vi.clearAllMocks())

  it('accepts the exact leased paper scan bucket in the hot worker', async () => {
    const owner='b1800000-0000-4000-8000-000000000001'
    const query={eq:vi.fn(()=>query),maybeSingle:vi.fn().mockResolvedValue({data:{id:operation.operation_id,
      classroom_id:operation.classroom_id,teacher_id:owner,status:operation.status,retryable:null,error_code:null,
      resource_counts:{},attempt_count:1,completed_at:null,purge_scope:'hot_classroom'},error:null})}
    serviceClient.from.mockImplementation((table:string)=>table==='classroom_purge_operations'?{select:vi.fn(()=>query)}
      :{select:vi.fn(()=>({eq:vi.fn().mockResolvedValue({data:[],error:null})}))})
    const remove=vi.fn().mockResolvedValue({error:null})
    serviceClient.storage.from.mockReturnValue({remove})
    serviceClient.rpc.mockImplementation(async(name:string,args:Record<string,unknown>)=>({data:name==='claim_classroom_purge_object'
      ?[{id:'b1800000-0000-4000-8000-000000000101',operation_id:operation.operation_id,storage_bucket:'paper-test-scans',
        storage_path:'test/hash/reservation.pdf',lease_token:args.p_lease_token}]:true,error:null}))
    await expect(advanceClassroomPurge(owner,operation.operation_id)).resolves.toMatchObject({advanced:true})
    expect(serviceClient.storage.from).toHaveBeenCalledWith('paper-test-scans')
    expect(remove).toHaveBeenCalledWith(['test/hash/reservation.pdf'])
    expect(serviceClient.rpc).toHaveBeenCalledWith('complete_classroom_purge_object',expect.objectContaining({p_teacher_id:owner}))
  })
  it('never claims a file or finalizes while the reserved cleanup is pending', async () => {
    vi.mocked(advanceReservedRepoLightCleanup).mockResolvedValueOnce(false)
    const owner = 'b1800000-0000-4000-8000-000000000001'
    const query = { eq: vi.fn(() => query), maybeSingle: vi.fn().mockResolvedValue({ data: {
      id: operation.operation_id, classroom_id: operation.classroom_id, teacher_id: owner,
      status: operation.status, retryable: null, error_code: null, resource_counts: {},
      attempt_count: 1, completed_at: null, purge_scope: 'hot_classroom',
    }, error: null }) }
    serviceClient.from.mockImplementation((table: string) => table === 'classroom_purge_operations'
      ? { select: vi.fn(() => query) }
      : { select: vi.fn(() => ({ eq: vi.fn().mockResolvedValue({ data: [], error: null }) })) })
    await expect(advanceClassroomPurge(owner, operation.operation_id)).resolves.toMatchObject({ advanced: false, operation: { repolight_cleanup_pending: true } })
    expect(serviceClient.rpc).not.toHaveBeenCalled()
  })

  it('delegates confirmed hot admission and replay hashing to the same guarded SQL RPC', async () => {
    const replay = { eq: vi.fn(() => replay), maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }) }
    serviceClient.from.mockReturnValue({ select: vi.fn(() => replay) })
    serviceClient.rpc.mockResolvedValueOnce({ data: { ok: false, status: 400, error_code: 'confirmation_mismatch' }, error: null })
    await expect(startClassroomPurge({ teacherId: 'teacher', classroomId: operation.classroom_id,
      operationId: operation.operation_id, confirmation: 'bad confirmation', expectedSourceRevision: 7,
      expectedStorageInventorySha256: 'a'.repeat(64), expectedOperationalInventorySha256: 'b'.repeat(64),
    })).rejects.toMatchObject({ code: 'confirmation_mismatch' })
    expect(serviceClient.rpc).toHaveBeenCalledWith('reserve_repolight_hot_classroom_purge_v1', expect.objectContaining({ p_confirmation: 'bad confirmation', p_expected_source_revision: 7 }))
  })

  it('preserves valid uppercase UUIDs on the legacy operation read', async () => {
    const owner = 'b1800000-0000-4000-8000-000000000001'
    const query = { eq: vi.fn(() => query), maybeSingle: vi.fn().mockResolvedValue({ data: {
      id: operation.operation_id, classroom_id: operation.classroom_id, teacher_id: owner,
      status: operation.status, retryable: null, error_code: null, resource_counts: {},
      attempt_count: 1, completed_at: null, purge_scope: 'hot_classroom',
    }, error: null }) }
    serviceClient.from.mockReset().mockImplementation((table: string) => table === 'classroom_purge_operations'
      ? { select: vi.fn(() => query) }
      : { select: vi.fn(() => ({ eq: vi.fn().mockResolvedValue({ data: [], error: null }) })) })
    await expect(getClassroomPurgeStatus(owner.toUpperCase(), operation.operation_id.toUpperCase()))
      .resolves.toMatchObject({ operation_id: operation.operation_id })
  })
  it.each([
    { id: 'b1800000-0000-4000-8000-000000000299' },
    { teacher_id: 'b1800000-0000-4000-8000-000000000099' },
  ])('checks returned operation and actor identities before reading object progress %#', async patch => {
    const owner = 'b1800000-0000-4000-8000-000000000001'
    const query = { eq: vi.fn(() => query), maybeSingle: vi.fn().mockResolvedValue({ data: {
      id: operation.operation_id, classroom_id: operation.classroom_id, teacher_id: owner,
      status: operation.status, retryable: null, error_code: null, resource_counts: {},
      attempt_count: 1, completed_at: null, purge_scope: 'hot_classroom', ...patch,
    }, error: null }) }
    serviceClient.from.mockReset().mockReturnValue({ select: vi.fn(() => query) })
    await expect(getClassroomPurgeStatus(owner, operation.operation_id)).rejects.toMatchObject({ status: 404, code: 'purge_not_found' })
    expect(serviceClient.from).toHaveBeenCalledTimes(1)
    expect(serviceClient.from).not.toHaveBeenCalledWith('classroom_purge_objects')
  })

  it('counts roster-only invitations without double-counting joined students', () => {
    expect(countClassroomStudents({
      classroom_roster: [{ email: 'joined@example.com' }, { email: 'invited@example.com' }],
      classroom_enrollments: [{ student_id: 'student-1' }],
      entries: [{ student_id: 'student-1' }],
    }, [{ id: 'student-1', email: 'JOINED@example.com', role: 'student' }])).toBe(2)
  })

  it('unions former students and student actors across classroom resources', () => {
    expect(countClassroomStudents({
      classroom_roster: [{ email: 'current@example.com' }],
      classroom_enrollments: [{ student_id: 'current-student' }],
      assignment_docs: [{ student_id: 'former-student' }],
      announcement_reads: [{ user_id: 'announcement-student' }, { user_id: 'teacher' }],
      classroom_retired_assessment_record_actors: [
        { actor_id: 'retired-student', source_column: 'student_id' },
      ],
    }, [
      { id: 'current-student', email: 'current@example.com', role: 'student' },
      { id: 'former-student', email: 'former@example.com', role: 'student' },
      { id: 'announcement-student', email: 'reader@example.com', role: 'student' },
      { id: 'teacher', email: 'teacher@example.com', role: 'teacher' },
    ])).toBe(4)
  })

  it('includes archive and Gradex operational ledgers in the displayed record impact', () => {
    const counts = mergeClassroomPurgeResourceCounts(
      { classrooms: 1, assignment_docs: 4 },
      {
        classroom_archive_operations: 2,
        classroom_archive_object_upload_cleanup: 3,
        classroom_gradex_extracts: 1,
        classroom_gradex_extract_cleanup: 1,
      },
    )
    expect(Object.values(counts).reduce((total, count) => total + count, 0)).toBe(12)
  })

  it('requests removal of the one exact leased object', async () => {
    const mock = storageAdapter()
    await deleteClassroomPurgeStorageObject(
      mock.adapter,
      'assignment-artifacts',
      'teacher/classroom/submission.png',
    )
    expect(mock.from).toHaveBeenCalledWith('assignment-artifacts')
    expect(mock.remove).toHaveBeenCalledWith(['teacher/classroom/submission.png'])
  })

  it('treats authoritative missing-object evidence as idempotent success', async () => {
    const mock = storageAdapter({ statusCode: 404, code: 'NoSuchKey' })
    await expect(deleteClassroomPurgeStorageObject(
      mock.adapter,
      'classroom-archives',
      'teacher/classroom/archive.tar.gz',
    )).resolves.toBeUndefined()
  })

  it('surfaces provider errors for durable retry recording', async () => {
    const providerError = { statusCode: 503, code: 'service_unavailable' }
    const mock = storageAdapter(providerError)
    await expect(deleteClassroomPurgeStorageObject(
      mock.adapter,
      'gradex-analytics-extracts',
      'teacher/classroom/extract.tar.gz',
    )).rejects.toBe(providerError)
  })

  it('does not hot-loop a safety-net operation when no object was due', () => {
    expect(shouldRequeueClassroomPurgeSafetyNet(operation, false)).toBe(false)
    expect(shouldRequeueClassroomPurgeSafetyNet(operation, true)).toBe(true)
    expect(shouldRequeueClassroomPurgeSafetyNet({
      ...operation,
      status: 'failed',
      retryable: true,
      storage_object_counts: { failed: 1 },
    }, true)).toBe(false)
  })

  it('treats only missing pre-migration purge tables as a compatibility no-op', () => {
    expect(isMissingClassroomPurgeSchemaError({ code: 'PGRST205' })).toBe(true)
    expect(isMissingClassroomPurgeSchemaError({ code: '42P01' })).toBe(true)
    expect(isMissingClassroomPurgeSchemaError({ code: '42501' })).toBe(false)
    expect(isMissingClassroomPurgeSchemaError(null)).toBe(false)
  })

  it('does not touch legacy purge operations when migration 118 readiness is absent', async () => {
    serviceClient.from.mockImplementation((table: string) => {
      if (table === 'classroom_purge_settings') {
        return {
          select: vi.fn().mockResolvedValue({
            data: null,
            error: { code: 'PGRST205', message: 'table not found' },
          }),
        }
      }
      throw new Error(`Legacy purge table must not be queried: ${table}`)
    })

    await expect(runClassroomPurgeSafetyNet()).resolves.toEqual({
      processed: 0,
      completed: 0,
      failed: 0,
    })
    expect(serviceClient.from).toHaveBeenCalledTimes(1)
    expect(serviceClient.from).toHaveBeenCalledWith('classroom_purge_settings')
    expect(serviceClient.rpc).not.toHaveBeenCalled()
    expect(serviceClient.storage.from).not.toHaveBeenCalled()
  })

  it('rejects a cold operation at the shared hot status boundary', async () => {
    serviceClient.from.mockReset()
    serviceClient.from.mockImplementation((table: string) => ({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          eq: vi.fn(() => ({
            maybeSingle: vi.fn().mockResolvedValue({
              data: table === 'classroom_purge_operations' ? {
                id: operation.operation_id,
                classroom_id: operation.classroom_id,
                teacher_id: 'b1800000-0000-4000-8000-000000000001',
                status: operation.status,
                retryable: null,
                error_code: null,
                resource_counts: {},
                attempt_count: 1,
                completed_at: null,
                purge_scope: 'cold_classroom',
              } : null,
              error: null,
            }),
          })),
        })),
      })),
    }))

    await expect(getClassroomPurgeStatus(
      'b1800000-0000-4000-8000-000000000001',
      operation.operation_id,
    )).rejects.toMatchObject({ status: 404, code: 'purge_not_found' })
  })

  it('keeps pre-migration hot status reads compatible when purge_scope is absent', async () => {
    serviceClient.from.mockReset()
    const operationSelect = vi.fn((columns: string) => ({
      eq: vi.fn(() => ({
        eq: vi.fn(() => ({
          maybeSingle: vi.fn().mockResolvedValue(
            columns.includes('purge_scope')
              ? {
                data: null,
                error: { code: 'PGRST204', message: 'purge_scope column not found' },
              }
              : {
                data: {
                  id: operation.operation_id,
                  classroom_id: operation.classroom_id,
                  teacher_id: 'b1800000-0000-4000-8000-000000000001',
                  status: operation.status,
                  retryable: null,
                  error_code: null,
                  resource_counts: {},
                  attempt_count: 1,
                  completed_at: null,
                },
                error: null,
              },
          ),
        })),
      })),
    }))
    serviceClient.from.mockImplementation((table: string) => {
      if (table === 'classroom_purge_operations') return { select: operationSelect }
      if (table === 'classroom_purge_objects') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockResolvedValue({ data: [{ status: 'pending' }], error: null }),
          })),
        }
      }
      throw new Error(`Unexpected table: ${table}`)
    })

    await expect(getClassroomPurgeStatus(
      'b1800000-0000-4000-8000-000000000001',
      operation.operation_id,
    )).resolves.toMatchObject({
      operation_id: operation.operation_id,
      status: 'deleting_objects',
      storage_object_counts: { pending: 1 },
    })
    expect(operationSelect).toHaveBeenCalledTimes(2)
  })

  it('filters cold and terminal failures before limiting hot safety-net work', async () => {
    serviceClient.from.mockReset()
    serviceClient.rpc.mockReset()
    const teacherId = 'b1800000-0000-4000-8000-000000000001'
    const coldRows = Array.from({ length: 25 }, (_, index) => ({
      id: `c1800000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
      teacher_id: teacherId,
      status: 'failed',
      retryable: true,
      purge_scope: 'cold_classroom',
    }))
    const terminalHotRows = Array.from({ length: 25 }, (_, index) => ({
      id: `d1800000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
      teacher_id: teacherId,
      status: 'failed',
      retryable: false,
      purge_scope: 'hot_classroom',
    }))
    const retryableHot = {
      id: operation.operation_id,
      teacher_id: teacherId,
      status: 'failed',
      retryable: true,
      purge_scope: 'hot_classroom',
    }
    const listQuery = operationListQuery(
      [...coldRows, ...terminalHotRows, retryableHot],
      'id,teacher_id,status,retryable,purge_scope',
    )
    const listSelect = vi.fn(() => listQuery)
    serviceClient.from.mockImplementation((table: string) => {
      if (table === 'classroom_purge_settings') {
        return { select: vi.fn().mockResolvedValue({ data: [{ singleton: true }], error: null }) }
      }
      if (table === 'classroom_purge_operations') return { select: listSelect }
      throw new Error(`Unexpected table: ${table}`)
    })
    serviceClient.rpc.mockResolvedValue({
      data: null,
      error: { code: 'fixture_stop_after_claim', message: 'fixture' },
    })

    await expect(runClassroomPurgeSafetyNet(25)).resolves.toEqual({
      processed: 1,
      completed: 0,
      failed: 1,
    })
    expect(listQuery.or).toHaveBeenCalledWith(
      'status.neq.failed,retryable.eq.true,retryable.is.null',
    )
    expect(serviceClient.rpc).toHaveBeenCalledWith(
      'claim_classroom_purge_object',
      expect.objectContaining({
        p_operation_id: retryableHot.id,
        p_teacher_id: teacherId,
      }),
    )
    for (const cold of coldRows) {
      expect(serviceClient.rpc).not.toHaveBeenCalledWith(
        'claim_classroom_purge_object',
        expect.objectContaining({ p_operation_id: cold.id }),
      )
    }
  })

  it('filters terminal failures before limiting the pre-122 safety-net fallback', async () => {
    serviceClient.from.mockReset()
    serviceClient.rpc.mockReset()
    const teacherId = 'b1800000-0000-4000-8000-000000000001'
    const terminalRows = Array.from({ length: 25 }, (_, index) => ({
      id: `e1800000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
      teacher_id: teacherId,
      status: 'failed',
      retryable: false,
    }))
    const retryableRow = {
      id: operation.operation_id,
      teacher_id: teacherId,
      status: 'failed',
      retryable: true,
    }
    const scopedQuery = operationListQuery([], 'id,teacher_id,status,retryable,purge_scope')
    scopedQuery.limit.mockResolvedValue({
      data: null,
      error: { code: 'PGRST204', message: 'purge_scope column not found' },
    })
    const legacyQuery = operationListQuery(
      [...terminalRows, retryableRow],
      'id,teacher_id,status,retryable',
    )
    const listSelect = vi.fn((columns: string) => (
      columns.includes('purge_scope') ? scopedQuery : legacyQuery
    ))
    serviceClient.from.mockImplementation((table: string) => {
      if (table === 'classroom_purge_settings') {
        return { select: vi.fn().mockResolvedValue({ data: [{ singleton: true }], error: null }) }
      }
      if (table === 'classroom_purge_operations') return { select: listSelect }
      throw new Error(`Unexpected table: ${table}`)
    })
    serviceClient.rpc.mockResolvedValue({
      data: null,
      error: { code: 'fixture_stop_after_claim', message: 'fixture' },
    })

    await expect(runClassroomPurgeSafetyNet(25)).resolves.toEqual({
      processed: 1,
      completed: 0,
      failed: 1,
    })
    expect(listSelect).toHaveBeenCalledTimes(2)
    expect(scopedQuery.eq).toHaveBeenCalledWith('purge_scope', 'hot_classroom')
    expect(legacyQuery.eq).not.toHaveBeenCalled()
    expect(legacyQuery.or).toHaveBeenCalledWith(
      'status.neq.failed,retryable.eq.true,retryable.is.null',
    )
    expect(serviceClient.rpc).toHaveBeenCalledWith(
      'claim_classroom_purge_object',
      expect.objectContaining({ p_operation_id: retryableRow.id }),
    )
  })
})
