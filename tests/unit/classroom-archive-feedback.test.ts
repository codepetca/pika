import { describe, expect, it } from 'vitest'
import { archiveFeedback, reconcileArchive } from '@/lib/classroom-archive-feedback'
import type { TeacherArchivedClassroomState } from '@/lib/teacher-classrooms-client'
import { createMockClassroom } from '../helpers/mocks'

const restore = { kind: 'restore', classroomId: 'c', archiveId: 'a', operationId: 'op' } as const
const copy = { kind: 'copy', classroomId: 'c', revision: 4, operationId: 'op' } as const
const classroom = createMockClassroom({ id: 'c', archived_at: '2026-01-01T00:00:00Z' })
const stored = {
  classroom_id: 'c', archive_id: 'a', title: 'History',
  archived_at: '2026-01-01T00:00:00Z', compacted_at: '2026-01-02T00:00:00Z',
}
const empty: TeacherArchivedClassroomState = { classrooms: [], coldArchives: [], coldArchiveRestoreEnabled: true }
const hot = { ...empty, classrooms: [classroom] }
const recovery = {
  classroom_id: 'c', current_revision: 4, export_available: true, latest_archive: null, latest_operation: null,
}

describe('archive status reconciliation', () => {
  it('only confirms a restore when the same classroom is archived and no stored row remains', () => {
    const pending = archiveFeedback(restore, null)
    for (const state of [
      empty, { ...hot, coldArchives: [stored] }, { ...hot, classrooms: [{ ...classroom, id: 'other' }] },
      { ...hot, classrooms: [{ ...classroom, archived_at: null }] },
    ]) expect(reconcileArchive(pending, state)?.status).toBe('check')
    expect(reconcileArchive(pending, hot)?.status).toBe('restored')
  })

  it('requires a current verified copy and releases a superseded request', () => {
    const pending = archiveFeedback(copy, null)
    expect(reconcileArchive(pending, { ...hot, hotArchiveRecovery: [recovery] })).toEqual(pending)
    const verified = {
      ...recovery,
      latest_archive: {
        archive_id: 'a', operation_id: 'op', verified_at: '', created_at: '', source_revision: 4,
        compressed_byte_size: 11, retention: { mode: 'teacher_managed' as const, delete_after: null },
      },
    }
    const state = { ...hot, hotArchiveRecovery: [verified] }
    expect(reconcileArchive(pending, { ...state, hotArchiveRecoveryStatusAvailable: false })).toEqual(pending)
    expect(reconcileArchive(pending, state)?.status).toBe('copied')
    expect(reconcileArchive(pending, { ...hot, hotArchiveRecovery: [{ ...verified, current_revision: 5 }] })).toBeNull()
  })

  it('resumes only the same live snapshot and preserves a terminal block', () => {
    const pending = archiveFeedback(copy, null)
    const snapshot = {
      status: 'snapshot_ready' as const, operation_id: 'op', source_revision: 4, updated_at: '',
      retryable: null, retention: { mode: 'teacher_managed' as const, delete_after: null },
    }
    const current = { ...hot, hotArchiveRecovery: [{ ...recovery, latest_operation: snapshot }] }
    expect(reconcileArchive(pending, current)).toBeNull()
    expect(reconcileArchive({ attempt: copy, status: 'blocked' }, current)?.status).toBe('blocked')
    for (const operation of [
      { ...snapshot, retryable: false }, { ...snapshot, operation_id: 'other' },
      { ...snapshot, retention: { mode: 'scheduled' as const, delete_after: '2020-01-01T00:00:00Z' } },
    ]) {
      const state = { ...hot, hotArchiveRecovery: [{ ...recovery, latest_operation: operation }] }
      expect(reconcileArchive(pending, state)).toEqual(pending)
    }
  })

  it('permits resubmission only for known safe failures of the same attempt', () => {
    const response = {
      ok: false, operation_id: 'op', error_code: 'classroom_archive_download_failed', retryable: true,
    }
    expect(archiveFeedback(restore, response).status).toBe('retry')
    expect(archiveFeedback(restore, { ...response, operation_id: 'other' }).status).toBe('check')
    expect(archiveFeedback(restore, { ...response, error_code: 'classroom_archive_recovery_unverified' }).status).toBe('check')
    expect(archiveFeedback(restore, { ...response, error_code: 'classroom_archive_restore_not_enabled' }).status).toBe('unavailable')
    expect(archiveFeedback(restore, { ...response, retryable: false }).status).toBe('blocked')
    expect(archiveFeedback(restore, { ok: true, operation_id: 'op', archive_id: 'other' }).status).toBe('check')
    expect(archiveFeedback(restore, { ok: true, operation_id: 'op', archive_id: 'a' }).status).toBe('reported')
  })
})
