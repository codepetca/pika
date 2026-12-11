import { beforeEach, describe, expect, it, vi } from 'vitest'
import { authorizePaperTestActor, readPaperTestSource, projectPaperTestForPrinting } from '@/lib/server/paper-test-source'
import { authorizeSharedTestDetailReadActor, readContextualTestDetail } from '@/lib/server/contextual-test-detail-read'
import { requireRole } from '@/lib/auth'

vi.mock('@/lib/server/contextual-test-detail-read', () => ({ readContextualTestDetail: vi.fn(), authorizeSharedTestDetailReadActor: vi.fn() }))
vi.mock('@/lib/auth', () => ({ requireRole: vi.fn() }))

const detail = () => ({
  test: { id: 'test', classroom_id: 'class', title: 'Exam', status: 'closed', updated_at: 'now',
    documents: [{ source: 'text', title: 'Reference', content: 'Some text' }] },
  classroom: { id: 'class', teacher_id: 'teacher', archived_at: null },
  questions: [{ id: 'q', question_type: 'multiple_choice', question_text: 'Choose', options: ['A', 'B'],
    points: 1, correct_option: 1, answer_key: 'secret rubric', sample_solution: 'secret solution',
    response_max_chars: 100, response_monospace: false }],
})
const read = vi.mocked(readContextualTestDetail)
const input = { supabase: {} as never, actorId: 'teacher', testId: 'test' }

describe('paper test source', () => {
  beforeEach(() => { read.mockReset(); read.mockImplementation(async () => detail() as never) })

  it('uses admitted contextual identity or the legacy teacher role as appropriate', async () => {
    vi.mocked(authorizeSharedTestDetailReadActor).mockResolvedValueOnce({ mode: 'shared', user: { id: 'owner' } as never })
    expect(await authorizePaperTestActor()).toEqual({ actorId: 'owner', actorMode: 'shared' })
    vi.mocked(authorizeSharedTestDetailReadActor).mockResolvedValueOnce({ mode: 'existing' })
    vi.mocked(requireRole).mockResolvedValueOnce({ id: 'teacher' } as never)
    expect(await authorizePaperTestActor()).toEqual({ actorId: 'teacher', actorMode: 'existing' })
    expect(requireRole).toHaveBeenCalledWith('teacher')
  })

  it('preserves teacher grading material but excludes it from the student print projection', async () => {
    const source = await readPaperTestSource(input)
    expect(source.questions[0].correctOption).toBe(1)
    expect(projectPaperTestForPrinting(source)).toEqual({ title: 'Exam', references: [{ title: 'Reference', content: 'Some text' }],
      questions: [{ id: 'q', questionType: 'multiple_choice', text: 'Choose', options: ['A', 'B'], points: 1 }] })
    expect(read).toHaveBeenCalledTimes(1)
    expect(read).toHaveBeenCalledWith(input)
  })

  it('rejects archived classes and drafts', async () => {
    const archived = detail(); archived.classroom.archived_at = '2026-01-01' as never
    read.mockResolvedValueOnce(archived as never)
    await expect(readPaperTestSource(input)).rejects.toThrow('Classroom is archived')
    const draft = detail(); draft.test.status = 'draft'
    read.mockResolvedValueOnce(draft as never)
    await expect(readPaperTestSource(input)).rejects.toThrow('Publish the Test')
  })

  it('fails closed on unsupported references and invalid or duplicate questions', async () => {
    const unsupported = detail(); unsupported.test.documents[0].source = 'upload'
    read.mockResolvedValueOnce(unsupported as never)
    await expect(readPaperTestSource(input)).rejects.toThrow('only text references')
    const duplicate = detail(); duplicate.questions.push({ ...duplicate.questions[0] })
    read.mockResolvedValueOnce(duplicate as never)
    await expect(readPaperTestSource(input)).rejects.toThrow('cannot be printed safely')
  })

  it('accepts the first and last zero-based choices and rejects out-of-range keys', async () => {
    const first = detail(); first.questions[0].correct_option = 0
    read.mockResolvedValueOnce(first as never)
    expect((await readPaperTestSource(input)).questions[0].correctOption).toBe(0)
    expect((await readPaperTestSource(input)).questions[0].correctOption).toBe(1)
    const invalid = detail(); invalid.questions[0].correct_option = 2
    read.mockResolvedValueOnce(invalid as never)
    await expect(readPaperTestSource(input)).rejects.toThrow('cannot be printed safely')
  })

  it('propagates authorization failures', async () => {
    read.mockRejectedValueOnce(new Error('Forbidden'))
    await expect(readPaperTestSource(input)).rejects.toThrow('Forbidden')
  })
})
