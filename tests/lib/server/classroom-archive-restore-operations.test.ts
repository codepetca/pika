import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  CLASSROOM_ARCHIVE_V1_RESOURCES,
  CLASSROOM_ARCHIVE_V2_RESOURCES,
} from '@/lib/contracts/classroom-archive-resources'
import { buildClassroomArchiveBundle } from '@/lib/server/classroom-archive-format'
import {
  classroomArchiveRestoreObjectPath,
} from '@/lib/server/classroom-archive-restore'
import {
  isClassroomArchiveRestoreAllowed,
  resolveClassroomArchiveRestoreDatabaseBudget,
  restoreClassroomArchive,
} from '@/lib/server/classroom-archive-restore-operations'

const ARCHIVE_ID = '00000000-0000-4000-8000-000000000001'
const CLASSROOM_ID = '00000000-0000-4000-8000-000000000002'
const TEACHER_ID = '00000000-0000-4000-8000-000000000003'
const OPERATION_ID = '00000000-0000-4000-8000-000000000004'
const STUDENT_ID = '00000000-0000-4000-8000-000000000005'
const ASSIGNMENT_ID = '10000000-0000-4000-8000-000000000001'
const DOC_ID = '10000000-0000-4000-8000-000000000002'
const ARTIFACT_ID = '10000000-0000-4000-8000-000000000003'

function resources() {
  return {
    ...Object.fromEntries(CLASSROOM_ARCHIVE_V1_RESOURCES.map((resource) => [resource.table, []])),
    classrooms: [{ id: CLASSROOM_ID, teacher_id: TEACHER_ID, title: 'Restore fixture', archived_at: '2026-07-13T12:00:00.000Z' }],
    assignments: [{ id: ASSIGNMENT_ID, classroom_id: CLASSROOM_ID, created_by: TEACHER_ID }],
    assignment_docs: [{ id: DOC_ID, assignment_id: ASSIGNMENT_ID, student_id: STUDENT_ID }],
    assignment_submission_artifacts: [{
      id: ARTIFACT_ID,
      assignment_doc_id: DOC_ID,
      student_id: STUDENT_ID,
      storage_path: 'student/evidence.png',
    }],
  }
}

function archiveV1ResourceCounts() {
  return Object.fromEntries(
    CLASSROOM_ARCHIVE_V1_RESOURCES.map((resource) => [
      resource.table,
      ['classrooms', 'assignments', 'assignment_docs', 'assignment_submission_artifacts']
        .includes(resource.table) ? 1 : 0,
    ]),
  )
}

function archiveV2ResourceCounts() {
  return Object.fromEntries(
    CLASSROOM_ARCHIVE_V2_RESOURCES.map((resource) => [
      resource.table,
      ['classrooms', 'assignments', 'assignment_docs', 'assignment_submission_artifacts']
        .includes(resource.table) ? 1 : 0,
    ]),
  )
}

const INLINE_ID = '10000000-0000-4000-8000-000000000008'
const STORAGE_ONLY_ID = '00000000-0000-4000-8000-000000000006'
const TEST_ID = '10000000-0000-4000-8000-000000000007'

function fixture(options: {
  archiveVersion?: 1 | 2
  withOverrides?: boolean
  withItems?: boolean
  storageOnlySubject?: boolean
  inlineImage?: boolean
  imageSource?: string
  staleReservation?: boolean
  wrongTestFileOwner?: boolean
}) {
  const { archiveVersion: version = 1, withOverrides, withItems, storageOnlySubject } = options
  const sourceResources = resources()
  if (options.inlineImage) {
    const src = options.imageSource ?? 'https://project.supabase.co/storage/v1/object/public/submission-images/student/inline.png'
    const attrs = { storage_bucket: 'submission-images', storage_path: 'student/inline.png', managed_object_id: INLINE_ID, src }
    Object.assign(sourceResources.assignment_docs[0], {
      content: { type: 'image', attrs, link: 'https://other.example/storage/v1/object/public/submission-images/student/inline.png' },
    })
    Object.assign(sourceResources, {
      assignment_doc_history: [{
        id: '20000000-0000-4000-8000-000000000001', assignment_doc_id: DOC_ID,
        snapshot: { type: 'image', attrs }, patch: null,
      }, {
        id: '20000000-0000-4000-8000-000000000002', assignment_doc_id: DOC_ID,
        snapshot: null, patch: [
          { op: 'add', path: '/content/0', value: { type: 'image', attrs: { src } } },
          { op: 'replace', path: '/content/0/attrs/src', value: src },
          { op: 'add', path: '/content/0/attrs/managed_object_id', value: INLINE_ID },
          { op: 'add', path: '/content/0/attrs/storage_path', value: attrs.storage_path },
        ],
      }],
    })
  }
  if (withOverrides) Object.assign(sourceResources, {
    gradebook_score_overrides: [{ id: '15700000-0000-4000-8000-000000000020', classroom_id: CLASSROOM_ID, student_id: STUDENT_ID, created_by: TEACHER_ID, assessment_id: ASSIGNMENT_ID, assessment_type: 'assignment', earned: 8 }],
  })
  if (withItems) Object.assign(sourceResources, {
    gradebook_items: [{ id: '16100000-0000-4000-8000-000000000020', classroom_id: CLASSROOM_ID, created_by: TEACHER_ID, title: 'Attendance', points_possible: 20 }],
    gradebook_item_scores: [{ id: '16100000-0000-4000-8000-000000000021', classroom_id: CLASSROOM_ID, item_id: '16100000-0000-4000-8000-000000000020', student_id: STUDENT_ID, earned: 18, returned_at: '2026-07-12T12:00:00.000Z' }],
  })
  if (storageOnlySubject) Object.assign(sourceResources, {
    tests: [{
      id: TEST_ID,
      classroom_id: CLASSROOM_ID,
      created_by: TEACHER_ID,
      documents: [{
        id: '10000000-0000-4000-8000-000000000008',
        title: 'Archived reference',
        source: 'upload',
        storage_bucket: 'test-documents',
        storage_path: 'teacher/reference.png',
      }],
    }],
  })
  const archiveResources = version === 2
    ? Object.fromEntries(
        CLASSROOM_ARCHIVE_V2_RESOURCES.map((resource) => [
          resource.table,
          sourceResources[resource.table as keyof typeof sourceResources] || [],
        ]),
      )
    : sourceResources
  return buildClassroomArchiveBundle({
    version,
    archiveId: ARCHIVE_ID,
    classroomId: CLASSROOM_ID,
    teacherId: TEACHER_ID,
    createdAt: '2026-07-13T12:00:00.000Z',
    source: {
      schemaMigration: version === 2
        ? '105_classroom_archive_v2_contract'
        : '082_verified_classroom_archive_exports',
      appCommit: 'abcdef1',
    },
    retention: { mode: 'teacher_managed', delete_after: null },
    resources: archiveResources,
    actors: [
      { id: TEACHER_ID, email: 'teacher@example.test', role: 'teacher', profile: null },
      {
        id: STUDENT_ID,
        email: 'student@example.test',
        role: 'student',
        profile: {
          id: '10000000-0000-4000-8000-000000000004',
          user_id: STUDENT_ID,
          student_number: 'S1',
          first_name: 'Restore',
          last_name: 'Student',
          created_at: '2026-07-13T12:00:00.000Z',
        },
      },
    ],
    storageObjects: [
      {
        bucket: 'assignment-artifacts',
        sourcePath: 'student/evidence.png',
        contentType: 'image/png',
        bytes: Buffer.from('restore evidence'),
      },
      ...(options.inlineImage ? [{
        bucket: 'submission-images' as const, sourcePath: 'student/inline.png',
        contentType: 'image/png', bytes: Buffer.from('inline image'),
        managedOwner: {
          objectId: INLINE_ID, purpose: 'student_inline_image' as const, createdByUserId: STUDENT_ID,
          dataSubjectUserId: STUDENT_ID, resourceType: 'assignment_doc', resourceId: DOC_ID,
        },
      }] : []),
      ...(storageOnlySubject ? [{
        bucket: 'test-documents' as const,
        sourcePath: 'teacher/reference.png',
        contentType: 'image/png',
        bytes: Buffer.from('archived test reference'),
        managedOwner: {
          objectId: '10000000-0000-4000-8000-000000000005',
          purpose: 'teacher_test_material' as const,
          createdByUserId: TEACHER_ID,
          dataSubjectUserId: STORAGE_ONLY_ID,
          resourceType: 'test',
          resourceId: options.wrongTestFileOwner ? ASSIGNMENT_ID : TEST_ID,
        },
      }] : []),
    ],
  })
}

function createSupabaseMock(options: {
  corruptArchive?: boolean
  beginError?: { code?: string; message?: string }
  completeMalformed?: boolean
  stageFailure?: boolean
  failureRecorded?: boolean
  failureRecordThrows?: boolean
  postUploadReadFailureOnce?: boolean
  stageRpcThrows?: boolean
  preexistingRestoreObject?: boolean
  metadataErrorOnce?: boolean
  v2Unavailable?: boolean
  v2BeginError?: { code?: string; message?: string }
  archiveVersion?: 1 | 2
  pre157?: boolean
  withOverrides?: boolean
  pre163?: boolean
  withItems?: boolean
  coldActors?: unknown[]
  storageOnlySubject?: boolean
  inlineImage?: boolean
  imageSource?: string
  staleReservation?: boolean
  missingStorageSubject?: boolean
  changedStudentRole?: boolean
  wrongTestFileOwner?: boolean
} = {}) {
  const bundle = fixture(options)
  const counts = Object.fromEntries(
    bundle.manifest.resources.map((resource) => [resource.table, resource.row_count]),
  )
  const archive = options.corruptArchive
    ? Uint8Array.from([...bundle.archive.slice(0, -1), bundle.archive.at(-1)! ^ 1])
    : bundle.archive
  const stored = new Map<string, Uint8Array>()
  const removed: string[] = []
  if (options.preexistingRestoreObject) {
    const object = bundle.manifest.storage_objects[0]
    const restorePath = classroomArchiveRestoreObjectPath({
      classroomId: CLASSROOM_ID,
      operationId: OPERATION_ID,
      sha256: object.sha256,
      sourcePath: object.source_path,
      contentType: object.content_type,
    })
    stored.set(`assignment-artifacts/${restorePath}`, Buffer.from('restore evidence'))
  }
  let postUploadReadFailed = false
  let metadataReads = 0
  let operationResourceCounts = counts
  const reservations = new Map<unknown, { id: unknown; storage_bucket: unknown; storage_path: unknown }>()
  const rpc = vi.fn(async (name: string, args: Record<string, unknown>) => {
    if ((options.storageOnlySubject || options.inlineImage) && name === 'begin_managed_storage_upload') {
      const reservation = {
        id: args.p_object_id, storage_bucket: args.p_storage_bucket, storage_path: args.p_storage_path,
        purpose: args.p_purpose, classroom_id: args.p_classroom_id, resource_id: args.p_resource_id,
        resource_type: args.p_resource_type, data_subject_user_id: args.p_data_subject_user_id,
        created_by_user_id: options.staleReservation ? TEACHER_ID : args.p_created_by_user_id,
      }
      reservations.set(reservation.id, reservation)
      return { data: { ...reservation, status: 'reserved' }, error: null }
    }
    if ((options.storageOnlySubject || options.inlineImage) && name === 'verify_managed_storage_upload') {
      return { data: { ...reservations.get(args.p_object_id), status: 'verified' }, error: null }
    }
    if (name === 'begin_classroom_archive_restore_v2') {
      if (options.v2Unavailable) {
        return { data: null, error: { code: 'PGRST202', message: 'missing v2 function' } }
      }
      if (options.v2BeginError) return { data: null, error: options.v2BeginError }
      operationResourceCounts = args.p_resource_counts as Record<string, number>
      return {
        data: {
          ok: true,
          status: 202,
          operation_id: OPERATION_ID,
          archive_id: ARCHIVE_ID,
          operation_status: 'snapshot_ready',
          replayed: false,
          resource_counts: operationResourceCounts,
          snapshot_expires_at: '2026-07-14T12:00:00.000Z',
          database_size_bytes: 100,
          required_headroom_bytes: 200,
          source_contract_version: bundle.manifest.version,
          archive_format_version: bundle.manifest.version,
          restore_contract_version: 2,
        },
        error: null,
      }
    }
    if (name === 'begin_classroom_archive_restore') {
      if (options.beginError) return { data: null, error: options.beginError }
      operationResourceCounts = counts
      return {
        data: {
          ok: true,
          status: 202,
          operation_id: OPERATION_ID,
          archive_id: ARCHIVE_ID,
          operation_status: 'snapshot_ready',
          replayed: false,
          resource_counts: operationResourceCounts,
          snapshot_expires_at: '2026-07-14T12:00:00.000Z',
          database_size_bytes: 100,
          required_headroom_bytes: 200,
        },
        error: null,
      }
    }
    if (name === 'stage_classroom_archive_restore_rows') {
      if (options.stageRpcThrows) throw new Error('staging transport unavailable')
      if (options.stageFailure) {
        return {
          data: {
            ok: false,
            status: 409,
            operation_id: OPERATION_ID,
            error_code: 'restore_staging_rejected',
            error: 'Restore staging rejected',
            retryable: false,
          },
          error: null,
        }
      }
      return {
        data: {
          ok: true,
          status: 202,
          operation_id: OPERATION_ID,
          table_name: args.p_table_name,
          staged_count: 1,
          expected_count: 1,
          restore_contract_version: 2,
        },
        error: null,
      }
    }
    if (name === 'stage_classroom_archive_object_upload') {
      return { data: true, error: null }
    }
    if (name === 'complete_classroom_archive_restore') {
      if (options.completeMalformed) {
        return { data: { ok: true, status: 201 }, error: null }
      }
      return {
        data: {
          ok: true,
          status: 201,
          operation_id: OPERATION_ID,
          archive_id: ARCHIVE_ID,
          operation_status: 'completed',
          replayed: false,
          resource_counts: operationResourceCounts,
          verification: {
            ...(args.p_verification as Record<string, unknown>),
            referential_integrity_verified: true,
          },
        },
        error: null,
      }
    }
    if (name === 'fail_classroom_archive_restore') {
      if (options.failureRecordThrows) throw new Error('failure record unavailable')
      return { data: options.failureRecorded !== false, error: null }
    }
    return { data: true, error: null }
  })

  const from = vi.fn((table: string) => {
    if (table === 'classroom_cold_archive_actors') {
      const query = {
        select: vi.fn(() => query), eq: vi.fn(() => query), order: vi.fn(() => query),
        range: vi.fn(async () => ({ data: options.coldActors, error: null })),
      }
      return query
    }
    if (table === 'classroom_archive_resource_contract_versions') {
      const data = CLASSROOM_ARCHIVE_V2_RESOURCES
        .filter((resource) => !options.pre157 || resource.table !== 'gradebook_score_overrides')
        .filter((resource) => !options.pre163 || !['gradebook_items', 'gradebook_item_scores'].includes(resource.table))
        .map((resource) => ({ table_name: resource.table }))
      const query = {
        select: vi.fn(() => query), eq: vi.fn(() => query), order: vi.fn(() => query),
        range: vi.fn(async () => ({ data, error: null, count: data.length })),
      }
      return query
    }
    if (table === 'classroom_archives') {
      const query = {
        select: vi.fn(() => query),
        eq: vi.fn(() => query),
        single: vi.fn(async () => {
          metadataReads += 1
          if (options.metadataErrorOnce && metadataReads === 1) {
            return { data: null, error: { code: 'PGRST503', message: 'temporarily unavailable' } }
          }
          return {
            data: {
            id: ARCHIVE_ID,
            classroom_id: CLASSROOM_ID,
            teacher_id: TEACHER_ID,
            storage_bucket: 'classroom-archives',
            storage_path: 'teacher/classroom/archive/classroom-v1.tar.gz',
            artifact_sha256: bundle.artifactSha256,
            content_sha256: bundle.manifest.content_sha256,
            compressed_byte_size: bundle.archive.byteLength,
            uncompressed_byte_size: bundle.uncompressedByteSize,
            resource_counts: counts,
            },
            error: null,
          }
        }),
      }
      return query
    }
    const query = {
      select: vi.fn(() => query),
      in: vi.fn(async () => ({
        data: [
          { id: TEACHER_ID, email: 'teacher@example.test', role: 'teacher' },
          { id: STUDENT_ID, email: 'student@example.test', role: options.changedStudentRole ? 'teacher' : 'student' },
          ...(options.storageOnlySubject && !options.missingStorageSubject
            ? [{ id: STORAGE_ONLY_ID, email: 'file-subject@example.test', role: 'student' }]
            : []),
        ],
        error: null,
      })),
    }
    return query
  })

  const storage = {
    from: vi.fn((bucket: string) => ({
      download: vi.fn(async (path: string) => {
        const bytes = bucket === 'classroom-archives'
          ? archive
          : stored.get(`${bucket}/${path}`)
        if (
          bucket !== 'classroom-archives' &&
          bytes &&
          options.postUploadReadFailureOnce &&
          !postUploadReadFailed
        ) {
          postUploadReadFailed = true
          throw new Error('transient read failure')
        }
        return bytes
          ? {
              data: {
                type: bucket === 'classroom-archives' ? 'application/gzip' : 'image/png',
                arrayBuffer: async () => bytes.buffer.slice(
                  bytes.byteOffset,
                  bytes.byteOffset + bytes.byteLength,
                ),
              },
              error: null,
            }
          : { data: null, error: { message: 'not found' } }
      }),
      upload: vi.fn(async (path: string, bytes: Uint8Array) => {
        stored.set(`${bucket}/${path}`, Uint8Array.from(bytes))
        return { data: { path }, error: null }
      }),
      remove: vi.fn(async (paths: string[]) => {
        for (const path of paths) {
          stored.delete(`${bucket}/${path}`)
          removed.push(`${bucket}/${path}`)
        }
        return { data: paths, error: null }
      }),
    })),
  }
  return { client: { rpc, from, storage } as any, from, removed, rpc, stored }
}

describe('classroom archive restore coordinator', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    vi.spyOn(console, 'info').mockImplementation(() => undefined)
  })

  const coldActors = [TEACHER_ID, STUDENT_ID].map(actor_id => ({ classroom_id: CLASSROOM_ID, actor_id }))
  const coldInput = (supabase: ReturnType<typeof createSupabaseMock>['client']) => ({
    supabase, operationId: OPERATION_ID, archiveId: ARCHIVE_ID,
    teacherId: TEACHER_ID, classroomId: CLASSROOM_ID, databaseBudgetBytes: 524288000,
    supabaseUrl: 'https://project.supabase.co',
  })

  it.each([1, 2] as const)('restores format %i from cold actor UUIDs without reading current roles', async archiveVersion => {
    const mock = createSupabaseMock({ archiveVersion, coldActors })
    expect(await restoreClassroomArchive(coldInput(mock.client), 'cold-actor-id')).toMatchObject({ ok: true })
    expect(mock.from).toHaveBeenCalledWith('classroom_cold_archive_actors')
    expect(mock.from).not.toHaveBeenCalledWith('users')
  })

  it.each([
    ['missing actor', [coldActors[0]]],
    ['duplicate actor', [...coldActors, coldActors[1]]],
    ['other classroom', [coldActors[0], { ...coldActors[1], classroom_id: ARCHIVE_ID }]],
  ])('rejects %s before any restore or storage mutations', async (_case, rows) => {
    const mock = createSupabaseMock({ coldActors: rows })
    expect(await restoreClassroomArchive(coldInput(mock.client), 'cold-actor-id')).toMatchObject({ ok: false })
    expect(mock.rpc).not.toHaveBeenCalled()
    expect(mock.stored.size).toBe(0)
  })

  it('uses the pinned source only for recognition and stages current, snapshot and URL-only patch images at the destination', async () => {
    const sourceSupabaseUrl = 'http://127.0.0.1:59601'
    const imageSource = sourceSupabaseUrl + '/storage/v1/object/sign/submission-images/student/inline.png?token=fixture'
    const mock = createSupabaseMock({ archiveVersion: 2, coldActors, inlineImage: true, imageSource })
    const input = { ...coldInput(mock.client), sourceSupabaseUrl }
    expect(await restoreClassroomArchive(input, 'cold-actor-id')).toMatchObject({ ok: true })
    const reservation = mock.rpc.mock.calls.find(([name, args]) =>
      name === 'begin_managed_storage_upload' && args.p_storage_bucket === 'submission-images')![1]
    const attrs = {
      src: input.supabaseUrl + '/storage/v1/object/public/submission-images/' + reservation.p_storage_path,
      managed_object_id: reservation.p_object_id,
    }
    const staged = (table: string) => mock.rpc.mock.calls.find(([name, args]) =>
      name === 'stage_classroom_archive_restore_rows' && args.p_table_name === table)![1].p_rows
    expect(staged('assignment_docs')).toMatchObject([{ content: {
      attrs: { ...attrs, storage_path: reservation.p_storage_path },
      link: 'https://other.example/storage/v1/object/public/submission-images/student/inline.png',
    } }])
    expect(staged('assignment_doc_history')[1].patch[1]).toEqual({
      op: 'replace', path: '/content/0/attrs/src', value: attrs.src,
    })
    expect(staged('assignment_doc_history')).toMatchObject([
      { snapshot: { attrs: { ...attrs, storage_path: reservation.p_storage_path } } },
      { patch: [
        { value: { attrs } },
        { value: attrs.src },
        { op: 'add', path: '/content/0/attrs/managed_object_id', value: attrs.managed_object_id },
        { op: 'add', path: '/content/0/attrs/storage_bucket', value: 'submission-images' },
        { op: 'add', path: '/content/0/attrs/storage_path', value: reservation.p_storage_path },
        { value: attrs.managed_object_id },
        { value: reservation.p_storage_path },
      ] },
    ])
  })

  it.each(['object_id=' + INLINE_ID, 'path=student%2Finline.png'])(
    'rekeys protected submission URLs in current and historical images using %s', async query => {
      const prefix = '/api/storage/submission-images?object_id='
      const mock = createSupabaseMock({ archiveVersion: 2, coldActors, inlineImage: true, imageSource: '/api/storage/submission-images?' + query })
      const input = { ...coldInput(mock.client), sourceSupabaseUrl: 'https://source.example' }
      expect(await restoreClassroomArchive(input, 'cold-actor-id')).toMatchObject({ ok: true })
      const objectId = mock.rpc.mock.calls.find(([name, args]) =>
        name === 'begin_managed_storage_upload' && args.p_storage_bucket === 'submission-images')![1].p_object_id
      expect(objectId).not.toBe(INLINE_ID)
      const rows = mock.rpc.mock.calls.filter(([name]) => name === 'stage_classroom_archive_restore_rows')
      const history = rows.find(([, args]) => args.p_table_name === 'assignment_doc_history')![1].p_rows
      expect(history[1].patch[0].value.attrs).toEqual({
        src: prefix + objectId, managed_object_id: objectId, storage_bucket: 'submission-images',
        storage_path: history[0].snapshot.attrs.storage_path,
      })
      expect(JSON.stringify(rows)).not.toContain(INLINE_ID)
      expect(JSON.stringify(rows).split(prefix + objectId)).toHaveLength(5)
      expect(JSON.stringify(rows)).not.toContain('student%2Finline.png')
    },
  )

  it.each(['object_id=' + ARTIFACT_ID, 'object_id=' + INLINE_ID + '&object_id=' + ARTIFACT_ID,
    'path=student%2Funrelated.png'])('rejects conflicting protected image identities (%s) before reservations', async query => {
    const mock = createSupabaseMock({ archiveVersion: 2, coldActors, inlineImage: true,
      imageSource: '/api/storage/submission-images?' + query })
    const input = { ...coldInput(mock.client), sourceSupabaseUrl: 'https://source.example' }
    expect(await restoreClassroomArchive(input, 'cold-actor-id')).toMatchObject({ ok: false })
    expect(mock.rpc).not.toHaveBeenCalled()
  })

  it.each(['https://incorrect.example', 'https://project.supabase.co/path', 'file:///tmp/invalid'])(
    'refuses an invalid or mismatched source %s before reservations', async sourceSupabaseUrl => {
      const mock = createSupabaseMock({ archiveVersion: 2, coldActors, inlineImage: true })
      expect(await restoreClassroomArchive({ ...coldInput(mock.client), sourceSupabaseUrl }, 'cold-actor-id'))
        .toMatchObject({ ok: false })
      expect(mock.rpc).not.toHaveBeenCalled()
    },
  )

  it('stops before begin when a prior reservation still belongs to the teacher', async () => {
    const mock = createSupabaseMock({ archiveVersion: 2, coldActors, inlineImage: true, staleReservation: true })
    expect(await restoreClassroomArchive(coldInput(mock.client), 'cold-actor-id')).toMatchObject({
      ok: false, status: 409, error_code: 'classroom_archive_image_reservation_conflict',
    })
    expect(mock.rpc.mock.calls.some(([name]) => name === 'begin_classroom_archive_restore_v2')).toBe(false)
  })

  it('reserves a restored inline image for its document student and other uploads for the teacher', async () => {
    const mock = createSupabaseMock({ archiveVersion: 2, coldActors, inlineImage: true })
    expect(await restoreClassroomArchive(coldInput(mock.client), 'cold-actor-id')).toMatchObject({ ok: true })
    expect(mock.rpc).toHaveBeenCalledWith('begin_managed_storage_upload', expect.objectContaining({
      p_purpose: 'student_inline_image', p_created_by_user_id: STUDENT_ID, p_data_subject_user_id: STUDENT_ID,
      p_resource_type: 'assignment_doc', p_resource_id: DOC_ID,
    }))
    expect(mock.rpc).toHaveBeenCalledWith('begin_managed_storage_upload', expect.objectContaining({
      p_purpose: 'student_assignment_artifact', p_created_by_user_id: TEACHER_ID,
    }))
  })

  it('preserves role-checked recovery of a historical Test file with a file-only subject', async () => {
    const mock = createSupabaseMock({ archiveVersion: 2, coldActors, storageOnlySubject: true })
    expect(await restoreClassroomArchive(coldInput(mock.client), 'cold-actor-id')).toMatchObject({ ok: true })
    expect(mock.from).toHaveBeenCalledWith('users')
    expect(mock.rpc).toHaveBeenCalledWith('begin_managed_storage_upload', expect.objectContaining({
      p_data_subject_user_id: STORAGE_ONLY_ID,
      p_purpose: 'teacher_test_material',
    }))
    expect(mock.stored.size).toBe(2)
  })

  it.each([
    ['an unknown file subject', { missingStorageSubject: true }],
    ['a changed actor role with an unfenced file subject', { changedStudentRole: true }],
    ['a Test file whose ownership does not match its retained Test', { wrongTestFileOwner: true }],
  ] as const)('rejects %s before any restore or storage mutations', async (_case, options) => {
    const mock = createSupabaseMock({ archiveVersion: 2, coldActors, storageOnlySubject: true, ...options })
    expect(await restoreClassroomArchive(coldInput(mock.client), 'cold-actor-id')).toMatchObject({ ok: false })
    expect(mock.rpc).not.toHaveBeenCalled()
    expect(mock.stored.size).toBe(0)
  })

  it('requires a cold ledger entry for a retained row actor even with a live file-only subject', async () => {
    const mock = createSupabaseMock({
      archiveVersion: 2, coldActors: [coldActors[0]], storageOnlySubject: true,
    })
    expect(await restoreClassroomArchive(coldInput(mock.client), 'cold-actor-id')).toMatchObject({ ok: false })
    expect(mock.from).toHaveBeenCalledWith('users')
    expect(mock.rpc).not.toHaveBeenCalled()
    expect(mock.stored.size).toBe(0)
  })

  it('requires a separate restore flag, exact teacher allowlist, and explicit database budget', () => {
    expect(isClassroomArchiveRestoreAllowed(TEACHER_ID)).toBe(false)
    vi.stubEnv('CLASSROOM_ARCHIVE_RESTORE_ENABLED', 'true')
    vi.stubEnv('CLASSROOM_ARCHIVE_RESTORE_TEACHER_IDS', TEACHER_ID)
    vi.stubEnv('CLASSROOM_ARCHIVE_RESTORE_DATABASE_BUDGET_BYTES', '524288000')
    expect(isClassroomArchiveRestoreAllowed(TEACHER_ID)).toBe(true)
    expect(resolveClassroomArchiveRestoreDatabaseBudget()).toBe(524288000)
  })

  it('restores v1 non-Quiz resources through the v2 contract when migration 107 is available', async () => {
    const mock = createSupabaseMock()
    const result = await restoreClassroomArchive({
      supabase: mock.client,
      operationId: OPERATION_ID,
      archiveId: ARCHIVE_ID,
      teacherId: TEACHER_ID,
      classroomId: CLASSROOM_ID,
      databaseBudgetBytes: 524288000,
      supabaseUrl: 'https://project.supabase.co',
    })

    expect(result).toEqual(expect.objectContaining({ ok: true, status: 201, replayed: false }))
    expect(mock.rpc.mock.calls.map(([name]) => name)).toEqual([
      'begin_managed_storage_upload',
      'begin_classroom_archive_restore_v2',
      'stage_classroom_archive_object_upload',
      'stage_classroom_archive_restore_rows',
      'stage_classroom_archive_restore_rows',
      'stage_classroom_archive_restore_rows',
      'stage_classroom_archive_restore_rows',
      'complete_classroom_archive_restore',
    ])
    expect(mock.rpc.mock.calls[1][1]).toEqual(expect.objectContaining({
      p_target_schema_migration: '134_blueprint_test_question_ordinal_identity',
      p_source_contract_version: 1,
      p_restore_contract_version: 2,
      p_source_resource_counts: archiveV1ResourceCounts(),
      p_resource_counts: archiveV2ResourceCounts(),
    }))
    const completionCall = mock.rpc.mock.calls.find(([name]) => (
      name === 'complete_classroom_archive_restore'
    ))
    expect(completionCall?.[1].p_verification).not.toHaveProperty(
      'referential_integrity_verified',
    )
    expect(result.ok && result.verification.referential_integrity_verified).toBe(true)
    expect(mock.stored.size).toBe(1)
    expect(mock.removed).toEqual([])
  })

  it('fails closed instead of falling back when migration 107 is unavailable', async () => {
    const mock = createSupabaseMock({ v2Unavailable: true })
    const result = await restoreClassroomArchive({
      supabase: mock.client,
      operationId: OPERATION_ID,
      archiveId: ARCHIVE_ID,
      teacherId: TEACHER_ID,
      classroomId: CLASSROOM_ID,
      databaseBudgetBytes: 524288000,
      supabaseUrl: 'https://project.supabase.co',
    })

    expect(result).toEqual(expect.objectContaining({
      ok: false,
      error_code: 'classroom_archive_restore_migration_required',
    }))
    expect(mock.rpc.mock.calls.map(([name]) => name)).toEqual([
      'begin_managed_storage_upload',
      'begin_classroom_archive_restore_v2',
    ])
  })

  it('does not fall back when the v2 restore begin RPC returns a domain failure', async () => {
    const mock = createSupabaseMock({
      v2BeginError: { code: '40001', message: 'source changed' },
    })
    const result = await restoreClassroomArchive({
      supabase: mock.client,
      operationId: OPERATION_ID,
      archiveId: ARCHIVE_ID,
      teacherId: TEACHER_ID,
      classroomId: CLASSROOM_ID,
      databaseBudgetBytes: 524288000,
      supabaseUrl: 'https://project.supabase.co',
    })

    expect(result).toEqual(expect.objectContaining({
      ok: false,
      error_code: 'classroom_archive_restore_begin_failed',
    }))
    expect(mock.rpc.mock.calls.map(([name]) => name)).toEqual([
      'begin_managed_storage_upload',
      'begin_classroom_archive_restore_v2',
    ])
  })

  it('rejects an outer checksum mismatch before starting a database operation', async () => {
    const mock = createSupabaseMock({ corruptArchive: true })
    const result = await restoreClassroomArchive({
      supabase: mock.client,
      operationId: OPERATION_ID,
      archiveId: ARCHIVE_ID,
      teacherId: TEACHER_ID,
      classroomId: CLASSROOM_ID,
      databaseBudgetBytes: 524288000,
      supabaseUrl: 'https://project.supabase.co',
    })
    expect(result).toEqual(expect.objectContaining({
      ok: false,
      error_code: 'classroom_archive_artifact_mismatch',
      retryable: false,
    }))
    expect(mock.rpc).not.toHaveBeenCalled()
  })

  it('reports a missing migration without claiming a restore operation was recorded', async () => {
    const mock = createSupabaseMock({
      v2Unavailable: true,
      beginError: { code: 'PGRST202', message: 'missing function' },
    })
    const result = await restoreClassroomArchive({
      supabase: mock.client,
      operationId: OPERATION_ID,
      archiveId: ARCHIVE_ID,
      teacherId: TEACHER_ID,
      classroomId: CLASSROOM_ID,
      databaseBudgetBytes: 524288000,
      supabaseUrl: 'https://project.supabase.co',
    })
    expect(result).toEqual(expect.objectContaining({
      ok: false,
      error_code: 'classroom_archive_restore_migration_required',
      retryable: true,
    }))
    expect(mock.rpc.mock.calls.map(([name]) => name)).toEqual([
      'begin_managed_storage_upload',
      'begin_classroom_archive_restore_v2',
    ])
  })

  it('records a terminal staging rejection against the begun operation', async () => {
    const mock = createSupabaseMock({ stageFailure: true })
    const result = await restoreClassroomArchive({
      supabase: mock.client,
      operationId: OPERATION_ID,
      archiveId: ARCHIVE_ID,
      teacherId: TEACHER_ID,
      classroomId: CLASSROOM_ID,
      databaseBudgetBytes: 524288000,
      supabaseUrl: 'https://project.supabase.co',
    })
    expect(result).toEqual(expect.objectContaining({
      ok: false,
      error_code: 'restore_staging_rejected',
      retryable: false,
    }))
    expect(mock.rpc.mock.calls.map(([name]) => name)).toEqual([
      'begin_managed_storage_upload',
      'begin_classroom_archive_restore_v2',
      'stage_classroom_archive_object_upload',
      'stage_classroom_archive_restore_rows',
      'fail_classroom_archive_restore',
    ])
    expect(mock.stored.size).toBe(0)
    expect(mock.removed).toHaveLength(1)
  })

  it('retains restored objects when the finalization result is ambiguous', async () => {
    const mock = createSupabaseMock({ completeMalformed: true })
    const result = await restoreClassroomArchive({
      supabase: mock.client,
      operationId: OPERATION_ID,
      archiveId: ARCHIVE_ID,
      teacherId: TEACHER_ID,
      classroomId: CLASSROOM_ID,
      databaseBudgetBytes: 524288000,
      supabaseUrl: 'https://project.supabase.co',
    })
    expect(result).toEqual(expect.objectContaining({
      ok: false,
      error_code: 'classroom_archive_restore_finalize_contract_invalid',
      retryable: true,
    }))
    expect(mock.stored.size).toBe(1)
    expect(mock.removed).toEqual([])
    expect(mock.rpc.mock.calls.map(([name]) => name).slice(-2)).toEqual([
      'complete_classroom_archive_restore',
      'fail_classroom_archive_restore',
    ])
  })

  it('retains shared restore objects when the database did not authorize terminal cleanup', async () => {
    const mock = createSupabaseMock({ stageFailure: true, failureRecorded: false })
    const result = await restoreClassroomArchive({
      supabase: mock.client,
      operationId: OPERATION_ID,
      archiveId: ARCHIVE_ID,
      teacherId: TEACHER_ID,
      classroomId: CLASSROOM_ID,
      databaseBudgetBytes: 524288000,
      supabaseUrl: 'https://project.supabase.co',
    })

    expect(result).toEqual(expect.objectContaining({
      ok: false,
      error_code: 'classroom_archive_restore_failure_recording_failed',
      retryable: true,
    }))
    expect(mock.stored.size).toBe(1)
    expect(mock.removed).toEqual([])
  })

  it('retries the same operation after a transient post-upload read failure', async () => {
    const mock = createSupabaseMock({ postUploadReadFailureOnce: true })
    const args = {
      supabase: mock.client,
      operationId: OPERATION_ID,
      archiveId: ARCHIVE_ID,
      teacherId: TEACHER_ID,
      classroomId: CLASSROOM_ID,
      databaseBudgetBytes: 524288000,
      supabaseUrl: 'https://project.supabase.co',
    }

    await expect(restoreClassroomArchive(args)).resolves.toEqual(expect.objectContaining({
      ok: false,
      operation_id: OPERATION_ID,
      error_code: 'restore_storage_readback_failed',
      retryable: true,
    }))
    expect(mock.stored.size).toBe(1)
    expect(mock.removed).toEqual([])

    await expect(restoreClassroomArchive(args)).resolves.toEqual(expect.objectContaining({
      ok: true,
      operation_id: OPERATION_ID,
    }))
  })

  it('returns a structured failure when durable failure recording throws', async () => {
    const mock = createSupabaseMock({ stageFailure: true, failureRecordThrows: true })
    await expect(restoreClassroomArchive({
      supabase: mock.client,
      operationId: OPERATION_ID,
      archiveId: ARCHIVE_ID,
      teacherId: TEACHER_ID,
      classroomId: CLASSROOM_ID,
      databaseBudgetBytes: 524288000,
      supabaseUrl: 'https://project.supabase.co',
    })).resolves.toEqual(expect.objectContaining({
      ok: false,
      error_code: 'classroom_archive_restore_failure_recording_failed',
      retryable: true,
    }))
    expect(mock.stored.size).toBe(1)
    expect(mock.removed).toEqual([])
  })

  it('keeps unexpected SDK failures retryable for the fixed operation id', async () => {
    const mock = createSupabaseMock({ stageRpcThrows: true })
    await expect(restoreClassroomArchive({
      supabase: mock.client,
      operationId: OPERATION_ID,
      archiveId: ARCHIVE_ID,
      teacherId: TEACHER_ID,
      classroomId: CLASSROOM_ID,
      databaseBudgetBytes: 524288000,
      supabaseUrl: 'https://project.supabase.co',
    })).resolves.toEqual(expect.objectContaining({
      ok: false,
      error_code: 'classroom_archive_restore_unexpected_failure',
      retryable: true,
    }))
  })

  it('does not remove a matching object that this invocation reused', async () => {
    const mock = createSupabaseMock({ stageFailure: true, preexistingRestoreObject: true })
    await expect(restoreClassroomArchive({
      supabase: mock.client,
      operationId: OPERATION_ID,
      archiveId: ARCHIVE_ID,
      teacherId: TEACHER_ID,
      classroomId: CLASSROOM_ID,
      databaseBudgetBytes: 524288000,
      supabaseUrl: 'https://project.supabase.co',
    })).resolves.toEqual(expect.objectContaining({
      ok: false,
      error_code: 'restore_staging_rejected',
    }))
    expect(mock.stored.size).toBe(1)
    expect(mock.removed).toEqual([])
  })

  it('retries the same operation after a transient archive metadata read error', async () => {
    const mock = createSupabaseMock({ metadataErrorOnce: true })
    const args = {
      supabase: mock.client,
      operationId: OPERATION_ID,
      archiveId: ARCHIVE_ID,
      teacherId: TEACHER_ID,
      classroomId: CLASSROOM_ID,
      databaseBudgetBytes: 524288000,
      supabaseUrl: 'https://project.supabase.co',
    }
    await expect(restoreClassroomArchive(args)).resolves.toEqual(expect.objectContaining({
      ok: false,
      error_code: 'classroom_archive_metadata_read_failed',
      retryable: true,
    }))
    await expect(restoreClassroomArchive(args)).resolves.toEqual(expect.objectContaining({
      ok: true,
      operation_id: OPERATION_ID,
    }))
  })
})


it.each([false, true])('restores against schema156 only when override rows are absent: %s', async (withOverrides) => {
  const mock = createSupabaseMock({ pre157: true, archiveVersion: 2, withOverrides })
  const result = await restoreClassroomArchive({
    supabase: mock.client, operationId: OPERATION_ID, archiveId: ARCHIVE_ID,
    teacherId: TEACHER_ID, classroomId: CLASSROOM_ID,
    databaseBudgetBytes: 524288000, supabaseUrl: 'https://project.supabase.co',
  })
  expect(result.ok).toBe(!withOverrides)
  const begin = mock.rpc.mock.calls.find(([name]) => name === 'begin_classroom_archive_restore_v2')
  if (withOverrides) {
    expect(begin).toBeUndefined()
    expect(result).toMatchObject({ error_code: 'classroom_archive_restore_migration_required' })
  } else {
    expect(begin?.[1].p_resource_counts).not.toHaveProperty('gradebook_score_overrides')
  }
})


it.each([false, true])('restores against schema162 only when original standalone rows are absent: %s', async (withItems) => {
  const mock = createSupabaseMock({ pre163: true, archiveVersion: 2, withItems })
  const result = await restoreClassroomArchive({
    supabase: mock.client, operationId: OPERATION_ID, archiveId: ARCHIVE_ID,
    teacherId: TEACHER_ID, classroomId: CLASSROOM_ID,
    databaseBudgetBytes: 524288000, supabaseUrl: 'https://project.supabase.co',
  })
  expect(result.ok).toBe(!withItems)
  const begin = mock.rpc.mock.calls.find(([name]) => name === 'begin_classroom_archive_restore_v2')
  if (withItems) {
    expect(begin).toBeUndefined()
    expect(result).toMatchObject({
      error_code: 'classroom_archive_restore_migration_required',
      error: 'Restoring standalone Gradebook items requires migration 163',
    })
  } else {
    expect(begin?.[1].p_resource_counts).not.toHaveProperty('gradebook_items')
    expect(begin?.[1].p_resource_counts).not.toHaveProperty('gradebook_item_scores')
  }
})
