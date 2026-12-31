import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { GET, POST, maxDuration } from '@/app/api/cron/cleanup-history/route'

const mockSupabaseClient = { from: vi.fn(), rpc: vi.fn() }
const cleanupMocks = vi.hoisted(() => ({
  enabled: vi.fn(() => false),
  leaseToken: vi.fn(() => '00000000-0000-4000-8000-000000000001'),
  run: vi.fn(),
}))
const purgeMocks = vi.hoisted(() => ({ run: vi.fn() }))
const coldPurgeMocks = vi.hoisted(() => ({ run: vi.fn() }))
const blueprintPurgeMocks = vi.hoisted(() => ({ run: vi.fn() }))
const studentPurgeMocks = vi.hoisted(() => ({ run: vi.fn(), health: vi.fn() }))
const healthMocks = vi.hoisted(() => ({ read: vi.fn() }))
const joinLimiterMocks = vi.hoisted(() => ({ cleanup: vi.fn() }))
const ledgerMocks = vi.hoisted(() => ({
  begin: vi.fn(),
  finish: vi.fn(),
  resolve: vi.fn(),
}))

vi.mock('@/lib/supabase', () => ({
  getServiceRoleClient: vi.fn(() => mockSupabaseClient),
}))

vi.mock('@/lib/server/classroom-join-limiter-cleanup', () => ({
  cleanupClassroomJoinLimiter: joinLimiterMocks.cleanup,
}))

vi.mock('@/lib/server/classroom-archive-object-cleanup', () => ({
  isClassroomArchiveObjectCleanupEnabled: cleanupMocks.enabled,
  resolveClassroomArchiveObjectCleanupLeaseToken: cleanupMocks.leaseToken,
  runClassroomArchiveObjectCleanup: cleanupMocks.run,
}))

vi.mock('@/lib/server/classroom-purge', () => ({
  runClassroomPurgeSafetyNet: purgeMocks.run,
}))

vi.mock('@/lib/server/cold-classroom-purge', () => ({
  runColdClassroomPurgeSafetyNet: coldPurgeMocks.run,
}))

vi.mock('@/lib/server/course-blueprint-purge', () => ({
  runCourseBlueprintPurgeSafetyNet: blueprintPurgeMocks.run,
}))

vi.mock('@/lib/server/student-purge', () => ({
  runStudentPurgeSafetyNet: studentPurgeMocks.run,
  readStudentPurgeHealth: studentPurgeMocks.health,
}))

vi.mock('@/lib/server/managed-deletion-health', () => ({
  readManagedDeletionHealth: healthMocks.read,
}))

vi.mock('@/lib/server/cron-run-ledger', () => ({
  CronRunLedgerError: class CronRunLedgerError extends Error {
    constructor(public readonly code: string) {
      super('Cron run ledger could not be updated')
    }
  },
  beginCleanupHistoryCronRun: ledgerMocks.begin,
  finishCleanupHistoryCronRun: ledgerMocks.finish,
  resolveCleanupHistoryInvocation: ledgerMocks.resolve,
}))

type QueryLog = {
  inCalls: Array<{ table: string; column: string; values: string[] }>
  rangeCalls: Array<{ table: string; from: number; to: number }>
  deleteCalls: Array<{ table: string; column: string; values: string[] }>
}

function createQueryLog(): QueryLog {
  return { inCalls: [], rangeCalls: [], deleteCalls: [] }
}

function createSelectTable(
  table: string,
  rows: Array<Record<string, unknown>>,
  log: QueryLog,
  error: unknown = null
) {
  return {
    select: vi.fn(() => {
      const eqFilters: Array<{ column: string; values: string[] }> = []
      const notNullColumns: string[] = []
      const ltFilters: Array<{ column: string; value: string }> = []
      const filteredRows = () => rows.filter((row) => {
        for (const column of notNullColumns) {
          if (row[column] === null || row[column] === undefined) return false
        }
        for (const filter of ltFilters) {
          const value = row[filter.column]
          if (typeof value !== 'string' || value >= filter.value) return false
        }
        for (const filter of eqFilters) {
          if (!filter.values.includes(String(row[filter.column]))) return false
        }
        return true
      })
      const resolveRows = (from: number, to: number) => {
        if (error) return Promise.resolve({ data: null, error })
        return Promise.resolve({ data: filteredRows().slice(from, to + 1), error: null })
      }
      const query: any = {
        not: vi.fn((column: string) => {
          notNullColumns.push(column)
          return query
        }),
        lt: vi.fn((column: string, value: string) => {
          ltFilters.push({ column, value })
          return query
        }),
        in: vi.fn((column: string, values: string[]) => {
          const stringValues = values.map(String)
          eqFilters.push({ column, values: stringValues })
          log.inCalls.push({ table, column, values: stringValues })
          return query
        }),
        order: vi.fn(() => query),
        range: vi.fn((from: number, to: number) => {
          log.rangeCalls.push({ table, from, to })
          return resolveRows(from, to)
        }),
        then: vi.fn((resolve: any, reject: any) =>
          resolveRows(0, rows.length - 1).then(resolve, reject)
        ),
      }
      return query
    }),
  }
}

function createDeleteTable(
  table: string,
  parentColumn: string,
  rows: Array<Record<string, unknown>>,
  log: QueryLog,
  error: unknown = null
) {
  let preservedTrigger: string | null = null
  const query = {
    neq: vi.fn((column: string, value: string) => {
      if (column === 'trigger') preservedTrigger = value
      return query
    }),
    in: vi.fn(async (column: string, values: string[]) => {
      const stringValues = values.map(String)
      log.deleteCalls.push({ table, column, values: stringValues })
      if (error) return { count: null, error }
      const count = rows.filter((row) =>
        column === parentColumn
        && stringValues.includes(String(row[parentColumn]))
        && (!preservedTrigger || row.trigger !== preservedTrigger)
      ).length
      return { count, error: null }
    }),
  }
  return {
    delete: vi.fn(() => query),
  }
}

const idGroups = { classroom: 1, assignment: 2, doc: 3, test: 4, attempt: 5 }

function fixtureId(kind: keyof typeof idGroups, n = 1) {
  return `0000000${idGroups[kind]}-0000-4000-8000-${String(n).padStart(12, '0')}`
}

function createCleanupMock(opts: {
  classrooms?: Array<Record<string, unknown>>
  assignments?: Array<Record<string, unknown>>
  assignmentDocs?: Array<Record<string, unknown>>
  assignmentHistory?: Array<Record<string, unknown>>
  tests?: Array<Record<string, unknown>>
  testAttempts?: Array<Record<string, unknown>>
  testAttemptHistory?: Array<Record<string, unknown>>
  errors?: Record<string, unknown>
  log?: QueryLog
} = {}) {
  const log = opts.log ?? createQueryLog()
  const classrooms = opts.classrooms ?? [
    { id: fixtureId('classroom'), end_date: '2026-01-01' },
  ]
  const assignments = opts.assignments ?? [
    { id: fixtureId('assignment'), classroom_id: fixtureId('classroom') },
  ]
  const assignmentDocs = opts.assignmentDocs ?? [
    { id: fixtureId('doc'), assignment_id: fixtureId('assignment') },
  ]
  const assignmentHistory = opts.assignmentHistory ?? [
    { id: 'history-1', assignment_doc_id: fixtureId('doc') },
  ]
  const tests = opts.tests ?? [
    { id: fixtureId('test'), classroom_id: fixtureId('classroom') },
  ]
  const testAttempts = opts.testAttempts ?? [
    { id: fixtureId('attempt'), test_id: fixtureId('test') },
  ]
  const testAttemptHistory = opts.testAttemptHistory ?? [
    { id: 'test-history-1', test_attempt_id: fixtureId('attempt') },
  ]
  const errors = opts.errors ?? {}

  return {
    log,
    from: vi.fn((table: string) => {
      if (table === 'classrooms') {
        return createSelectTable(table, classrooms, log, errors.classrooms)
      }
      if (table === 'assignments') {
        return createSelectTable(table, assignments, log, errors.assignments)
      }
      if (table === 'assignment_docs') {
        return createSelectTable(table, assignmentDocs, log, errors.assignment_docs)
      }
      if (table === 'assignment_doc_history') {
        return createDeleteTable(
          table,
          'assignment_doc_id',
          assignmentHistory,
          log,
          errors.assignment_doc_history
        )
      }
      if (table === 'tests') {
        return createSelectTable(table, tests, log, errors.tests)
      }
      if (table === 'test_attempts') {
        return createSelectTable(table, testAttempts, log, errors.test_attempts)
      }
      if (table === 'test_attempt_history') {
        return createDeleteTable(
          table,
          'test_attempt_id',
          testAttemptHistory,
          log,
          errors.test_attempt_history
        )
      }
      throw new Error(`Unexpected table: ${table}`)
    }),
  }
}

function cronRequest(method: 'GET' | 'POST' = 'GET') {
  return new NextRequest('http://localhost:3000/api/cron/cleanup-history', {
    method,
    headers: { authorization: 'Bearer secret' },
  })
}

describe('cron cleanup-history route', () => {
  it('reserves the bounded runtime needed by purge recovery work', () => {
    expect(maxDuration).toBe(60)
  })

  beforeEach(() => {
    joinLimiterMocks.cleanup.mockResolvedValue(true)
    vi.clearAllMocks()
    vi.unstubAllEnvs()
    cleanupMocks.enabled.mockReturnValue(false)
    purgeMocks.run.mockResolvedValue({ processed: 0, completed: 0, failed: 0 })
    coldPurgeMocks.run.mockResolvedValue({ processed: 0, completed: 0, failed: 0 })
    blueprintPurgeMocks.run.mockResolvedValue({ processed: 0, completed: 0, failed: 0 })
    studentPurgeMocks.run.mockResolvedValue({ processed: 0, completed: 0, failed: 0 })
    studentPurgeMocks.health.mockResolvedValue({ schemaAvailable: false, snapshot: null })
    healthMocks.read.mockResolvedValue({ schemaAvailable: false })
    ledgerMocks.resolve.mockReturnValue({
      invocationSource: 'manual',
      schedule: null,
      deploymentId: null,
    })
    ledgerMocks.begin.mockResolvedValue({ schemaAvailable: false })
    ledgerMocks.finish.mockResolvedValue(undefined)
    mockSupabaseClient.rpc.mockResolvedValue({ data: 0, error: null })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('returns 500 when CRON_SECRET is missing', async () => {
    const response = await GET(new NextRequest('http://localhost:3000/api/cron/cleanup-history'))

    expect(response.status).toBe(500)
    await expect(response.json()).resolves.toEqual({ error: 'CRON_SECRET not configured' })
  })

  it('returns 401 when the bearer token is invalid', async () => {
    vi.stubEnv('CRON_SECRET', 'secret')

    const response = await GET(
      new NextRequest('http://localhost:3000/api/cron/cleanup-history', {
        headers: { authorization: 'Bearer wrong' },
      })
    )

    expect(response.status).toBe(401)
    await expect(response.json()).resolves.toEqual({ error: 'Unauthorized' })
    expect(ledgerMocks.begin).not.toHaveBeenCalled()
    expect(joinLimiterMocks.cleanup).not.toHaveBeenCalled()
  })

  it('records failed limiter maintenance in the durable cron health signal', async () => {
    vi.stubEnv('CRON_SECRET', 'secret')
    ledgerMocks.begin.mockResolvedValue({
      schemaAvailable: true,
      runId: '00000000-0000-4000-8000-000000000111',
      started: true,
    })
    joinLimiterMocks.cleanup.mockResolvedValue(false)
    const response = await GET(cronRequest())
    expect(response.status).toBe(503)
    expect(ledgerMocks.finish).toHaveBeenCalledWith(expect.objectContaining({
      status: 'failed',
      httpStatus: 503,
      errorCode: 'classroom_join_limiter_cleanup_unhealthy',
    }))
  })

  it('records an authenticated Vercel invocation and its aggregate success metrics', async () => {
    vi.stubEnv('CRON_SECRET', 'secret')
    ledgerMocks.resolve.mockReturnValue({
      invocationSource: 'vercel_cron',
      schedule: '0 7 * * *',
      deploymentId: 'deployment-1',
    })
    ledgerMocks.begin.mockResolvedValue({
      schemaAvailable: true,
      runId: '00000000-0000-4000-8000-000000000111',
      started: true,
    })
    const mock = createCleanupMock({ classrooms: [] })
    ;(mockSupabaseClient.from as any) = mock.from

    const response = await GET(new NextRequest(
      'http://localhost:3000/api/cron/cleanup-history',
      { headers: {
        authorization: 'Bearer secret',
        'user-agent': 'vercel-cron/1.0',
        'x-vercel-cron-schedule': '0 7 * * *',
      } },
    ))

    expect(response.status).toBe(200)
    expect(joinLimiterMocks.cleanup).toHaveBeenCalledWith(mockSupabaseClient)
    expect(ledgerMocks.resolve).toHaveBeenCalledWith(expect.objectContaining({
      method: 'GET',
    }))
    expect(ledgerMocks.begin).toHaveBeenCalledWith({
      supabase: mockSupabaseClient,
      invocation: {
        invocationSource: 'vercel_cron',
        schedule: '0 7 * * *',
        deploymentId: 'deployment-1',
      },
    })
    expect(ledgerMocks.finish).toHaveBeenCalledWith({
      supabase: mockSupabaseClient,
      run: {
        schemaAvailable: true,
        runId: '00000000-0000-4000-8000-000000000111',
        started: true,
      },
      status: 'succeeded',
      httpStatus: 200,
      errorCode: null,
      metrics: expect.objectContaining({
        classroom_purge_processed: 0,
        cold_classroom_purge_processed: 0,
        course_blueprint_purge_processed: 0,
        student_purge_processed: 0,
        save_operations_deleted: 0,
        expired_classrooms_scanned: 0,
        history_rows_deleted: 0,
      }),
    })
  })

  it('records an overlap without running cleanup work', async () => {
    vi.stubEnv('CRON_SECRET', 'secret')
    ledgerMocks.begin.mockResolvedValue({
      schemaAvailable: true,
      runId: '00000000-0000-4000-8000-000000000222',
      started: false,
    })

    const response = await GET(cronRequest())

    expect(response.status).toBe(409)
    await expect(response.json()).resolves.toEqual({ error: 'Cleanup already running' })
    expect(purgeMocks.run).not.toHaveBeenCalled()
    expect(ledgerMocks.finish).not.toHaveBeenCalled()
  })

  it('fails before cleanup when the durable start record cannot be written', async () => {
    vi.stubEnv('CRON_SECRET', 'secret')
    const error = Object.assign(new Error('sanitized'), { code: 'cron_run_begin_failed' })
    ledgerMocks.begin.mockRejectedValue(error)
    vi.spyOn(console, 'error').mockImplementation(() => undefined)

    const response = await GET(cronRequest())

    expect(response.status).toBe(503)
    await expect(response.json()).resolves.toEqual({ error: 'Failed to record cleanup run' })
    expect(console.error).toHaveBeenCalledWith('[cron-run-ledger] begin failed', {
      error_code: 'cron_run_ledger_unknown_failure',
    })
    expect(purgeMocks.run).not.toHaveBeenCalled()
  })

  it('returns deleted=0 when no expired classrooms are found', async () => {
    vi.stubEnv('CRON_SECRET', 'secret')
    const log = createQueryLog()
    const mock = createCleanupMock({ classrooms: [], log })
    ;(mockSupabaseClient.from as any) = mock.from

    const response = await POST(cronRequest('POST'))

    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toEqual({ status: 'ok', deleted: 0 })
    expect(mock.from).toHaveBeenCalledTimes(1)
    expect(log.rangeCalls).toEqual([{ table: 'classrooms', from: 0, to: 999 }])
    expect(mockSupabaseClient.rpc).toHaveBeenCalledWith(
      'cleanup_assignment_doc_save_operations',
      { p_completed_before: expect.any(String) }
    )
  })

  it('advances durable hot, cold, Blueprint, and student purges through the authenticated safety net', async () => {
    vi.stubEnv('CRON_SECRET', 'secret')
    purgeMocks.run.mockResolvedValue({ processed: 2, completed: 1, failed: 0 })
    coldPurgeMocks.run.mockResolvedValue({ processed: 1, completed: 0, failed: 0 })
    blueprintPurgeMocks.run.mockResolvedValue({ processed: 1, completed: 1, failed: 0 })
    studentPurgeMocks.run.mockResolvedValue({ processed: 1, completed: 0, failed: 0 })
    const mock = createCleanupMock({ classrooms: [] })
    ;(mockSupabaseClient.from as any) = mock.from

    const response = await GET(cronRequest())

    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toEqual({
      status: 'ok',
      deleted: 0,
      classroom_purge: { processed: 2, completed: 1, failed: 0 },
      cold_classroom_purge: { processed: 1, completed: 0, failed: 0 },
      course_blueprint_purge: { processed: 1, completed: 1, failed: 0 },
      student_purge: { processed: 1, completed: 0, failed: 0 },
    })
    expect(purgeMocks.run).toHaveBeenCalledOnce()
    expect(coldPurgeMocks.run).toHaveBeenCalledWith(10)
    expect(blueprintPurgeMocks.run).toHaveBeenCalledOnce()
    expect(studentPurgeMocks.run).toHaveBeenCalledOnce()
  })

  it('keeps intentional provider-pending work visible without degrading ordinary cleanup', async () => {
    vi.stubEnv('CRON_SECRET', 'secret')
    const mock = createCleanupMock({ classrooms: [] })
    ;(mockSupabaseClient.from as any) = mock.from
    studentPurgeMocks.run.mockResolvedValue({ processed: 0, completed: 0, failed: 0 })
    studentPurgeMocks.health.mockResolvedValue({ schemaAvailable: true, snapshot: {
      captured_at: '2026-09-13T15:00:00.000Z', active_count: 1, stuck_count: 0,
      failed_count: 0, orphan_fence_count: 0, processing_lease_drift_count: 0,
    } })
    const response = await GET(cronRequest())
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ status: 'ok' })
    expect(studentPurgeMocks.run).toHaveBeenCalledOnce()
    expect(studentPurgeMocks.health).toHaveBeenCalledOnce()
  })

  it('fails observably when student purge work is stuck or partially failed', async () => {
    vi.stubEnv('CRON_SECRET', 'secret')
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    ledgerMocks.begin.mockResolvedValue({
      schemaAvailable: true,
      runId: '00000000-0000-4000-8000-000000000333',
      started: true,
    })
    studentPurgeMocks.health.mockResolvedValue({
      schemaAvailable: true,
      snapshot: {
        captured_at: '2026-08-11T12:00:00.000Z',
        active_count: 1,
        stuck_count: 1,
        failed_count: 0,
        orphan_fence_count: 0,
        processing_lease_drift_count: 0,
      },
    })
    const response = await GET(cronRequest())
    expect(response.status).toBe(503)
    await expect(response.json()).resolves.toEqual({ error: 'Student purge health degraded' })
    expect(ledgerMocks.finish).toHaveBeenCalledWith(expect.objectContaining({
      status: 'failed',
      httpStatus: 503,
      errorCode: 'student_purge_health_degraded',
      metrics: expect.objectContaining({
        student_health_active: 1,
        student_health_stuck: 1,
      }),
    }))
  })

  it('records an unhandled worker failure before standardized error handling', async () => {
    vi.stubEnv('CRON_SECRET', 'secret')
    ledgerMocks.begin.mockResolvedValue({
      schemaAvailable: true,
      runId: '00000000-0000-4000-8000-000000000444',
      started: true,
    })
    purgeMocks.run.mockRejectedValue(new Error('worker failed'))
    vi.spyOn(console, 'error').mockImplementation(() => undefined)

    const response = await GET(cronRequest())

    expect(response.status).toBe(500)
    await expect(response.json()).resolves.toEqual({ error: 'Internal server error' })
    expect(ledgerMocks.finish).toHaveBeenCalledWith(expect.objectContaining({
      status: 'failed',
      httpStatus: 500,
      errorCode: 'unhandled_error',
    }))
  })

  it('returns 503 when final ledger persistence fails after cleanup', async () => {
    vi.stubEnv('CRON_SECRET', 'secret')
    ledgerMocks.begin.mockResolvedValue({
      schemaAvailable: true,
      runId: '00000000-0000-4000-8000-000000000555',
      started: true,
    })
    ledgerMocks.finish.mockRejectedValue(Object.assign(new Error('sanitized'), {
      code: 'cron_run_finish_failed',
    }))
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const mock = createCleanupMock({ classrooms: [] })
    ;(mockSupabaseClient.from as any) = mock.from

    const response = await GET(cronRequest())

    expect(response.status).toBe(503)
    await expect(response.json()).resolves.toEqual({ error: 'Failed to record cleanup run' })
  })

  it('fails observably when the current student purge retry fails', async () => {
    vi.stubEnv('CRON_SECRET', 'secret')
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    studentPurgeMocks.run.mockResolvedValue({ processed: 1, completed: 0, failed: 1 })
    studentPurgeMocks.health.mockResolvedValue({
      schemaAvailable: true,
      snapshot: {
        captured_at: '2026-08-11T12:00:00.000Z',
        active_count: 0,
        stuck_count: 0,
        failed_count: 0,
        orphan_fence_count: 0,
        processing_lease_drift_count: 0,
      },
    })
    const response = await GET(cronRequest())
    expect(response.status).toBe(503)
    await expect(response.json()).resolves.toEqual({ error: 'Student purge health degraded' })
  })

  it('checks managed deletion health after the authenticated cleanup succeeds', async () => {
    vi.stubEnv('CRON_SECRET', 'secret')
    healthMocks.read.mockResolvedValue({
      schemaAvailable: true,
      snapshot: {
        healthy: true,
        critical_count: 0,
        warning_count: 0,
      },
    })
    const mock = createCleanupMock({ classrooms: [] })
    ;(mockSupabaseClient.from as any) = mock.from

    const response = await GET(cronRequest())

    expect(response.status).toBe(200)
    expect(healthMocks.read).toHaveBeenCalledWith({ supabase: mockSupabaseClient })
  })

  it('returns 503 after cleanup when managed deletion health is degraded', async () => {
    vi.stubEnv('CRON_SECRET', 'secret')
    healthMocks.read.mockResolvedValue({
      schemaAvailable: true,
      snapshot: {
        healthy: false,
        critical_count: 2,
        warning_count: 1,
      },
    })
    const mock = createCleanupMock({ classrooms: [] })
    ;(mockSupabaseClient.from as any) = mock.from

    const response = await GET(cronRequest())

    expect(response.status).toBe(503)
    await expect(response.json()).resolves.toEqual({
      error: 'Managed deletion health degraded',
      managed_deletion_health: {
        critical_count: 2,
        warning_count: 1,
      },
    })
    expect(mock.from).toHaveBeenCalled()
  })

  it('keeps warning-only managed deletion findings observable without failing cleanup', async () => {
    vi.stubEnv('CRON_SECRET', 'secret')
    healthMocks.read.mockResolvedValue({
      schemaAvailable: true,
      snapshot: {
        healthy: true,
        critical_count: 0,
        warning_count: 4,
      },
    })
    const mock = createCleanupMock({ classrooms: [] })
    ;(mockSupabaseClient.from as any) = mock.from

    const response = await GET(cronRequest())

    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toEqual({ status: 'ok', deleted: 0 })
  })

  it('returns 503 when the managed deletion health probe fails', async () => {
    vi.stubEnv('CRON_SECRET', 'secret')
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    healthMocks.read.mockRejectedValue(Object.assign(new Error('provider detail'), {
      code: 'managed_deletion_health_query_failed',
    }))
    const mock = createCleanupMock({ classrooms: [] })
    ;(mockSupabaseClient.from as any) = mock.from

    const response = await GET(cronRequest())

    expect(response.status).toBe(503)
    await expect(response.json()).resolves.toEqual({
      error: 'Failed to verify managed deletion health',
    })
    expect(console.error).toHaveBeenCalledWith(
      '[managed-deletion-health] probe failed',
      { error_code: 'managed_deletion_health_query_failed' },
    )
  })

  it('does not log an unexpected health-probe error code', async () => {
    vi.stubEnv('CRON_SECRET', 'secret')
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    healthMocks.read.mockRejectedValue(Object.assign(new Error('provider detail'), {
      code: 'provider-sensitive-value',
    }))
    const mock = createCleanupMock({ classrooms: [] })
    ;(mockSupabaseClient.from as any) = mock.from

    await GET(cronRequest())

    expect(console.error).toHaveBeenCalledWith(
      '[managed-deletion-health] probe failed',
      { error_code: 'managed_deletion_health_unknown_failure' },
    )
  })

  it('fails when assignment save operation retention cannot be recorded', async () => {
    vi.stubEnv('CRON_SECRET', 'secret')
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    mockSupabaseClient.rpc.mockResolvedValueOnce({ data: null, error: { message: 'private-marker' } })

    const response = await GET(cronRequest())

    expect(response.status).toBe(500)
    await expect(response.json()).resolves.toEqual({
      error: 'Failed to clean assignment save operations',
    })
    expect(JSON.stringify(log.mock.calls)).not.toContain('private-marker')
  })

  it('cleans expired archive staging through the authenticated daily cron when enabled', async () => {
    vi.stubEnv('CRON_SECRET', 'secret')
    vi.stubEnv('CLASSROOM_ARCHIVE_STAGING_CLEANUP_ENABLED', 'true')
    mockSupabaseClient.rpc.mockResolvedValue({ data: 3, error: null })
    const mock = createCleanupMock({ classrooms: [] })
    ;(mockSupabaseClient.from as any) = mock.from

    const response = await GET(cronRequest())

    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toEqual({
      status: 'ok',
      deleted: 0,
      archive_staging_cleaned: 3,
    })
    expect(mockSupabaseClient.rpc).toHaveBeenCalledWith(
      'cleanup_expired_classroom_archive_snapshots',
    )
  })

  it('fails the cron when enabled archive staging cleanup is not authoritative', async () => {
    vi.stubEnv('CRON_SECRET', 'secret')
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.stubEnv('CLASSROOM_ARCHIVE_STAGING_CLEANUP_ENABLED', 'true')
    mockSupabaseClient.rpc.mockResolvedValue({ data: null, error: { message: 'private-marker' } })

    const response = await GET(cronRequest())

    expect(response.status).toBe(500)
    await expect(response.json()).resolves.toEqual({
      error: 'Failed to clean classroom archive staging',
    })
    expect(JSON.stringify(log.mock.calls)).not.toContain('private-marker')
  })

  it('expires stale operations before claiming abandoned uploads', async () => {
    vi.stubEnv('CRON_SECRET', 'secret')
    cleanupMocks.enabled.mockReturnValue(true)
    cleanupMocks.run.mockResolvedValue({
      ok: true,
      status: 200,
      lease_token: '00000000-0000-4000-8000-000000000001',
      claimed: 1,
      deleted: 1,
      failed: 0,
      retry_recording_failed: 0,
      results: [],
    })
    mockSupabaseClient.rpc.mockResolvedValue({ data: 2, error: null })
    const mock = createCleanupMock({ classrooms: [] })
    ;(mockSupabaseClient.from as any) = mock.from

    const response = await GET(cronRequest())

    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toEqual({
      status: 'ok',
      deleted: 0,
      archive_staging_cleaned: 2,
      archive_object_cleanup: { claimed: 1, deleted: 1, failed: 0 },
    })
    expect(mockSupabaseClient.rpc).toHaveBeenCalledWith(
      'cleanup_expired_classroom_archive_snapshots',
    )
    expect(cleanupMocks.run).toHaveBeenCalledWith(expect.objectContaining({
      supabase: mockSupabaseClient,
    }))
  })

  it('fails when abandoned-upload retry evidence is not durable', async () => {
    vi.stubEnv('CRON_SECRET', 'secret')
    cleanupMocks.enabled.mockReturnValue(true)
    cleanupMocks.run.mockResolvedValue({
      ok: true,
      status: 200,
      lease_token: '00000000-0000-4000-8000-000000000001',
      claimed: 1,
      deleted: 0,
      failed: 1,
      retry_recording_failed: 1,
      results: [],
    })
    mockSupabaseClient.rpc.mockResolvedValue({ data: 1, error: null })

    const response = await GET(cronRequest())

    expect(response.status).toBe(503)
    await expect(response.json()).resolves.toEqual({
      error: 'Failed to clean classroom archive objects',
    })
  })

  it.each([
    ['classrooms', null],
    ['assignments', null],
    ['assignment_docs', null],
    ['tests', null],
    ['test_attempts', null],
    ['classrooms', [null]],
    ['assignments', [{}]],
    ['assignment_docs', [{ id: 42 }]],
    ['tests', [{ id: '' }]],
    ['test_attempts', [{ id: 'private-marker' }]],
    ['assignment_docs', [{ id: fixtureId('doc', 1) }]],
  ] as const)('rejects an incomplete %s page before using that inventory (%#)', async (table, secondPage) => {
    vi.stubEnv('CRON_SECRET', 'secret')
    const log = createQueryLog()
    const mock = createCleanupMock({ assignmentHistory: [], log })
    const query = {
      select: () => query,
      not: () => query,
      lt: () => query,
      in: () => query,
      order: () => query,
      range: vi.fn(async (from: number) => ({
        data: from === 0 ? Array.from({ length: 1000 }, (_, i) => ({ id: fixtureId('doc', i + 1) })) : secondPage,
        error: null,
      })),
    }
    mockSupabaseClient.from = vi.fn((name: string) => name === table ? query : mock.from(name))

    const response = await GET(cronRequest())

    expect(response.status).toBe(500)
    expect(await response.text()).not.toContain('private-marker')
    expect(query.range).toHaveBeenLastCalledWith(1000, 1999)
    expect(log.deleteCalls.map(call => call.table)).toEqual(
      table === 'tests' || table === 'test_attempts' ? ['assignment_doc_history'] : []
    )
    expect(ledgerMocks.finish).toHaveBeenCalledWith(expect.objectContaining({
      status: 'failed', errorCode: expect.stringMatching(/_inventory_failed$/),
    }))
  })

  it('stops if two classroom chunks return the same assignment', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-05-31T16:00:00Z'))
    vi.stubEnv('CRON_SECRET', 'secret')
    const classrooms = Array.from({ length: 51 }, (_, i) => ({
      id: fixtureId('classroom', i + 1), end_date: '2026-01-01',
    }))
    const mock = createCleanupMock({
      classrooms,
      assignments: [classrooms[0], classrooms[50]].map(room => ({
        id: fixtureId('assignment'), classroom_id: room.id,
      })),
    })
    mockSupabaseClient.from = mock.from
    expect((await GET(cronRequest())).status).toBe(500)
    expect(mock.log.inCalls.map(call => call.table)).toEqual(['assignments', 'assignments'])
    expect(mock.log.deleteCalls).toEqual([])
    expect(ledgerMocks.finish).toHaveBeenCalledWith(expect.objectContaining({
      status: 'failed', errorCode: 'assignment_inventory_failed',
    }))
  })

  it.each([null, undefined, -1, 0.5, Number.MAX_SAFE_INTEGER + 1])(
    'fails the run when the exact deletion count is invalid (%s)',
    async count => {
      vi.stubEnv('CRON_SECRET', 'secret')
      const mock = createCleanupMock()
      const broken = { delete: () => ({ in: async () => ({ count, error: null }) }) }
      mockSupabaseClient.from = vi.fn((name: string) => name === 'test_attempt_history' ? broken : mock.from(name))

      const response = await GET(cronRequest())

      expect(response.status).toBe(500)
      expect(ledgerMocks.finish).toHaveBeenCalledWith(expect.objectContaining({
        status: 'failed',
        errorCode: 'history_cleanup_failed',
      }))
    }
  )

  it('pages and chunks expired classroom assignment and test history cleanup', async () => {
    vi.stubEnv('CRON_SECRET', 'secret')
    const log = createQueryLog()
    const classrooms = Array.from({ length: 1001 }, (_, index) => ({
      id: fixtureId('classroom', index + 1),
      end_date: '2026-01-01',
    }))
    const assignments = classrooms.map((classroom, index) => ({
      id: fixtureId('assignment', index + 1),
      classroom_id: classroom.id,
    }))
    const assignmentDocs = assignments.map((assignment, index) => ({
      id: fixtureId('doc', index + 1),
      assignment_id: assignment.id,
    }))
    const assignmentHistory = assignmentDocs.map((doc, index) => ({
      id: `history-${index + 1}`,
      assignment_doc_id: doc.id,
    }))
    const tests = classrooms.map((classroom, index) => ({
      id: fixtureId('test', index + 1),
      classroom_id: classroom.id,
    }))
    const testAttempts = tests.map((test, index) => ({
      id: fixtureId('attempt', index + 1),
      test_id: test.id,
    }))
    const testAttemptHistory = testAttempts.map((attempt, index) => ({
      id: `test-history-${index + 1}`,
      test_attempt_id: attempt.id,
    }))

    const mock = createCleanupMock({
      classrooms,
      assignments,
      assignmentDocs,
      assignmentHistory,
      tests,
      testAttempts,
      testAttemptHistory,
      log,
    })
    ;(mockSupabaseClient.from as any) = mock.from

    const response = await GET(cronRequest())

    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toEqual({ status: 'ok', deleted: 2002 })
    expect(log.rangeCalls.filter((call) => call.table === 'classrooms')).toEqual([
      { table: 'classrooms', from: 0, to: 999 },
      { table: 'classrooms', from: 1000, to: 1999 },
    ])
    expect(log.inCalls.filter((call) => call.table === 'assignments')).toHaveLength(21)
    expect(log.inCalls.filter((call) => call.table === 'assignment_docs')).toHaveLength(21)
    expect(log.inCalls.filter((call) => call.table === 'tests')).toHaveLength(21)
    expect(log.inCalls.filter((call) => call.table === 'test_attempts')).toHaveLength(21)
    expect(log.inCalls.find((call) => call.table === 'assignments')?.values).toHaveLength(50)
    expect(log.deleteCalls.filter((call) => call.table === 'assignment_doc_history').map((call) => call.values.length)).toEqual([
      200,
      200,
      200,
      200,
      200,
      1,
    ])
    expect(log.deleteCalls.filter((call) => call.table === 'test_attempt_history').map((call) => call.values.length)).toEqual([
      200,
      200,
      200,
      200,
      200,
      1,
    ])
  })

  it('still deletes test attempt history when expired classrooms have no assignments', async () => {
    vi.stubEnv('CRON_SECRET', 'secret')
    const log = createQueryLog()
    const mock = createCleanupMock({
      assignments: [],
      assignmentDocs: [],
      assignmentHistory: [],
      log,
    })
    ;(mockSupabaseClient.from as any) = mock.from

    const response = await GET(cronRequest())

    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toEqual({ status: 'ok', deleted: 1 })
    expect(log.inCalls.some((call) => call.table === 'assignment_docs')).toBe(false)
    expect(log.deleteCalls.filter((call) => call.table === 'test_attempt_history')).toHaveLength(1)
  })

  it('pages assignment docs and test attempts when one parent has more than one result page', async () => {
    vi.stubEnv('CRON_SECRET', 'secret')
    const log = createQueryLog()
    const assignmentDocs = Array.from({ length: 1001 }, (_, index) => ({
      id: fixtureId('doc', index + 1),
      assignment_id: fixtureId('assignment'),
    }))
    const assignmentHistory = assignmentDocs.map((doc, index) => ({
      id: `history-${index + 1}`,
      assignment_doc_id: doc.id,
    }))
    const testAttempts = Array.from({ length: 1001 }, (_, index) => ({
      id: fixtureId('attempt', index + 1),
      test_id: fixtureId('test'),
    }))
    const testAttemptHistory = testAttempts.map((attempt, index) => ({
      id: `test-history-${index + 1}`,
      test_attempt_id: attempt.id,
    }))
    const mock = createCleanupMock({
      assignmentDocs,
      assignmentHistory,
      testAttempts,
      testAttemptHistory,
      log,
    })
    ;(mockSupabaseClient.from as any) = mock.from

    const response = await GET(cronRequest())

    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toEqual({ status: 'ok', deleted: 2002 })
    expect(log.rangeCalls.filter((call) => call.table === 'assignment_docs')).toEqual([
      { table: 'assignment_docs', from: 0, to: 999 },
      { table: 'assignment_docs', from: 1000, to: 1999 },
    ])
    expect(log.rangeCalls.filter((call) => call.table === 'test_attempts')).toEqual([
      { table: 'test_attempts', from: 0, to: 999 },
      { table: 'test_attempts', from: 1000, to: 1999 },
    ])
  })

  it.each([
    // Instant, last eligible end date, first protected end date.
    ['2026-05-31T16:00:00Z', '2026-04-30', '2026-05-01'],
    ['2026-11-16T04:30:00Z', '2026-10-15', '2026-10-16'], // 23:30 Toronto after fall back
    ['2026-11-16T05:00:00Z', '2026-10-16', '2026-10-17'],
    ['2026-03-18T04:30:00Z', '2026-02-15', '2026-02-16'], // 00:30 Toronto after spring forward
    ['2026-11-16T07:00:00Z', '2026-10-16', '2026-10-17'], // scheduled run
  ])('uses the exclusive 30-day Toronto history cutoff at %s', async (now, expired, protectedDate) => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(now))
    vi.stubEnv('CRON_SECRET', 'secret')
    const log = createQueryLog()
    const mock = createCleanupMock({
      classrooms: [
        { id: fixtureId('classroom', 1), end_date: expired },
        { id: fixtureId('classroom', 2), end_date: protectedDate },
        { id: fixtureId('classroom', 3), end_date: null },
      ],
      assignments: [
        { id: fixtureId('assignment', 1), classroom_id: fixtureId('classroom', 1) },
        { id: fixtureId('assignment', 2), classroom_id: fixtureId('classroom', 2) },
        { id: fixtureId('assignment', 3), classroom_id: fixtureId('classroom', 3) },
      ],
      assignmentDocs: [
        { id: fixtureId('doc', 1), assignment_id: fixtureId('assignment', 1) },
        { id: fixtureId('doc', 2), assignment_id: fixtureId('assignment', 2) },
        { id: fixtureId('doc', 3), assignment_id: fixtureId('assignment', 3) },
      ],
      assignmentHistory: [
        { id: 'old-history', assignment_doc_id: fixtureId('doc', 1), trigger: 'autosave' },
        { id: 'old-submit', assignment_doc_id: fixtureId('doc', 1), trigger: 'submit' },
        { id: 'boundary-history', assignment_doc_id: fixtureId('doc', 2) },
        { id: 'active-history', assignment_doc_id: fixtureId('doc', 3) },
      ],
      tests: [
        { id: fixtureId('test', 1), classroom_id: fixtureId('classroom', 1) },
        { id: fixtureId('test', 2), classroom_id: fixtureId('classroom', 2) },
        { id: fixtureId('test', 3), classroom_id: fixtureId('classroom', 3) },
      ],
      testAttempts: [
        { id: fixtureId('attempt', 1), test_id: fixtureId('test', 1) },
        { id: fixtureId('attempt', 2), test_id: fixtureId('test', 2) },
        { id: fixtureId('attempt', 3), test_id: fixtureId('test', 3) },
      ],
      testAttemptHistory: [
        { id: 'old-test-history', test_attempt_id: fixtureId('attempt', 1) },
        { id: 'boundary-test-history', test_attempt_id: fixtureId('attempt', 2) },
        { id: 'active-test-history', test_attempt_id: fixtureId('attempt', 3) },
      ],
      log,
    })
    ;(mockSupabaseClient.from as any) = mock.from

    const response = await GET(cronRequest())

    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toEqual({ status: 'ok', deleted: 2 })
    expect(log.inCalls).toContainEqual({
      table: 'assignments',
      column: 'classroom_id',
      values: [fixtureId('classroom', 1)],
    })
    expect(log.inCalls).toContainEqual({
      table: 'tests',
      column: 'classroom_id',
      values: [fixtureId('classroom', 1)],
    })
    expect(log.deleteCalls).toContainEqual({
      table: 'assignment_doc_history',
      column: 'assignment_doc_id',
      values: [fixtureId('doc', 1)],
    })
    expect(log.deleteCalls).toContainEqual({
      table: 'test_attempt_history',
      column: 'test_attempt_id',
      values: [fixtureId('attempt', 1)],
    })
  })

  it.each([
    ['classrooms', 'Failed to fetch classrooms'],
    ['assignments', 'Failed to fetch assignments'],
    ['assignment_docs', 'Failed to fetch assignment docs'],
    ['assignment_doc_history', 'Failed to delete history'],
    ['tests', 'Failed to fetch tests'],
    ['test_attempts', 'Failed to fetch test attempts'],
    ['test_attempt_history', 'Failed to delete history'],
  ])('returns 500 when %s cleanup work fails', async (table, message) => {
    vi.stubEnv('CRON_SECRET', 'secret')
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const mock = createCleanupMock({
      errors: { [table]: { message: 'private-marker', details: 'private-marker' } },
    })
    ;(mockSupabaseClient.from as any) = mock.from

    const response = await GET(cronRequest())

    expect(response.status).toBe(500)
    await expect(response.json()).resolves.toEqual({ error: message })
    expect(JSON.stringify(log.mock.calls)).not.toContain('private-marker')
  })
})
