import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { PaperBookletReview } from '@/components/test-workspace/PaperBookletReview'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })
it('prefills only confident bubbles, keeps exceptions visible and permits a teacher correction', async () => {
  const questions = ['single', 'multiple', 'blank', 'uncertain'].map((state, i) => ({
    question_type: 'multiple_choice', question_text: 'Choose ' + i, id: String(i),
    options: ['True', 'False'], points: 1, reading: { state, selectedOption: i === 0 ? 0 : null },
  }))
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ imported: false, questions }))
    .mockResolvedValueOnce(Response.json({ studentId: 'learner' }))
  vi.stubGlobal('fetch', fetcher)
  render(<PaperBookletReview base="/scans" batchId="batch" version={5}
    booklet={{ form: 'abc', booklet: 1, imported: false, ready: true, needsStudent: false, studentConflict: false,
      studentId: 'learner', names: [], pages: [] }}
    studentName="Synthetic" studentOptions={[]} onChangeStudent={async () => true} resolving={false} />)
  fireEvent.click(screen.getByText('Review answers'))
  const all = await screen.findByRole('button', { name: 'Show all answers' })
  const answer = (n: number) => screen.getByRole('combobox', { name: 'Answer for question ' + n })
  expect(screen.queryByLabelText('Answer for question 1')).toBeNull()
  expect(answer(2)).toHaveValue('')
  fireEvent.click(screen.getByText('Approve and import answers'))
  expect(fetcher).toHaveBeenCalledTimes(1)
  fireEvent.click(all)
  expect(answer(1)).toHaveValue('0')
  for (const [i, value] of ['1', '0', 'blank', '1'].entries()) fireEvent.change(answer(i + 1), { target: { value } })
  fireEvent.click(screen.getByText('Approve and import answers'))
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2))
  expect(JSON.parse(fetcher.mock.calls[1][1].body).answers).toEqual([1, 0, null, 1].map((selectedOption, i) => ({ questionId: String(i), selectedOption })))
})

it('loads a matched draft without invoking AI and saves teacher edits with the reviewed answers', async () => {
  const questions = [
    { id: 'mc', question_text: 'Printed', question_type: 'multiple_choice', options: ['True', 'False'], points: 2, correctOption: 1, reading: { state: 'single', selectedOption: 0 } },
    { id: 'written', question_text: 'Write', question_type: 'open_response', options: [], points: 5 },
  ]
  const saved = vi.fn()
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ questions, handwritingEnabled: true }))
    .mockResolvedValueOnce(Response.json({ responseText: 'answer', score: 3, feedback: 'old', images: [], reason: null }))
    .mockResolvedValueOnce(Response.json({ studentId: 'learner' }))
  vi.stubGlobal('fetch', fetcher)
  render(<PaperBookletReview inline base="/scans" batchId="batch" version={5}
    booklet={{ form: 'abc', booklet: 1, imported: false,
      studentId: 'learner', pages: [{ page: 1, selected: 7 }] }}
    studentName="Synthetic" onImported={saved} />)
  const score = await screen.findByLabelText('Score for question 2')
  await waitFor(() => expect(score).toHaveValue(3))
  expect(fetcher.mock.calls[0][0]).toContain('studentId=learner&version=5')
  expect(JSON.parse(fetcher.mock.calls[1][1].body)).toMatchObject({ cacheOnly: true })
  expect(screen.getByRole('button', { name: 'Preview student scan' })).toBeEnabled()
  fireEvent.change(score, { target: { value: '4' } })
  fireEvent.change(screen.getByLabelText('Comment for question 2'), { target: { value: 'new' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save grades' }))
  await waitFor(() => expect(saved).toHaveBeenCalledWith('learner'))
  expect(JSON.parse(fetcher.mock.calls[2][1].body)).toEqual({ studentId: 'learner', version: 5, answers: [
    { questionId: 'mc', selectedOption: 0 }, { questionId: 'written', responseText: 'answer', score: 4, feedback: 'new' },
  ] })
})

it('keeps cold and uncertain writing for teacher review, with AI only on explicit request', async () => {
  const questions = [{ id: 'written', question_text: 'Write', question_type: 'open_response', options: [], points: 5 }]
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ questions, handwritingEnabled: true }))
    .mockResolvedValueOnce(Response.json({ uncached: true, images: [] }))
    .mockResolvedValueOnce(Response.json({ responseText: 'answer', score: 2, feedback: 'check', images: [], reason: 'Unclear line' }))
    .mockResolvedValueOnce(Response.json({ studentId: 'learner' }))
  vi.stubGlobal('fetch', fetcher)
  render(<PaperBookletReview inline base="/scans" batchId="batch" version={5}
    booklet={{ form: 'abc', booklet: 1, imported: false, studentId: 'learner', pages: [] }}
    studentName="Synthetic" />)
  const run = await screen.findByRole('button', { name: 'Read and grade writing' })
  expect(fetcher).toHaveBeenCalledTimes(2)
  expect(JSON.parse(fetcher.mock.calls[1][1].body).cacheOnly).toBe(true)
  fireEvent.click(run)
  await screen.findByText(/Unclear line/)
  expect(JSON.parse(fetcher.mock.calls[2][1].body)).not.toHaveProperty('cacheOnly')
  fireEvent.click(screen.getByRole('button', { name: 'Save grades' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Resolve each uncertain written answer')
  expect(fetcher).toHaveBeenCalledTimes(3)
  fireEvent.click(screen.getByRole('button', { name: 'Confirm written answer' }))
  fireEvent.click(screen.getByRole('button', { name: 'Save grades' }))
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(4))
})
