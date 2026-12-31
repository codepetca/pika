import { render, screen, waitFor } from '@testing-library/react'
import { StrictMode } from 'react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import '@/instrumentation-client'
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
  it('groups distinct concerns within scope and keeps recent contacts out of bulk selection', async () => {
    const user = userEvent.setup()
    const recently = { contacted_at: new Date().toISOString(), audience: 'student' as const }
    vi.mocked(loadFollowUpDetails).mockResolvedValue({
      classrooms: [{ id: 'class', title: 'P3' }, { id: 'other', title: 'P5' }],
      enrollments: [
        row,
        { ...row, enrollmentId: 'a2', classroomId: 'other' },
        { ...row, enrollmentId: 'b', studentId: 'b', firstName: 'Blair', reasons: ['missed'] },
        { ...row, enrollmentId: 'b2', studentId: 'b', firstName: 'Blair', classroomId: 'other' },
        { ...row, enrollmentId: 'c', studentId: 'c', firstName: 'Cam', lastContact: recently, reasons: ['missing', 'missed'] },
        { ...row, enrollmentId: 'z', studentId: 'z', firstName: 'Zoe', reasons: ['missing', 'below60', 'missed'], finalPercent: 55 },
      ],
    })
    render(<TeacherFollowUp userId="teacher" onClose={() => {}} />)
    await screen.findByRole('heading', { name: 'Multiple concerns (2)' })
    const students = () => screen.getAllByRole('checkbox').slice(1).map(box => box.getAttribute('aria-label'))
    expect(students()).toEqual(['Select Zoe Example', 'Select Blair Example', 'Select Alex Example', 'Select Cam Example'])
    expect(screen.getByRole('heading', { name: 'One concern (1)' })).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Recently contacted (1)' })).toBeVisible()
    const recent = () => screen.getByRole('checkbox', { name: 'Select Cam Example' })
    const selectAll = screen.getByRole('checkbox', { name: 'Select all eligible students' })
    expect(selectAll).toHaveAccessibleDescription('3 eligible. 1 recent contact excluded from Select all for seven days')
    await user.click(selectAll)
    expect(screen.getByText('3 selected')).toBeVisible()
    expect(recent()).not.toBeChecked()
    await user.click(recent())
    expect(screen.getByText('4 selected')).toBeVisible()
    await user.selectOptions(screen.getByRole('combobox', { name: 'Classroom' }), 'class')
    expect(screen.getByText('0 selected')).toBeVisible()
    expect(students()).toEqual(['Select Zoe Example', 'Select Alex Example', 'Select Blair Example', 'Select Cam Example'])
    expect(screen.getByRole('heading', { name: 'Multiple concerns (1)' })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Missing work 3' }))
    expect(students()).toEqual(['Select Zoe Example', 'Select Alex Example', 'Select Cam Example'])
    expect(screen.getByRole('button', { name: /Zoe Example/ })).not.toHaveTextContent('P3')
  })

  it('shows scoped details and blocks an unavailable guardian', async () => {
    const user = userEvent.setup(); render(<TeacherFollowUp userId="teacher" onClose={() => {}} />)
    await user.click(await screen.findByRole('button', {name:/Alex Example/}))
    expect(screen.getByText('Practice')).toBeVisible()
    expect(screen.queryByText(/Grade:/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', {name:'Email guardian'})).toBeDisabled()
    expect(screen.getByText(/Review it in Roster/)).toBeVisible()
  })
  it('tracks successful copies per field, clears edited fields and allows copying again', async () => {
    const user = userEvent.setup()
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.assign(navigator.clipboard, { writeText })
    render(<TeacherFollowUp userId="teacher" onClose={() => {}} />)
    await user.click(await screen.findByRole('button', { name: /Alex Example/ }))
    await user.click(screen.getByRole('button', { name: 'Email student' }))
    const address = await screen.findByRole('button', { name: 'Copy address' })
    const subject = screen.getByRole('button', { name: 'Copy subject' })
    const body = screen.getByRole('button', { name: 'Copy message' })
    expect(screen.getByText('Send from school email')).toBeVisible()
    expect(address).toHaveAttribute('aria-describedby')
    await user.click(address)
    await user.click(subject)
    expect(subject).toHaveFocus()
    expect(address).toHaveTextContent('Copied')
    expect(subject).toHaveAccessibleName('Copied subject')
    expect(subject).toHaveAccessibleDescription(/copy again/i)
    expect(body).toHaveAccessibleDescription(/next/i)
    await user.type(screen.getByLabelText('Subject'), ' today')
    expect(address).toHaveTextContent('Copied')
    expect(subject).toHaveTextContent('Copy')
    expect(subject).toHaveAccessibleDescription(/next/i)
    await user.click(body)
    await user.type(screen.getByLabelText('Message'), '!')
    expect(body).not.toHaveTextContent('Copied')
    expect(body).not.toHaveAccessibleDescription(/next/i)
    await user.click(subject)
    expect(writeText).toHaveBeenLastCalledWith(expect.stringMatching(/ today$/))
    writeText.mockRejectedValueOnce(new Error('Blocked'))
    await user.click(subject)
    expect(await screen.findByLabelText('Copy manually')).toHaveTextContent(/ today$/)
    expect(screen.getByLabelText('Copy manually')).toHaveFocus()
    expect(window.getSelection()?.toString()).toBe(screen.getByLabelText('Copy manually').textContent)
    expect(screen.queryByRole('button', { name: 'Refresh list' })).toBeNull()
    expect(subject).not.toHaveTextContent('Copied')
    await user.type(screen.getByLabelText('Subject'), '!')
    expect(screen.queryByLabelText('Copy manually')).toBeNull()
    expect(followUpRequest).not.toHaveBeenCalled()
  })

  it('invalidates a previously copied address if verification later fails', async () => {
    const user = userEvent.setup()
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.assign(navigator.clipboard, { writeText })
    render(<TeacherFollowUp userId="teacher" onClose={() => {}} />)
    await user.click(await screen.findByRole('button', { name: /Alex Example/ }))
    await user.click(screen.getByRole('button', { name: 'Email student' }))
    const address = await screen.findByRole('button', { name: 'Copy address' })
    await user.click(address)
    expect(address).toHaveTextContent('Copied')
    vi.mocked(prepareFollowUp).mockRejectedValueOnce(new Error('Verification failed'))
    await user.click(screen.getByRole('button', { name: 'Save draft' }))
    expect(await screen.findByText('Address unavailable')).toBeVisible()
    expect(address).not.toHaveTextContent('Copied')
    expect(writeText).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['class', '1 student no longer matches this list.'],
    [null, '1 classroom selection no longer matches this list.'],
  ])('explains the change beside the recipients when reopening scope %s', async (classroomId, explanation) => {
    const user = userEvent.setup()
    const selection = { enrollmentIds: ['enrollment'], classroomId, reason: 'missing' as const, audience: 'student' as const }
    const payload = { selection, targets: [{ enrollmentId: 'enrollment', binding: 'binding' }], personalized: false, subject: 'Homework', body: 'Please check.' }
    vi.mocked(followUpRequest).mockResolvedValueOnce({ id: 'd', revision: 'r', stale: true, removedCount: 1, addresses: ['student@example.test'], payload })
    render(<TeacherFollowUp userId="teacher" onClose={() => {}} initialDraftId="d" />)
    expect(await screen.findByText(explanation!)).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Copy BCC' }))
    expect(screen.getByText(explanation!)).toBeVisible()
    expect(screen.getByRole('button', { name: 'Copied BCC' })).toHaveTextContent('Copied')
    Object.assign(navigator.clipboard, { writeText: vi.fn().mockRejectedValue(new Error('Blocked')) })
    await user.click(screen.getByRole('button', { name: 'Copied BCC' }))
    expect(await screen.findByLabelText('Copy manually')).toHaveAccessibleDescription(/paste into BCC/i)
    expect(window.getSelection()?.toString()).toBe('student@example.test')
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

  it('clears group addresses after failed verification and copies only after a fresh match', async () => {
    const user = userEvent.setup()
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.assign(navigator.clipboard, { writeText })
    const targets = [{ enrollmentId: 'enrollment', binding: 'binding' }, { enrollmentId: 'second', binding: 'second-binding' }]
    vi.mocked(loadFollowUpDetails).mockResolvedValue({ classrooms: [{ id: 'class', title: 'Example class' }], enrollments: [row, { ...row, enrollmentId: 'second', studentId: 'second', firstName: 'Blair' }] })
    vi.mocked(prepareFollowUp)
      .mockResolvedValueOnce({ targets, addresses: ['student@example.test', 'blair@example.test'] })
      .mockRejectedValueOnce(new Error('Verification failed'))
      .mockResolvedValueOnce({ targets, addresses: ['fresh@example.test'] })
    render(<TeacherFollowUp userId="teacher" onClose={() => {}} />)
    await user.click(await screen.findByRole('checkbox', { name: 'Select Alex Example' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select Blair Example' }))
    await user.click(screen.getByRole('button', { name: 'Prepare email' }))
    await user.click(await screen.findByText('2 students'))
    expect(screen.getByText('student@example.test')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Copy BCC' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Verification failed')
    expect(screen.getByText('Addresses unavailable')).toBeVisible()
    expect(screen.queryByText('0 students')).not.toBeInTheDocument()
    expect(screen.queryByText('student@example.test')).not.toBeInTheDocument()
    expect(screen.queryByText('blair@example.test')).not.toBeInTheDocument()
    expect(writeText).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Copy BCC' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('fresh@example.test'))
    expect(prepareFollowUp).toHaveBeenCalledTimes(3)
    expect(screen.getByText('1 student')).toBeVisible()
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
    await user.click(screen.getByRole('button', { name: 'Save draft' }))
    await user.click(await screen.findByRole('button', { name: 'Refresh list' }))
    await user.click(await screen.findByRole('button', { name: 'Save as new' }))
    expect(await screen.findByText('Saved as a new email.')).toBeVisible()
    expect(screen.getByDisplayValue('My edits')).toBeVisible()
    expect(vi.mocked(followUpRequest).mock.calls.at(-1)?.[1]).toMatchObject({ action: 'save', id: null, revision: null, payload: { subject: 'My edits' } })
  })

  it('clears addresses after save-as-new fails, preserves copyable edits, and retries', async () => {
    const user = userEvent.setup()
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.assign(navigator.clipboard, { writeText })
    const selection = { enrollmentIds: ['enrollment'], classroomId: 'class', reason: 'missing' as const, audience: 'student' as const }
    const payload = { selection, targets: [{ enrollmentId: 'enrollment', binding: 'binding' }], personalized: true, subject: 'Subject', body: 'Body' }
    vi.mocked(followUpRequest).mockResolvedValueOnce({ id: 'old', revision: 'old', removedCount: 0, addresses: ['student@example.test'], payload })
      .mockRejectedValueOnce(new Error('Conflict')).mockRejectedValueOnce(new Error('Save failed'))
      .mockResolvedValueOnce({ id: 'new', revision: 'new' }).mockResolvedValueOnce({ id: 'new', revision: 'newer' })
    vi.mocked(loadFollowUpSummary).mockResolvedValue({ count: 1, drafts: [] })
    render(<TeacherFollowUp userId="teacher" onClose={() => {}} initialDraftId="old" />)
    const subject = await screen.findByDisplayValue('Subject')
    await user.type(subject, ' edited')
    await user.click(screen.getByRole('button', { name: 'Save draft' }))
    await user.click(await screen.findByRole('button', { name: 'Refresh list' }))
    await user.click(await screen.findByRole('button', { name: 'Save as new' }))
    expect(await screen.findByText('Address unavailable')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Copy subject' }))
    expect(writeText).toHaveBeenCalledWith('Subject edited')
    await user.click(screen.getByRole('button', { name: 'Save as new' }))
    await screen.findByText('Saved as a new email.')
    await user.click(screen.getByRole('button', { name: 'Save draft' }))
    await waitFor(() => expect(followUpRequest).toHaveBeenLastCalledWith('teacher', expect.objectContaining({ action: 'save', id: 'new', revision: 'new' })))
  })

  it('counts classroom selections and allows a safe reduced selection', async () => {
    const user = userEvent.setup()
    const enrollments = Array.from({ length: 300 }, (_, i) => ({ ...row, enrollmentId: `e-${i}`, classroomId: `c-${i}`, studentId: 'student' }))
    enrollments.push({ ...row, enrollmentId: 'other', studentId: 'other', firstName: 'Blair' })
    vi.mocked(loadFollowUpDetails).mockResolvedValue({ classrooms: [{ id: 'class', title: 'Example class' }], enrollments })
    render(<TeacherFollowUp userId="teacher" onClose={() => {}} />)
    await user.click(await screen.findByRole('checkbox', { name: 'Select all eligible students' }))
    expect(screen.getByRole('alert')).toHaveTextContent('300 classroom selections')
    expect(screen.getByRole('alert')).toHaveTextContent('two classrooms can count twice')
    expect(screen.getByRole('button', { name: 'Prepare email' })).toBeDisabled()
    await user.click(screen.getByRole('checkbox', { name: 'Select Blair Example' }))
    expect(screen.getByRole('button', { name: 'Prepare email' })).toBeEnabled()
  })

  it('does not retain a conflict after marking and preparing another email', async () => {
    const user = userEvent.setup()
    vi.mocked(followUpRequest).mockResolvedValueOnce({ id: 'draft', revision: 'rev' }).mockResolvedValueOnce({ batchId: 'batch' })
    render(<TeacherFollowUp userId="teacher" onClose={() => {}} />)
    await user.click(await screen.findByRole('checkbox', { name: 'Select Alex Example' }))
    await user.click(screen.getByRole('button', { name: 'Prepare email' }))
    await user.click(await screen.findByRole('button', { name: 'Save draft' }))
    await screen.findByText('Draft saved.')
    await user.click(screen.getByRole('button', { name: 'Mark contacted' }))
    await user.click(screen.getByRole('button', { name: 'Yes, I sent it' }))
    await screen.findByText('Contact recorded.')
    await user.click(screen.getByRole('checkbox', { name: 'Select Alex Example' }))
    await user.click(screen.getByRole('button', { name: 'Prepare email' }))
    expect(await screen.findByRole('button', { name: 'Save draft' })).toBeEnabled()
    expect(screen.queryByText(/Your edits are retained/)).not.toBeInTheDocument()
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
    expect(screen.getByRole('button', { name: 'Missed tests 0' })).toBeVisible()
    expect(screen.getByRole('checkbox', { name: 'Select all eligible students' })).toHaveAccessibleDescription('1 eligible.')
    expect(screen.queryByText(/recent contacts? excluded/)).not.toBeInTheDocument()
  })

  it('keeps a saved draft in the list and ignores later launch prop changes', async () => {
    const user = userEvent.setup()
    const selection = { enrollmentIds: ['enrollment'], classroomId: 'class', reason: 'missing' as const, audience: 'student' as const }
    const payload = { selection, targets: [{ enrollmentId: 'enrollment', binding: 'binding' }], personalized: true, subject: 'Saved subject', body: 'Saved message' }
    vi.mocked(followUpRequest).mockResolvedValueOnce({ id: 'draft', revision: 'old', removedCount: 0, addresses: ['student@example.test'], payload })
      .mockResolvedValueOnce({ id: 'draft', revision: 'new', updatedAt: '2026-12-01T12:45:00Z' })
    const { rerender } = render(<TeacherFollowUp userId="teacher" onClose={() => {}} initialSummary={{ count: 1, drafts: [] }} initialDraftId="draft" />)
    await screen.findByDisplayValue('Saved subject')
    await user.click(screen.getByRole('button', { name: 'Save draft' }))
    await screen.findByText('Draft saved.')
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
    await user.click(await screen.findByRole('button', { name: 'Save draft' }))
    await screen.findByText('Draft saved.')
    await user.click(screen.getByRole('button', { name: 'Mark contacted' }))
    await user.click(screen.getByRole('button', { name: 'Yes, I sent it' }))
    expect(await screen.findByText('Contact recorded.')).toBeVisible()
    expect(vi.mocked(followUpRequest).mock.calls.filter(([, command]) => command?.action === 'delete')).toHaveLength(0)
    await user.click(await screen.findByRole('button', { name: 'Saved emails (1)' }))
    expect(screen.getByRole('button', { name: /contact recorded/ })).toBeDisabled()
    expect(vi.mocked(followUpRequest).mock.calls.filter(([, command]) => command?.action === 'mark')).toHaveLength(1)
  })

})

describe('Follow up browser history', () => {
  const router = vi.fn()
  const forwarded = vi.fn()
  beforeEach(() => {
    window.addEventListener('pika:follow-up-popstate', forwarded)
    window.addEventListener('popstate', router)
  })
  afterEach(() => {
    window.removeEventListener('pika:follow-up-popstate', forwarded)
    window.removeEventListener('popstate', router)
  })

  it('protects repeated Back while confirmation is open and clears the guard after discard', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    window.history.pushState({ __NA: true, page: 'previous' }, '', '?repeat-previous')
    window.history.pushState({ __NA: true, tree: 'synthetic' }, '', '?repeat-classroom')
    render(<TeacherFollowUp userId="teacher" onClose={onClose} />)
    await user.click(await screen.findByRole('button', { name: /Alex Example/ }))
    await user.click(screen.getByRole('button', { name: 'Email student' }))
    const body = await screen.findByRole('textbox', { name: /message/i })
    await user.clear(body)
    await user.type(body, 'Synthetic edit')
    window.history.back()
    await screen.findByText('Discard unsaved changes?')
    await waitFor(() => expect(window.location.search).toBe('?repeat-classroom'))
    await waitFor(() => expect(forwarded).toHaveBeenCalledTimes(2))
    window.history.back()
    await waitFor(() => expect(forwarded).toHaveBeenCalledTimes(4))
    await waitFor(() => expect(window.location.search).toBe('?repeat-classroom'))
    expect(router).not.toHaveBeenCalled()
    expect(screen.getByText('Discard unsaved changes?')).toBeVisible()
    expect(body).toHaveValue('Synthetic edit')
    expect(onClose).not.toHaveBeenCalled()
    expect(window.location.search).toBe('?repeat-classroom')
    expect(window.history.state.tree).toBe('synthetic')
    await user.click(screen.getByRole('button', { name: 'Discard' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(window.history.state?.__pikaFollowUpGuard).toBeUndefined())
    window.history.back()
    await waitFor(() => expect(window.location.search).toBe('?repeat-previous'))
    await waitFor(() => expect(router).toHaveBeenCalledTimes(1))
  })

  it('retains edits after cancel and asks again before discarding on Back', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    window.history.pushState({ __NA: true, page: 'previous' }, '', '?follow-up-previous')
    window.history.pushState({ __NA: true, tree: 'synthetic' }, '', '?follow-up-test')
    render(<TeacherFollowUp userId="teacher" initialClassroomId="class" onClose={onClose} />)
    await user.click(await screen.findByRole('button', { name: /Alex Example/ }))
    await user.click(screen.getByRole('button', { name: 'Email student' }))
    const body = await screen.findByRole('textbox', { name: /message/i })
    await user.clear(body)
    await user.type(body, 'Synthetic edit')
    expect(window.history.state.tree).toBe('synthetic')
    expect(window.location.search).toBe('?follow-up-test')
    window.history.back()
    await screen.findByText('Discard unsaved changes?')
    await waitFor(() => expect(window.location.search).toBe('?follow-up-test'))
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(body).toHaveValue('Synthetic edit')
    expect(onClose).not.toHaveBeenCalled()
    window.history.back()
    await screen.findByText('Discard unsaved changes?')
    await waitFor(() => expect(window.location.search).toBe('?follow-up-test'))
    await user.click(screen.getByRole('button', { name: 'Discard' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(window.location.search).toBe('?follow-up-test')
  })

  it('cleans up one guard after saving in StrictMode and leaves Back to navigate normally', async () => {
    const user = userEvent.setup()
    window.history.pushState({ page: 'previous' }, '', '?previous')
    window.history.pushState({ page: 'classroom' }, '', '?classroom')
    vi.mocked(followUpRequest).mockResolvedValueOnce({ id: 'draft', revision: 'saved' })
    render(<StrictMode><TeacherFollowUp userId="teacher" onClose={() => {}} /></StrictMode>)
    await user.click(await screen.findByRole('button', { name: /Alex Example/ }))
    await user.click(screen.getByRole('button', { name: 'Email student' }))
    await user.click(await screen.findByRole('button', { name: 'Save draft' }))
    await screen.findByText('Draft saved.')
    await waitFor(() => expect(window.history.state?.page).toBe('classroom'))
    await waitFor(() => expect(window.history.state?.__pikaFollowUpGuard).toBeUndefined())
    window.history.back()
    await waitFor(() => expect(window.location.search).toBe('?previous'))
    expect(screen.queryByText('Discard unsaved changes?')).not.toBeInTheDocument()
  })

  it.each([false, true])('preserves both directions with Navigation API available: %s', async (modern) => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    const pages = ['?nav-prior', '?nav-classroom', '?nav-later']
    for (const page of pages) window.history.pushState({ __NA: true, page, tree: 'synthetic' }, '', page)
    window.history.back()
    await waitFor(() => expect(window.location.search).toBe(pages[1]))
    router.mockClear()
    const navigation = {
      get currentEntry() { return { key: window.location.search } },
      traverseTo(key: string) {
        const delta = pages.indexOf(key) - pages.indexOf(window.location.search)
        window.history.go(delta)
        return { finished: Promise.resolve() }
      },
    }
    if (modern) Object.defineProperty(window, 'navigation', { configurable: true, value: navigation })
    try {
      const view = render(<TeacherFollowUp userId="teacher" onClose={onClose} />)
      await user.click(await screen.findByRole('button', { name: /Alex Example/ }))
      await user.click(screen.getByRole('button', { name: 'Email student' }))
      const body = await screen.findByRole('textbox', { name: /message/i })
      await user.clear(body)
      await user.type(body, 'Synthetic edit')
      window.history.back()
      await screen.findByText('Discard unsaved changes?')
      await waitFor(() => expect(window.location.search).toBe(pages[1]))
      await user.click(screen.getByRole('button', { name: 'Cancel' }))
      window.history.forward()
      await screen.findByText('Discard unsaved changes?')
      await waitFor(() => expect(window.location.search).toBe(pages[1]))
      expect(body).toHaveValue('Synthetic edit')
      expect(window.history.state).toMatchObject({ __NA: true, page: pages[1], tree: 'synthetic' })
      expect(router).not.toHaveBeenCalled()
      await user.click(screen.getByRole('button', { name: 'Discard' }))
      expect(onClose).toHaveBeenCalledTimes(1)
      view.unmount()
      window.history.forward()
      await waitFor(() => expect(window.location.search).toBe(pages[2]))
      await waitFor(() => expect(router).toHaveBeenCalledTimes(1))
      window.history.back()
      await waitFor(() => expect(window.location.search).toBe(pages[1]))
      render(<TeacherFollowUp userId="teacher" onClose={() => {}} />)
      await user.click(await screen.findByRole('button', { name: /Alex Example/ }))
      await user.click(screen.getByRole('button', { name: 'Email student' }))
      await screen.findByRole('textbox', { name: /message/i })
      window.history.back()
      await screen.findByText('Discard unsaved changes?')
      await waitFor(() => expect(window.location.search).toBe(pages[1]))
    } finally {
      delete (window as Window & { navigation?: unknown }).navigation
    }
  })

  it('stamps Next copies by position while leaving unrelated states untouched', async () => {
    const input = { __NA: true, tree: { synthetic: true } }
    window.history.replaceState(input, '', '?same-position')
    const first = window.history.state.__pikaHistoryPosition
    expect(input).toEqual({ __NA: true, tree: { synthetic: true } })
    window.history.pushState(window.history.state, '', '?same-position')
    const length = window.history.length
    expect(window.history.state.__pikaHistoryPosition).toBe(first + 1)
    window.history.replaceState({ __NA: true, fresh: 'value' }, '', '?same-position')
    expect(window.history.state).toMatchObject({ __NA: true, fresh: 'value', __pikaHistoryPosition: first + 1 })
    window.history.back()
    await waitFor(() => expect(window.history.state.__pikaHistoryPosition).toBe(first))
    window.history.pushState({ ...input, __pikaHistoryPosition: 999 }, '', '?same-position')
    expect(window.history.state.__pikaHistoryPosition).toBe(first + 1)
    expect(window.history.length).toBe(length)
    window.history.replaceState({ foreign: true }, '', '?foreign')
    expect(window.history.state).toEqual({ foreign: true })
    window.history.replaceState(null, '', '?foreign')
    expect(window.history.state).toBeNull()
  })

  it('restores a dirty same-URL entry by position and lets unknown entries through', async () => {
    const user = userEvent.setup()
    window.history.pushState({ foreign: true }, '', '?foreign-before')
    window.history.pushState({ __NA: true, page: 'prior' }, '', '?same-guard')
    window.history.pushState({ __NA: true, page: 'classroom' }, '', '?same-guard')
    const length = window.history.length
    render(<TeacherFollowUp userId="teacher" onClose={() => {}} />)
    await user.click(await screen.findByRole('button', { name: /Alex Example/ }))
    await user.click(screen.getByRole('button', { name: 'Email student' }))
    const body = await screen.findByRole('textbox', { name: /message/i })
    await user.clear(body)
    await user.type(body, 'Synthetic edit')
    window.history.back()
    await screen.findByText('Discard unsaved changes?')
    expect(window.history.state.page).toBe('classroom')
    expect(window.history.length).toBe(length)
    expect(router).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(body).toHaveValue('Synthetic edit')
    window.history.go(-2)
    await waitFor(() => expect(window.history.state).toEqual({ foreign: true }))
    await waitFor(() => expect(router).toHaveBeenCalledTimes(1))
    expect(screen.queryByText('Discard unsaved changes?')).not.toBeInTheDocument()
  })

  it('keeps the explicit composer Back action returning to the list after discard', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(<TeacherFollowUp userId="teacher" onClose={onClose} />)
    await user.click(await screen.findByRole('button', { name: /Alex Example/ }))
    await user.click(screen.getByRole('button', { name: 'Email student' }))
    await screen.findByRole('textbox', { name: /message/i })
    await user.click(screen.getByRole('button', { name: 'Back' }))
    await user.click(screen.getByRole('button', { name: 'Discard' }))
    expect(await screen.findByRole('button', { name: /Alex Example/ })).toBeVisible()
    expect(onClose).not.toHaveBeenCalled()
  })

})
