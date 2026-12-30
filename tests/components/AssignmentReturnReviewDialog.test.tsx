import { TooltipProvider } from '@/ui'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ReviewGradeDialog } from '@/components/assignment-workspace/AssignmentReviewControls'
import { AssignmentReturnReviewDialog } from '@/components/assignment-workspace/AssignmentReturnReviewDialog'

vi.mock('@/components/editor', () => ({ RichTextViewer: () => <div>Student response</div> }))
const submitted_at = '2026-03-10T09:00:00Z'
const updated_at = '2026-03-10T10:00:00.123456Z'
const assignment = { id: 'a', classroom_id: 'c', title: 'Reading journal' }
const doc = { is_submitted: true, submitted_at, graded_at: updated_at, updated_at,
  score_completion: 0, score_thinking: 9, score_workflow: 7, teacher_feedback_draft: 'Good start' }
const students = ['Alex', 'Maya', 'Missing', 'Partial', 'Pending', 'Returned'].map((id, index) => ({
  student_id: id, student_first_name: id,
  doc: [doc, doc, null, { ...doc, score_completion: null }, { ...doc, graded_at: null }, { ...doc, returned_at: updated_at }][index],
}))

function setup(stale = false, conflict = false) {
  const onReturned = vi.fn()
  const post = vi.fn()
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      post(JSON.parse(String(init.body)))
      if (conflict) return Response.json({ error: 'Conflict' }, { status: 409 })
      return Response.json({ returned_student_ids: ['Alex'] })
    }
    if (!url.includes('/students/')) return Response.json({ assignment, students })
    const id = url.split('/').pop()
    return Response.json({ assignment, student: { id },
      doc: { ...doc, assignment_id: 'a', student_id: id, updated_at: stale ? submitted_at : updated_at } })
  }))
  const onClose = vi.fn()
  const view = (visible: boolean) => <AssignmentReturnReviewDialog assignmentId="a" classroomId="c"
    visible={visible} onClose={onClose} onReturned={onReturned} />
  const { rerender } = render(view(true), { wrapper: TooltipProvider })
  return { post, onReturned, show: (visible: boolean) => rerender(view(visible)) }
}
afterEach(() => vi.unstubAllGlobals())

it('stages edits across students and returns only checked complete, unreturned revisions', async () => {
  const { post, onReturned } = setup()
  fireEvent.click(await screen.findByRole('button', { name: 'Review work' }))
  expect(screen.getByText('1 of 2')).toBeInTheDocument()
  fireEvent.change(await screen.findByLabelText('Thinking score'), { target: { value: '' } })
  expect(screen.getByRole('button', { name: 'Done' })).toBeDisabled()
  fireEvent.change(screen.getByLabelText('Thinking score'), { target: { value: '10' } })
  fireEvent.change(screen.getByLabelText('Feedback'), { target: { value: 'Add an example.' } })
  fireEvent.click(screen.getByLabelText('Next student'))
  expect(await screen.findByLabelText('Feedback')).toHaveValue('Good start')
  fireEvent.click(screen.getByLabelText('Include in return'))
  fireEvent.click(screen.getByLabelText('Previous student'))
  expect(await screen.findByLabelText('Feedback')).toHaveValue('Add an example.')
  fireEvent.click(screen.getByRole('button', { name: 'Done' }))
  expect(screen.getByText('17/30')).toBeInTheDocument()
  expect(post).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Return 1' }))
  await waitFor(() => expect(onReturned).toHaveBeenCalledWith(1))
  expect(post).toHaveBeenCalledWith({ student_ids: ['Alex'], revisions: { Alex: updated_at },
    edits: { Alex: { score_completion: 0, score_thinking: 10, score_workflow: 7, feedback: 'Add an example.' } } })
})

it('rejects a changed paper before editing or returning it', async () => {
  const { post } = setup(true)
  fireEvent.click(await screen.findByRole('button', { name: 'Review work' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(/changed/)
  expect(screen.queryByLabelText('Feedback')).toBeNull()
  expect(post).not.toHaveBeenCalled()
})

it('keeps the frozen selection on conflict and sends no grade edits after undo', async () => {
  const { post, onReturned } = setup(false, true)
  fireEvent.click(await screen.findByRole('checkbox', { name: 'Maya' }))
  fireEvent.click(screen.getByRole('button', { name: 'Review work' }))
  fireEvent.change(await screen.findByLabelText('Feedback'), { target: { value: 'Scratch text' } })
  fireEvent.click(screen.getByRole('button', { name: 'Undo edits' }))
  expect(screen.getByLabelText('Feedback')).toHaveValue('Good start')
  fireEvent.click(screen.getByRole('button', { name: 'Done' }))
  fireEvent.click(screen.getByRole('button', { name: 'Return 1' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Nothing was returned')
  expect(screen.getByRole('button', { name: 'Return 1' })).toBeDisabled()
  expect(post).toHaveBeenCalledExactlyOnceWith({ student_ids: ['Alex'], revisions: { Alex: updated_at } })
  expect(onReturned).not.toHaveBeenCalled()
})

it('retains private edits across tab navigation and cancelled discard', async () => {
  const { show, post } = setup()
  fireEvent.click(await screen.findByRole('button', { name: 'Review work' }))
  fireEvent.change(await screen.findByLabelText('Feedback'), { target: { value: 'Private change' } })
  show(false)
  expect(screen.queryByRole('dialog')).toBeNull()
  const unload = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(unload)
  expect(unload.defaultPrevented).toBe(true)
  show(true)
  expect(screen.getByLabelText('Feedback')).toHaveValue('Private change')
  fireEvent.click(screen.getByRole('button', { name: 'Close' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }))
  expect(screen.getByLabelText('Feedback')).toHaveValue('Private change')
  expect(post).not.toHaveBeenCalled()
})

it('identifies a larger checked inbox subset without implying the entire class', () => {
  render(<ReviewGradeDialog disabled={false} onCancel={vi.fn()} onConfirm={vi.fn()} confirmation={{
    owner: 'class', group: 'all', inbox: true,
    targets: { names: Array.from({ length: 9 }, (_, i) => 'Name ' + i), excluded: 1,
      revisions: {}, visible: false, overwrite: false },
  }} />)
  expect(screen.getByText(/9 selected inbox submissions/)).toBeInTheDocument()
  expect(screen.queryByText(/All students/)).toBeNull()
})
