import { COURSE_BLUEPRINT_PACKAGE_MAX_BYTES } from '@/lib/contracts/course-blueprint-package'
import type { CourseBlueprint } from '@/types'

export type CourseBlueprintImportOperation = {
  id: string
  contentType: 'application/json' | 'application/x-tar'
  body: string | ArrayBuffer
}

const PACKAGE_SIZE_ERROR = 'Course package exceeds the 8 MiB format limit. Choose a smaller package and try again.'
const DIRECT_UPLOAD_SIZE_ERROR = 'This package is too large to upload directly. Choose a smaller package and try again.'
const DEFAULT_IMPORT_ERROR = 'Failed to import course package'

function importBodiesMatch(
  previous: CourseBlueprintImportOperation['body'],
  next: CourseBlueprintImportOperation['body'],
) {
  if (typeof previous === 'string' || typeof next === 'string') return previous === next

  const previousBytes = new Uint8Array(previous)
  const nextBytes = new Uint8Array(next)
  if (previousBytes.byteLength !== nextBytes.byteLength) return false
  return previousBytes.every((byte, index) => byte === nextBytes[index])
}

export async function resolveCourseBlueprintImportOperation(
  file: File,
  previous: CourseBlueprintImportOperation | null,
): Promise<CourseBlueprintImportOperation> {
  if (file.size > COURSE_BLUEPRINT_PACKAGE_MAX_BYTES) throw new Error(PACKAGE_SIZE_ERROR)

  const isJsonBundle = file.name.toLowerCase().endsWith('.json')
  const contentType = isJsonBundle ? 'application/json' : 'application/x-tar'
  const body = isJsonBundle
    ? JSON.stringify(JSON.parse(await file.text()))
    : await file.arrayBuffer()
  const bodySize = typeof body === 'string' ? new TextEncoder().encode(body).byteLength : body.byteLength
  if (bodySize > COURSE_BLUEPRINT_PACKAGE_MAX_BYTES) throw new Error(PACKAGE_SIZE_ERROR)

  if (
    previous
    && previous.contentType === contentType
    && importBodiesMatch(previous.body, body)
  ) {
    return previous
  }

  return { id: crypto.randomUUID(), contentType, body }
}

export async function importCourseBlueprintPackage(
  operation: CourseBlueprintImportOperation,
): Promise<CourseBlueprint> {
  const response = await fetch('/api/teacher/course-blueprints/import', {
    method: 'POST',
    headers: {
      'Content-Type': operation.contentType,
      'Idempotency-Key': operation.id,
    },
    body: operation.body,
  })
  const data = await response.json().catch(() => null) as {
    blueprint?: CourseBlueprint
    errors?: string[]
    error?: string
  } | null

  if (!response.ok) {
    const details = Array.isArray(data?.errors)
      ? data.errors.filter(message => typeof message === 'string' && message.trim()).join('\n')
      : ''
    const error = typeof data?.error === 'string' ? data.error.trim() : ''
    throw new Error(details || error || (response.status === 413 ? DIRECT_UPLOAD_SIZE_ERROR : DEFAULT_IMPORT_ERROR))
  }

  if (typeof data?.blueprint?.id !== 'string' || !data.blueprint.id) throw new Error(DEFAULT_IMPORT_ERROR)
  return data.blueprint
}
