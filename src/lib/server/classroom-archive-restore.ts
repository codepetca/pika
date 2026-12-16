import { createHash } from 'node:crypto'
import { z } from 'zod'
import {
  CLASSROOM_ARCHIVE_V1_VERSION,
  CLASSROOM_ARCHIVE_V2_VERSION,
  classroomArchiveRestorePreflightSchema,
  getClassroomArchiveContract,
  isClassroomArchiveRestoreReady,
  type ClassroomArchiveRestorePreflight,
} from '@/lib/contracts/classroom-artifacts'
import {
  CLASSROOM_ARCHIVE_V2_RESOURCES,
  CLASSROOM_ARCHIVE_V2_RESTORE_ORDER,
  LEGACY_QUIZ_ARCHIVE_V1_RESOURCES,
  validateClassroomArchiveActorReferences,
} from '@/lib/contracts/classroom-archive-resources'
import {
  decodeClassroomArchiveData,
  discoverClassroomStorageReferences,
  type VerifiedClassroomArchiveBundle,
} from '@/lib/server/classroom-archive-format'
import {
  validateRetiredAssessmentEnvelopeGraph,
} from '@/lib/server/classroom-retired-assessment-contract'
import {
  getPortableTestQuestionIdentity,
  getTestDraftIdentityResolutionOptions,
  markPortableTestQuestionIdentity,
  projectPortableTestQuestionIds,
  usesPortableTestQuestionIdentity,
  type PersistedTestQuestionIdentity,
} from '@/lib/test-question-identity'
import { validateTestDraftContent } from '@/lib/validations/assessment-drafts'
import { detachRepoLightArchiveResources, isImmutableRepoLightArchiveResource } from '@/lib/server/repolight-archive'
import type { TestDraftContent } from '@/types'

export const CLASSROOM_ARCHIVE_V2_RESTORE_TARGET_MIGRATION =
  '134_blueprint_test_question_ordinal_identity' as const

// Match the protected route in the same relative/absolute forms accepted by
// source attachment. Restored links become relative to the restored app.
const authoringImageUrlPattern = /(?:https?:\/\/[^/\s<>"'`()]+)?\/api\/storage\/authoring-images\?object_id=([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})(?![a-f0-9-])/gi
const managedUrlPattern = /https?:\/\/[^\s<>"'`]+/gi
const uuidSchema = z.string().uuid()
const currentActorSchema = z.object({
  id: uuidSchema,
  email: z.string().email(),
  role: z.enum(['student', 'teacher']),
}).strict()

type JsonObject = Record<string, unknown>
type CurrentActor = z.infer<typeof currentActorSchema>
type VerifiedBundle = Extract<VerifiedClassroomArchiveBundle, { ok: true }>

export type ClassroomArchiveRestoreStorageObject = {
  bucket: 'assignment-artifacts' | 'submission-images' | 'test-documents'
  sourcePath: string
  restorePath: string
  managedObjectId: string
  sourceManagedObjectId: string | null
  purpose: 'student_assignment_artifact' | 'student_inline_image'
    | 'teacher_test_material' | 'teacher_authoring_image' | 'test_execution_snapshot' | 'legacy_classroom_file'
  createdByUserId: string
  dataSubjectUserId: string | null
  resourceType: string | null
  resourceId: string | null
  archivePath: string
  contentType: string | null
  sha256: string
  bytes: Uint8Array
}

export type ClassroomArchiveRestorePlan = {
  archiveId: string
  classroomId: string
  teacherId: string
  sourceSchemaMigration: string
  recoveryOrigins?: { source: string; destination: string }
  sourceContractVersion: 1 | 2
  restoreContractVersion: typeof CLASSROOM_ARCHIVE_V2_VERSION
  targetSchemaMigration: typeof CLASSROOM_ARCHIVE_V2_RESTORE_TARGET_MIGRATION
  adapterChain: string[]
  sourceResourceCounts: Record<string, number>
  resources: Record<string, JsonObject[]>
  actors: CurrentActor[]
  storageObjects: ClassroomArchiveRestoreStorageObject[]
  preflight: ClassroomArchiveRestorePreflight
}

export type ClassroomArchiveV2RestorePlan = ClassroomArchiveRestorePlan

type RestoreAdapter = {
  id: string
  source: string
  target: string
  adapt: (resources: Record<string, JsonObject[]>) => Record<string, JsonObject[]>
}

const RESTORE_ADAPTERS: RestoreAdapter[] = [
  {
    id: 'classroom-archive-schema-082-to-134',
    source: '082_verified_classroom_archive_exports',
    target: CLASSROOM_ARCHIVE_V2_RESTORE_TARGET_MIGRATION,
    adapt: normalizeArchivedTestQuestionIdentities,
  },
  {
    id: 'classroom-archive-schema-105-to-134',
    source: '105_classroom_archive_v2_contract',
    target: CLASSROOM_ARCHIVE_V2_RESTORE_TARGET_MIGRATION,
    adapt: normalizeArchivedTestQuestionIdentities,
  },
  {
    id: 'classroom-archive-schema-107-to-134',
    source: '107_classroom_archive_v2_direct_source',
    target: CLASSROOM_ARCHIVE_V2_RESTORE_TARGET_MIGRATION,
    adapt: normalizeArchivedTestQuestionIdentities,
  },
  {
    id: 'classroom-archive-schema-293-to-134-repolight-detached',
    source: '293_repolight_report_service',
    target: CLASSROOM_ARCHIVE_V2_RESTORE_TARGET_MIGRATION,
    adapt: normalizeArchivedTestQuestionIdentities,
  },
]

function isJsonObject(value: unknown): value is JsonObject {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function cloneJsonValue<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function cloneResources(resources: Record<string, JsonObject[]>): Record<string, JsonObject[]> {
  return Object.fromEntries(
    Object.entries(resources).map(([table, rows]) => [table, cloneJsonValue(rows)]),
  )
}

function normalizeArchivedTestQuestionIdentities(
  resources: Record<string, JsonObject[]>,
): Record<string, JsonObject[]> {
  const next = cloneResources(resources)
  const questionsByTestId = new Map<string, PersistedTestQuestionIdentity[]>()

  for (const row of next.test_questions || []) {
    if (typeof row.id !== 'string' || typeof row.test_id !== 'string') {
      throw new Error('Archived Test question identity is invalid')
    }
    if (typeof row.artifact_id !== 'string' && typeof row.source_artifact_id !== 'string') {
      row.artifact_id = row.id
    }
    const questions = questionsByTestId.get(row.test_id) || []
    questions.push({
      id: row.id,
      artifact_id: typeof row.artifact_id === 'string' ? row.artifact_id : null,
      source_artifact_id:
        typeof row.source_artifact_id === 'string' ? row.source_artifact_id : null,
    })
    questionsByTestId.set(row.test_id, questions)
  }

  for (const questions of questionsByTestId.values()) {
    const portableIds = new Set<string>()
    for (const question of questions) {
      const portableId = getPortableTestQuestionIdentity(question)
      if (portableIds.has(portableId)) {
        throw new Error('Archived Test question portable identity is duplicated')
      }
      portableIds.add(portableId)
    }
  }

  for (const draft of next.assessment_drafts || []) {
    if (draft.assessment_type !== 'test') continue
    if (typeof draft.assessment_id !== 'string') {
      throw new Error('Archived Test draft identity is invalid')
    }
    const validation = validateTestDraftContent(draft.content, {
      allowEmptyQuestionText: true,
    })
    if (!validation.valid) {
      throw new Error(`Archived Test draft is invalid: ${validation.error}`)
    }
    const content = validation.value
    const projected = projectPortableTestQuestionIds(
      content,
      questionsByTestId.get(draft.assessment_id) || [],
      getTestDraftIdentityResolutionOptions(content),
    )
    if (!projected.ok) {
      throw new Error('Archived Test draft question identity is ambiguous')
    }
    const wasPortable = usesPortableTestQuestionIdentity(content)
    draft.content = markPortableTestQuestionIdentity(
      projected.content as TestDraftContent,
    ) as unknown as JsonObject
    if (!wasPortable && typeof draft.version === 'number') {
      draft.version += 1
    }
  }

  return next
}

function discardRetiredQuizResources(
  resources: Record<string, JsonObject[]>,
): Record<string, JsonObject[]> {
  const next = cloneResources(resources)
  for (const table of LEGACY_QUIZ_ARCHIVE_V1_RESOURCES) {
    delete next[table]
  }
  next.assessment_drafts = (next.assessment_drafts || [])
    .filter((row) => row.assessment_type !== 'quiz')
  next.classroom_retired_assessment_records ||= []
  next.classroom_retired_assessment_record_actors ||= []
  return next
}

function resolveAdapterChain(
  source: string,
  target: string,
): { ids: string[]; adapt: RestoreAdapter['adapt'] } {
  if (source === target) return { ids: [], adapt: cloneResources }
  const adapter = RESTORE_ADAPTERS.find((candidate) =>
    candidate.source === source && candidate.target === target,
  )
  if (!adapter) {
    throw new Error(`No classroom archive restore adapter from ${source} to ${target}`)
  }
  return { ids: [adapter.id], adapt: adapter.adapt }
}

export function classroomArchiveRestoreObjectPath(args: {
  classroomId: string
  operationId: string
  sha256: string
  sourcePath: string
  contentType: string | null
  bucket?: string
}): string {
  const objectIdentity = createHash('sha256')
    .update(`${args.sourcePath}\0${args.contentType ?? '<null>'}`)
    .digest('hex')
  const imageExtension = args.bucket === 'test-documents'
    ? args.contentType === 'image/png' ? '.png' : args.contentType === 'image/jpeg' ? '.jpeg' : null
    : null
  return `restores/${uuidSchema.parse(args.classroomId)}/${uuidSchema.parse(args.operationId)}/${imageExtension ? 'images/' : ''}${objectIdentity}-${args.sha256}${imageExtension || ''}`
}

function encodeStoragePath(path: string): string {
  return path.split('/').map((segment) => encodeURIComponent(segment)).join('/')
}

function deterministicRestoreManagedObjectId(args: {
  operationId: string
  bucket: string
  sourcePath: string
}): string {
  const bytes = createHash('sha256')
    .update(`pika.managed-storage-restore:v1:${args.operationId}:${args.bucket}:${args.sourcePath}`)
    .digest()
    .subarray(0, 16)
  bytes[6] = (bytes[6] & 0x0f) | 0x50
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = bytes.toString('hex')
  return uuidSchema.parse([
    hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16),
    hex.slice(16, 20), hex.slice(20),
  ].join('-'))
}

function parseManagedUrl(
  candidate: string,
  supabaseOrigin: string,
): { bucket: string; path: string; suffix: string } | null {
  const stripped = candidate.replace(/[),.;:!?]+$/, '')
  const suffix = candidate.slice(stripped.length)
  try {
    const url = new URL(stripped)
    if (url.origin !== supabaseOrigin) return null
    const match = url.pathname.match(
      /^\/storage\/v1\/object\/(?:public|sign|authenticated)\/([^/]+)\/(.+)$/,
    )
    if (!match) return null
    return {
      bucket: decodeURIComponent(match[1]),
      path: decodeURIComponent(match[2]),
      suffix,
    }
  } catch {
    return null
  }
}

function hasManagedStorageReference(args: {
  value: unknown
  supabaseOrigin: string
  bucket: ClassroomArchiveRestoreStorageObject['bucket']
  path: string
  key?: string
}): boolean {
  if (typeof args.value === 'string') {
    if (
      args.bucket === 'test-documents'
      && args.key === 'snapshot_path'
      && args.value === args.path
    ) return true
    // A scalar JSON Patch value can establish that bytes were exported,
    // but cannot register a durable owner with the managed-storage trigger.
    // Require a structured host in this document or its history as well.
    if (args.bucket === 'submission-images') {
      if (!['src', 'url', 'public_url'].includes(args.key || '')) return false
      const parsed = parseManagedUrl(args.value, args.supabaseOrigin)
      return parsed?.bucket === args.bucket && parsed.path === args.path
    }
    return [...args.value.matchAll(managedUrlPattern)].some((match) => {
      const parsed = parseManagedUrl(match[0], args.supabaseOrigin)
      return parsed?.bucket === args.bucket && parsed.path === args.path
    })
  }
  if (Array.isArray(args.value)) {
    return args.value.some((value) => hasManagedStorageReference({ ...args, value, key: undefined }))
  }
  if (!isJsonObject(args.value)) return false
  if (
    args.value.storage_bucket === args.bucket
    && args.value.storage_path === args.path
  ) return true
  return Object.entries(args.value).some(([key, value]) =>
    hasManagedStorageReference({ ...args, value, key }))
}

function hasExactKeyValue(value: unknown, key: string, expected: string): boolean {
  if (Array.isArray(value)) {
    return value.some((item) => hasExactKeyValue(item, key, expected))
  }
  if (!isJsonObject(value)) return false
  if (value[key] === expected) return true
  return Object.values(value).some((item) => hasExactKeyValue(item, key, expected))
}

function legacyRestoreManagedOwner(args: {
  object: Pick<VerifiedBundle['manifest']['storage_objects'][number], 'bucket' | 'source_path'>
  resources: Record<string, JsonObject[]>
  teacherId: string
  supabaseOrigin: string
}): Pick<ClassroomArchiveRestoreStorageObject,
  'purpose' | 'createdByUserId' | 'dataSubjectUserId' | 'resourceType' | 'resourceId'> {
  const { object, resources } = args
  if (object.bucket === 'assignment-artifacts') {
    const owners = (resources.assignment_submission_artifacts || []).filter((row) =>
      row.storage_path === object.source_path
      && typeof row.assignment_doc_id === 'string'
      && typeof row.student_id === 'string')
    if (owners.length !== 1) throw new Error('Legacy assignment artifact ownership is ambiguous')
    return {
      purpose: 'student_assignment_artifact',
      createdByUserId: args.teacherId,
      dataSubjectUserId: uuidSchema.parse(owners[0].student_id),
      resourceType: 'assignment_doc',
      resourceId: uuidSchema.parse(owners[0].assignment_doc_id),
    }
  }
  if (object.bucket === 'submission-images') {
    const documents = new Map((resources.assignment_docs || []).map((row) => [row.id, row]))
    const ownerKeys = new Set<string>()
    for (const document of documents.values()) {
      if (
        typeof document.id === 'string'
        && typeof document.student_id === 'string'
        && hasManagedStorageReference({
          value: document.content,
          supabaseOrigin: args.supabaseOrigin,
          bucket: object.bucket,
          path: object.source_path,
        })
      ) ownerKeys.add(`${document.id}\0${document.student_id}`)
    }
    for (const history of resources.assignment_doc_history || []) {
      const document = documents.get(history.assignment_doc_id)
      if (
        document
        && typeof document.id === 'string'
        && typeof document.student_id === 'string'
        && hasManagedStorageReference({
          value: { snapshot: history.snapshot, patch: history.patch },
          supabaseOrigin: args.supabaseOrigin,
          bucket: object.bucket,
          path: object.source_path,
        })
      ) ownerKeys.add(`${document.id}\0${document.student_id}`)
    }
    if (ownerKeys.size !== 1) throw new Error('Legacy submission image ownership is ambiguous')
    const [resourceId, dataSubjectUserId] = [...ownerKeys][0].split('\0')
    return {
      purpose: 'student_inline_image',
      createdByUserId: uuidSchema.parse(dataSubjectUserId),
      dataSubjectUserId: uuidSchema.parse(dataSubjectUserId),
      resourceType: 'assignment_doc',
      resourceId: uuidSchema.parse(resourceId),
    }
  }
  const tests = (resources.tests || []).filter((row) =>
    typeof row.id === 'string'
    && hasManagedStorageReference({
      value: row.documents,
      supabaseOrigin: args.supabaseOrigin,
      bucket: object.bucket,
      path: object.source_path,
    }))
  if (tests.length !== 1) throw new Error('Legacy test document ownership is ambiguous')
  const isSnapshot = hasExactKeyValue(
    tests[0].documents,
    'snapshot_path',
    object.source_path,
  )
  return {
    purpose: isSnapshot ? 'test_execution_snapshot' : 'teacher_test_material',
    createdByUserId: args.teacherId,
    dataSubjectUserId: null,
    resourceType: 'test',
    resourceId: uuidSchema.parse(tests[0].id),
  }
}

function collectAuthoringImageIds(value: unknown, ids = new Set<string>()): Set<string> {
  if (typeof value === 'string') {
    for (const match of value.matchAll(authoringImageUrlPattern)) ids.add(match[1].toLowerCase())
  } else if (Array.isArray(value)) {
    value.forEach((item) => collectAuthoringImageIds(item, ids))
  } else if (isJsonObject(value)) {
    Object.values(value).forEach((item) => collectAuthoringImageIds(item, ids))
  }
  return ids
}

function collectResourceAuthoringImageIds(resources: Record<string, JsonObject[]>): Set<string> {
  const ids = new Set<string>()
  for (const [table, rows] of Object.entries(resources)) {
    if (isImmutableRepoLightArchiveResource(table)) continue
    for (const row of rows) {
      // Mirror migration291's source precedence. Compatibility JSON can retain
      // old images after an AI/source-only edit; those assets are no longer live.
      const content = row.content
      if (table === 'classwork_materials' && isJsonObject(content)
        && isJsonObject(content.attrs) && typeof content.attrs.authoring_markdown === 'string') {
        collectAuthoringImageIds(content.attrs.authoring_markdown, ids)
      } else if (table === 'assignments' && typeof row.instructions_markdown === 'string') {
        collectAuthoringImageIds(row.instructions_markdown, ids)
      } else if (table === 'test_ai_grading_run_items') {
        collectAuthoringImageIds(row.question_grading_snapshot, ids)
      } else {
        collectAuthoringImageIds(row, ids)
      }
    }
  }
  return ids
}

function rewriteClassroomArchiveAuthoringImageUrls(
  value: string,
  managedIds: ReadonlyMap<string, string>,
): string {
  return value.replace(authoringImageUrlPattern, (candidate, sourceId: string) => {
    const targetId = managedIds.get(sourceId.toLowerCase())
    return targetId ? `/api/storage/authoring-images?object_id=${targetId}` : candidate
  })
}

function rewriteManagedUrls(
  value: string,
  sourceOrigin: string,
  destinationOrigin: string,
  restoredPaths: Map<string, string>,
  restoredManagedIdsBySourceId: Map<string, string>,
): string {
  const rewritten = value.replace(managedUrlPattern, (candidate) => {
    const parsed = parseManagedUrl(candidate, sourceOrigin)
    if (!parsed) return candidate
    const restoredPath = restoredPaths.get(`${parsed.bucket}\0${parsed.path}`)
    if (!restoredPath) return candidate
    return `${destinationOrigin}/storage/v1/object/public/${encodeURIComponent(parsed.bucket)}/${encodeStoragePath(restoredPath)}${parsed.suffix}`
  })
  return rewriteClassroomArchiveAuthoringImageUrls(rewritten, restoredManagedIdsBySourceId)
}

// Compatibility exports omitted managed_owner. Recover an old image UUID
// only from an explicit sibling pair in a verified document or its history.
// Never infer a source UUID from the protected URL alone.
function submissionImageAliases(resources: Record<string, JsonObject[]>) {
  const aliases = new Map<string, string>()
  function visit(value: unknown) {
    if (Array.isArray(value)) return value.forEach(visit)
    if (!isJsonObject(value)) return
    if (value.storage_bucket === 'submission-images' && typeof value.storage_path === 'string'
      && typeof value.managed_object_id === 'string') {
      const id = uuidSchema.parse(value.managed_object_id).toLowerCase()
      const previous = aliases.get(value.storage_path)
      if (previous && previous !== id) throw new Error('Conflicting archived image identities')
      aliases.set(value.storage_path, id)
    }
    Object.values(value).forEach(visit)
  }
  for (const row of resources.assignment_docs || []) visit(row.content)
  for (const row of resources.assignment_doc_history || []) {
    visit(row.snapshot)
    visit(row.patch)
  }
  return aliases
}

type SubmissionImage = { id: string | null; path: string; documentId: string | null }

// RFC 6902 remove requires the key to exist. A projected earlier edit can
// already have cleared it. Add then remove is safe for either shape and
// keeps explicit null managed IDs out of documents saved from history.
function clearImageAttribute(path: string) {
  return [{ op: 'add', path, value: null }, { op: 'remove', path }]
}

function rewriteResourceValue(args: {
  value: unknown
  table: string
  key?: string
  inTestDocuments?: boolean
  preserveSourceIdentities: boolean
  sourceOrigin: string
  destinationOrigin: string
  restoredPaths: Map<string, string>
  restoredManagedIds: Map<string, string>
  documentId: unknown
  imagesById: ReadonlyMap<string, SubmissionImage>
  imagesByPath: ReadonlyMap<string, SubmissionImage>
  restoredManagedIdsBySourceId: Map<string, string>
}): unknown {
  const {
    value, table, key, inTestDocuments, sourceOrigin, restoredPaths,
    restoredManagedIds, restoredManagedIdsBySourceId,
  } = args
  if (isImmutableRepoLightArchiveResource(table)) return value
  if (typeof value === 'string') {
    if (key === 'managed_object_id' || key === 'snapshot_managed_object_id') {
      return restoredManagedIdsBySourceId.get(value.toLowerCase()) || value
    }
    if (table === 'assignment_submission_artifacts' && key === 'storage_path') {
      return restoredPaths.get(`assignment-artifacts\0${value}`) || value
    }
    if (table === 'tests' && inTestDocuments && key === 'snapshot_path') {
      return restoredPaths.get(`test-documents\0${value}`) || value
    }
    return rewriteManagedUrls(value, sourceOrigin, args.destinationOrigin, restoredPaths, restoredManagedIdsBySourceId)
  }
  if (Array.isArray(value)) {
    if (table !== 'assignment_doc_history' || key !== 'patch') {
      return value.map(item => rewriteResourceValue({ ...args, value: item }))
    }
    return value.flatMap(item => {
      const operation = rewriteResourceValue({ ...args, value: item }) as JsonObject
      if (!isJsonObject(item) || typeof item.path !== 'string'
        || !['add', 'replace', 'remove', 'test'].includes(String(item.op))) return [operation]
      // Project just the changed attribute. The operation itself must stay
      // strict JSON Patch, never a host for managed storage attributes.
      if (item.path.endsWith('/attrs/src')) {
        const attrs = rewriteResourceValue({ ...args, key: 'attrs', value: { src: item.value } }) as JsonObject
        if (item.op !== 'remove') operation.value = attrs.src
        if (args.preserveSourceIdentities || item.op === 'test' || !args.imagesByPath.size) return [operation]
        // A prior projected snapshot can now carry an ID the source lacked.
        const parent = item.path.slice(0, -3)
        const fields = ['managed_object_id', 'storage_bucket', 'storage_path']
        if (!attrs.managed_object_id) {
          return [operation, ...fields.flatMap(field => clearImageAttribute(parent + field))]
        }
        return [operation, ...fields.map(field => ({ op: 'add', path: parent + field, value: attrs[field] }))]
      }
      if (!args.preserveSourceIdentities && item.op !== 'test' && args.imagesByPath.size
        && /\/attrs\/(managed_object_id|storage_bucket|storage_path)$/.test(item.path)) {
        if (item.op === 'remove' || item.value === null) return clearImageAttribute(item.path)
        // A source replace may follow an edit which removed a projected sibling.
        if (item.op === 'replace') operation.op = 'add'
      }
      if (typeof item.value !== 'string') return [operation]
      const idField = item.path.endsWith('/attrs/managed_object_id')
      if (idField || item.path.endsWith('/attrs/storage_path')) {
        const image = idField ? args.imagesById.get(item.value.toLowerCase()) : args.imagesByPath.get(item.value)
        if (!image || image.documentId !== args.documentId || (idField && !image.id)) {
          throw new Error('Unresolved archived image patch')
        }
        operation.value = idField ? image.id : image.path
      }
      return [operation]
    })
  }
  if (!isJsonObject(value)) return value

  const rewritten = Object.fromEntries(Object.entries(value).map(([childKey, item]) => [
    childKey,
    rewriteResourceValue({
      ...args,
      value: item,
      key: childKey,
      inTestDocuments: inTestDocuments || (table === 'tests' && childKey === 'documents'),
    }),
  ]))
  if (table === 'assignment_doc_history' && key === 'patch') return rewritten
  const explicitStorageBucket = typeof value.storage_bucket === 'string'
    && ['assignment-artifacts', 'submission-images', 'test-documents']
      .includes(value.storage_bucket)
    ? value.storage_bucket
    : table === 'assignment_submission_artifacts'
      ? 'assignment-artifacts'
      : null
  const rawPath = explicitStorageBucket && typeof value.storage_path === 'string'
    ? `${explicitStorageBucket}\0${value.storage_path}`
    : null
  const snapshotPath = table === 'tests' && inTestDocuments
    && typeof value.snapshot_path === 'string'
    ? `test-documents\0${value.snapshot_path}`
    : null
  const embeddedIdentities = new Set<string>()
  for (const candidate of Object.values(value)) {
    if (typeof candidate !== 'string') continue
    const parsed = parseManagedUrl(candidate, sourceOrigin)
    if (!parsed) continue
    const identity = restoredManagedIds.get(`${parsed.bucket}\0${parsed.path}`)
    if (identity) embeddedIdentities.add(identity)
  }
  const directIdentity = rawPath ? restoredManagedIds.get(rawPath) : undefined
  const snapshotIdentity = snapshotPath ? restoredManagedIds.get(snapshotPath) : undefined
  if (rawPath) {
    rewritten.storage_path = restoredPaths.get(rawPath) || value.storage_path
  }
  // A raw key can pass inventory discovery even when src points at a
  // different project or object. Reject that split before reserving files.
  if (explicitStorageBucket === 'submission-images' && rawPath && typeof value.src === 'string'
    && /^https?:/i.test(value.src) && value.src.includes('/storage/v1/object/')) {
    const parsed = parseManagedUrl(value.src, sourceOrigin)
    if (!parsed || parsed.bucket !== explicitStorageBucket || parsed.path !== value.storage_path) {
      throw new Error('Archive submission image URL does not match its source')
    }
  }
  if (typeof value.src === 'string' && args.documentId) {
    const protectedUrl = value.src.startsWith('/api/storage/submission-images?')
    const publicUrl = parseManagedUrl(value.src, sourceOrigin)
    let image: SubmissionImage | undefined
    if (protectedUrl) {
      const params = new URLSearchParams(value.src.slice(value.src.indexOf('?') + 1))
      if (params.getAll('object_id').length + params.getAll('path').length !== 1) {
        throw new Error('Ambiguous archived image URL')
      }
      const objectId = params.get('object_id')
      const path = params.get('path')
      // Pre-managed images can have a placeholder ID alongside an exact key.
      image = objectId && uuidSchema.safeParse(objectId).success
        ? args.imagesById.get(objectId.toLowerCase())
        : args.imagesByPath.get(path ?? (objectId && rawPath ? String(value.storage_path) : ''))
    } else if (publicUrl?.bucket === 'submission-images') {
      image = args.imagesByPath.get(publicUrl.path)
    }
    if (protectedUrl || publicUrl?.bucket === 'submission-images') {
      if (!image || image.documentId !== args.documentId
        || (rawPath && (explicitStorageBucket !== 'submission-images' || rewritten.storage_path !== image.path))) {
        throw new Error('Archive submission image does not match its document and source')
      }
      // The database recognizes only public Storage URLs as raw keys.
      // Rehearsal keeps the original signed/authenticated URL, so pair
      // its verified ID with the archived bucket and path explicitly.
      if (args.preserveSourceIdentities && publicUrl && image.id
        && !new URL(value.src).pathname.startsWith('/storage/v1/object/public/')) {
        rewritten.storage_bucket = 'submission-images'
        rewritten.storage_path = image.path
      }
      if (!args.preserveSourceIdentities) {
        if (!image.id) throw new Error('Archive submission image lacks a destination identity')
        if (protectedUrl) rewritten.src = `/api/storage/submission-images?object_id=${image.id}`
        // PostgreSQL requires an exact raw key alongside a protected ID.
        rewritten.storage_bucket = 'submission-images'
        rewritten.storage_path = image.path
        embeddedIdentities.add(image.id)
      }
    }
  }
  if (directIdentity) embeddedIdentities.add(directIdentity)
  if (embeddedIdentities.size === 1) {
    const [identity] = embeddedIdentities
    if ((args.preserveSourceIdentities || sourceOrigin !== args.destinationOrigin || args.documentId)
      && value.managed_object_id != null && rewritten.managed_object_id !== identity) {
      throw new Error('Archive managed identity does not match its source path')
    }
    rewritten.managed_object_id = identity
  } else if (embeddedIdentities.size > 1) {
    const identities = [...embeddedIdentities].sort()
    if (args.preserveSourceIdentities && value.managed_object_ids != null
      && (!Array.isArray(value.managed_object_ids)
        || [...value.managed_object_ids].sort().join(',') !== identities.join(','))) {
      throw new Error('Archive managed identities do not match their source paths')
    }
    rewritten.managed_object_ids = identities
  }
  if (snapshotIdentity) {
    if (args.preserveSourceIdentities && value.snapshot_managed_object_id != null
      && value.snapshot_managed_object_id !== snapshotIdentity) {
      throw new Error('Archive snapshot identity does not match its source path')
    }
    rewritten.snapshot_managed_object_id = snapshotIdentity
  }
  return rewritten
}

type BuildClassroomArchiveRestorePlanArgs = {
  verified: VerifiedBundle
  artifactChecksumVerified: boolean
  operationId: string
  supabaseUrl: string
  /** Trusted recovery metadata, never inferred from archived content. */
  sourceSupabaseUrl?: string
} & (
  | { currentActors: CurrentActor[]; coldActorIds?: ReadonlySet<string> }
  | { coldActorIds: ReadonlySet<string>; currentActors?: never }
)

function buildClassroomArchiveRestorePlanForVersion(
  args: BuildClassroomArchiveRestorePlanArgs,
  target: 'restore' | 'compaction-rehearsal',
): ClassroomArchiveV2RestorePlan {
  if (!args.artifactChecksumVerified) {
    throw new Error('Classroom archive artifact checksum was not verified')
  }
  const operationId = uuidSchema.parse(args.operationId)
  const manifest = args.verified.manifest
  const sourceContract = getClassroomArchiveContract(manifest.version)
  if (!sourceContract.restoreEnabled) {
    throw new Error(
      `Classroom archive version ${manifest.version} is verified but not enabled for restore`,
    )
  }
  const destinationOrigin = new URL(args.supabaseUrl).origin
  const source = new URL(args.sourceSupabaseUrl ?? args.supabaseUrl)
  if (!['https:', 'http:'].includes(source.protocol) || source.username || source.password
    || source.pathname !== '/' || source.search || source.hash) {
    throw new Error('Invalid classroom archive source origin')
  }
  const origin = source.origin
  const decoded = decodeClassroomArchiveData(args.verified)
  const targetSchemaMigration = CLASSROOM_ARCHIVE_V2_RESTORE_TARGET_MIGRATION
  const adapters = resolveAdapterChain(
    manifest.source.schema_migration,
    targetSchemaMigration,
  )
  const schemaAdaptedResources = detachRepoLightArchiveResources(adapters.adapt(decoded.resources))
  const classroomRows = schemaAdaptedResources.classrooms || []
  if (
    classroomRows.length !== 1 ||
    classroomRows[0].id !== manifest.classroom_id ||
    classroomRows[0].teacher_id !== manifest.teacher_id
  ) {
    throw new Error('Archive classroom root does not match the manifest identity')
  }

  const archivedActors = decoded.actors.map((actor) => currentActorSchema.parse({
    id: actor.id,
    email: actor.email,
    role: actor.role,
  }))
  const archivedActorIds = new Set(archivedActors.map((actor) => actor.id))
  validateClassroomArchiveActorReferences(
    schemaAdaptedResources,
    archivedActorIds,
    sourceContract.resources,
  )
  const adapterChain =
    manifest.version === CLASSROOM_ARCHIVE_V1_VERSION
    ? [...adapters.ids, 'classroom-archive-v1-retired-quiz-discard-v1']
    : adapters.ids
  if (manifest.version === CLASSROOM_ARCHIVE_V2_VERSION) {
    validateRetiredAssessmentEnvelopeGraph({
      classroomId: manifest.classroom_id,
      records: schemaAdaptedResources.classroom_retired_assessment_records || [],
      recordActors:
        schemaAdaptedResources.classroom_retired_assessment_record_actors || [],
      archiveActorIds: archivedActors.map((actor) => actor.id),
    })
  }

  const referencedStorage = discoverClassroomStorageReferences(decoded.resources, origin)
    .map((reference) => `${reference.bucket}\0${reference.path}`)
    .sort()
  const classOwnedImagePaths = manifest.storage_objects
    .filter((object) => object.managed_owner?.purpose === 'teacher_authoring_image')
    .map((object) => `${object.bucket}\0${object.source_path}`)
  const archivedAuthoringImageIds = new Set(manifest.storage_objects.flatMap((object) =>
    object.managed_owner?.purpose === 'teacher_authoring_image' ? [object.managed_owner.object_id.toLowerCase()] : [],
  ))
  if ([...collectResourceAuthoringImageIds(schemaAdaptedResources)].some((id) => !archivedAuthoringImageIds.has(id))) {
    throw new Error('Archive authoring image identities do not exactly match classroom references')
  }
  const expectedStorage = [...new Set([...referencedStorage, ...classOwnedImagePaths])].sort()
  const archivedStorage = manifest.storage_objects
    .map((object) => `${object.bucket}\0${object.source_path}`)
    .sort()
  if (
    expectedStorage.length !== archivedStorage.length ||
    expectedStorage.some((reference, index) => reference !== archivedStorage[index])
  ) {
    throw new Error('Archive storage objects do not exactly match classroom references')
  }

  const retainedSourceResources = manifest.version === CLASSROOM_ARCHIVE_V1_VERSION
    ? discardRetiredQuizResources(schemaAdaptedResources)
    : schemaAdaptedResources
  const retainedActorIds = validateClassroomArchiveActorReferences(
    retainedSourceResources,
    archivedActorIds,
    CLASSROOM_ARCHIVE_V2_RESOURCES,
  )
  const retainedStorageReferences = new Set(
    discoverClassroomStorageReferences(retainedSourceResources, origin)
      .map((reference) => `${reference.bucket}\0${reference.path}`),
  )
  const aliases = submissionImageAliases(retainedSourceResources)
  const storageObjects = manifest.storage_objects
    .filter((object) =>
      retainedStorageReferences.has(`${object.bucket}\0${object.source_path}`)
      || object.managed_owner?.purpose === 'teacher_authoring_image',
    )
    .map((object) => {
      const bytes = args.verified.files.get(object.archive_path)
      if (!bytes) throw new Error(`Archive storage object is missing: ${object.archive_path}`)
      const alias = object.bucket === 'submission-images' ? aliases.get(object.source_path) : undefined
      if (object.managed_owner && (object.bucket === 'submission-images')
        !== (object.managed_owner.purpose === 'student_inline_image')) {
        throw new Error('Archive image purpose does not match its bucket')
      }
      if (alias && object.managed_owner && alias !== object.managed_owner.object_id.toLowerCase()) {
        throw new Error('Archive managed identity does not match its source path')
      }
      const owner = object.managed_owner
        ? {
            purpose: object.managed_owner.purpose,
            createdByUserId: object.managed_owner.created_by_user_id,
            dataSubjectUserId: object.managed_owner.data_subject_user_id,
            resourceType: object.managed_owner.resource_type,
            resourceId: object.managed_owner.resource_id,
          }
        : target === 'compaction-rehearsal' && object.bucket !== 'submission-images'
          ? {
              purpose: 'legacy_classroom_file' as const,
              createdByUserId: manifest.teacher_id,
              dataSubjectUserId: null,
              resourceType: null,
              resourceId: null,
            }
          : legacyRestoreManagedOwner({
              object,
              resources: retainedSourceResources,
              teacherId: manifest.teacher_id,
              supabaseOrigin: origin,
            })
      // The protected image reader binds both creator and data subject to the
      // student on the assignment document. Older restores recorded the teacher
      // as uploader. Resolve the student from the verified current/history rows.
      let createdByUserId = manifest.teacher_id
      if (owner.purpose === 'student_inline_image') {
        const sourceOwner = object.managed_owner
          ? legacyRestoreManagedOwner({
              object, resources: retainedSourceResources, teacherId: manifest.teacher_id, supabaseOrigin: origin,
            })
          : owner
        if (sourceOwner.purpose !== 'student_inline_image' || owner.resourceType !== sourceOwner.resourceType
          || owner.resourceId !== sourceOwner.resourceId || owner.dataSubjectUserId !== sourceOwner.dataSubjectUserId
          || (owner.createdByUserId != null && owner.createdByUserId !== sourceOwner.dataSubjectUserId
            && owner.createdByUserId !== manifest.teacher_id)) {
          throw new Error('Archived submission image ownership does not match its document')
        }
        createdByUserId = uuidSchema.parse(sourceOwner.dataSubjectUserId)
      }
      return {
        bucket: object.bucket,
        sourcePath: object.source_path,
        restorePath: classroomArchiveRestoreObjectPath({
          classroomId: manifest.classroom_id,
          operationId,
          sha256: object.sha256,
          sourcePath: object.source_path,
          contentType: object.content_type,
          bucket: object.bucket,
        }),
        managedObjectId: deterministicRestoreManagedObjectId({
          operationId,
          bucket: object.bucket,
          sourcePath: object.source_path,
        }),
        sourceManagedObjectId: object.managed_owner?.object_id || alias || null,
        purpose: owner.purpose,
        createdByUserId,
        dataSubjectUserId: owner.dataSubjectUserId,
        resourceType: owner.resourceType,
        resourceId: owner.resourceId,
        archivePath: object.archive_path,
        contentType: object.content_type,
        sha256: object.sha256,
        bytes,
      }
    })
  // Rehearsal reinstates the original keys. A legacy path without an inline
  // identity can use its exact archived owner, never a future reservation.
  const rehearsal = target === 'compaction-rehearsal'
  const restoredPaths = new Map<string, string>()
  const restoredManagedIds = new Map<string, string>()
  const restoredManagedIdsBySourceId = new Map<string, string>()
  const imagesById = new Map<string, SubmissionImage>()
  const imagesByPath = new Map<string, SubmissionImage>()
  for (const object of storageObjects) {
    const key = `${object.bucket}\0${object.sourcePath}`
    if (!rehearsal) restoredPaths.set(key, object.restorePath)
    const id = rehearsal ? object.sourceManagedObjectId : object.managedObjectId
    if (object.purpose === 'student_inline_image') {
      const image = { id, path: rehearsal ? object.sourcePath : object.restorePath, documentId: object.resourceId }
      imagesByPath.set(object.sourcePath, image)
      if (object.sourceManagedObjectId) imagesById.set(object.sourceManagedObjectId.toLowerCase(), image)
    }
    if (!id) continue
    restoredManagedIds.set(key, id)
    if (object.sourceManagedObjectId) {
      const sourceId = object.sourceManagedObjectId.toLowerCase()
      if (restoredManagedIdsBySourceId.has(sourceId)) throw new Error('Duplicate archived managed owner')
      restoredManagedIdsBySourceId.set(sourceId, id)
    }
  }
  const rewrittenResources = Object.fromEntries(
    Object.entries(retainedSourceResources).map(([table, rows]) => [
      table,
      rows.map((row) => {
        const projected = rewriteResourceValue({
          value: row,
          table,
          sourceOrigin: origin,
          destinationOrigin,
          restoredPaths,
          restoredManagedIds,
          restoredManagedIdsBySourceId,
          documentId: table === 'assignment_docs' ? row.id
            : table === 'assignment_doc_history' ? row.assignment_doc_id : undefined,
          imagesById,
          imagesByPath,
          preserveSourceIdentities: rehearsal,
        }) as JsonObject
        // Artifacts archived before managed ownership lack this relational column.
        return rehearsal && table === 'assignment_submission_artifacts'
          ? { managed_object_id: null, ...projected }
          : projected
      }),
    ]),
  )
  validateRetiredAssessmentEnvelopeGraph({
    classroomId: manifest.classroom_id,
    records: rewrittenResources.classroom_retired_assessment_records || [],
    recordActors: rewrittenResources.classroom_retired_assessment_record_actors || [],
    archiveActorIds: archivedActors.map((actor) => actor.id),
  })
  validateClassroomArchiveActorReferences(
    rewrittenResources,
    archivedActorIds,
    CLASSROOM_ARCHIVE_V2_RESOURCES,
  )

  const unresolvedActorIds = new Set<string>()
  const currentRoles = args.currentActors && new Map(args.currentActors.map((actor) => {
    const current = currentActorSchema.parse(actor)
    return [current.id, current.role]
  }))
  if (currentRoles) {
    for (const actor of archivedActors) {
      if (retainedActorIds.has(actor.id) && currentRoles.get(actor.id) !== actor.role) {
        unresolvedActorIds.add(actor.id)
      }
    }
  }
  if (args.coldActorIds) {
    const coldActorIds = args.coldActorIds
    for (const id of retainedActorIds) {
      if (!coldActorIds.has(id)) unresolvedActorIds.add(id)
    }
    // The restoring owner supplies the uploader identity for Test files. An older Test
    // file may have a live file-only subject, which still requires strict
    // role checks for the retained row actors.
    for (const object of storageObjects) {
      const id = object.dataSubjectUserId
      if (!id || coldActorIds.has(id)) continue
      if (object.bucket === 'test-documents' && !archivedActorIds.has(id) && currentRoles?.has(id)) {
        const owner = legacyRestoreManagedOwner({
          object: { bucket: object.bucket, source_path: object.sourcePath },
          resources: retainedSourceResources,
          teacherId: manifest.teacher_id,
          supabaseOrigin: origin,
        })
        if (object.purpose === owner.purpose
          && object.resourceType === owner.resourceType
          && object.resourceId === owner.resourceId) continue
      }
      unresolvedActorIds.add(id)
    }
  }

  const preflight = classroomArchiveRestorePreflightSchema.parse({
    archive_id: manifest.archive_id,
    target_schema_migration: targetSchemaMigration,
    archive_checksum_verified: args.artifactChecksumVerified,
    manifest_verified: true,
    resource_checksums_verified: true,
    resource_counts_verified: true,
    storage_objects_verified: true,
    actor_snapshots_verified: unresolvedActorIds.size === 0,
    schema_adapter_available: true,
    unresolved_actor_ids: [...unresolvedActorIds],
    adapter_chain: adapterChain,
  })
  if (!isClassroomArchiveRestoreReady(preflight)) {
    throw new Error(`Archive restore has unresolved actors: ${[...unresolvedActorIds].join(',')}`)
  }

  const orderedResources = Object.fromEntries(
    CLASSROOM_ARCHIVE_V2_RESTORE_ORDER.map(
      (table) => [table, rewrittenResources[table] || []],
    ),
  )
  const sourceResourceCounts = Object.fromEntries(
    manifest.resources.map((resource) => [
      resource.table,
      decoded.resources[resource.table]?.length || 0,
    ]),
  )
  const basePlan = {
    archiveId: manifest.archive_id,
    classroomId: manifest.classroom_id,
    teacherId: manifest.teacher_id,
    sourceSchemaMigration: manifest.source.schema_migration,
    ...(origin !== destinationOrigin && { recoveryOrigins: { source: origin, destination: destinationOrigin } }),
    sourceContractVersion: manifest.version,
    adapterChain,
    sourceResourceCounts,
    resources: orderedResources,
    actors: archivedActors,
    storageObjects,
    preflight,
  }
  return {
    ...basePlan,
    sourceContractVersion: manifest.version,
    restoreContractVersion: CLASSROOM_ARCHIVE_V2_VERSION,
    targetSchemaMigration: CLASSROOM_ARCHIVE_V2_RESTORE_TARGET_MIGRATION,
  }
}

export function buildClassroomArchiveV2RestorePlan(
  args: BuildClassroomArchiveRestorePlanArgs,
): ClassroomArchiveV2RestorePlan {
  return buildClassroomArchiveRestorePlanForVersion(args, 'restore')
}

export function buildClassroomArchiveCompactionRehearsalPlan(
  args: BuildClassroomArchiveRestorePlanArgs,
): ClassroomArchiveV2RestorePlan {
  return buildClassroomArchiveRestorePlanForVersion(args, 'compaction-rehearsal')
}
