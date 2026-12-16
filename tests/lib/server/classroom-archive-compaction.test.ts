import { reconstructAssignmentDocContent } from '@/lib/assignment-doc-history'
import { getProtectedSubmissionImageUrl } from '@/lib/managed-storage-urls'
import type { AssignmentDocHistoryEntry } from '@/types'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  CLASSROOM_ARCHIVE_V2_RESOURCES,
  CLASSROOM_ARCHIVE_V2_RESTORE_ORDER,
} from '@/lib/contracts/classroom-archive-resources'
import { buildClassroomArchiveBundle, verifyClassroomArchiveBundle } from '@/lib/server/classroom-archive-format'
import { buildClassroomArchiveCompactionRehearsalPlan, buildClassroomArchiveV2RestorePlan } from '@/lib/server/classroom-archive-restore'
import {
  CLASSROOM_ARCHIVE_COMPACTION_OBJECT_BATCH_SIZE,
  compactClassroomArchive,
  isClassroomArchiveCompactionAllowed,
  resolveClassroomArchiveCompactionOperationId,
} from '@/lib/server/classroom-archive-compaction'

const ARCHIVE_ID = '00000000-0000-4000-8000-000000000001'
const CLASSROOM_ID = '00000000-0000-4000-8000-000000000002'
const TEACHER_ID = '00000000-0000-4000-8000-000000000003'
const OPERATION_ID = '00000000-0000-4000-8000-000000000004'
const OTHER_ARCHIVE_ID = '00000000-0000-4000-8000-000000000005'
const OTHER_CLASSROOM_ID = '00000000-0000-4000-8000-000000000006'
const STUDENT_ID = '00000000-0000-4000-8000-000000000008'
const ARCHIVE_PATH = `${TEACHER_ID}/${CLASSROOM_ID}/${ARCHIVE_ID}/classroom-v2.tar.gz`
const AUTHORING_IMAGE_ID = 'abcdef10-0000-4000-8000-000000000007'
const AUTHORING_IMAGE_URL = `/api/storage/authoring-images?object_id=${AUTHORING_IMAGE_ID}`

function emptyResources() {
  return Object.fromEntries(
    CLASSROOM_ARCHIVE_V2_RESOURCES.map((resource) => [resource.table, []]),
  )
}

function fixture(options: {
  classroomId?: string
  objectCount?: number
  authoringImage?: boolean
  actorMismatch?: 'missing' | 'extra'
} = {}) {
  const classroomId = options.classroomId ?? CLASSROOM_ID
  const storageObjects = Array.from({ length: options.objectCount ?? 1 }, (_, index) => ({
    bucket: options.authoringImage ? 'test-documents' as const : index % 2 === 0
      ? 'assignment-artifacts' as const
      : 'submission-images' as const,
    sourcePath: `student/assignment/object-${index}.txt`,
    contentType: options.authoringImage ? 'image/png' : 'text/plain',
    bytes: Buffer.from(`object-${index}`),
    ...(options.authoringImage ? { managedOwner: {
      objectId: AUTHORING_IMAGE_ID, purpose: 'teacher_authoring_image' as const,
      createdByUserId: TEACHER_ID, dataSubjectUserId: null,
      resourceType: 'classroom', resourceId: classroomId,
    } } : {}),
  }))
  return buildClassroomArchiveBundle({
    version: 2,
    archiveId: ARCHIVE_ID,
    classroomId,
    teacherId: TEACHER_ID,
    createdAt: '2026-07-13T12:00:00.000Z',
    source: {
      schemaMigration: '082_verified_classroom_archive_exports',
      appCommit: 'abcdef1',
    },
    retention: { mode: 'teacher_managed', delete_after: null },
    resources: {
      ...emptyResources(),
      classrooms: [{
        id: classroomId,
        teacher_id: TEACHER_ID,
        title: 'Cold compaction fixture',
        archived_at: '2026-07-13T12:00:00.000Z',
      }],
      assignment_docs: storageObjects.some(object => object.bucket === 'submission-images') ? [{
        id: OTHER_ARCHIVE_ID, student_id: STUDENT_ID,
        content: storageObjects
          .filter((object) => object.bucket === 'submission-images')
          .map((object) => ({
            src: `https://project.supabase.co/storage/v1/object/public/${object.bucket}/${object.sourcePath}`,
          })),
      }] : [],
      assignment_submission_artifacts: storageObjects
        .filter((object) => object.bucket === 'assignment-artifacts')
        .map((object, index) => ({
          id: `10000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
          storage_path: object.sourcePath,
        })),
      ...(options.actorMismatch === 'missing' ? {
        classroom_enrollments: [{ id: OTHER_ARCHIVE_ID, classroom_id: classroomId, student_id: STUDENT_ID }],
      } : {}),
      ...(options.authoringImage ? {
        assignments: [{ id: OTHER_ARCHIVE_ID, classroom_id: classroomId, created_by: TEACHER_ID,
          instructions_markdown: `![Field guide](${AUTHORING_IMAGE_URL})`,
          rich_instructions: { type: 'doc', content: [{ type: 'image', attrs: { src: AUTHORING_IMAGE_URL } }] },
        }],
        classwork_materials: [{ id: OTHER_CLASSROOM_ID, classroom_id: classroomId, created_by: TEACHER_ID,
          content: { type: 'doc', attrs: { authoring_markdown: `![Field guide](https://pika.example${AUTHORING_IMAGE_URL})` },
            content: [{ type: 'image', attrs: { src: AUTHORING_IMAGE_URL } }] },
        }],
      } : {}),
    },
    actors: [{
      id: TEACHER_ID,
      email: 'teacher@example.test',
      role: 'teacher',
      profile: null,
    }, ...(options.actorMismatch === 'extra' || storageObjects.some(object => object.bucket === 'submission-images')
      ? [{ id: STUDENT_ID, email: 'student@example.test', role: 'student', profile: null }]
      : [])],
    storageObjects,
  })
}

function resourceCounts(bundle: ReturnType<typeof fixture>) {
  return Object.fromEntries(
    bundle.manifest.resources.map((resource) => [resource.table, resource.row_count]),
  )
}

function storageObjectCounts(bundle: ReturnType<typeof fixture>) {
  const byBucket: Record<string, { count: number; bytes: number }> = {}
  let totalBytes = 0
  for (const object of bundle.manifest.storage_objects) {
    byBucket[object.bucket] ||= { count: 0, bytes: 0 }
    byBucket[object.bucket].count += 1
    byBucket[object.bucket].bytes += object.byte_size
    totalBytes += object.byte_size
  }
  return {
    total_count: bundle.manifest.storage_objects.length,
    total_bytes: totalBytes,
    by_bucket: byBucket,
  }
}

function completionVerification(args: Record<string, unknown>) {
  return {
    ...(args.p_verification as Record<string, unknown>),
    source_revision_verified: true,
    resource_ownership_verified: true,
    relational_deletion_verified: true,
    tombstone_verified: true,
  }
}

function createSupabaseMock(options: {
  objectCount?: number
  authoringImage?: boolean
  completedReplay?: boolean
  legacyArchive?: boolean
  beginError?: { code?: string; message?: string }
  corruptArchive?: boolean
  wrongManifestIdentity?: boolean
  wrongResourceCounts?: boolean
  wrongStorageCounts?: boolean
  wrongStoragePath?: boolean
  stageFailure?: boolean
  malformedStage?: boolean
  malformedComplete?: boolean
  mismatchedCompleteCounts?: boolean
  downloadError?: boolean
  completeError?: { code?: string; message?: string }
  mismatchedCompleteVerification?: boolean
  completeFailure?: boolean
  unresolvedActor?: boolean
  actorMismatch?: 'missing' | 'extra'
} = {}) {
  const bundle = fixture({
    classroomId: options.wrongManifestIdentity ? OTHER_CLASSROOM_ID : CLASSROOM_ID,
    objectCount: options.objectCount,
    authoringImage: options.authoringImage,
    actorMismatch: options.actorMismatch,
  })
  const expectedResourceCounts = resourceCounts(bundle)
  const expectedStorageCounts = storageObjectCounts(bundle)
  const reportedResourceCounts = options.wrongResourceCounts
    ? { ...expectedResourceCounts, classrooms: 2 }
    : expectedResourceCounts
  const reportedStorageCounts = options.wrongStorageCounts
    ? { ...expectedStorageCounts, total_bytes: expectedStorageCounts.total_bytes + 1 }
    : expectedStorageCounts
  const archiveBytes = options.corruptArchive
    ? Uint8Array.from([...bundle.archive.slice(0, -1), bundle.archive.at(-1)! ^ 1])
    : bundle.archive
  const calls: string[] = []
  const staged = new Map<string, { byteSize: number }>()

  const completed = (replayed: boolean, verification: Record<string, unknown>) => ({
    ok: true,
    status: replayed ? 200 : 201,
    operation_id: OPERATION_ID,
    archive_id: ARCHIVE_ID,
    operation_status: 'completed',
    replayed,
    resource_counts: options.mismatchedCompleteCounts && !replayed
      ? { ...reportedResourceCounts, classrooms: 2 }
      : reportedResourceCounts,
    storage_object_counts: reportedStorageCounts,
    verification,
    source_contract_version: 2,
    archive_format_version: 2,
    restore_contract_version: 2,
  })

  const rpc = vi.fn(async (name: string, args: Record<string, unknown>) => {
    calls.push(`rpc:${name}`)
    if (name === 'begin_classroom_archive_compaction_v2') {
      if (options.beginError) return { data: null, error: options.beginError }
      if (options.legacyArchive) {
        return {
          data: {
            ok: false,
            status: 409,
            operation_id: OPERATION_ID,
            error_code: 'classroom_archive_reexport_required',
            error: 'Classroom must be re-exported with archive-v2 before compaction',
            retryable: false,
          },
          error: null,
        }
      }
      if (options.completedReplay) {
        return {
          data: completed(true, {
            operation_id: OPERATION_ID,
            archive_id: ARCHIVE_ID,
            artifact_sha256: bundle.artifactSha256,
            content_sha256: bundle.manifest.content_sha256,
            verified_at: '2026-07-13T12:01:00.000Z',
            read_back_verified: true,
            artifact_checksum_verified: true,
            manifest_verified: true,
            resource_checksums_verified: true,
            resource_counts_verified: true,
            storage_objects_verified: true,
            actor_snapshots_verified: true,
            schema_adapter_verified: true,
            actor_references_resolved: true,
            source_object_cleanup_staged: true,
            source_revision_verified: true,
            resource_ownership_verified: true,
            relational_deletion_verified: true,
            tombstone_verified: true,
          }),
          error: null,
        }
      }
      return {
        data: {
          ok: true,
          status: 202,
          operation_id: OPERATION_ID,
          archive_id: ARCHIVE_ID,
          operation_status: 'snapshot_ready',
          replayed: false,
          snapshot_expires_at: '2026-07-14T12:00:00.000Z',
          resource_counts: reportedResourceCounts,
          storage_object_counts: reportedStorageCounts,
          storage_bucket: 'classroom-archives',
          storage_path: options.wrongStoragePath ? 'wrong/archive.tar.gz' : ARCHIVE_PATH,
          artifact_sha256: bundle.artifactSha256,
          content_sha256: bundle.manifest.content_sha256,
          source_contract_version: 2,
          archive_format_version: 2,
          restore_contract_version: 2,
        },
        error: null,
      }
    }
    if (name === 'stage_classroom_archive_compaction_objects') {
      if (options.stageFailure) {
        return {
          data: {
            ok: false,
            status: 409,
            operation_id: OPERATION_ID,
            error_code: 'compaction_not_ready',
            error: 'Compaction operation is not ready',
            retryable: false,
          },
          error: null,
        }
      }
      if (options.malformedStage) return { data: { ok: true }, error: null }
      for (const object of args.p_objects as Array<Record<string, unknown>>) {
        staged.set(`${object.storage_bucket}/${object.storage_path}`, {
          byteSize: object.byte_size as number,
        })
      }
      return {
        data: {
          ok: true,
          status: 202,
          operation_id: OPERATION_ID,
          operation_status: 'snapshot_ready',
          staged_object_count: staged.size,
          staged_object_bytes: [...staged.values()].reduce(
            (total, object) => total + object.byteSize,
            0,
          ),
        },
        error: null,
      }
    }
    if (name === 'stage_classroom_archive_restore_rows') {
      const rows = args.p_rows as Array<Record<string, unknown>>
      return {
        data: {
          ok: true,
          status: 202,
          operation_id: OPERATION_ID,
          table_name: args.p_table_name,
          staged_count: rows.length,
          expected_count: rows.length,
        },
        error: null,
      }
    }
    if (name === 'complete_classroom_archive_compaction_v2') {
      if (options.completeError) return { data: null, error: options.completeError }
      if (options.malformedComplete) return { data: { ok: true, status: 201 }, error: null }
      if (options.completeFailure) {
        return {
          data: {
            ok: false,
            status: 409,
            operation_id: OPERATION_ID,
            error_code: 'classroom_archive_source_changed',
            error: 'Classroom no longer matches the verified archive',
            retryable: false,
          },
          error: null,
        }
      }
      const verification = completionVerification(args)
      if (options.mismatchedCompleteVerification) {
        verification.artifact_sha256 = '9'.repeat(64)
      }
      return {
        data: completed(false, verification),
        error: null,
      }
    }
    if (name === 'fail_classroom_archive_compaction') {
      return { data: true, error: null }
    }
    throw new Error(`Unexpected RPC: ${name}`)
  })

  const storageFrom = vi.fn((bucket: string) => ({
    download: vi.fn(async (path: string) => {
      calls.push(`download:${bucket}/${path}`)
      if (options.downloadError) {
        return { data: null, error: { message: 'temporary storage outage' } }
      }
      return {
        data: {
          type: 'application/gzip',
          arrayBuffer: async () => archiveBytes.buffer.slice(
            archiveBytes.byteOffset,
            archiveBytes.byteOffset + archiveBytes.byteLength,
          ),
        },
        error: null,
      }
    }),
  }))

  const from = vi.fn((table: string) => {
    if (table !== 'users') throw new Error(`Unexpected table: ${table}`)
    return {
      select: vi.fn(() => ({
        in: vi.fn(async () => ({
          data: options.unresolvedActor
            ? []
            : [{ id: TEACHER_ID, email: 'teacher@example.test', role: 'teacher' },
              ...((options.objectCount || 0) > 1 ? [{ id: STUDENT_ID, email: 'student@example.test', role: 'student' }] : [])],
          error: null,
        })),
      })),
    }
  })

  return {
    bundle,
    calls,
    client: { rpc, from, storage: { from: storageFrom } } as any,
    rpc,
    staged,
    storageFrom,
  }
}

function operationArgs(mock: ReturnType<typeof createSupabaseMock>) {
  return {
    supabase: mock.client,
    operationId: OPERATION_ID,
    teacherId: TEACHER_ID,
    classroomId: CLASSROOM_ID,
    archiveId: ARCHIVE_ID,
    supabaseUrl: 'https://project.supabase.co',
  }
}

describe('classroom archive cold-compaction coordinator', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    vi.spyOn(console, 'info').mockImplementation(() => undefined)
    vi.stubEnv('CLASSROOM_ARCHIVE_COMPACTION_ENABLED', 'true')
    vi.stubEnv('CLASSROOM_ARCHIVE_COMPACTION_TEACHER_IDS', TEACHER_ID)
    vi.stubEnv('CLASSROOM_ARCHIVE_COMPACTION_ARCHIVE_IDS', ARCHIVE_ID)
  })

  it('requires the enable flag plus exact teacher and archive canary allowlists', () => {
    expect(isClassroomArchiveCompactionAllowed({
      teacherId: TEACHER_ID,
      archiveId: ARCHIVE_ID,
    })).toBe(true)

    vi.stubEnv('CLASSROOM_ARCHIVE_COMPACTION_ENABLED', 'false')
    expect(isClassroomArchiveCompactionAllowed({
      teacherId: TEACHER_ID,
      archiveId: ARCHIVE_ID,
    })).toBe(false)

    vi.stubEnv('CLASSROOM_ARCHIVE_COMPACTION_ENABLED', 'true')
    expect(isClassroomArchiveCompactionAllowed({
      teacherId: TEACHER_ID,
      archiveId: OTHER_ARCHIVE_ID,
    })).toBe(false)
  })

  it('does not touch the database or Storage while the canary is disabled', async () => {
    vi.stubEnv('CLASSROOM_ARCHIVE_COMPACTION_ARCHIVE_IDS', OTHER_ARCHIVE_ID)
    const mock = createSupabaseMock()

    const result = await compactClassroomArchive(operationArgs(mock))

    expect(result).toEqual({
      ok: false,
      status: 503,
      operation_id: OPERATION_ID,
      error_code: 'classroom_archive_compaction_not_enabled',
      error: 'Classroom archive compaction is not enabled for this canary',
      retryable: true,
    })
    expect(mock.rpc).not.toHaveBeenCalled()
    expect(mock.storageFrom).not.toHaveBeenCalled()
  })

  it('verifies the immutable archive, stages exact source objects, then atomically completes', async () => {
    const mock = createSupabaseMock()

    const result = await compactClassroomArchive(operationArgs(mock))

    expect(result).toEqual(expect.objectContaining({
      ok: true,
      status: 201,
      replayed: false,
      archive_id: ARCHIVE_ID,
      cleanup_object_count: 1,
      cleanup_object_bytes: Buffer.byteLength('object-0'),
    }))
    const object = mock.bundle.manifest.storage_objects[0]
    expect(mock.rpc).toHaveBeenCalledWith(
      'stage_classroom_archive_compaction_objects',
      {
        p_operation_id: OPERATION_ID,
        p_teacher_id: TEACHER_ID,
        p_objects: [{
          storage_bucket: object.bucket,
          storage_path: object.source_path,
          sha256: object.sha256,
          byte_size: object.byte_size,
        }],
      },
    )
    expect(mock.calls.indexOf(`download:classroom-archives/${ARCHIVE_PATH}`))
      .toBeLessThan(mock.calls.indexOf('rpc:stage_classroom_archive_compaction_objects'))
    expect(mock.calls.indexOf('rpc:stage_classroom_archive_compaction_objects'))
      .toBeLessThan(mock.calls.indexOf('rpc:complete_classroom_archive_compaction_v2'))
    expect(mock.rpc).toHaveBeenCalledWith(
      'complete_classroom_archive_compaction_v2',
      expect.objectContaining({
        p_actors: [{ actor_id: TEACHER_ID, role: 'teacher' }],
        p_restore_contract_version: 2,
        p_verification: expect.objectContaining({
          operation_id: OPERATION_ID,
          archive_id: ARCHIVE_ID,
          read_back_verified: true,
          schema_adapter_verified: true,
          actor_references_resolved: true,
          source_object_cleanup_staged: true,
        }),
      }),
    )
    const stagedTables = mock.rpc.mock.calls
      .filter(([name]) => name === 'stage_classroom_archive_restore_rows')
      .map(([, args]) => args.p_table_name)
    expect(stagedTables).toEqual(
      CLASSROOM_ARCHIVE_V2_RESTORE_ORDER.filter((table) =>
        table === 'classrooms' || table === 'assignment_submission_artifacts',
      ),
    )
    const artifactStage = mock.rpc.mock.calls.find(
      ([name, args]) => name === 'stage_classroom_archive_restore_rows'
        && args.p_table_name === 'assignment_submission_artifacts',
    )
    expect(artifactStage?.[1].p_rows).toEqual([
      expect.objectContaining({ managed_object_id: null }),
    ])
  })

  it('rehearses image-bearing rows against source identities while real restore keeps fresh identities', async () => {
    const mock = createSupabaseMock({ authoringImage: true })
    const verified = verifyClassroomArchiveBundle(mock.bundle.archive)
    if (!verified.ok) throw new Error(verified.error)
    const plan = buildClassroomArchiveV2RestorePlan({ verified, artifactChecksumVerified: true,
      operationId: OPERATION_ID, currentActors: [{ id: TEACHER_ID, email: 'teacher@example.test', role: 'teacher' }],
      supabaseUrl: 'https://project.supabase.co' })
    const restoredId = plan.storageObjects[0].managedObjectId
    expect(restoredId).not.toBe(AUTHORING_IMAGE_ID)
    expect(JSON.stringify(plan.resources.assignments)).toContain(restoredId)

    expect(await compactClassroomArchive(operationArgs(mock))).toMatchObject({ ok: true })
    const staged = Object.fromEntries(mock.rpc.mock.calls
      .filter(([name]) => name === 'stage_classroom_archive_restore_rows')
      .map(([, args]) => [args.p_table_name, args.p_rows]))
    expect(staged.assignments).toEqual([expect.objectContaining({
      instructions_markdown: `![Field guide](${AUTHORING_IMAGE_URL})`,
      rich_instructions: { type: 'doc', content: [{ type: 'image', attrs: { src: AUTHORING_IMAGE_URL } }] },
    })])
    expect(staged.classwork_materials).toEqual([expect.objectContaining({ content: {
      type: 'doc', attrs: { authoring_markdown: `![Field guide](${AUTHORING_IMAGE_URL})` },
      content: [{ type: 'image', attrs: { src: AUTHORING_IMAGE_URL } }],
    } })])
    expect(JSON.stringify(staged)).not.toContain(restoredId)
    // The independent real restore plan retains its fresh managed identity.
    expect(JSON.stringify(plan.resources.assignments)).toContain(restoredId)
    expect(mock.rpc.mock.calls.some(([name]) => name === 'begin_managed_storage_upload')).toBe(false)
  })

  it('rehearses current and historical student images at their exact source keys', () => {
    const imageId = '00000000-0000-4000-8000-000000000009'
    const path = `${STUDENT_ID}/image.png`
    const src = `https://project.supabase.co/storage/v1/object/public/submission-images/${path}`
    const attrs = { src, storage_bucket: 'submission-images', storage_path: path }
    const image = (attributes: Record<string, string>) => ({
      type: 'doc', content: [{ type: 'image', attrs: attributes }],
    })
    const actors = [
      { id: TEACHER_ID, email: 'teacher@example.test', role: 'teacher' as const },
      { id: STUDENT_ID, email: 'student@example.test', role: 'student' as const },
    ]
    const argsFor = (currentId: string, creatorId = STUDENT_ID, subjectId = STUDENT_ID) => {
      const { archive } = buildClassroomArchiveBundle({
        version: 2, archiveId: ARCHIVE_ID, classroomId: CLASSROOM_ID, teacherId: TEACHER_ID,
        createdAt: '2026-07-13T12:00:00.000Z',
        source: { schemaMigration: '082_verified_classroom_archive_exports', appCommit: 'abcdef1' },
        retention: { mode: 'teacher_managed', delete_after: null },
        resources: {
          ...emptyResources(), classrooms: [{ id: CLASSROOM_ID, teacher_id: TEACHER_ID }],
          assignment_docs: [{ id: OTHER_ARCHIVE_ID, student_id: STUDENT_ID,
            content: image({ ...attrs, managed_object_id: currentId }) }],
          assignment_doc_history: [{ id: OTHER_CLASSROOM_ID, assignment_doc_id: OTHER_ARCHIVE_ID,
            snapshot: image({ src }) }],
        },
        actors: actors.map(actor => ({ ...actor, profile: null })),
        storageObjects: [{
          bucket: 'submission-images', sourcePath: path, contentType: 'image/png', bytes: Buffer.from('image'),
          managedOwner: { objectId: imageId, purpose: 'student_inline_image', createdByUserId: creatorId,
            dataSubjectUserId: subjectId, resourceType: 'assignment_doc', resourceId: OTHER_ARCHIVE_ID },
        }],
      })
      const verified = verifyClassroomArchiveBundle(archive)
      if (!verified.ok) throw new Error(verified.error)
      return { verified, artifactChecksumVerified: true, operationId: OPERATION_ID,
        currentActors: actors, supabaseUrl: 'https://project.supabase.co' }
    }
    const args = argsFor(imageId)
    const rehearsal = buildClassroomArchiveCompactionRehearsalPlan(args)
    expect(rehearsal.resources.assignment_docs[0].content).toEqual(image({ ...attrs, managed_object_id: imageId }))
    expect(rehearsal.resources.assignment_doc_history[0].snapshot).toEqual(image({ src, managed_object_id: imageId }))
    expect(() => buildClassroomArchiveCompactionRehearsalPlan(argsFor(OTHER_CLASSROOM_ID)))
      .toThrow('Archive managed identity does not match its source path')

    const durable = buildClassroomArchiveV2RestorePlan(args)
    const object = durable.storageObjects[0]
    expect(object.createdByUserId).toBe(STUDENT_ID)
    expect(buildClassroomArchiveV2RestorePlan(argsFor(imageId, TEACHER_ID)).storageObjects[0].createdByUserId)
      .toBe(STUDENT_ID)
    expect(() => buildClassroomArchiveV2RestorePlan(argsFor(imageId, STUDENT_ID, TEACHER_ID)))
      .toThrow('Archived submission image ownership does not match its document')
    expect(object.managedObjectId).not.toBe(imageId)
    expect(object.restorePath).not.toBe(path)
    expect(durable.resources.assignment_docs[0].content).toEqual(image({
      ...attrs, storage_path: object.restorePath, managed_object_id: object.managedObjectId,
      src: src.replace(path, object.restorePath),
    }))
  })

  it.each(['protected', 'public', 'sign', 'authenticated'])('reconstructs %s image changes in a compatibility archive', kind => {
    const origin = 'https://source.example'
    const ids = ['00000000-0000-4000-8000-000000000009', AUTHORING_IMAGE_ID]
    const paths = ['student/a.png', 'student/b.png']
    const url = (index: number) => kind === 'protected'
      ? '/api/storage/submission-images?object_id=' + ids[index]
      : origin + '/storage/v1/object/' + kind + '/submission-images/' + paths[index]
        + (kind === 'sign' ? '?token=fixture' : '')
    const image = (index: number, full = false) => ({ type: 'image', attrs: {
      src: url(index), ...(full && {
        storage_bucket: 'submission-images', storage_path: paths[index], managed_object_id: ids[index],
      }),
    } })
    const actors = [
      { id: TEACHER_ID, email: 'teacher@example.test', role: 'teacher' as const },
      { id: STUDENT_ID, email: 'student@example.test', role: 'student' as const },
    ]
    function planArgs(nextSrc: string, wrongPurpose = false, scalarOnly = false, clearSiblings = false) {
      const { archive } = buildClassroomArchiveBundle({
        version: 2, archiveId: ARCHIVE_ID, classroomId: CLASSROOM_ID, teacherId: TEACHER_ID,
        createdAt: '2026-07-13T12:00:00.000Z',
        source: { schemaMigration: '105_classroom_archive_v2_contract', appCommit: 'abcdef1' },
        retention: { mode: 'teacher_managed', delete_after: null },
        resources: {
          ...emptyResources(), classrooms: [{ id: CLASSROOM_ID, teacher_id: TEACHER_ID }],
          assignment_docs: [{ id: OTHER_ARCHIVE_ID, student_id: STUDENT_ID,
            content: { type: 'doc', content: scalarOnly ? [image(0, true)] : [image(0, true), image(1, true)] } }],
          assignment_doc_history: [
            { id: OTHER_CLASSROOM_ID, assignment_doc_id: OTHER_ARCHIVE_ID,
              snapshot: { type: 'doc', content: [image(0, clearSiblings)] }, patch: null },
            { id: OPERATION_ID, assignment_doc_id: OTHER_ARCHIVE_ID, snapshot: null,
              patch: [{ op: 'replace', path: '/content/0/attrs/src', value: nextSrc },
                ...(clearSiblings ? ['managed_object_id', 'storage_bucket', 'storage_path']
                  .map(key => ({ op: 'remove', path: '/content/0/attrs/' + key })) : [])] },
          ],
        },
        actors: actors.map(actor => ({ ...actor, profile: null })),
        storageObjects: paths.map((sourcePath, i) => ({
          bucket: 'submission-images', sourcePath, contentType: 'image/png', bytes: Buffer.from(sourcePath),
          ...(wrongPurpose && { managedOwner: {
            objectId: ids[i], purpose: 'legacy_classroom_file' as const, createdByUserId: STUDENT_ID,
            dataSubjectUserId: STUDENT_ID, resourceType: 'assignment_doc', resourceId: OTHER_ARCHIVE_ID,
          } }),
        })),
      })
      const verified = verifyClassroomArchiveBundle(archive)
      if (!verified.ok) throw new Error(verified.error)
      return { verified, artifactChecksumVerified: true, operationId: OPERATION_ID,
        currentActors: actors, supabaseUrl: origin }
    }
    const args = planArgs(url(1))
    const rehearsal = buildClassroomArchiveCompactionRehearsalPlan(args)
    expect(rehearsal.resources.assignment_docs[0].content).toEqual({
      type: 'doc', content: [image(0, true), image(1, true)],
    })
    if (kind === 'sign' || kind === 'authenticated') {
      const baseline = rehearsal.resources.assignment_doc_history.find(row => row.id === OTHER_CLASSROOM_ID)
      expect(baseline?.snapshot).toEqual({ type: 'doc', content: [image(0, true)] })
    }
    const durable = buildClassroomArchiveV2RestorePlan({
      ...args, sourceSupabaseUrl: origin, supabaseUrl: 'https://destination.example',
    })
    const order = [OTHER_CLASSROOM_ID, OPERATION_ID]
    const history = order.map(id => durable.resources.assignment_doc_history
      .find(row => row.id === id)) as unknown as AssignmentDocHistoryEntry[]
    for (const [index, id] of order.entries()) {
      const attrs = reconstructAssignmentDocContent(history, id)?.content?.[0].attrs
      const restored = durable.storageObjects.find(object => object.sourcePath === paths[index])!
      expect(attrs?.storage_path).toBe(restored.restorePath)
      expect(getProtectedSubmissionImageUrl(attrs!)).toBe('/api/storage/submission-images?object_id=' + restored.managedObjectId)
    }
    const external = 'https://external.example/diagram.png'
    for (const clearSiblings of [false, true]) {
      const switched = buildClassroomArchiveV2RestorePlan(planArgs(external, false, false, clearSiblings))
      const entries = order.map(id => switched.resources.assignment_doc_history
        .find(row => row.id === id)) as unknown as AssignmentDocHistoryEntry[]
      const externalAttrs = reconstructAssignmentDocContent(entries, OPERATION_ID)?.content?.[0].attrs
      expect(getProtectedSubmissionImageUrl(externalAttrs!)).toBe(external)
      expect(externalAttrs).toEqual({ src: external })
    }
    for (const build of [buildClassroomArchiveCompactionRehearsalPlan, buildClassroomArchiveV2RestorePlan]) {
      expect(() => build(planArgs('/api/storage/submission-images?path=student%2Fmissing.png'))).toThrow(/source/)
      expect(() => build(planArgs('/api/storage/submission-images?object_id=placeholder'))).toThrow(/source/)
      expect(() => build(planArgs(url(1), true))).toThrow(/purpose/)
      if (kind === 'public') {
        expect(() => build(planArgs(url(1), false, true))).toThrow(/ownership/)
      }
    }
  })

  it('refuses compaction when current actors cannot satisfy a restore preflight', async () => {
    const mock = createSupabaseMock({ unresolvedActor: true })

    const result = await compactClassroomArchive(operationArgs(mock))

    expect(result).toEqual(expect.objectContaining({
      ok: false,
      error_code: 'archive_compaction_restore_preflight_failed',
      retryable: false,
    }))
    expect(mock.rpc).not.toHaveBeenCalledWith(
      'stage_classroom_archive_compaction_objects',
      expect.anything(),
    )
  })

  it.each(['missing', 'extra'] as const)(
    'refuses compaction with a %s actor before reading live roles or staging any rows or objects',
    async (actorMismatch) => {
      const mock = createSupabaseMock({ actorMismatch })
      expect(await compactClassroomArchive(operationArgs(mock))).toMatchObject({
        ok: false, status: 409, error_code: 'archive_compaction_actor_snapshot_mismatch', retryable: false,
      })
      expect(mock.client.from).not.toHaveBeenCalled()
      expect(mock.rpc.mock.calls.map(([name]) => name)).toEqual([
        'begin_classroom_archive_compaction_v2',
        'fail_classroom_archive_compaction',
      ])
    },
  )

  it('bounds cleanup staging batches and verifies the final aggregate', async () => {
    const objectCount = CLASSROOM_ARCHIVE_COMPACTION_OBJECT_BATCH_SIZE + 1
    const mock = createSupabaseMock({ objectCount })

    const result = await compactClassroomArchive(operationArgs(mock))

    expect(result).toEqual(expect.objectContaining({ ok: true, cleanup_object_count: objectCount }))
    const stageCalls = mock.rpc.mock.calls.filter(
      ([name]) => name === 'stage_classroom_archive_compaction_objects',
    )
    expect(stageCalls).toHaveLength(2)
    expect(stageCalls.map(([, args]) => args.p_objects.length)).toEqual([
      CLASSROOM_ARCHIVE_COMPACTION_OBJECT_BATCH_SIZE,
      1,
    ])
  })

  it('stages an explicit empty inventory before compacting a classroom without objects', async () => {
    const mock = createSupabaseMock({ objectCount: 0 })

    const result = await compactClassroomArchive(operationArgs(mock))

    expect(result).toEqual(expect.objectContaining({
      ok: true,
      cleanup_object_count: 0,
      cleanup_object_bytes: 0,
    }))
    expect(mock.rpc).toHaveBeenCalledWith(
      'stage_classroom_archive_compaction_objects',
      expect.objectContaining({ p_objects: [] }),
    )
  })

  it('returns a completed replay without downloading or staging the archive', async () => {
    const mock = createSupabaseMock({ completedReplay: true })

    const result = await compactClassroomArchive(operationArgs(mock))

    expect(result).toEqual(expect.objectContaining({ ok: true, replayed: true }))
    expect(mock.storageFrom).not.toHaveBeenCalled()
    expect(mock.rpc.mock.calls.map(([name]) => name)).toEqual([
      'begin_classroom_archive_compaction_v2',
    ])
  })

  it('requires a v2 re-export before compacting a historical v1 archive', async () => {
    const mock = createSupabaseMock({ legacyArchive: true })

    const result = await compactClassroomArchive(operationArgs(mock))

    expect(result).toEqual({
      ok: false,
      status: 409,
      operation_id: OPERATION_ID,
      error_code: 'classroom_archive_reexport_required',
      error: 'Classroom must be re-exported with archive-v2 before compaction',
      retryable: false,
    })
    expect(mock.storageFrom).not.toHaveBeenCalled()
    expect(mock.rpc.mock.calls.map(([name]) => name)).toEqual([
      'begin_classroom_archive_compaction_v2',
    ])
  })

  it('rejects a structurally valid begin response with a noncanonical archive path', async () => {
    const mock = createSupabaseMock({ wrongStoragePath: true })

    const result = await compactClassroomArchive(operationArgs(mock))

    expect(result).toEqual(expect.objectContaining({
      ok: false,
      error_code: 'compaction_rpc_contract_invalid',
      retryable: false,
    }))
    expect(mock.storageFrom).not.toHaveBeenCalled()
  })

  it('fails terminally before staging when archive bytes or manifest identity differ', async () => {
    const corrupt = createSupabaseMock({ corruptArchive: true })
    const wrongIdentity = createSupabaseMock({ wrongManifestIdentity: true })

    const corruptResult = await compactClassroomArchive(operationArgs(corrupt))
    const identityResult = await compactClassroomArchive(operationArgs(wrongIdentity))

    expect(corruptResult).toEqual(expect.objectContaining({
      ok: false,
      error_code: 'archive_compaction_checksum_mismatch',
      retryable: false,
    }))
    expect(identityResult).toEqual(expect.objectContaining({
      ok: false,
      error_code: 'archive_compaction_identity_mismatch',
      retryable: false,
    }))
    for (const mock of [corrupt, wrongIdentity]) {
      expect(mock.rpc.mock.calls.map(([name]) => name)).not.toContain(
        'stage_classroom_archive_compaction_objects',
      )
      expect(mock.rpc.mock.calls.map(([name]) => name)).toContain(
        'fail_classroom_archive_compaction',
      )
    }
  })

  it('records a transient archive download failure without making cleanup eligible', async () => {
    const mock = createSupabaseMock({ downloadError: true })

    const result = await compactClassroomArchive(operationArgs(mock))

    expect(result).toEqual(expect.objectContaining({
      ok: false,
      error_code: 'archive_compaction_download_failed',
      retryable: true,
    }))
    expect(mock.rpc).toHaveBeenCalledWith(
      'fail_classroom_archive_compaction',
      expect.objectContaining({ p_retryable: true }),
    )
    expect(mock.rpc.mock.calls.map(([name]) => name)).not.toContain(
      'stage_classroom_archive_compaction_objects',
    )
  })

  it('rejects database inventory drift before staging source-object deletion', async () => {
    const resources = createSupabaseMock({ wrongResourceCounts: true })
    const storage = createSupabaseMock({ wrongStorageCounts: true })

    const resourceResult = await compactClassroomArchive(operationArgs(resources))
    const storageResult = await compactClassroomArchive(operationArgs(storage))

    expect(resourceResult).toEqual(expect.objectContaining({
      ok: false,
      error_code: 'archive_compaction_resource_counts_mismatch',
    }))
    expect(storageResult).toEqual(expect.objectContaining({
      ok: false,
      error_code: 'archive_compaction_storage_counts_mismatch',
    }))
    expect(resources.staged.size).toBe(0)
    expect(storage.staged.size).toBe(0)
  })

  it('never completes after a rejected or malformed staging response', async () => {
    const rejected = createSupabaseMock({ stageFailure: true })
    const malformed = createSupabaseMock({ malformedStage: true })

    const rejectedResult = await compactClassroomArchive(operationArgs(rejected))
    const malformedResult = await compactClassroomArchive(operationArgs(malformed))

    expect(rejectedResult).toEqual(expect.objectContaining({
      ok: false,
      error_code: 'compaction_not_ready',
    }))
    expect(malformedResult).toEqual(expect.objectContaining({
      ok: false,
      error_code: 'compaction_rpc_contract_invalid',
    }))
    for (const mock of [rejected, malformed]) {
      expect(mock.rpc.mock.calls.map(([name]) => name)).not.toContain(
        'complete_classroom_archive_compaction_v2',
      )
    }
  })

  it('fails closed when completion may have committed but its response is malformed', async () => {
    const mock = createSupabaseMock({ malformedComplete: true })

    const result = await compactClassroomArchive(operationArgs(mock))

    expect(result).toEqual(expect.objectContaining({
      ok: false,
      error_code: 'compaction_completion_contract_unknown',
      retryable: false,
    }))
    expect(mock.rpc.mock.calls.map(([name]) => name)).not.toContain(
      'fail_classroom_archive_compaction',
    )
  })

  it('does not claim success when committed completion counts differ from verified inventory', async () => {
    const mock = createSupabaseMock({ mismatchedCompleteCounts: true })

    const result = await compactClassroomArchive(operationArgs(mock))

    expect(result).toEqual(expect.objectContaining({
      ok: false,
      error_code: 'compaction_completion_contract_unknown',
      retryable: false,
    }))
    expect(mock.rpc.mock.calls.map(([name]) => name)).not.toContain(
      'fail_classroom_archive_compaction',
    )
  })

  it('does not claim success when committed verification differs from read-back evidence', async () => {
    const mock = createSupabaseMock({ mismatchedCompleteVerification: true })

    const result = await compactClassroomArchive(operationArgs(mock))

    expect(result).toEqual(expect.objectContaining({
      ok: false,
      error_code: 'compaction_completion_contract_unknown',
      retryable: false,
    }))
    expect(mock.rpc.mock.calls.map(([name]) => name)).not.toContain(
      'fail_classroom_archive_compaction',
    )
  })

  it('records finalization transport failure only after verification and staging', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const mock = createSupabaseMock({
      completeError: { code: '08006', message: 'connection failure' },
    })

    const result = await compactClassroomArchive(operationArgs(mock))

    expect(result).toEqual(expect.objectContaining({
      ok: false,
      error_code: 'archive_compaction_finalize_failed',
      retryable: true,
    }))
    expect(mock.calls.indexOf('rpc:stage_classroom_archive_compaction_objects'))
      .toBeLessThan(mock.calls.indexOf('rpc:complete_classroom_archive_compaction_v2'))
    expect(mock.calls.indexOf('rpc:complete_classroom_archive_compaction_v2'))
      .toBeLessThan(mock.calls.indexOf('rpc:fail_classroom_archive_compaction'))
    expect(warn).toHaveBeenCalledWith(
      '[classroom-archive-compaction-unexpected-error]',
      expect.stringContaining('08006'),
    )
    expect(JSON.stringify(warn.mock.calls))
      .not.toContain('connection failure')
  })

  it('durably records a valid terminal completion failure', async () => {
    const mock = createSupabaseMock({ completeFailure: true })

    const result = await compactClassroomArchive(operationArgs(mock))

    expect(result).toEqual(expect.objectContaining({
      ok: false,
      error_code: 'classroom_archive_source_changed',
      retryable: false,
    }))
    expect(mock.rpc).toHaveBeenCalledWith(
      'fail_classroom_archive_compaction',
      expect.objectContaining({
        p_error_code: 'classroom_archive_source_changed',
        p_retryable: false,
      }),
    )
  })

  it('binds idempotency to a stable non-secret request digest', async () => {
    const first = createSupabaseMock()
    const second = createSupabaseMock()

    await compactClassroomArchive(operationArgs(first))
    await compactClassroomArchive(operationArgs(second))

    const firstHash = first.rpc.mock.calls[0][1].p_request_sha256
    const secondHash = second.rpc.mock.calls[0][1].p_request_sha256
    expect(firstHash).toMatch(/^[a-f0-9]{64}$/)
    expect(secondHash).toBe(firstHash)
    expect(JSON.stringify(first.rpc.mock.calls[0])).not.toContain('teacher@example.test')
  })

  it('maps an unavailable begin RPC to migration required and records no invented state', async () => {
    const mock = createSupabaseMock({
      beginError: { code: 'PGRST202', message: 'missing function' },
    })

    const result = await compactClassroomArchive(operationArgs(mock))

    expect(result).toEqual({
      ok: false,
      status: 503,
      operation_id: OPERATION_ID,
      error_code: 'classroom_archive_compaction_migration_required',
      error: 'Classroom archive compaction requires migration 107',
      retryable: true,
    })
    expect(mock.rpc.mock.calls.map(([name]) => name)).toEqual([
      'begin_classroom_archive_compaction_v2',
      'fail_classroom_archive_compaction',
    ])
  })

  it.each(['beginError', 'completeError'] as const)('preserves issued paper forms on %s', async stage => {
    const mock = createSupabaseMock({
      [stage]: { code: '55000', message: 'paper_test_forms_prevent_compaction' },
    })
    const result = await compactClassroomArchive(operationArgs(mock))
    expect(result).toMatchObject({ ok: false, status: 409, error_code: 'paper_test_forms_prevent_compaction', retryable: false })
    const calls = mock.rpc.mock.calls.map(([name]) => name)
    if (stage === 'beginError') expect(calls).toEqual(['begin_classroom_archive_compaction_v2'])
    else expect(calls.at(-1)).toBe('fail_classroom_archive_compaction')
  })

  it('treats the attendance decommission fence as a permanent conflict', async () => {
    const mock = createSupabaseMock({
      beginError: {
        code: '55000',
        message: 'attendance_classroom_decommission_required',
      },
    })

    const result = await compactClassroomArchive(operationArgs(mock))

    expect(result).toEqual({
      ok: false,
      status: 409,
      operation_id: OPERATION_ID,
      error_code: 'attendance_classroom_decommission_required',
      error: 'Attendance must be decommissioned before this classroom can be permanently removed',
      retryable: false,
    })
    expect(mock.rpc.mock.calls.map(([name]) => name)).toEqual([
      'begin_classroom_archive_compaction_v2',
    ])
  })

  it('validates caller-provided idempotency keys and generates one when absent', () => {
    expect(resolveClassroomArchiveCompactionOperationId(` ${OPERATION_ID} `)).toBe(OPERATION_ID)
    expect(resolveClassroomArchiveCompactionOperationId()).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    )
    expect(() => resolveClassroomArchiveCompactionOperationId('not-a-uuid')).toThrow()
  })
})
