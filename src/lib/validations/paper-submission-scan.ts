import { z } from 'zod'
import { PAPER_SCAN_MAX_PAGES } from '@/lib/paper-scan'

export const paperStudentParamsSchema = z.object({ id: z.string().uuid() }).strict()
export const paperTeacherParamsSchema = paperStudentParamsSchema.extend({ studentId: z.string().uuid() })
export const paperTeacherSnapshotSchema = z.object({
  expectedAttempt: z.string().uuid().nullable(),
  responseSet: z.string().regex(/^[0-9a-f]{64}$/).nullable(),
}).strict()
export const paperSubmissionQuerySchema = z.object({
  metadata: z.literal('1').optional(),
  studentId: z.string().uuid().optional(),
  page: z.string().regex(/^[1-9]\d{0,2}$/).transform(Number).pipe(z.number().max(PAPER_SCAN_MAX_PAGES)).optional(),
}).strict().refine(query => !(query.metadata && query.page), 'Choose metadata or one page.')

export const paperSubmissionBindingSchema = z.object({
  attemptId: z.string().uuid(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  storagePath: z.string().regex(/^[a-f0-9-]{36}\/[a-f0-9]{64}\/[a-f0-9-]{36}\.pdf$/),
  pageOrdinals: z.array(z.number().int().min(1).max(PAPER_SCAN_MAX_PAGES)).min(1).max(PAPER_SCAN_MAX_PAGES),
}).strict().nullable()

// Require affirmative evidence of the teacher setting. An older database
// can return the original PDF binding without checking the release policy.
export const reviewedStudentScanBindingSchema = paperSubmissionBindingSchema.unwrap().extend({
  reviewEnabled: z.literal(true),
}).nullable()

export const printedQuestions = z.array(z.object({
  question_id: z.string().min(1),
  question_text: z.string().min(1).max(20000),
  options: z.array(z.string().max(10000)).max(6),
}).strict()).min(1).max(200)
