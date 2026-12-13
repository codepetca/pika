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
