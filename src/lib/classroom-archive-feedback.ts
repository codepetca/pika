import type { ClassroomHotArchiveRecoverySummary } from '@/lib/contracts/classroom-lifecycle'
import type { TeacherArchivedClassroomState } from '@/lib/teacher-classrooms-client'

type Attempt = { classroomId: string; operationId: string } & (
  | { kind: 'restore'; archiveId: string }
  | { kind: 'copy'; revision: number }
)

export type ArchiveFeedback = {
  attempt: Attempt
  status: 'check' | 'reported' | 'retry' | 'blocked' | 'unavailable' | 'restored' | 'copied'
}

// Only the result for this exact request can permit another write. Never render wire errors.
export function archiveFeedback(attempt: Attempt, result: unknown): ArchiveFeedback {
  const pending = { attempt, status: 'check' } as const
  if (!result || typeof result !== 'object' || !('operation_id' in result)
    || result.operation_id !== attempt.operationId || !('ok' in result)) return pending
  if (result.ok === true) {
    if (attempt.kind === 'restore' && (!('archive_id' in result) || result.archive_id !== attempt.archiveId)) {
      return pending
    }
    return { attempt, status: 'reported' }
  }
  if (result.ok !== false || !('error_code' in result) || !('retryable' in result)) return pending
  const code = result.error_code
  if (code === 'classroom_archive_restore_not_enabled' || code === 'classroom_archive_export_not_enabled'
    || code === 'classroom_archive_restore_budget_unavailable') return { attempt, status: 'unavailable' }
  if (result.retryable === false) return { attempt, status: 'blocked' }
  const safeFailure = attempt.kind === 'restore'
    ? code === 'classroom_archive_download_failed' || code === 'classroom_archive_metadata_read_failed'
    : code === 'archive_snapshot_read_failed' || code === 'archive_resource_read_failed'
  if (safeFailure && result.retryable === true) return { attempt, status: 'retry' }
  return pending
}

export function isResumableHotArchiveOperation(
  recovery: ClassroomHotArchiveRecoverySummary | undefined,
): boolean {
  const operation = recovery?.latest_operation
  if (!operation) return false
  if (
    recovery.current_revision === null
    || operation.source_revision !== recovery.current_revision
  ) return false
  const canRetry = (operation.status === 'snapshot_ready' && operation.retryable !== false)
    || (operation.status === 'failed' && operation.retryable)
  if (!canRetry) return false
  return operation.retention.mode === 'teacher_managed'
    || Date.parse(operation.retention.delete_after) > Date.now()
}

// A successful list read alone proves nothing about a particular classroom.
export function reconcileArchive(
  feedback: ArchiveFeedback,
  state: TeacherArchivedClassroomState,
): ArchiveFeedback | null {
  const { attempt, status } = feedback
  const hot = state.classrooms.some(row => row.id === attempt.classroomId && row.archived_at)
  const stored = state.coldArchives.find(row => row.classroom_id === attempt.classroomId)
  if (attempt.kind === 'restore') {
    if (hot && !stored) return { attempt, status: 'restored' }
    if (status === 'restored' || (stored && stored.archive_id !== attempt.archiveId)) return null
    return feedback
  }

  if (!hot || stored) return status === 'copied' ? null : feedback
  const recovery = state.hotArchiveRecovery?.find(row => row.classroom_id === attempt.classroomId)
  if (state.hotArchiveRecoveryStatusAvailable === false || recovery?.current_revision == null) {
    return status === 'copied' ? null : feedback
  }
  if (recovery.current_revision !== attempt.revision) return null
  if (recovery.latest_archive?.source_revision === attempt.revision) return { attempt, status: 'copied' }
  const operation = recovery.latest_operation
  if (operation?.operation_id === attempt.operationId && operation.source_revision === attempt.revision) {
    if (operation.status === 'failed' && operation.retryable === false) return { attempt, status: 'blocked' }
    // Let the existing Resume action own an interrupted, still valid snapshot.
    // A status read never posts or replaces the server operation ID.
    if (status === 'check' && recovery.export_available && isResumableHotArchiveOperation(recovery)) {
      return operation.status === 'snapshot_ready' ? null : { attempt, status: 'retry' }
    }
  }
  return status === 'copied' ? null : feedback
}
