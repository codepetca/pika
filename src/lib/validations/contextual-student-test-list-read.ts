import { z } from 'zod'
import { testCalendarDateSchema } from '@/lib/validations/test-calendar-date'
import { boundedAssignmentListJson } from '@/lib/validations/contextual-assignment-list-read'
import { TEST_LIST_PAGE_SIZE, TEST_LIST_CHILD_PAGE_SIZE, TEST_LIST_COLLECTION_LIMIT, TEST_LIST_BATCH_SIZE, contextualTestListClassroomSchema,
  contextualTestListEnrollmentSchema, contextualTestListEnvelopeSchema } from '@/lib/validations/contextual-test-list-read'

const uuid = z.string().uuid().refine(value => value === value.toLowerCase())
const inputUuid = z.string().uuid().transform(value => value.toLowerCase())
const timestamp = z.string().datetime({ offset: true }).refine(value => Number.isFinite(Date.parse(value)))
export const studentTestListDocumentsSchema = z.literal('0').nullable()
export const contextualStudentTestListQuerySchema = z.object({ classroomId: inputUuid }).strict()
export const contextualStudentTestListIdentitySchema = contextualStudentTestListQuerySchema.extend({ actorId: inputUuid }).strict()
export const contextualStudentTestListControlSchema = z.object({ id: uuid, classroom_id: uuid, status: z.enum(['active', 'closed']), updated_at: timestamp }).strict()
/** Exact legacy student list projection; no teacher-only Test columns. */
export const contextualStudentTestListTestSchema = contextualStudentTestListControlSchema.extend({
  test_date: testCalendarDateSchema, title: z.string(), show_results: z.boolean(), documents: z.unknown().refine(value => boundedAssignmentListJson(value, 2 * 1024 * 1024)).pipe(z.json()),
  position: z.number().int(), points_possible: z.number().finite(), include_in_final: z.boolean(), gradebook_weight: z.number().finite(),
  created_by: uuid, created_at: timestamp,
}).strict()
export const contextualStudentTestCalendarSchema = contextualStudentTestListTestSchema.pick({
  id: true, classroom_id: true, test_date: true, title: true, status: true, position: true, created_at: true, updated_at: true,
})
const ownChild = z.object({ id: uuid, test_id: uuid, student_id: uuid }).strict()
export const contextualStudentTestListAttemptSchema = ownChild.extend({ is_submitted: z.boolean(), returned_at: timestamp.nullable(), closed_for_grading_at: timestamp.nullable() }).strict()
export const contextualStudentTestListResponseSchema = ownChild.extend({ selected_option: z.number().int().nonnegative().nullable(), response_text: z.string().nullable() }).strict()
export const contextualStudentTestListAvailabilitySchema = ownChild.extend({ state: z.enum(['open', 'closed']) }).strict()
export const contextualStudentTestListParentSchema = contextualStudentTestListControlSchema.extend({
  attempts: z.array(contextualStudentTestListAttemptSchema).max(TEST_LIST_CHILD_PAGE_SIZE).optional(),
  responses: z.array(contextualStudentTestListResponseSchema).max(TEST_LIST_CHILD_PAGE_SIZE).optional(),
  availability: z.array(contextualStudentTestListAvailabilitySchema).max(TEST_LIST_CHILD_PAGE_SIZE).optional(),
}).strict()
export const contextualStudentTestListRootSchema = contextualTestListClassroomSchema.extend({
  feature_visibility: z.unknown().refine(value => boundedAssignmentListJson(value, 4096)).pipe(z.json()),
  membership: z.array(contextualTestListEnrollmentSchema).length(1),
  drafts: z.array(contextualStudentTestListTestSchema.pick({
    id: true, classroom_id: true, title: true, position: true,
  })).max(TEST_LIST_PAGE_SIZE).optional(),
  tests: z.array(z.union([contextualStudentTestListTestSchema, contextualStudentTestCalendarSchema, contextualStudentTestListParentSchema])).max(TEST_LIST_PAGE_SIZE).optional(),
}).strict()
export const contextualStudentTestListEnvelopeSchema = contextualTestListEnvelopeSchema(contextualStudentTestListRootSchema)

// Keep full reads strict. Only the opt-out projection may omit the documents key.
const testWithoutDocuments = contextualStudentTestListTestSchema.omit({ documents: true })
  .transform(row => ({ ...row, documents: [] }))
export const studentTestListWithoutDocumentsEnvelopeSchema = contextualTestListEnvelopeSchema(
  contextualStudentTestListRootSchema.extend({
    tests: z.array(z.union([testWithoutDocuments, contextualStudentTestListParentSchema]))
      .max(TEST_LIST_PAGE_SIZE).optional(),
  }),
)

const summaryTest = contextualStudentTestListControlSchema.extend({
  attempt: contextualStudentTestListAttemptSchema.nullable(),
  availability: contextualStudentTestListAvailabilitySchema.nullable(),
  response_count: z.number().int().min(0).max(TEST_LIST_COLLECTION_LIMIT),
  has_response: z.boolean(),
  response_digest: z.string().regex(/^[0-9a-f]{64}$/).nullable(),
}).strict().refine(row => row.response_count === 0
  ? !row.has_response && row.response_digest === null
  : row.response_digest !== null)

export const studentTestListSummaryEnvelopeSchema = contextualTestListEnvelopeSchema(z.object({
  classroom_id: uuid, teacher_id: uuid, student_id: uuid,
  feature_visibility: contextualStudentTestListRootSchema.shape.feature_visibility,
  tests: z.array(summaryTest).min(1).max(TEST_LIST_BATCH_SIZE),
}).strict())

export const missingStudentTestListSummarySchema = z.object({
  status: z.literal(404), data: z.null(),
  error: z.object({
    code: z.literal('PGRST202'),
    message: z.string().regex(/\bpublic\.get_test_list_summary_for_member_v1\s*\(/),
  }),
})
