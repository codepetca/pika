import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('node:crypto', async importOriginal => ({
  ...await importOriginal<typeof import('node:crypto')>(),
  randomUUID: () => '50000000-0000-4000-8000-000000000001',
}))

const serviceClient = vi.hoisted(() => ({
  from: vi.fn(),
  rpc: vi.fn(),
  storage: { from: vi.fn() },
}))
const shared = vi.hoisted(() => ({
  deleteObject: vi.fn(),
  getStatus: vi.fn(),
  shouldRequeue: vi.fn(() => false),
}))

vi.mock('@/lib/supabase', () => ({
  getServiceRoleClient: vi.fn(() => serviceClient),
}))
vi.mock('@/lib/server/classroom-purge', async () => {
  const { ApiError } = await import('@/lib/api-error')
  class ClassroomPurgeError extends ApiError {
    constructor(
      public readonly code: string,
      message: string,
      public readonly status: number,
      public readonly retryable = false,
    ) {
      super(status, message)
    }
  }
  return {
    ClassroomPurgeError,
    deleteClassroomPurgeStorageObject: (...args: unknown[]) => shared.deleteObject(...args),
    getClassroomPurgeStatus: (...args: unknown[]) => shared.getStatus(...args),
    shouldRequeueClassroomPurgeSafetyNet: (...args: unknown[]) => shared.shouldRequeue(...args),
  }
})

import {
  advanceColdClassroomPurge,
  getColdClassroomPurgeImpact,
  getColdClassroomPurgeStatus,
  isMissingColdClassroomPurgeSchemaError,
  runColdClassroomPurgeSafetyNet,
} from '@/lib/server/cold-classroom-purge'

const TEACHER_ID = '10000000-0000-4000-8000-000000000001'
const CLASSROOM_ID = '20000000-0000-4000-8000-000000000001'
const OPERATION_ID = '30000000-0000-4000-8000-000000000001'
const OBJECT_ID = '40000000-0000-4000-8000-000000000001'
const LEASE_TOKEN = '50000000-0000-4000-8000-000000000001'

const operation = {
  operation_id: OPERATION_ID,
  classroom_id: CLASSROOM_ID,
  status: 'deleting_objects' as const,
  retryable: null,
  error_code: null,
  attempt_count: 1,
  resource_counts: { classroom_cold_tombstones: 1 },
  storage_object_counts: { pending: 1 },
  completed_at: null,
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

describe('cold classroom purge worker', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    shared.getStatus.mockResolvedValue(operation)
  })

  it.each([{ operation_id: OBJECT_ID }, { classroom_id: OBJECT_ID }])('rebinds the second status read to the checked cold operation/class %#', async patch => {
    const query = { eq: vi.fn(() => query), maybeSingle: vi.fn().mockResolvedValue({ data: {
      id: OPERATION_ID, teacher_id: TEACHER_ID, classroom_id: CLASSROOM_ID,
      cold_archive_id: OBJECT_ID, purge_scope: 'cold_classroom',
    }, error: null }) }
    serviceClient.from.mockReturnValue({ select: vi.fn(() => query) })
    shared.getStatus.mockResolvedValueOnce({ ...operation, ...patch })
    await expect(getColdClassroomPurgeStatus(TEACHER_ID, CLASSROOM_ID, OBJECT_ID, OPERATION_ID))
      .rejects.toMatchObject({ status: 503, code: 'cold_purge_status_unverified' })
    expect(shared.deleteObject).not.toHaveBeenCalled()
  })

  it.each([
    { description: 'with the legacy count', studentFields: { student_count: 3 } },
    { description: 'without the legacy count', studentFields: {} },
  ])('accepts verified inventory $description', async ({ studentFields }) => {
    const impact = {
      classroom_id: CLASSROOM_ID,
      archive_id: OBJECT_ID,
      classroom_title: 'Cold Deletion Canary',
      source_revision: 2,
      storage_inventory_sha256: 'a'.repeat(64),
      cold_resource_inventory_sha256: 'b'.repeat(64),
      cold_resource_count: 6,
      ...studentFields,
      managed_file_count: 1,
      managed_file_bytes: 2106,
      missing_file_count: 0,
      non_ready_file_count: 0,
      unmanaged_reference_count: 0,
      archive_count: 1,
      gradex_extract_count: 0,
      storage_counts: { 'classroom-archives': 1 },
      resource_counts: {
        archive: 1,
        cold_actor: 1,
        cold_tombstone: 1,
        archive_operation: 2,
        managed_storage_object: 1,
      },
      retention: { mode: 'teacher_managed', delete_after: null },
      conflicting_operation: null,
      deletion_available: false,
      unavailable_reason: 'Stored classroom deletion is not enabled.',
    }
    serviceClient.rpc.mockResolvedValueOnce({
      data: { ok: true, status: 200, ...impact },
      error: null,
    })

    await expect(getColdClassroomPurgeImpact(
      TEACHER_ID,
      CLASSROOM_ID,
      OBJECT_ID,
    )).resolves.toEqual(impact)
  })

  it.each(['classroom-archives','paper-test-scans'] as const)('claims and deletes one exact %s object before recording its lease completion', async (bucket) => {
    serviceClient.rpc
      .mockResolvedValueOnce({
        data: [{
          id: OBJECT_ID,
          operation_id: OPERATION_ID,
          storage_bucket: bucket,
          storage_path: 'teacher/classroom/archive.tar.gz',
          lease_token: LEASE_TOKEN,
        }],
        error: null,
      })
      .mockResolvedValueOnce({ data: true, error: null })

    await expect(advanceColdClassroomPurge(TEACHER_ID, OPERATION_ID)).resolves.toEqual({
      operation,
      advanced: true,
    })

    expect(serviceClient.rpc).toHaveBeenNthCalledWith(
      1,
      'claim_cold_classroom_purge_object',
      expect.objectContaining({
        p_operation_id: OPERATION_ID,
        p_teacher_id: TEACHER_ID,
        p_lease_token: LEASE_TOKEN,
        p_lease_seconds: 60,
      }),
    )
    expect(shared.deleteObject).toHaveBeenCalledWith(
      serviceClient.storage,
      bucket,
      'teacher/classroom/archive.tar.gz',
    )
    expect(serviceClient.rpc).toHaveBeenNthCalledWith(
      2,
      'complete_classroom_purge_object',
      {
        p_object_id: OBJECT_ID,
        p_teacher_id: TEACHER_ID,
        p_lease_token: LEASE_TOKEN,
      },
    )
  })

  it('records storage failure durably for a later retry', async () => {
    serviceClient.rpc
      .mockResolvedValueOnce({
        data: [{
          id: OBJECT_ID,
          operation_id: OPERATION_ID,
          storage_bucket: 'classroom-archives',
          storage_path: 'teacher/classroom/archive.tar.gz',
          lease_token: LEASE_TOKEN,
        }],
        error: null,
      })
      .mockResolvedValueOnce({ data: { ok: true, status: 200 }, error: null })
    shared.deleteObject.mockRejectedValueOnce(new Error('storage_unavailable'))

    await expect(advanceColdClassroomPurge(TEACHER_ID, OPERATION_ID)).resolves.toEqual({
      operation,
      advanced: true,
    })

    expect(serviceClient.rpc).toHaveBeenNthCalledWith(
      2,
      'fail_classroom_purge_object',
      {
        p_object_id: OBJECT_ID,
        p_teacher_id: TEACHER_ID,
        p_lease_token: LEASE_TOKEN,
        p_error_code: 'storage_unavailable',
      },
    )
  })

  it('finalizes only after no exact object is claimable', async () => {
    const completed = { ...operation, status: 'completed' as const }
    serviceClient.rpc
      .mockResolvedValueOnce({ data: [], error: null })
      .mockResolvedValueOnce({ data: { ok: true, status: 200 }, error: null })
    shared.getStatus.mockResolvedValueOnce(completed)

    await expect(advanceColdClassroomPurge(TEACHER_ID, OPERATION_ID)).resolves.toEqual({
      operation: completed,
      advanced: true,
    })
    expect(shared.deleteObject).not.toHaveBeenCalled()
    expect(serviceClient.rpc).toHaveBeenNthCalledWith(
      2,
      'finalize_cold_archived_classroom_purge',
      { p_operation_id: OPERATION_ID, p_teacher_id: TEACHER_ID },
    )
  })

  it('treats only missing migration schema as a code-first safety-net no-op', async () => {
    expect(isMissingColdClassroomPurgeSchemaError({ code: 'PGRST205' })).toBe(true)
    expect(isMissingColdClassroomPurgeSchemaError({ code: '42P01' })).toBe(true)
    expect(isMissingColdClassroomPurgeSchemaError({ code: '42501' })).toBe(false)

    serviceClient.from.mockImplementation((table: string) => {
      if (table !== 'cold_classroom_purge_settings') {
        throw new Error(`Unexpected legacy query: ${table}`)
      }
      return {
        select: vi.fn().mockResolvedValue({
          data: null,
          error: { code: 'PGRST205', message: 'table not found' },
        }),
      }
    })

    await expect(runColdClassroomPurgeSafetyNet()).resolves.toEqual({
      processed: 0,
      completed: 0,
      failed: 0,
    })
    expect(serviceClient.from).toHaveBeenCalledTimes(1)
    expect(serviceClient.rpc).not.toHaveBeenCalled()
  })

  it('filters terminal failures before limiting resumable cold safety-net work', async () => {
    serviceClient.from.mockReset()
    serviceClient.rpc.mockReset()
    const terminalRows = Array.from({ length: 25 }, (_, index) => ({
      id: `60000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
      teacher_id: TEACHER_ID,
      status: 'failed',
      retryable: false,
      purge_scope: 'cold_classroom',
    }))
    const retryableRow = {
      id: OPERATION_ID,
      teacher_id: TEACHER_ID,
      status: 'failed',
      retryable: true,
      purge_scope: 'cold_classroom',
    }
    const listQuery = operationListQuery(
      [...terminalRows, retryableRow],
      'id,teacher_id,status,retryable',
    )
    const listSelect = vi.fn(() => listQuery)
    serviceClient.from.mockImplementation((table: string) => {
      if (table === 'cold_classroom_purge_settings') {
        return { select: vi.fn().mockResolvedValue({ data: [{ singleton: true }], error: null }) }
      }
      if (table === 'classroom_purge_operations') return { select: listSelect }
      throw new Error(`Unexpected table: ${table}`)
    })
    serviceClient.rpc.mockResolvedValue({
      data: null,
      error: { code: 'fixture_stop_after_claim', message: 'fixture' },
    })

    await expect(runColdClassroomPurgeSafetyNet(25)).resolves.toEqual({
      processed: 1,
      completed: 0,
      failed: 1,
    })
    expect(listQuery.or).toHaveBeenCalledWith(
      'status.neq.failed,retryable.eq.true,retryable.is.null',
    )
    expect(serviceClient.rpc).toHaveBeenCalledWith(
      'claim_cold_classroom_purge_object',
      expect.objectContaining({
        p_operation_id: retryableRow.id,
        p_teacher_id: TEACHER_ID,
      }),
    )
    for (const terminal of terminalRows) {
      expect(serviceClient.rpc).not.toHaveBeenCalledWith(
        'claim_cold_classroom_purge_object',
        expect.objectContaining({ p_operation_id: terminal.id }),
      )
    }
  })
})
