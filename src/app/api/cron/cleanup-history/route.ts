import { NextRequest, NextResponse } from 'next/server'
import { subDays } from 'date-fns'
import { addDaysToDateString } from '@/lib/date-string'
import { getTodayInToronto } from '@/lib/timezone'
import { getServiceRoleClient } from '@/lib/supabase'
import { withErrorHandler } from '@/lib/api-handler'
import {
  isClassroomArchiveObjectCleanupEnabled,
  resolveClassroomArchiveObjectCleanupLeaseToken,
  runClassroomArchiveObjectCleanup,
} from '@/lib/server/classroom-archive-object-cleanup'
import { chunkValues, loadChunkedRows, loadPagedRows } from '@/lib/server/query-chunks'
import { runClassroomPurgeSafetyNet } from '@/lib/server/classroom-purge'
import { runColdClassroomPurgeSafetyNet } from '@/lib/server/cold-classroom-purge'
import { runCourseBlueprintPurgeSafetyNet } from '@/lib/server/course-blueprint-purge'
import { readStudentPurgeHealth, runStudentPurgeSafetyNet } from '@/lib/server/student-purge'
import { readManagedDeletionHealth } from '@/lib/server/managed-deletion-health'
import { cleanupClassroomJoinLimiter } from '@/lib/server/classroom-join-limiter-cleanup'
import {
  beginCleanupHistoryCronRun,
  CronRunLedgerError,
  finishCleanupHistoryCronRun,
  resolveCleanupHistoryInvocation,
  type CleanupHistoryCronMetrics,
} from '@/lib/server/cron-run-ledger'

export const dynamic = 'force-dynamic'
export const revalidate = 0
export const maxDuration = 60

const DELETE_CHUNK_SIZE = 200
const CLEANUP_PAGE_SIZE = 1000
const SAVE_OPERATION_RETENTION_DAYS = 35

type IdRow = { id: string }

const CRON_RESPONSE_ERROR_CODES: Record<string, string> = {
  'Classroom join limiter cleanup unhealthy': 'classroom_join_limiter_cleanup_unhealthy',
  'Student purge health degraded': 'student_purge_health_degraded',
  'Failed to clean classroom archive staging': 'archive_staging_cleanup_failed',
  'Failed to clean classroom archive objects': 'archive_object_cleanup_failed',
  'Failed to clean assignment save operations': 'save_operation_cleanup_failed',
  'Failed to fetch classrooms': 'classroom_inventory_failed',
  'Failed to fetch assignments': 'assignment_inventory_failed',
  'Failed to fetch assignment docs': 'assignment_doc_inventory_failed',
  'Failed to fetch tests': 'test_inventory_failed',
  'Failed to fetch test attempts': 'test_attempt_inventory_failed',
  'Failed to delete history': 'history_cleanup_failed',
  'Managed deletion health degraded': 'managed_deletion_health_degraded',
  'Failed to verify managed deletion health': 'managed_deletion_health_probe_failed',
}

function cronRunLedgerErrorCode(error: unknown): string {
  return error instanceof CronRunLedgerError
    ? error.code
    : 'cron_run_ledger_unknown_failure'
}

async function responseErrorCode(response: NextResponse): Promise<string | null> {
  if (response.status < 400) return null
  try {
    const body = await response.clone().json() as { error?: unknown }
    return typeof body.error === 'string'
      ? CRON_RESPONSE_ERROR_CODES[body.error] ?? 'cleanup_history_failed'
      : 'cleanup_history_failed'
  } catch {
    return 'cleanup_history_failed'
  }
}

function managedDeletionHealthErrorCode(error: unknown): string {
  const code = error instanceof Error && 'code' in error ? String(error.code) : ''
  if (
    code === 'managed_deletion_health_query_failed'
    || code === 'managed_deletion_health_contract_invalid'
    || code === 'managed_deletion_health_threshold_invalid'
  ) return code
  return 'managed_deletion_health_unknown_failure'
}

async function respondWithManagedDeletionHealth(
  supabase: ReturnType<typeof getServiceRoleClient>,
  body: Record<string, unknown>,
  metrics: CleanupHistoryCronMetrics,
) {
  try {
    const result = await readManagedDeletionHealth({ supabase })
    if (!result.schemaAvailable) return NextResponse.json(body)
    metrics.managed_health_healthy = result.snapshot.healthy
    metrics.managed_health_critical = result.snapshot.critical_count
    metrics.managed_health_warning = result.snapshot.warning_count
    if (!result.snapshot.healthy || result.snapshot.critical_count > 0) {
      console.error('[managed-deletion-health] degraded', {
        critical_count: result.snapshot.critical_count,
        warning_count: result.snapshot.warning_count,
      })
      return NextResponse.json({
        error: 'Managed deletion health degraded',
        managed_deletion_health: {
          critical_count: result.snapshot.critical_count,
          warning_count: result.snapshot.warning_count,
        },
      }, { status: 503 })
    }
    return NextResponse.json(body)
  } catch (error) {
    console.error('[managed-deletion-health] probe failed', {
      error_code: managedDeletionHealthErrorCode(error),
    })
    return NextResponse.json(
      { error: 'Failed to verify managed deletion health' },
      { status: 503 },
    )
  }
}

function isArchiveStagingCleanupEnabled(): boolean {
  return process.env.CLASSROOM_ARCHIVE_STAGING_CLEANUP_ENABLED
    ?.trim()
    .toLowerCase() === 'true'
}

function getCronAuthHeader(request: NextRequest): string | null {
  return request.headers.get('authorization') ?? request.headers.get('Authorization')
}

// PostgreSQL returns UUIDs in canonical lowercase form. Each ID belongs to
// one parent, so a repeated ID across pages or chunks means coverage is uncertain.
const POSTGRES_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

function createInventoryCheck() {
  const seen = new Set<string>()
  return (rows: readonly unknown[]) => {
    if (rows.length > CLEANUP_PAGE_SIZE) return false
    for (const row of rows) {
      if (!row || typeof row !== 'object' || !('id' in row)) return false
      const { id } = row
      if (typeof id !== 'string' || !POSTGRES_UUID.test(id) || seen.has(id)) return false
      seen.add(id)
    }
    return true
  }
}

async function loadExpiredClassroomIds(
  supabase: any,
  cutoffDate: string
): Promise<{ ids: string[]; error: any }> {
  const { rows, error } = await loadPagedRows<IdRow>(() =>
    supabase
      .from('classrooms')
      .select('id')
      .not('end_date', 'is', null)
      .lt('end_date', cutoffDate),
    CLEANUP_PAGE_SIZE, 'id', true, createInventoryCheck()
  )

  if (error) return { ids: [], error }
  return { ids: rows.map((row) => row.id), error: null }
}

async function loadIdsByParentIds(
  supabase: any,
  table: string,
  parentColumn: string,
  parentIds: string[]
): Promise<{ ids: string[]; error: any }> {
  if (parentIds.length === 0) return { ids: [], error: null }

  const { rows, error } = await loadChunkedRows<IdRow>({
    supabase,
    table,
    select: 'id',
    filters: [{ column: parentColumn, values: parentIds }],
    pageSize: CLEANUP_PAGE_SIZE,
    requireDataArray: true,
    validatePage: createInventoryCheck(),
  })

  if (error) return { ids: [], error }
  return { ids: rows.map((row) => row.id), error: null }
}

async function deleteHistoryByParentIds(
  supabase: any,
  table: string,
  parentColumn: string,
  parentIds: string[],
  preservedTrigger?: string
): Promise<{ deleted: number; error: any }> {
  let deleted = 0

  for (const parentIdChunk of chunkValues(parentIds, DELETE_CHUNK_SIZE)) {
    let deleteQuery = supabase
      .from(table)
      .delete({ count: 'exact' })
    if (preservedTrigger) {
      deleteQuery = deleteQuery.neq('trigger', preservedTrigger)
    }
    const { count, error } = await deleteQuery.in(parentColumn, parentIdChunk)

    if (error) return { deleted, error }
    if (!Number.isSafeInteger(count) || count < 0 || !Number.isSafeInteger(deleted + count)) {
      return { deleted, error: new Error('Missing or invalid history deletion count') }
    }
    deleted += count
  }

  return { deleted, error: null }
}

async function runCleanupHistory(
  supabase: ReturnType<typeof getServiceRoleClient>,
  metrics: CleanupHistoryCronMetrics,
) {
  if (!await cleanupClassroomJoinLimiter(supabase)) {
    return NextResponse.json(
      { error: 'Classroom join limiter cleanup unhealthy' },
      { status: 503 },
    )
  }
  // Classroom end dates are Toronto calendar days, even across clock changes.
  const cutoffDate = addDaysToDateString(getTodayInToronto(), -30)

  const classroomPurge = await runClassroomPurgeSafetyNet()
  const coldClassroomPurge = await runColdClassroomPurgeSafetyNet(10)
  const courseBlueprintPurge = await runCourseBlueprintPurgeSafetyNet()
  const studentPurge = await runStudentPurgeSafetyNet()
  Object.assign(metrics, {
    classroom_purge_processed: classroomPurge.processed,
    classroom_purge_completed: classroomPurge.completed,
    classroom_purge_failed: classroomPurge.failed,
    cold_classroom_purge_processed: coldClassroomPurge.processed,
    cold_classroom_purge_completed: coldClassroomPurge.completed,
    cold_classroom_purge_failed: coldClassroomPurge.failed,
    course_blueprint_purge_processed: courseBlueprintPurge.processed,
    course_blueprint_purge_completed: courseBlueprintPurge.completed,
    course_blueprint_purge_failed: courseBlueprintPurge.failed,
    student_purge_processed: studentPurge.processed,
    student_purge_completed: studentPurge.completed,
    student_purge_failed: studentPurge.failed,
  })
  const studentPurgeHealth = await readStudentPurgeHealth()
  if (studentPurgeHealth.schemaAvailable) {
    const snapshot = studentPurgeHealth.snapshot
    Object.assign(metrics, {
      student_health_active: snapshot.active_count,
      student_health_stuck: snapshot.stuck_count,
      student_health_failed: snapshot.failed_count,
      student_health_orphan_fences: snapshot.orphan_fence_count,
      student_health_processing_lease_drift: snapshot.processing_lease_drift_count,
    })
    if (
      studentPurge.failed > 0
      || snapshot.stuck_count > 0
      || snapshot.failed_count > 0
      || snapshot.orphan_fence_count > 0
      || snapshot.processing_lease_drift_count > 0
    ) {
      console.error('[student-purge-health] degraded', snapshot)
      return NextResponse.json({ error: 'Student purge health degraded' }, { status: 503 })
    }
  }
  const objectCleanupEnabled = isClassroomArchiveObjectCleanupEnabled()
  let archiveStagingCleaned: number | undefined
  if (isArchiveStagingCleanupEnabled() || objectCleanupEnabled) {
    const response = await supabase.rpc('cleanup_expired_classroom_archive_snapshots')
    if (
      response.error
      || !Number.isSafeInteger(response.data)
      || response.data < 0
    ) {
      console.error('Error cleaning expired classroom archive staging')
      return NextResponse.json(
        { error: 'Failed to clean classroom archive staging' },
        { status: 500 },
      )
    }
    archiveStagingCleaned = response.data
    metrics.archive_staging_cleaned = archiveStagingCleaned
  }
  let archiveObjectCleanup: { claimed: number; deleted: number; failed: number } | undefined
  if (objectCleanupEnabled) {
    const result = await runClassroomArchiveObjectCleanup({
      supabase,
      leaseToken: resolveClassroomArchiveObjectCleanupLeaseToken(),
    })
    if (!result.ok || result.retry_recording_failed > 0) {
      console.error(
        'Error cleaning abandoned classroom archive objects:',
        result.ok ? 'archive_object_cleanup_retry_unrecorded' : result.error_code,
      )
      return NextResponse.json(
        { error: 'Failed to clean classroom archive objects' },
        { status: 503 },
      )
    }
    archiveObjectCleanup = {
      claimed: result.claimed,
      deleted: result.deleted,
      failed: result.failed,
    }
    Object.assign(metrics, {
      archive_objects_claimed: result.claimed,
      archive_objects_deleted: result.deleted,
      archive_objects_failed: result.failed,
    })
  }
  const saveOperationCutoff = subDays(new Date(), SAVE_OPERATION_RETENTION_DAYS).toISOString()
  const saveOperationCleanup = await supabase.rpc(
    'cleanup_assignment_doc_save_operations',
    { p_completed_before: saveOperationCutoff }
  )
  const saveOperationCleanupCount = saveOperationCleanup.data
  if (
    saveOperationCleanup.error
    || typeof saveOperationCleanupCount !== 'number'
    || !Number.isSafeInteger(saveOperationCleanupCount)
    || saveOperationCleanupCount < 0
  ) {
    console.error('Error cleaning assignment save operation digests')
    return NextResponse.json(
      { error: 'Failed to clean assignment save operations' },
      { status: 500 }
    )
  }
  metrics.save_operations_deleted = saveOperationCleanupCount

  const { ids: classroomIds, error: classroomsError } = await loadExpiredClassroomIds(
    supabase,
    cutoffDate
  )

  if (classroomsError) {
    console.error('Error fetching classrooms for cleanup')
    return NextResponse.json(
      { error: 'Failed to fetch classrooms' },
      { status: 500 }
    )
  }
  metrics.expired_classrooms_scanned = classroomIds.length

  if (classroomIds.length === 0) {
    metrics.assignment_history_deleted = 0
    metrics.test_history_deleted = 0
    metrics.history_rows_deleted = 0
    return respondWithManagedDeletionHealth(supabase, {
      status: 'ok',
      deleted: 0,
      ...(archiveStagingCleaned === undefined
        ? {}
        : { archive_staging_cleaned: archiveStagingCleaned }),
      ...(archiveObjectCleanup === undefined
        ? {}
        : { archive_object_cleanup: archiveObjectCleanup }),
      ...(classroomPurge.processed > 0
        ? { classroom_purge: classroomPurge }
        : {}),
      ...(coldClassroomPurge.processed > 0
        ? { cold_classroom_purge: coldClassroomPurge }
        : {}),
      ...(courseBlueprintPurge.processed > 0
        ? { course_blueprint_purge: courseBlueprintPurge }
        : {}),
      ...(studentPurge.processed > 0
        ? { student_purge: studentPurge }
        : {}),
    }, metrics)
  }

  let deleted = 0

  const { ids: assignmentIds, error: assignmentsError } = await loadIdsByParentIds(
    supabase,
    'assignments',
    'classroom_id',
    classroomIds
  )

  if (assignmentsError) {
    console.error('Error fetching assignments for cleanup')
    return NextResponse.json(
      { error: 'Failed to fetch assignments' },
      { status: 500 }
    )
  }

  const { ids: assignmentDocIds, error: docsError } = await loadIdsByParentIds(
    supabase,
    'assignment_docs',
    'assignment_id',
    assignmentIds
  )

  if (docsError) {
    console.error('Error fetching assignment docs for cleanup')
    return NextResponse.json(
      { error: 'Failed to fetch assignment docs' },
      { status: 500 }
    )
  }

  const { deleted: assignmentHistoryDeleted, error: assignmentHistoryError } =
    await deleteHistoryByParentIds(
      supabase,
      'assignment_doc_history',
      'assignment_doc_id',
      assignmentDocIds,
      'submit'
    )

  if (assignmentHistoryError) {
    console.error('Error deleting assignment doc history')
    return NextResponse.json(
      { error: 'Failed to delete history' },
      { status: 500 }
    )
  }
  deleted += assignmentHistoryDeleted
  metrics.assignment_history_deleted = assignmentHistoryDeleted

  const { ids: testIds, error: testsError } = await loadIdsByParentIds(
    supabase,
    'tests',
    'classroom_id',
    classroomIds
  )

  if (testsError) {
    console.error('Error fetching tests for cleanup')
    return NextResponse.json(
      { error: 'Failed to fetch tests' },
      { status: 500 }
    )
  }

  const { ids: testAttemptIds, error: attemptsError } = await loadIdsByParentIds(
    supabase,
    'test_attempts',
    'test_id',
    testIds
  )

  if (attemptsError) {
    console.error('Error fetching test attempts for cleanup')
    return NextResponse.json(
      { error: 'Failed to fetch test attempts' },
      { status: 500 }
    )
  }

  const { deleted: testHistoryDeleted, error: testHistoryError } =
    await deleteHistoryByParentIds(
      supabase,
      'test_attempt_history',
      'test_attempt_id',
      testAttemptIds
    )

  if (testHistoryError) {
    console.error('Error deleting test attempt history')
    return NextResponse.json(
      { error: 'Failed to delete history' },
      { status: 500 }
    )
  }
  deleted += testHistoryDeleted
  metrics.test_history_deleted = testHistoryDeleted
  metrics.history_rows_deleted = deleted

  return respondWithManagedDeletionHealth(supabase, {
    status: 'ok',
    deleted,
    ...(archiveStagingCleaned === undefined
      ? {}
      : { archive_staging_cleaned: archiveStagingCleaned }),
    ...(archiveObjectCleanup === undefined
      ? {}
      : { archive_object_cleanup: archiveObjectCleanup }),
    ...(classroomPurge.processed > 0
      ? { classroom_purge: classroomPurge }
      : {}),
    ...(coldClassroomPurge.processed > 0
      ? { cold_classroom_purge: coldClassroomPurge }
      : {}),
    ...(courseBlueprintPurge.processed > 0
      ? { course_blueprint_purge: courseBlueprintPurge }
      : {}),
    ...(studentPurge.processed > 0
      ? { student_purge: studentPurge }
      : {}),
  }, metrics)
}

async function handle(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret) {
    console.error('CRON_SECRET is not set')
    return NextResponse.json(
      { error: 'CRON_SECRET not configured' },
      { status: 500 }
    )
  }

  const authHeader = getCronAuthHeader(request)
  if (authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const supabase = getServiceRoleClient()
  let run
  try {
    run = await beginCleanupHistoryCronRun({
      supabase,
      invocation: resolveCleanupHistoryInvocation(request),
    })
  } catch (error) {
    console.error('[cron-run-ledger] begin failed', {
      error_code: cronRunLedgerErrorCode(error),
    })
    return NextResponse.json({ error: 'Failed to record cleanup run' }, { status: 503 })
  }

  if (run.schemaAvailable && !run.started) {
    return NextResponse.json({ error: 'Cleanup already running' }, { status: 409 })
  }

  const metrics: CleanupHistoryCronMetrics = {}
  let response: NextResponse
  try {
    response = await runCleanupHistory(supabase, metrics)
  } catch (error) {
    try {
      await finishCleanupHistoryCronRun({
        supabase,
        run,
        status: 'failed',
        httpStatus: 500,
        errorCode: 'unhandled_error',
        metrics,
      })
    } catch (ledgerError) {
      console.error('[cron-run-ledger] finish failed', {
        error_code: cronRunLedgerErrorCode(ledgerError),
      })
    }
    throw error
  }

  const errorCode = await responseErrorCode(response)
  try {
    await finishCleanupHistoryCronRun({
      supabase,
      run,
      status: errorCode === null ? 'succeeded' : 'failed',
      httpStatus: response.status,
      errorCode,
      metrics,
    })
  } catch (error) {
    console.error('[cron-run-ledger] finish failed', {
      error_code: cronRunLedgerErrorCode(error),
    })
    return NextResponse.json({ error: 'Failed to record cleanup run' }, { status: 503 })
  }
  return response
}

export const GET = withErrorHandler('GetCronCleanupHistory', async (request: NextRequest) => {
  return handle(request)
})

export const POST = withErrorHandler('PostCronCleanupHistory', async (request: NextRequest) => {
  return handle(request)
})
