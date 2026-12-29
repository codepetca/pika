import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TeacherFollowUp } from '@/app/classrooms/TeacherFollowUp'
import { followUpRequest, loadFollowUpDetails, loadFollowUpSummary, prepareFollowUp } from '@/lib/teacher-follow-up-client'

vi.mock('@/lib/teacher-follow-up-client', () => ({ followUpRequest: vi.fn(), loadFollowUpDetails: vi.fn(), loadFollowUpSummary: vi.fn(), prepareFollowUp: vi.fn() }))
const row = { enrollmentId:'enrollment', classroomId:'class', studentId:'student', firstName:'Alex', lastName:'Example', reasons:['missing' as const], missing:[{id:'work', title:'Practice', due_at:'2026-12-01T12:00:00Z'}], missed:[], finalPercent:65, guardianAvailable:false, lastContact:null }
beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(loadFollowUpDetails).mockResolvedValue({classrooms:[{id:'class',title:'Example class'}], enrollments:[row]})
  vi.mocked(loadFollowUpSummary).mockResolvedValue({count:1,drafts:[]})
  vi.mocked(prepareFollowUp).mockResolvedValue({targets:[{enrollmentId:'enrollment',binding:'binding'}],addresses:['student@example.test']})
})
describe('TeacherFollowUp', () => {
  it('shows scoped details and blocks an unavailable guardian', async () => {
    const user = userEvent.setup(); render(<TeacherFollowUp userId="teacher" onClose={() => {}} />)
    await user.click(await screen.findByRole('button', {name:/Alex Example/}))
    expect(screen.getByText('Practice')).toBeVisible()
    expect(screen.getByRole('button', {name:'Email guardian'})).toBeDisabled()
    expect(screen.getByText(/Review it in Roster/)).toBeVisible()
  })
  it('does not copy an address when its binding has changed', async () => {
    const user = userEvent.setup(); const writeText = vi.fn(); Object.assign(navigator.clipboard, {writeText})
    render(<TeacherFollowUp userId="teacher" onClose={() => {}} />)
    await user.click(await screen.findByRole('button', {name:/Alex Example/}))
    await user.click(screen.getByRole('button', {name:'Email student'}))
    await screen.findByRole('button', {name:'Copy address'})
    vi.mocked(prepareFollowUp).mockResolvedValueOnce({targets:[{enrollmentId:'enrollment',binding:'changed'}], addresses:['different@example.test']})
    await user.click(screen.getByRole('button', {name:'Copy address'}))
    expect(await screen.findByRole('alert')).toHaveTextContent('Recipients changed')
    expect(writeText).not.toHaveBeenCalled()
  })

  it('keeps the reason when changing classroom and clears selection', async () => {
    const user = userEvent.setup()
    render(<TeacherFollowUp userId="teacher" onClose={() => {}} />)
    await screen.findByRole('checkbox', { name: 'Select Alex Example' })
    await user.click(screen.getByRole('button', { name: /Missing work/, pressed: false }))
    await user.click(screen.getByRole('checkbox', { name: 'Select Alex Example' }))
    await user.selectOptions(screen.getByRole('combobox', { name: 'Classroom' }), 'class')
    expect(screen.getByRole('button', { name: /Missing work/, pressed: true })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('checkbox', { name: 'Select Alex Example' })).not.toBeChecked()
  })
  it('offers manual copy when the clipboard fails', async () => {
    const user = userEvent.setup()
    Object.assign(navigator.clipboard, { writeText: vi.fn().mockRejectedValue(new Error('blocked')) })
    render(<TeacherFollowUp userId="teacher" onClose={() => {}} />)
    await user.click(await screen.findByRole('checkbox', { name: 'Select Alex Example' }))
    await user.click(screen.getByRole('button', { name: 'Prepare email' }))
    await user.click(await screen.findByRole('button', { name: 'Copy address' }))
    expect(await screen.findByLabelText('Copy manually')).toHaveValue('student@example.test')
  })
  it('reopens a saved email and shows its reviewed address', async () => {
    const selection = { enrollmentIds: ['enrollment'], classroomId: 'class', reason: 'missing' as const, audience: 'student' as const }
    vi.mocked(followUpRequest).mockResolvedValueOnce({ id: 'draft', revision: 'revision', removedCount: 0, payload: { selection, targets: [{ enrollmentId: 'enrollment', binding: 'binding' }], personalized: true, subject: 'Saved subject', body: 'Saved message' } })
    render(<TeacherFollowUp userId="teacher" onClose={() => {}} initialDraftId="draft" />)
    expect(await screen.findByDisplayValue('Saved subject')).toBeVisible()
    expect(screen.getByText('student@example.test')).toBeVisible()
  })
  it('requires confirmation before saving and marking contact', async () => {
    const user = userEvent.setup(); render(<TeacherFollowUp userId="teacher" onClose={() => {}} />)
    await user.click(await screen.findByRole('checkbox', {name:'Select Alex Example'}))
    await user.click(screen.getByRole('button', {name:'Prepare email'}))
    await screen.findByRole('button', {name:'Mark contacted'})
    await user.click(screen.getByRole('button', {name:'Mark contacted'}))
    expect(followUpRequest).not.toHaveBeenCalled()
    vi.mocked(followUpRequest).mockResolvedValueOnce({id:'draft', revision:'revision'}).mockResolvedValueOnce({batchId:'batch'}).mockResolvedValueOnce({deleted:true})
    await user.click(screen.getByRole('button', {name:'Yes, I sent it'}))
    await waitFor(() => expect(followUpRequest).toHaveBeenCalledWith('teacher', {action:'mark', id:'draft', revision:'revision'}))
    expect(await screen.findByRole('button', {name:'Undo contact'})).toBeVisible()
  })
})
