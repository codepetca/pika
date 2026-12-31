import { z } from 'zod'
import { ASSIGNMENT_GRADING_BATCH_LIMIT } from '@/lib/assignment-grading-limits'

function normalizeRequestObject(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}
}

function addIssue(ctx: z.RefinementCtx, message: string): void {
  ctx.addIssue({ code: 'custom', message })
}

const uuidSchema = z.string().uuid()
const timestampSchema = z.string().datetime({ offset: true })
const requestRevisionSchema = timestampSchema.nullable()

export const returnAssignmentFeedbackSchema = z.preprocess(
  normalizeRequestObject,
  z.object({
    student_id: z.unknown().optional(),
    feedback: z.string().nullable().optional(),
    expected_doc_updated_at: requestRevisionSchema.optional(),
  }),
).transform((body, ctx) => {
  if (!body.student_id || typeof body.student_id !== 'string') {
    addIssue(ctx, 'student_id is required')
    return z.NEVER
  }
  const parsedStudentId = uuidSchema.safeParse(body.student_id)
  if (!parsedStudentId.success) {
    addIssue(ctx, 'student_id must be a valid UUID')
    return z.NEVER
  }
  if (body.expected_doc_updated_at === undefined) {
    addIssue(ctx, 'expected_doc_updated_at is required')
    return z.NEVER
  }

  return {
    studentId: body.student_id,
    feedback: typeof body.feedback === 'string' ? body.feedback.trim() : undefined,
    expectedDocUpdatedAt: body.expected_doc_updated_at,
  }
})

const ordinaryAssignmentReturnSchema = z.object({
  student_ids: z.unknown().optional(),
}).transform((body, ctx) => {
  if (!Array.isArray(body.student_ids) || body.student_ids.length === 0) {
    addIssue(ctx, 'student_ids array is required')
    return z.NEVER
  }

  if (body.student_ids.length > 100) {
    addIssue(ctx, 'Cannot return more than 100 students at once')
    return z.NEVER
  }

  const stringStudentIds = body.student_ids.filter(
    (studentId): studentId is string => typeof studentId === 'string',
  )
  if (stringStudentIds.length === 0) {
    addIssue(ctx, 'student_ids array is required')
    return z.NEVER
  }
  if (stringStudentIds.some((studentId) => !uuidSchema.safeParse(studentId).success)) {
    addIssue(ctx, 'student_ids must contain valid UUIDs')
    return z.NEVER
  }

  return { studentIds: Array.from(new Set(stringStudentIds)) }
})

const reviewedScoreSchema = z.number().int().min(0).max(10)
const reviewedGradeEditSchema = z.object({
  score_completion: reviewedScoreSchema,
  score_thinking: reviewedScoreSchema,
  score_workflow: reviewedScoreSchema,
  feedback: z.string(),
}).strict()

// Zod records drop this property before checking keys. Reviewed maps require
// every input key to participate in the exact selection and edit checks.
const reviewedMapInputSchema = z.unknown().refine(
  (value) => !Object.hasOwn(normalizeRequestObject(value), '__proto__'),
  'Invalid reviewed student key',
)

const reviewedAssignmentReturnSchema = z.object({
  student_ids: z.array(uuidSchema).min(1).max(ASSIGNMENT_GRADING_BATCH_LIMIT),
  revisions: reviewedMapInputSchema.pipe(z.record(uuidSchema, timestampSchema)),
  edits: reviewedMapInputSchema.pipe(z.record(uuidSchema, reviewedGradeEditSchema)).optional(),
}).strict().transform((body, ctx) => {
  const studentIds = body.student_ids.map((id) => id.toLowerCase())
  const requested = new Set(studentIds)
  if (requested.size !== studentIds.length) {
    addIssue(ctx, 'Reviewed return students must be unique')
    return z.NEVER
  }

  const revisionEntries = Object.entries(body.revisions)
  const revisions = Object.fromEntries(revisionEntries.map(([id, revision]) => [id.toLowerCase(), revision]))
  if (revisionEntries.length !== requested.size || studentIds.some((id) => !Object.hasOwn(revisions, id))) {
    addIssue(ctx, 'Revisions must match the selected students')
    return z.NEVER
  }

  if (body.edits === undefined) return { studentIds, revisions }

  const editEntries = Object.entries(body.edits)
  const edits = Object.fromEntries(editEntries.map(([id, edit]) => [id.toLowerCase(), edit]))
  if (Object.keys(edits).length !== editEntries.length || Object.keys(edits).some((id) => !requested.has(id))) {
    addIssue(ctx, 'Edits must identify unique selected students')
    return z.NEVER
  }
  return { studentIds, revisions, edits }
})

export type ReviewedAssignmentReturn = z.infer<typeof reviewedAssignmentReturnSchema>

type AssignmentReturnRequest = ReviewedAssignmentReturn | z.infer<typeof ordinaryAssignmentReturnSchema>

export const returnAssignmentsSchema = z.unknown().transform<AssignmentReturnRequest>((value, ctx) => {
  const body = normalizeRequestObject(value)
  const schema = Object.hasOwn(body, 'revisions') || Object.hasOwn(body, 'edits')
    ? reviewedAssignmentReturnSchema
    : ordinaryAssignmentReturnSchema
  const parsed = schema.safeParse(body)
  if (parsed.success) return parsed.data

  for (const issue of parsed.error.issues) ctx.addIssue({ code: 'custom', path: issue.path, message: issue.message })
  return z.NEVER
})

const uuidArraySchema = z.array(uuidSchema)
const nullableTimestampSchema = requestRevisionSchema
const assignmentDocReturnRowSchema = z.object({
  id: uuidSchema,
  assignment_id: uuidSchema,
  student_id: uuidSchema,
  updated_at: z.string().datetime({ offset: true }),
  feedback: z.string().nullable(),
  teacher_feedback_draft: z.string().nullable(),
  feedback_returned_at: nullableTimestampSchema,
}).passthrough()
const assignmentFeedbackEntryRowSchema = z.object({
  id: uuidSchema,
  assignment_id: uuidSchema,
  student_id: uuidSchema,
  entry_kind: z.enum(['teacher_feedback', 'grading_feedback']),
  author_type: z.enum(['teacher', 'ai']),
  body: z.string(),
  returned_at: z.string().datetime({ offset: true }),
  created_at: z.string().datetime({ offset: true }),
  created_by: uuidSchema.nullable(),
}).passthrough()

export const assignmentFeedbackReturnResultSchema = z.discriminatedUnion('applied', [
  z.object({
    applied: z.literal(true),
    doc: assignmentDocReturnRowSchema,
    entry: assignmentFeedbackEntryRowSchema,
    created_doc: z.boolean().optional(),
  }),
  z.object({
    applied: z.literal(false),
    doc: assignmentDocReturnRowSchema.nullable(),
    entry: z.null(),
  }),
])

export const assignmentReturnResultSchema = z.object({
  returned_count: z.number().int().nonnegative(),
  cleared_count: z.number().int().nonnegative(),
  updated_count: z.number().int().nonnegative(),
  created_count: z.number().int().nonnegative(),
  created_student_ids: uuidArraySchema,
  returned_student_ids: uuidArraySchema,
  blocked_count: z.number().int().nonnegative(),
  blocked_student_ids: uuidArraySchema,
  already_returned_count: z.number().int().nonnegative(),
  already_returned_student_ids: uuidArraySchema,
  missing_count: z.number().int().nonnegative(),
  missing_student_ids: uuidArraySchema,
  not_enrolled_count: z.number().int().nonnegative(),
  not_enrolled_student_ids: uuidArraySchema,
  mailbox_tracking_available: z.boolean(),
})

export type AssignmentReturnResult = z.infer<typeof assignmentReturnResultSchema>
