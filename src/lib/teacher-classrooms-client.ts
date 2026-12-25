import type { Classroom } from '@/types'
import {
  teacherArchivedClassroomRecoverySchema,
  type ClassroomColdArchiveSummary,
  type TeacherArchivedClassroomRecovery,
  type ClassroomHotArchiveRecoverySummary,
} from '@/lib/contracts/classroom-lifecycle'
import { fetchJSONWithCache, invalidateCachedJSONMatching } from '@/lib/request-cache'
import { getCurrentUserId } from '@/lib/client-identity'

type TeacherClassroomsResponse = {
  classrooms: Classroom[]
  recovery?: TeacherArchivedClassroomRecovery
}

type TeacherClassroomsOptions = {
  archived?: boolean
}

export const TEACHER_CLASSROOMS_CACHE_PREFIX = 'teacher-classrooms:'
const TEACHER_CLASSROOMS_CACHE_TTL_MS = 20_000

export type TeacherArchivedClassroomState = {
  classrooms: Classroom[]
  coldArchives: ClassroomColdArchiveSummary[]
  coldArchiveRestoreEnabled: boolean
  hotClassroomPurgeEnabledIds?: string[]
  coldClassroomPurgeEnabledIds?: string[]
  hotArchiveRecovery?: ClassroomHotArchiveRecoverySummary[]
  hotArchiveRecoveryStatusAvailable?: boolean
}

function getTeacherClassroomsListSegment(options: TeacherClassroomsOptions = {}) {
  return options.archived ? 'archived-list' : 'active-list'
}

async function getTeacherClassroomsCacheKey(options: TeacherClassroomsOptions = {}): Promise<string | null> {
  const userId = await getCurrentUserId()
  return userId === null ? null : `${TEACHER_CLASSROOMS_CACHE_PREFIX}${userId}:${getTeacherClassroomsListSegment(options)}`
}

async function fetchTeacherClassroomsFromApi(options: TeacherClassroomsOptions = {}): Promise<TeacherClassroomsResponse> {
  const response = await fetch(options.archived ? '/api/teacher/classrooms?archived=true' : '/api/teacher/classrooms')
  const data = await response.json().catch(() => null)
  if (!options.archived) {
    if (!response.ok) {
      throw new Error(typeof data?.error === 'string' ? data.error : 'Failed to load classrooms')
    }
    return { classrooms: data?.classrooms || [] }
  }

  // Validate before the cache can treat a broken response as a successful empty read.
  const unavailable = 'Could not load archived classrooms'
  if (!response.ok || !Array.isArray(data?.classrooms) || data.classrooms.some((row: Partial<Classroom> | null) =>
    typeof row?.id !== 'string' || !row.id.trim() || typeof row.title !== 'string'
    || typeof row.archived_at !== 'string' || !Number.isFinite(Date.parse(row.archived_at))
  )) throw new Error(unavailable)

  const recovery = teacherArchivedClassroomRecoverySchema.safeParse({
    cold_archives: data.cold_archives === undefined ? [] : data.cold_archives,
    cold_archive_restore_enabled: data.cold_archive_restore_enabled === undefined ? false : data.cold_archive_restore_enabled,
    hot_classroom_purge_enabled_ids: data.hot_classroom_purge_enabled_ids,
    cold_classroom_purge_enabled_ids: data.cold_classroom_purge_enabled_ids,
    hot_archive_recovery: data.hot_archive_recovery,
    hot_archive_recovery_status_available: data.hot_archive_recovery_status_available,
  })
  if (!recovery.success) throw new Error(unavailable)
  return { classrooms: data.classrooms, recovery: recovery.data }
}

async function fetchTeacherClassroomsResponse(
  options: TeacherClassroomsOptions = {},
): Promise<TeacherClassroomsResponse> {
  const cacheKey = await getTeacherClassroomsCacheKey(options)
  if (!cacheKey) {
    return fetchTeacherClassroomsFromApi(options)
  }

  return fetchJSONWithCache<TeacherClassroomsResponse>(
    cacheKey,
    () => fetchTeacherClassroomsFromApi(options),
    TEACHER_CLASSROOMS_CACHE_TTL_MS,
  )
}

export async function fetchTeacherClassrooms(options: TeacherClassroomsOptions = {}): Promise<Classroom[]> {
  const data = await fetchTeacherClassroomsResponse(options)

  return data.classrooms
}

export async function fetchTeacherArchivedClassroomState(): Promise<TeacherArchivedClassroomState> {
  const data = await fetchTeacherClassroomsResponse({ archived: true })
  const recovery = data.recovery
  if (!recovery) throw new Error('Could not load archived classrooms')
  return {
    classrooms: data.classrooms,
    coldArchives: recovery.cold_archives,
    coldArchiveRestoreEnabled: recovery.cold_archive_restore_enabled,
    hotClassroomPurgeEnabledIds: recovery.hot_classroom_purge_enabled_ids,
    coldClassroomPurgeEnabledIds: recovery.cold_classroom_purge_enabled_ids,
    hotArchiveRecovery: recovery.hot_archive_recovery,
    hotArchiveRecoveryStatusAvailable: recovery.hot_archive_recovery_status_available,
  }
}

export function invalidateTeacherClassrooms() {
  invalidateCachedJSONMatching(TEACHER_CLASSROOMS_CACHE_PREFIX)
}
