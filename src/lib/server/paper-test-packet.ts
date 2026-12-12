import { randomBytes } from 'node:crypto'
import { zipSync } from 'fflate'
import { ApiError } from '@/lib/api-error'
import { generatePaperTestPdfs, PaperTestPrintError } from '@/lib/paper-test-pdf'
import { projectPaperTestForPrinting, readPaperTestSource } from '@/lib/server/paper-test-source'
import type { getServiceRoleClient } from '@/lib/supabase'

export async function issuePaperTestPacket(input: {
  supabase: ReturnType<typeof getServiceRoleClient>
  actorId: string
  actorMode: 'existing' | 'shared'
  testId: string
  copies: number
}) {
  const source = await readPaperTestSource(input)
  const formId = randomBytes(9).toString('base64url')
  // The full booklet identity is the issued form code plus this sequence.
  const bookletIds = Array.from({ length: input.copies }, (_, index) => String(index + 1).padStart(3, '0'))
  const pdfs = await generatePaperTestPdfs({
    ...projectPaperTestForPrinting(source), formId, bookletIds,
  }).catch((error: unknown) => {
    if (error instanceof PaperTestPrintError) throw new ApiError(422, error.message)
    throw error
  })

  const packet = zipSync({
    'question-booklet.pdf': pdfs.questionsPdf,
    'answer-sheets.pdf': pdfs.answerBookletsPdf,
  }, { level: 0 })
  // Leave room under the deployed function's binary response limit.
  if (packet.byteLength > 4 * 1024 * 1024) {
    throw new ApiError(422, 'This print packet is too large. Generate a smaller batch of answer sheets.')
  }

  // Save only after rendering succeeds. No PDF leaves the server before the
  // matching immutable question/key/region map has been committed.
  const { data, error } = await input.supabase.rpc('issue_paper_test_form_v1', {
    p_actor_id: input.actorId,
    p_actor_mode: input.actorMode,
    p_test_id: input.testId,
    p_form_code: formId,
    p_copies: input.copies,
    p_source: source,
    p_answer_pages: pdfs.answerPageMap.map(page => ({ ...page })),
  })
  if (error?.code === 'PT403') throw new ApiError(403, 'You no longer have access to print this Test.')
  if (error?.code === 'PT409') throw new ApiError(409, 'This Test changed. Generate the print packet again.')
  if (error || data !== formId) throw new ApiError(503, 'The paper form could not be saved. Please try again.')
  return { packet, formId }
}
