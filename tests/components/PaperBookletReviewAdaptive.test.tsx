import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { savedWritingGroups } from '@/lib/paper-writing-client'
import { PaperDraftSession } from '@/lib/paper-draft-session'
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

it.each([200, 503, 409])('keeps a delayed save scoped across student switches (HTTP %i)', async status => {
  const questions = [{ id: 'written', question_text: 'Write', question_type: 'open_response', options: [], points: 5 }]
  let finish!: (response: Response) => void
  const pending = new Promise<Response>(resolve => { finish = resolve })
  const post = vi.fn().mockReturnValueOnce(pending).mockResolvedValueOnce(Response.json({ studentId: 'a' }))
  vi.stubGlobal('fetch', vi.fn((_url, init) => init.method === 'POST' ? post() : Promise.resolve(Response.json({ questions }))))
  const sessions = { a: new PaperDraftSession(), b: new PaperDraftSession() }
  const saved = vi.fn()
  const panel = (id: 'a' | 'b') => <PaperBookletReview key={id} inline draftSession={sessions[id]}
    base="/scans" batchId="batch" version={5} studentName={id} onImported={saved}
    booklet={{ form: 'abc', booklet: id === 'a' ? 1 : 2, imported: false, studentId: id, pages: [] }} />
  const mounted = render(panel('a'))
  const score = () => screen.findByLabelText('Score for question 1')
  const save = () => screen.getByRole('button', { name: 'Save grades' })
  fireEvent.change(await score(), { target: { value: '4' } })
  fireEvent.click(save())
  mounted.rerender(panel('b'))
  expect(await score()).toBeEnabled()
  fireEvent.change(await score(), { target: { value: '2' } })
  mounted.rerender(panel('a'))
  expect(await score()).toHaveValue(4)
  expect(await score()).toBeDisabled()
  expect(screen.getByLabelText('Comment for question 1')).toBeDisabled()
  expect(save()).toBeDisabled()
  fireEvent.click(save())
  expect(post).toHaveBeenCalledTimes(1)
  if (status !== 200) mounted.rerender(panel('b'))
  await act(async () => {
    finish(Response.json(status === 200 ? { studentId: 'a' } : { error: 'Save interrupted' }, { status }))
  })
  if (status === 200) {
    expect(saved).toHaveBeenCalledWith('a')
    expect(screen.queryByLabelText('Score for question 1')).toBeNull()
    expect(sessions.a.edits.size).toBe(0)
  } else {
    expect(screen.queryByText('Save interrupted')).toBeNull()
    mounted.rerender(panel('a'))
    expect(await score()).toHaveValue(4)
    expect(screen.getByRole('alert')).toHaveTextContent('Save interrupted')
    if (status === 409) {
      expect(save()).toBeDisabled()
      expect(screen.getByRole('button', { name: 'Reload paper drafts' })).toBeEnabled()
    } else {
      fireEvent.click(save())
      await waitFor(() => expect(saved).toHaveBeenCalledWith('a'))
      expect(screen.queryByText('Save interrupted')).toBeNull()
    }
  }
  mounted.rerender(panel('b'))
  expect(await score()).toHaveValue(2)
})

describe('opening saved writing', () => {
  const questions = ['first', 'second'].map(id => ({
    id, question_text: id, question_type: 'open_response', options: [], points: 4, pageOrdinals: [7],
  }))
  const initial = () => Response.json({ questions, handwritingEnabled: true })
  const hit = { responseText: 'sample', score: 3, feedback: 'good', reason: null, images: [] }
  const miss = { uncached: true, images: [] }
  const batch = (score: number) => Response.json({ readings: [
    { questionId: 'first', result: { ...hit, score } }, { questionId: 'second', result: miss },
  ] })
  const panel = (id: string, session?: PaperDraftSession) =>
    <PaperBookletReview key={id} inline base="/scans" batchId="batch" version={5} draftSession={session}
      booklet={{ form: 'abc', booklet: 1, imported: false, studentId: id, pages: [] }} studentName="Synthetic" />

  it('groups only overlapping neighbors, including split answers, with a bounded request size', () => {
    const pages = [[1], [1, 2], [2], undefined, [3], [3], [3], [3], [3], [3], [3]]
    expect(savedWritingGroups(pages.map((pageOrdinals, i) => ({
      ...questions[0], question_type: 'open_response', id: String(i), pageOrdinals,
    })))).toEqual([['0', '1', '2'], ['3'], ['4', '5', '6', '7', '8', '9'], ['10']])
  })

  it('keeps teacher edits and only explicitly grades an unread answer', async () => {
    const session = new PaperDraftSession()
    session.edits.set('first', { draft: { responseText: 'edited', score: '4', feedback: 'ok', selectedOption: '' } })
    const fetcher = vi.fn().mockResolvedValueOnce(initial()).mockResolvedValueOnce(batch(3)).mockResolvedValueOnce(Response.json(hit))
    vi.stubGlobal('fetch', fetcher)
    render(panel('a', session))
    expect(await screen.findByLabelText('Score for question 1')).toHaveValue(4)
    expect(fetcher).toHaveBeenCalledTimes(2)
    expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({ studentId: 'a', version: 5, questionIds: ['first', 'second'], cacheOnly: true })
    fireEvent.click(screen.getByRole('button', { name: 'Read and grade writing' }))
    await waitFor(() => expect(screen.getByLabelText('Score for question 2')).toHaveValue(3))
    expect(JSON.parse(fetcher.mock.calls[2][1].body)).toEqual({ studentId: 'a', version: 5, questionId: 'second' })
  })

  it('ignores a late batch after switching students', async () => {
    let finish!: (response: Response) => void
    const late = new Promise<Response>(resolve => { finish = resolve })
    const fetcher = vi.fn().mockResolvedValueOnce(initial()).mockReturnValueOnce(late)
      .mockResolvedValueOnce(initial()).mockResolvedValueOnce(batch(2))
    vi.stubGlobal('fetch', fetcher)
    const mounted = render(panel('a'))
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2))
    mounted.rerender(panel('b'))
    expect(fetcher.mock.calls[1][1].signal.aborted).toBe(true)
    expect(await screen.findByLabelText('Score for question 1')).toHaveValue(2)
    await act(async () => { finish(batch(4)); await late })
    expect(screen.getByLabelText('Score for question 1')).toHaveValue(2)
  })

  it.each([403, 409])('withholds earlier groups when a later batch loses its binding (%i)', async status => {
    const more = questions.map(q => ({ ...q, id: q.id + 'next', pageOrdinals: [8] }))
    const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ questions: [...questions, ...more], handwritingEnabled: true }))
      .mockResolvedValueOnce(batch(3)).mockResolvedValueOnce(Response.json({ error: 'Unavailable' }, { status }))
    vi.stubGlobal('fetch', fetcher)
    render(panel('a'))
    expect(await screen.findByRole('alert')).toHaveTextContent('Reload the grading roster')
    expect(screen.queryByLabelText('Score for question 1')).toBeNull()
    expect(fetcher).toHaveBeenCalledTimes(3)
  })

  it.each([true, false])('keeps earlier grades only on a page-local single conflict (QR %s)', async qr => {
    const last = { ...questions[0], id: 'last', pageOrdinals: [8] }
    const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ questions: [...questions, last], handwritingEnabled: true }))
      .mockResolvedValueOnce(batch(3)).mockResolvedValueOnce(Response.json({ error: 'Conflicting page' }, {
        status: 409, headers: qr ? { 'X-Pika-Paper-Conflict': 'page-code' } : {},
      }))
    vi.stubGlobal('fetch', fetcher)
    render(panel('a'))
    if (qr) {
      expect(await screen.findByLabelText('Score for question 1')).toHaveValue(3)
      expect(screen.getByLabelText('Score for question 3')).toHaveValue(null)
    } else {
      expect(await screen.findByRole('alert')).toHaveTextContent('Reload the grading roster')
      expect(screen.queryByLabelText('Score for question 1')).toBeNull()
    }
  })

  it('discards earlier results when a single fallback lookup detects a stale version', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(initial()).mockResolvedValueOnce(new Response(null, { status: 413 }))
      .mockResolvedValueOnce(Response.json(hit)).mockResolvedValueOnce(Response.json({ error: 'Stale' }, { status: 409 }))
    vi.stubGlobal('fetch', fetcher)
    render(panel('a'))
    expect(await screen.findByRole('alert')).toHaveTextContent('Reload the grading roster')
    expect(screen.queryByLabelText('Score for question 1')).toBeNull()
  })

  it('retries oversized groups as cache-only singles', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(initial()).mockResolvedValueOnce(new Response(null, { status: 413 }))
      .mockResolvedValueOnce(Response.json(hit)).mockResolvedValueOnce(Response.json(miss))
    vi.stubGlobal('fetch', fetcher)
    render(panel('a'))
    expect(await screen.findByLabelText('Score for question 1')).toHaveValue(3)
    expect(fetcher.mock.calls.slice(2).map(([, init]) => JSON.parse(init.body))).toEqual(
      questions.map(q => ({ questionId: q.id, studentId: 'a', version: 5, cacheOnly: true })))
  })
})
