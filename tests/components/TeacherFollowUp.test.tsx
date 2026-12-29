import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TeacherFollowUp } from '@/app/classrooms/TeacherFollowUp'
import { followUpRequest, loadFollowUpDetails, loadFollowUpSummary, prepareFollowUp } from '@/lib/teacher-follow-up-client'
import { emailTemplate } from '@/lib/teacher-follow-up-email'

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
    expect(screen.queryByText(/Grade:/)).not.toBeInTheDocument()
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
    expect(screen.queryByText('student@example.test')).not.toBeInTheDocument()
    expect(screen.getByText('Address unavailable')).toBeVisible()
  })

  it('keeps edits on revision conflict and offers verified save as new after refresh', async () => {
    const user = userEvent.setup()
    const selection = { enrollmentIds: ['enrollment'], classroomId: 'class', reason: 'missing' as const, audience: 'student' as const }
    const payload = { selection, targets: [{ enrollmentId: 'enrollment', binding: 'binding' }], personalized: true, subject: 'Old subject', body: 'Original' }
    vi.mocked(followUpRequest).mockResolvedValueOnce({ id: 'draft', revision: 'old', removedCount: 0, addresses: ['student@example.test'], payload })
      .mockRejectedValueOnce(new Error('Follow-up changed'))
      .mockResolvedValueOnce({ id: 'new-draft', revision: 'new' })
    vi.mocked(loadFollowUpSummary).mockResolvedValue({ count: 1, drafts: [{ id: 'draft', revision: 'other', updatedAt: '2026-12-28T12:00:00Z', stale: false }] })
    render(<TeacherFollowUp userId="teacher" onClose={() => {}} initialDraftId="draft" />)
    const subject = await screen.findByDisplayValue('Old subject')
    await user.clear(subject); await user.type(subject, 'My edits')
    await user.click(screen.getByRole('button', { name: 'Save for school' }))
    await user.click(await screen.findByRole('button', { name: 'Refresh list' }))
    await user.click(await screen.findByRole('button', { name: 'Save as new' }))
    expect(await screen.findByText('Saved as a new email.')).toBeVisible()
    expect(screen.getByDisplayValue('My edits')).toBeVisible()
    expect(vi.mocked(followUpRequest).mock.calls.at(-1)?.[1]).toMatchObject({ action: 'save', id: null, revision: null, payload: { subject: 'My edits' } })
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
    expect(await screen.findByLabelText('Copy manually')).toHaveTextContent('student@example.test')
  })
  it('reopens a saved email and shows its reviewed address', async () => {
    const selection = { enrollmentIds: ['enrollment'], classroomId: 'class', reason: 'missing' as const, audience: 'student' as const }
    vi.mocked(followUpRequest).mockResolvedValueOnce({ id: 'draft', revision: 'revision', removedCount: 0, addresses: ['student@example.test'], payload: { selection, targets: [{ enrollmentId: 'enrollment', binding: 'binding' }], personalized: true, subject: 'Saved subject', body: 'Saved message' } })
    render(<TeacherFollowUp userId="teacher" onClose={() => {}} initialDraftId="draft" />)
    expect(await screen.findByDisplayValue('Saved subject')).toBeVisible()
    expect(screen.getByText('student@example.test')).toBeVisible()
    expect(prepareFollowUp).not.toHaveBeenCalled()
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
  it('returns to saved emails when an initial draft cannot open, so it can be deleted', async () => {
    const user = userEvent.setup()
    const summary = { count: 1, drafts: [{ id: 'draft', revision: 'revision', updatedAt: '2026-12-01T12:00:00Z', stale: true }] }
    vi.mocked(followUpRequest).mockRejectedValueOnce(new Error('Draft unavailable')).mockResolvedValueOnce({ deleted: true })
    render(<TeacherFollowUp userId="teacher" onClose={() => {}} initialSummary={summary} initialDraftId="draft" />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Draft unavailable')
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    await user.click(screen.getAllByRole('button', { name: 'Delete' }).at(-1)!)
    await waitFor(() => expect(followUpRequest).toHaveBeenCalledWith('teacher', { action: 'delete', id: 'draft', revision: 'revision' }))
  })

  it('uses reason-specific language for missed tests and progress', () => {
    const base = { enrollmentIds: ['enrollment'], classroomId: 'class', audience: 'student' as const }
    expect(emailTemplate({ ...base, reason: 'missed' }, true).body).toMatch(/Tests.*make-up/)
    const progress = emailTemplate({ ...base, reason: 'below60' }, true).body
    expect(progress).toMatch(/discuss your progress/)
    expect(progress).not.toMatch(/missing work|submit/i)
  })

  it('uses guardian language for each reason without names or grades', () => {
    const base = { enrollmentIds: ['enrollment'], classroomId: 'class', audience: 'guardian' as const }
    for (const reason of [null, 'missing', 'missed', 'below60'] as const) {
      const template = emailTemplate({ ...base, reason }, true)
      expect(template.body).toMatch(/your child.s/)
      expect(template.body).not.toMatch(/your schoolwork|Alex|65/)
    }
    expect(emailTemplate({ ...base, reason: 'missing' }, true).body).toMatch(/missing work/)
    expect(emailTemplate({ ...base, reason: 'missed' }, true).body).toMatch(/missed test/)
  })

  it('separates reason counts and hides the skip note when everyone is eligible', async () => {
    render(<TeacherFollowUp userId="teacher" onClose={() => {}} />)
    const button = await screen.findByRole('button', { name: /Missing work 1/ })
    expect(button.lastElementChild).toHaveTextContent('1')
    expect(button).toHaveClass('gap-1')
    expect(screen.queryByText(/last 7 days skipped/)).not.toBeInTheDocument()
  })

  it('keeps a saved draft in the list and ignores later launch prop changes', async () => {
    const user = userEvent.setup()
    const selection = { enrollmentIds: ['enrollment'], classroomId: 'class', reason: 'missing' as const, audience: 'student' as const }
    const payload = { selection, targets: [{ enrollmentId: 'enrollment', binding: 'binding' }], personalized: true, subject: 'Saved subject', body: 'Saved message' }
    vi.mocked(followUpRequest).mockResolvedValueOnce({ id: 'draft', revision: 'old', removedCount: 0, addresses: ['student@example.test'], payload })
      .mockResolvedValueOnce({ id: 'draft', revision: 'new', updatedAt: '2026-12-01T12:45:00Z' })
    const { rerender } = render(<TeacherFollowUp userId="teacher" onClose={() => {}} initialSummary={{ count: 1, drafts: [] }} initialDraftId="draft" />)
    await screen.findByDisplayValue('Saved subject')
    await user.click(screen.getByRole('button', { name: 'Save for school' }))
    await screen.findByText('Saved for school.')
    rerender(<TeacherFollowUp userId="teacher" onClose={() => {}} initialSummary={{ count: 1, drafts: [] }} initialDraftId="another" />)
    await user.click(screen.getByRole('button', { name: 'Back' }))
    expect(screen.getByRole('button', { name: /Open saved email.*7:45 AM/ })).toBeVisible()
    expect(vi.mocked(followUpRequest).mock.calls.filter(([, command]) => command?.action === 'open')).toHaveLength(1)
    expect(loadFollowUpSummary).not.toHaveBeenCalled()
  })

  it('marks a saved draft without a separate delete', async () => {
    const user = userEvent.setup()
    const draft = { id: 'draft', revision: 'revision', updatedAt: '2026-12-01T12:00:00Z', stale: false }
    const summary = { count: 1, drafts: [draft] }
    vi.mocked(loadFollowUpSummary).mockResolvedValue(summary)
    vi.mocked(followUpRequest)
      .mockResolvedValueOnce({ id: 'draft', revision: 'revision' })
      .mockResolvedValueOnce({ batchId: 'batch' })
    render(<TeacherFollowUp userId="teacher" onClose={() => {}} initialSummary={{ count: 1, drafts: [] }} />)
    await user.click(await screen.findByRole('checkbox', { name: 'Select Alex Example' }))
    await user.click(screen.getByRole('button', { name: 'Prepare email' }))
    await user.click(await screen.findByRole('button', { name: 'Save for school' }))
    await screen.findByText('Saved for school.')
    await user.click(screen.getByRole('button', { name: 'Mark contacted' }))
    await user.click(screen.getByRole('button', { name: 'Yes, I sent it' }))
    expect(await screen.findByText('Contact recorded.')).toBeVisible()
    expect(vi.mocked(followUpRequest).mock.calls.filter(([, command]) => command?.action === 'delete')).toHaveLength(0)
    await user.click(await screen.findByRole('button', { name: 'Saved emails (1)' }))
    expect(screen.getByRole('button', { name: /contact recorded/ })).toBeDisabled()
    expect(vi.mocked(followUpRequest).mock.calls.filter(([, command]) => command?.action === 'mark')).toHaveLength(1)
  })

})
