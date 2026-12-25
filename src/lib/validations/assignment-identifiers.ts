import { ASSIGNMENT_GRADING_BATCH_LIMIT } from '@/lib/assignment-grading-limits'
import { z } from 'zod'

export const assignmentIdSchema = z.string().uuid('assignment id must be a valid UUID')

const assignmentStudentIdsSchema = z.object({
  student_ids: z.array(z.string().uuid('student_ids must contain valid UUIDs'))
    .min(1, 'student_ids array is required')
    .max(ASSIGNMENT_GRADING_BATCH_LIMIT, `Cannot process more than ${ASSIGNMENT_GRADING_BATCH_LIMIT} students at once`),
})

export const assignmentStudentIdsRequestSchema = assignmentStudentIdsSchema.transform(({ student_ids }) => ({
  studentIds: Array.from(new Set(student_ids)),
}))

export const assignmentAiGradingRequestSchema = assignmentStudentIdsSchema.extend({
  review_group: z.enum(['review', 'resubmitted', 'return', 'all']).optional(),
  revisions: z.record(z.string(), z.string()).optional(),
}).transform(({ student_ids, review_group, revisions }) => ({
  studentIds: Array.from(new Set(student_ids)),
  ...(review_group ? { reviewGroup: review_group, revisions } : {}),
}))
