import { z } from 'zod'
import { paperScanBatchParamsSchema } from '@/lib/validations/paper-scan'
import { PAPER_SCAN_MAX_PAGES, SAVED_WRITING_BATCH_LIMIT } from '@/lib/paper-scan'

const uuid = z.string().uuid().transform(value => value.toLowerCase())
const page = z.number().int().min(1).max(PAPER_SCAN_MAX_PAGES)
export const paperBookletParamsSchema = paperScanBatchParamsSchema.extend({
  booklet: z.string().regex(/^[A-Za-z0-9_-]{12}\.(?:[1-9][0-9]?|100)$/).transform(value => ({
    form: value.slice(0, 12),
    booklet: Number(value.slice(13)),
  })),
})

export const paperDraftQuerySchema = z.object({
  studentId: uuid,
  version: z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(z.number().max(2147483647)),
}).strict()

export const paperChoiceKeysSchema = z.record(z.string().uuid(), z.number().int().min(0).max(5))

const answer = z.object({
  questionId: uuid,
  responseText: z.string().max(20000).refine(value => !value.includes('\0'), 'Writing cannot contain a NUL character.').optional(),
  selectedOption: z.number().int().min(0).max(5).nullable().optional(),
  score: z.number().min(0).max(9999.99).nullable().optional(),
  feedback: z.string().max(10000).refine(value => !value.includes('\0'), 'Feedback cannot contain a NUL character.').nullable().optional(),
}).strict()

export const paperBookletImportSchema = z.object({
  confirmOverlap: z.literal(true).optional(),
  studentId: uuid,
  version: z.number().int().positive().max(2147483647),
  answers: z.array(answer).min(1).max(200).refine(
    rows => new Set(rows.map(row => row.questionId)).size === rows.length,
    'Each question must appear once.',
  ),
}).strict()

export const paperBookletQuestionsSchema = z.object({
  imported: z.boolean(),
  questions: z.array(z.object({
    id: z.string().uuid(),
    question_text: z.string(),
    question_type: z.enum(['multiple_choice', 'open_response']),
    options: z.array(z.string()).max(6),
    points: z.number().nonnegative(),
    pages: z.array(page).max(PAPER_SCAN_MAX_PAGES),
  }).strict()).max(200),
}).strict()

export const paperBookletImportedSchema = z.object({
  studentId: z.string().uuid(),
  attemptId: z.string().uuid(),
  alreadyImported: z.boolean(),
}).strict()
export type PaperBookletImport = z.infer<typeof paperBookletImportSchema>

const singleWritingRequestSchema = paperBookletImportSchema.pick({ studentId: true, version: true })
  .extend({ questionId: uuid, cacheOnly: z.literal(true).optional() }).strict()
export type PaperWritingRequest = z.infer<typeof singleWritingRequestSchema>

const savedWritingBatchSchema = singleWritingRequestSchema.omit({ questionId: true }).extend({
  cacheOnly: z.literal(true),
  questionIds: z.array(uuid).min(2).max(SAVED_WRITING_BATCH_LIMIT)
    .refine(ids => new Set(ids).size === ids.length, 'Each question must appear once.'),
}).strict()
export const paperWritingRequestSchema = singleWritingRequestSchema.or(savedWritingBatchSchema)
export type PaperWritingInput = z.infer<typeof paperWritingRequestSchema>
