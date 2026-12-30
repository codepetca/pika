import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render as renderWithProviders, screen, fireEvent, waitFor, within } from '@testing-library/react'
import type { ReactElement } from 'react'
import userEvent from '@testing-library/user-event'
import { AssignmentModal } from '@/components/AssignmentModal'
import { MarkdownPreferenceProvider } from '@/contexts/MarkdownPreferenceContext'
import { toTorontoEndOfDayIso } from '@/lib/timezone'
import type { Assignment } from '@/types'
import { TooltipProvider } from '@/ui'

vi.mock('@/components/ClassroomBlueprintDraftSource', () => ({
  ClassroomBlueprintDraftSource: () => null,
}))

function render(ui: ReactElement) {
  return renderWithProviders(ui, { wrapper: TooltipProvider })
}

describe('AssignmentModal', () => {
  const baseAssignment: Assignment = {
    id: 'assignment-1',
    classroom_id: 'classroom-1',
    title: 'Original title',
    description: 'Original instructions',
    instructions_markdown: 'Original instructions',
    rich_instructions: {
      type: 'doc',
      content: [{ type: 'paragraph', attrs: { textAlign: null }, content: [{ type: 'text', text: 'Original instructions' }] }],
    },
    due_at: toTorontoEndOfDayIso('2025-01-15'),
    position: 0,
    released_at: null,
    track_authenticity: true,
    created_by: 'teacher-1',
    created_at: '2025-01-01T00:00:00.000Z',
    updated_at: '2025-01-01T00:00:00.000Z',
    is_draft: true,
  }

  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn())
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    window.localStorage.clear()
  })

  describe('Classwork authoring', () => {
    const base = '/api/teacher/classrooms/classroom-1/classwork-authoring/assignment'

    it('blocks due date and release actions through a pending and failed read until Retry succeeds', async () => {
      let finish!: (response: Response) => void
      vi.mocked(fetch).mockReturnValueOnce(new Promise((resolve) => { finish = resolve }))
        .mockResolvedValueOnce({ ok: true, json: async () => ({
          item: { ...baseAssignment, title: 'Recovered' }, sourceRevision: 'a'.repeat(64), draft: null,
        }) } as Response)
      const onClose = vi.fn()
      render(<AssignmentModal classworkAuthoring isOpen classroomId="classroom-1" assignment={baseAssignment} onClose={onClose} onSuccess={vi.fn()} />)
      const date = document.querySelector('input[type=date]')!
      const buttons = within(screen.getByTestId('assignment-editor-primary-actions')).getAllByRole('button')
      expect(buttons).toHaveLength(4)
      expect(date).toBeDisabled()
      buttons.forEach(button => expect(button).toBeDisabled())
      fireEvent.change(date, { target: { value: '2099-05-02' } })
      await act(async () => finish({ ok: false, status: 503, json: async () => ({ error: 'Unavailable' }) } as Response))
      buttons.forEach(button => expect(button).toBeDisabled())
      expect(date).toBeDisabled()
      fireEvent.click(await screen.findByRole('button', { name: 'Retry' }))
      await waitFor(() => expect(screen.getByDisplayValue('Recovered')).toBeEnabled())
      expect(date).toBeEnabled()
      buttons.forEach(button => expect(button).toBeEnabled())
      fireEvent.click(screen.getByRole('button', { name: 'Close assignment modal' }))
      await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
      expect(fetch).toHaveBeenCalledTimes(2)
    })

    it('does not replay a conflicted assignment on X or discard the other editor’s work', async () => {
      const onClose = vi.fn()
      vi.mocked(fetch).mockResolvedValueOnce({ ok: true, json: async () => ({
        item: baseAssignment, sourceRevision: 'a'.repeat(64), draft: null,
      }) } as Response).mockResolvedValueOnce({ ok: false, status: 409, json: async () => ({ error: 'Changed elsewhere' }) } as Response)
      render(<AssignmentModal classworkAuthoring isOpen classroomId="classroom-1" assignment={baseAssignment} onClose={onClose} onSuccess={vi.fn()} />)
      await waitFor(() => expect(screen.getByLabelText(/Title/)).toBeEnabled())
      fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Mine' } })
      fireEvent.click(screen.getByRole('button', { name: 'Close assignment modal' }))
      fireEvent.click(await screen.findByRole('button', { name: 'Go back' }))
      expect(onClose).not.toHaveBeenCalled()
      expect(screen.getByDisplayValue('Mine')).toBeInTheDocument()
      fireEvent.click(await screen.findByRole('button', { name: 'Close assignment modal' }))
      fireEvent.click(await screen.findByRole('button', { name: 'Discard and close' }))
      expect(onClose).toHaveBeenCalledOnce()
      expect(fetch).toHaveBeenCalledTimes(2)
    })

    it('keeps a failed cancellation visible when a refresh finds a different release', async () => {
      const onClose = vi.fn()
      const onSuccess = vi.fn()
      const scheduled = { ...baseAssignment, is_draft: false, due_at: toTorontoEndOfDayIso('2099-03-03'), released_at: '2099-03-01T14:00:00Z' }
      const refreshed = { ...scheduled, released_at: '2099-03-02T14:00:00Z' }
      vi.mocked(fetch).mockResolvedValueOnce({ ok: true, json: async () => ({
        item: scheduled, sourceRevision: 'a'.repeat(64), draft: null,
      }) } as Response).mockResolvedValueOnce({ ok: false, status: 409, json: async () => ({ error: 'Release changed.' }) } as Response)
        .mockResolvedValueOnce({ ok: true, json: async () => ({ assignment: refreshed }) } as Response)
      render(<AssignmentModal classworkAuthoring isOpen classroomId="classroom-1" assignment={scheduled} onClose={onClose} onSuccess={onSuccess} />)
      await waitFor(() => expect(screen.getByRole('button', { name: 'Schedule' })).toBeEnabled())
      fireEvent.click(screen.getByRole('button', { name: 'Schedule' }))
      fireEvent.click(await screen.findByRole('button', { name: 'Cancel schedule' }))
      expect(await screen.findByText(/Release changed.*Close and reopen/)).toBeVisible()
      expect(onClose).not.toHaveBeenCalled()
      expect(onSuccess).not.toHaveBeenCalled()
      expect(screen.getByLabelText(/Title/)).toBeDisabled()
      expect(screen.getByRole('button', { name: 'Close assignment modal' })).toBeEnabled()
      expect(fetch).toHaveBeenCalledTimes(3)
    })

    it.each([false, true])('closes the editor after a schedule change (cancel=%s)', async (cancel) => {
      const onClose = vi.fn()
      const onSuccess = vi.fn()
      const draft = { ...baseAssignment, due_at: toTorontoEndOfDayIso('2099-03-02') }
      const scheduled = { ...draft, is_draft: false, released_at: '2099-03-01T14:00:00Z' }
      const updated = cancel ? draft : scheduled
      vi.mocked(fetch).mockResolvedValueOnce({ ok: true, json: async () => ({
        item: cancel ? scheduled : draft, sourceRevision: 'a'.repeat(64), draft: null,
      }) } as Response).mockResolvedValueOnce({ ok: true, json: async () => ({ assignment: updated }) } as Response)
      render(<AssignmentModal classworkAuthoring isOpen classroomId="classroom-1" assignment={cancel ? scheduled : undefined} onClose={onClose} onSuccess={onSuccess} />)
      if (!cancel) {
        fireEvent.change(document.querySelector('input[type=date]')!, { target: { value: '2099-03-02' } })
        fireEvent.change(screen.getByLabelText(/Title/), { target: { value: draft.title } })
        await waitFor(() => expect(screen.getByRole('button', { name: 'Publish' })).toBeEnabled(), { timeout: 3000 })
        fireEvent.click(screen.getByRole('button', { name: 'Publish' }))
        fireEvent.click(await screen.findByRole('menuitem', { name: 'Schedule assignment' }))
      } else {
        await waitFor(() => expect(screen.getByRole('button', { name: 'Schedule' })).toBeEnabled())
        fireEvent.click(screen.getByRole('button', { name: 'Schedule' }))
      }
      const dialog = within(await screen.findByRole('dialog', { name: 'Schedule Release' }))
      if (!cancel) {
        fireEvent.change(dialog.getByLabelText('Date'), { target: { value: '2099-03-01' } })
        fireEvent.change(dialog.getByLabelText('Time'), { target: { value: '09:00' } })
      }
      fireEvent.click(dialog.getByRole('button', { name: cancel ? 'Cancel schedule' : 'Schedule' }))
      await waitFor(() => expect(onClose).toHaveBeenCalled())
      expect(onSuccess).toHaveBeenCalledWith(updated)
    })

    it('keeps the draft mounted through the first save and previews unsaved requirements without releasing', async () => {
      const saved = { ...baseAssignment, due_at: toTorontoEndOfDayIso('2099-05-02') }
      const onClose = vi.fn()
      const onSuccess = vi.fn()
      vi.mocked(fetch).mockResolvedValue({ ok: true, json: async () => ({
        item: saved, sourceRevision: 'a'.repeat(64), draft: null,
      }) } as Response)
      render(<AssignmentModal classworkAuthoring isOpen classroomId="classroom-1" onClose={onClose} onSuccess={onSuccess} />)
      const title = screen.getByRole('textbox', { name: 'Title' })
      const editor = screen.getByRole('textbox', { name: 'Instructions' })
      const publish = screen.getByRole('button', { name: 'Publish' })
      expect(publish).toBeDisabled()
      fireEvent.change(document.querySelector('input[type=date]')!, { target: { value: '2099-05-02' } })
      fireEvent.change(title, { target: { value: saved.title } })
      fireEvent.blur(title)
      await waitFor(() => expect(publish).toBeEnabled())
      expect(screen.getByRole('textbox', { name: 'Instructions' })).toBe(editor)
      const preview = screen.getByRole('button', { name: 'Preview' })
      fireEvent.click(preview)
      const first = within(screen.getByRole('dialog', { name: saved.title }))
      expect(first.getByText(/May 2 at 11:59 PM/)).toBeVisible()
      expect(first.queryByText('Turn in')).not.toBeInTheDocument()
      fireEvent.click(first.getByRole('button', { name: 'Close' }))
      const requirements = screen.getByRole('button', { name: 'Requirements' })
      fireEvent.click(requirements)
      fireEvent.click(screen.getByRole('button', { name: 'Add submission requirement' }))
      fireEvent.click(screen.getByRole('menuitem', { name: 'Image' }))
      const input = screen.getByRole('textbox', { name: 'Image label' })
      fireEvent.change(input, { target: { value: 'Photo of site' } })
      act(() => input.focus())
      expect(input).toHaveFocus()
      fireEvent.keyDown(input, { key: 'Escape' })
      expect(requirements).toHaveFocus()
      expect(requirements).toHaveAccessibleName('Requirements, 1')
      fireEvent.click(preview)
      const second = within(screen.getByRole('dialog', { name: saved.title }))
      expect(second.getByRole('region', { name: 'Turn in' })).toHaveTextContent('Photo of site')
      expect(second.getAllByRole('button')).toHaveLength(1)
      fireEvent.click(second.getByRole('button', { name: 'Close' }))
      expect(screen.getByRole('textbox', { name: 'Instructions' })).toBe(editor)
      expect(onSuccess).not.toHaveBeenCalled()
      expect(onClose).not.toHaveBeenCalled()
      expect(fetch).toHaveBeenCalledTimes(1)
    })

    it('keeps deletion separate and requires confirmation to publish a reopened draft', async () => {
      const onDelete = vi.fn()
      vi.mocked(fetch).mockResolvedValueOnce({ ok: true, json: async () => ({
        item: baseAssignment, sourceRevision: 'a'.repeat(64), draft: null,
      }) } as Response)
      render(<AssignmentModal classworkAuthoring isOpen classroomId="classroom-1" assignment={baseAssignment}
        onRequestDelete={onDelete} onClose={vi.fn()} onSuccess={vi.fn()} />)
      const publish = screen.getByRole('button', { name: 'Publish' })
      await waitFor(() => expect(publish).toBeEnabled())
      fireEvent.click(publish)
      expect(screen.queryByRole('menuitem', { name: 'Delete assignment' })).not.toBeInTheDocument()
      fireEvent.click(screen.getByRole('menuitem', { name: 'Publish now' }))
      const confirm = screen.getByRole('dialog', { name: 'Publish assignment to students?' })
      fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }))
      fireEvent.click(screen.getByRole('button', { name: 'More assignment actions' }))
      fireEvent.click(screen.getByRole('menuitem', { name: 'Delete assignment' }))
      expect(onDelete).toHaveBeenCalledOnce()
      expect(fetch).toHaveBeenCalledTimes(1)
    })

    it('opens and closes an untouched new assignment without a server draft', async () => {
      const onClose = vi.fn()
      render(<AssignmentModal classworkAuthoring isOpen classroomId="classroom-1" onClose={onClose} onSuccess={vi.fn()} />)
      expect(screen.getByLabelText(/Title/)).toBeEnabled()
      fireEvent.click(screen.getByRole('button', { name: 'Close assignment modal' }))
      await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
      expect(fetch).not.toHaveBeenCalled()
    })

    it('creates the draft with the first edit and keeps the editor open on a failed close save', async () => {
      const onClose = vi.fn()
      const onSuccess = vi.fn()
      const fetchMock = vi.mocked(fetch)
      const saved = { ...baseAssignment, title: 'First edit' }
      fetchMock.mockResolvedValueOnce({ ok: false, status: 503, json: async () => ({ error: 'Try again' }) } as Response)
      fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ item: saved }) } as Response)
      render(<AssignmentModal classworkAuthoring isOpen classroomId="classroom-1" onClose={onClose} onSuccess={onSuccess} />)
      fireEvent.change(screen.getByLabelText(/Title/), { target: { value: saved.title } })
      fireEvent.click(screen.getByRole('button', { name: 'Close assignment modal' }))
      await waitFor(() => expect(screen.getByRole('button', { name: 'Close assignment modal' })).toBeEnabled())
      expect(onClose).not.toHaveBeenCalled()
      expect(screen.getByLabelText(/Title/)).toHaveValue(saved.title)

      fireEvent.click(screen.getByRole('button', { name: 'Close assignment modal' }))
      await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
      expect(onSuccess).toHaveBeenCalledWith(saved)
      expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([base + '/new', base + '/new'])
      const bodies = fetchMock.mock.calls.map(([, init]) => JSON.parse(init?.body as string))
      expect(bodies[0]).toEqual(bodies[1])
      expect(bodies[1].content.title).toBe(saved.title)
    })

    it('ignores a private draft read that finishes after the editor switches assignments', async () => {
      const first = { ...baseAssignment, is_draft: false }
      const second = { ...first, id: 'assignment-2', title: 'Second assignment' }
      let finishFirst: ((response: Response) => void) | undefined
      const fetchMock = vi.mocked(fetch)
      fetchMock.mockReturnValueOnce(new Promise<Response>((resolve) => { finishFirst = resolve }))
      fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ item: second, sourceRevision: 'b'.repeat(64), draft: null }) } as Response)
      const onClose = vi.fn()
      const onSuccess = vi.fn()
      const view = render(<AssignmentModal classworkAuthoring isOpen classroomId="classroom-1" assignment={first} onClose={onClose} onSuccess={onSuccess} />)
      view.rerender(<AssignmentModal classworkAuthoring isOpen classroomId="classroom-1" assignment={second} onClose={onClose} onSuccess={onSuccess} />)
      await waitFor(() => expect(screen.getByLabelText(/Title/)).toHaveValue(second.title))
      await act(async () => {
        finishFirst?.({ ok: true, json: async () => ({ item: first, sourceRevision: 'a'.repeat(64), draft: null }) } as Response)
      })
      expect(screen.getByLabelText(/Title/)).toHaveValue(second.title)
    })

    it.each([false, true])('saves corrected content after a definitive rejection (existing=%s)', async (existing) => {
      const onClose = vi.fn()
      const fetchMock = vi.mocked(fetch)
      const saved = { ...baseAssignment, title: 'Corrected title' }
      if (existing) fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({
        item: baseAssignment, draft: null, sourceRevision: 'a'.repeat(64),
      }) } as Response)
      fetchMock.mockResolvedValueOnce({ ok: false, status: 413, json: async () => ({ error: 'Too large' }) } as Response)
      fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ item: saved, draft: null, sourceRevision: 'b'.repeat(64) }) } as Response)
      render(<AssignmentModal classworkAuthoring isOpen classroomId="classroom-1" assignment={existing ? baseAssignment : undefined} onClose={onClose} onSuccess={vi.fn()} />)
      const title = screen.getByLabelText(/Title/)
      const close = screen.getByRole('button', { name: 'Close assignment modal' })
      await waitFor(() => expect(title).toBeEnabled())
      fireEvent.change(title, { target: { value: 'Rejected input' } })
      fireEvent.click(close)
      await screen.findByText('Too large')
      expect(onClose).not.toHaveBeenCalled()
      fireEvent.change(title, { target: { value: saved.title } })
      fireEvent.click(close)
      await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
      const bodies = fetchMock.mock.calls.filter(([, init]) => init?.body).map(([, init]) => JSON.parse(String(init?.body)))
      expect(bodies.map((body) => body.content.title)).toEqual(['Rejected input', saved.title])
      expect(bodies[0].requestId).not.toBe(bodies[1].requestId)
    })

    it('leaves stale saved edits readable until the teacher confirms discarding them', async () => {
      const source = { ...baseAssignment, is_draft: false }
      const revision = '30200000-0000-4000-8000-000000000001'
      const fetchMock = vi.mocked(fetch)
      fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({
        item: source,
        sourceRevision: 'a'.repeat(64),
        draft: { revision, stale: true, content: {
          title: 'Saved private title', instructions_markdown: '', due_at: source.due_at, submission_requirements: [],
        } },
      }) } as Response)
      fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ item: source }) } as Response)
      const onClose = vi.fn()
      render(<AssignmentModal classworkAuthoring isOpen classroomId="classroom-1" assignment={source} onClose={onClose} onSuccess={vi.fn()} />)
      const discard = await screen.findByRole('button', { name: 'Discard saved edits' })
      expect(screen.getByLabelText(/Title/)).toHaveValue('Saved private title')
      expect(screen.getByLabelText(/Title/)).toBeDisabled()
      fireEvent.click(discard)
      expect(fetchMock).toHaveBeenCalledTimes(1)
      const confirmation = screen.getByRole('dialog', { name: 'Discard saved edits?' })
      fireEvent.click(within(confirmation).getByRole('button', { name: 'Discard saved edits' }))
      await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
      expect(JSON.parse(fetchMock.mock.calls[1][1]?.body as string)).toEqual({ revision, discard: true })
    })

    it('saves posted edits privately, then applies the saved revision only on request', async () => {
      const source = { ...baseAssignment, is_draft: false }
      const sourceRevision = 'a'.repeat(64)
      const savedTitle = 'Private edit'
      const revision = '30200000-0000-4000-8000-000000000001'
      const onSuccess = vi.fn()
      const url = base + '/' + source.id
      const fetchMock = vi.mocked(fetch)
      fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ item: source, sourceRevision, draft: null }) } as Response)
      fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ section: 'P3 ICS3U', targets: [] }) } as Response)
      fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ draft: { revision } }) } as Response)
      fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ item: { ...source, title: savedTitle } }) } as Response)
      render(<AssignmentModal classworkAuthoring isOpen classroomId="classroom-1" assignment={source} onClose={vi.fn()} onSuccess={onSuccess} />)
      const title = screen.getByLabelText(/Title/)
      await waitFor(() => expect(title).toBeEnabled())
      fireEvent.change(title, { target: { value: savedTitle } })
      fireEvent.blur(title)
      await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Saved'))
      expect(onSuccess).not.toHaveBeenCalled()
      expect(fetchMock).toHaveBeenCalledTimes(3)
      const save = fetchMock.mock.calls[2]
      expect(save[0]).toBe(url)
      expect(save[1]?.method).toBe('PUT')
      expect(JSON.parse(save[1]?.body as string)).toMatchObject({
        expectedSourceRevision: sourceRevision,
        content: { title: savedTitle, fields: ['title'] },
      })

      fireEvent.click(screen.getByRole('button', { name: 'Apply changes' }))
      await waitFor(() => expect(onSuccess).toHaveBeenCalledWith({ ...source, title: savedTitle }))
      const apply = fetchMock.mock.calls[3]
      expect(apply[0]).toBe(url)
      expect(apply[1]?.method).toBe('POST')
      expect(JSON.parse(apply[1]?.body as string)).toEqual({ revision })
    })
  })

  describe('edit mode', () => {
    it('preserves the observed release intent when saving scheduled draft content', async () => {
      const releaseSchedule = {
        id: '30000000-0000-4000-8000-000000000099',
        state: 'pending' as const,
        scheduled_for: '2099-03-01T14:00:00Z',
        notice_code: null,
      }
      const assignment = { ...baseAssignment, due_at: toTorontoEndOfDayIso('2099-03-02'), release_schedule: releaseSchedule }
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        json: async () => ({ assignment: { ...baseAssignment, due_at: assignment.due_at, title: 'Updated reading' } }),
      } as Response)
      const onSuccess = vi.fn()
      const onClose = vi.fn()
      render(<AssignmentModal isOpen classroomId="classroom-1" assignment={assignment} onClose={onClose} onSuccess={onSuccess} />)
      fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Updated reading' } })
      fireEvent.keyDown(screen.getByRole('dialog').parentElement!, { key: 'Escape' })
      fireEvent.click(screen.getByRole('button', { name: 'Save and close' }))
      await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
      expect(onSuccess).toHaveBeenCalledWith(expect.objectContaining({ title: 'Updated reading', release_schedule: releaseSchedule }))
    })

    it('requests deletion from the edit modal', () => {
      const onRequestDelete = vi.fn()
      render(<AssignmentModal isOpen classroomId="classroom-1" assignment={baseAssignment} onClose={vi.fn()} onSuccess={vi.fn()} onRequestDelete={onRequestDelete} />)
      expect(screen.queryByRole('menuitem', { name: 'Delete assignment' })).not.toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
      fireEvent.click(screen.getByRole('menuitem', { name: 'Delete assignment' }))
      expect(onRequestDelete).toHaveBeenCalledOnce()
    })

    it('does not render the track writing authenticity toggle', () => {
      render(
        <AssignmentModal
          isOpen={true}
          classroomId="classroom-1"
          assignment={baseAssignment}
          onClose={vi.fn()}
          onSuccess={vi.fn()}
        />
      )

      expect(screen.queryByText('Track writing authenticity')).not.toBeInTheDocument()
    })

    it('prefills the form with assignment data', () => {
      render(
        <AssignmentModal
          isOpen={true}
          classroomId="classroom-1"
          assignment={baseAssignment}
          onClose={vi.fn()}
          onSuccess={vi.fn()}
        />
      )

      expect(screen.getByLabelText(/Title/)).toHaveValue('Original title')
      const heading = screen.getByRole('heading', { name: 'Edit Draft' })
      expect(heading).toHaveClass('sr-only')
      expect(screen.getByRole('status')).toHaveTextContent('Saved')
      expect(screen.getByDisplayValue('2025-01-15')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Wed Jan 15' })).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Previous day' })).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Next day' })).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Close assignment modal' })).toBeInTheDocument()
      const details = screen.getByTestId('assignment-editor-details-pane')
      const content = screen.getByTestId('assignment-editor-content-pane')
      expect(content).toContainElement(screen.getByRole('status'))
      expect(details).not.toContainElement(screen.getByRole('status'))
      expect(within(details).getByText('Title')).toHaveClass('sr-only')
      expect(within(details).queryByRole('button', { name: 'Close assignment modal' })).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Close assignment modal' }).closest('[data-dialog-close]')).toBeInTheDocument()
      expect(details).toContainElement(screen.getByLabelText(/Title/))
      expect(details).toContainElement(screen.getByRole('button', { name: 'Preview' }))
      expect(details.lastElementChild).toContainElement(screen.getByTestId('assignment-editor-primary-actions'))
      expect(screen.getByRole('button', { name: 'Preview' }).compareDocumentPosition(screen.getByTestId('assignment-editor-primary-actions')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(content).toContainElement(screen.getByRole('textbox', { name: 'Instructions' }))
      expect(content).not.toContainElement(screen.getByRole('button', { name: 'Preview' }))
    })

    it('renders Markdown instructions with compact image formatting and a preview modal', async () => {
      const onClose = vi.fn()

      render(
        <AssignmentModal
          isOpen={true}
          classroomId="classroom-1"
          assignment={baseAssignment}
          onClose={onClose}
          onSuccess={vi.fn()}
        />
      )

      expect(screen.queryByText('Author Markdown')).not.toBeInTheDocument()
      expect(screen.queryByText(/Legacy Rich Text Editor/i)).not.toBeInTheDocument()
      expect(screen.queryByText(/Supported markdown:/i)).not.toBeInTheDocument()
      expect(screen.getByText('Instructions')).toBeInTheDocument()
      const toolbar = screen.getByRole('toolbar', { name: 'Formatting options' })
      expect(toolbar).toHaveAttribute('data-toolbar-preset', 'markdown-authoring')
      expect(screen.getByRole('button', { name: 'Format' })).toBeInTheDocument()
      expect(within(toolbar).getAllByRole('button')).toHaveLength(5)
      expect(screen.getByRole('button', { name: 'Bold' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Italic' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Link' })).toBeInTheDocument()
      expect(within(toolbar).getByRole('button', { name: 'Insert image' })).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Underline' })).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Block formatting' })).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Preview' })).toBeInTheDocument()

      const instructions = screen.getByRole('textbox', { name: 'Instructions' })
      expect(instructions).toHaveTextContent('Original instructions')
      expect(screen.queryByText('Students see this before they begin.')).not.toBeInTheDocument()

      fireEvent.click(screen.getByRole('button', { name: 'Preview' }))

      const previewDialog = await screen.findByRole('dialog', { name: 'Instructions' })
      expect(within(previewDialog).getByText((_content, element) => (
        element?.tagName.toLowerCase() === 'p' && element.textContent === 'Original instructions'
      ))).toBeInTheDocument()
      expect(within(previewDialog).queryByText('Original title')).not.toBeInTheDocument()
      expect(within(previewDialog).queryByText('Close')).not.toBeInTheDocument()

      fireEvent.keyDown(document, { key: 'Escape' })

      await waitFor(() => {
        expect(screen.queryByRole('dialog', { name: 'Instructions' })).not.toBeInTheDocument()
      })
      expect(screen.getByRole('dialog', { name: 'Edit Draft' })).toBeInTheDocument()
      expect(onClose).not.toHaveBeenCalled()
    })

    it('keeps markdown instruction tools visible when the user preference is off', async () => {
      window.localStorage.setItem('pika_show_markdown', 'false')

      render(
        <MarkdownPreferenceProvider>
          <AssignmentModal
            isOpen={true}
            classroomId="classroom-1"
            assignment={baseAssignment}
            onClose={vi.fn()}
            onSuccess={vi.fn()}
          />
        </MarkdownPreferenceProvider>
      )

      await waitFor(() => {
        expect(screen.getByRole('button', { name: 'Format' })).toBeInTheDocument()
      })
      expect(screen.getByRole('button', { name: 'Bold' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Preview' })).toBeInTheDocument()
      expect(screen.getByRole('textbox', { name: 'Instructions' })).toHaveTextContent('Original instructions')
    })

    it('places attachments above instructions with one editable label per item', () => {
      render(
        <AssignmentModal
          isOpen={true}
          classroomId="classroom-1"
          assignment={baseAssignment}
          onClose={vi.fn()}
          onSuccess={vi.fn()}
        />
      )

      const attachments = screen.getByText('Submission Requirement')
      const requirementsGroup = within(screen.getByRole('group', { name: 'Submission Requirement' }))
      const instructions = screen.getByRole('textbox', { name: 'Instructions' })

      expect(attachments.compareDocumentPosition(instructions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(requirementsGroup.queryByText('None')).not.toBeInTheDocument()
      expect(screen.queryByText('No structured submissions required.')).not.toBeInTheDocument()

      const addButton = requirementsGroup.getByRole('button', { name: 'Add submission requirement' })
      expect(addButton).toHaveTextContent('')
      expect(addButton.querySelector('svg')).toBeInTheDocument()
      expect(requirementsGroup.getAllByRole('button')).toContain(addButton)

      fireEvent.click(addButton)
      expect(screen.getByRole('menuitem', { name: 'Link' })).toBeInTheDocument()
      fireEvent.click(screen.getByRole('menuitem', { name: 'Link' }))

      expect(requirementsGroup.getByDisplayValue('Link')).toBeInTheDocument()
      expect(requirementsGroup.queryByLabelText('Check')).not.toBeInTheDocument()
      expect(requirementsGroup.queryByPlaceholderText('Optional helper text')).not.toBeInTheDocument()
      expect(requirementsGroup.queryByText('Required')).not.toBeInTheDocument()
      expect(requirementsGroup.queryByText('1 item')).not.toBeInTheDocument()
      expect(requirementsGroup.queryByRole('button', { name: 'Move requirement up' })).not.toBeInTheDocument()
      expect(requirementsGroup.queryByRole('button', { name: 'Move requirement down' })).not.toBeInTheDocument()

      fireEvent.click(addButton)
      expect(screen.getByRole('menuitem', { name: 'Image' })).toBeInTheDocument()
      fireEvent.click(screen.getByRole('menuitem', { name: 'Repo' }))

      expect(requirementsGroup.getByDisplayValue('Repo link')).toBeInTheDocument()
      expect(requirementsGroup.queryByText('2 items')).not.toBeInTheDocument()
      expect(requirementsGroup.getAllByRole('button', { name: /Drag to reorder/ })).toHaveLength(2)
    })

    it('keeps newer required submission edits when an older autosave resolves', async () => {
      vi.useFakeTimers()
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      let resolveFirstSave: (value: unknown) => void = () => {}
      fetchMock.mockImplementationOnce(() => new Promise((resolve) => {
        resolveFirstSave = resolve
      }))

      render(
        <AssignmentModal
          isOpen={true}
          classroomId="classroom-1"
          assignment={baseAssignment}
          onClose={vi.fn()}
          onSuccess={vi.fn()}
        />
      )

      const requirementsGroup = within(screen.getByRole('group', { name: 'Submission Requirement' }))
      fireEvent.click(requirementsGroup.getByRole('button', { name: 'Add submission requirement' }))
      fireEvent.click(screen.getByRole('menuitem', { name: 'Link' }))

      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000)
      })
      expect(fetchMock).toHaveBeenCalledTimes(1)

      fireEvent.click(requirementsGroup.getByRole('button', { name: 'Add submission requirement' }))
      fireEvent.click(screen.getByRole('menuitem', { name: 'Repo' }))

      await act(async () => {
        resolveFirstSave({
          ok: true,
          json: async () => ({
            assignment: {
              ...baseAssignment,
              submission_requirements: [{
                id: 'requirement-link',
                assignment_id: baseAssignment.id,
                type: 'link',
                label: 'Link',
                instructions: '',
                required: true,
                position: 0,
                validation_policy_json: {},
                created_at: '2025-01-01T00:00:00.000Z',
                updated_at: '2025-01-01T00:00:00.000Z',
              }],
            },
          }),
        })
        await Promise.resolve()
      })

      expect(requirementsGroup.getByDisplayValue('Link')).toBeInTheDocument()
      expect(requirementsGroup.getByDisplayValue('Repo link')).toBeInTheDocument()
      expect(screen.getByText('Unsaved')).toBeInTheDocument()
    })

    it('confirms before removing an existing required submission', () => {
      render(
        <AssignmentModal
          isOpen={true}
          classroomId="classroom-1"
          assignment={{
            ...baseAssignment,
            submission_requirements: [{
              id: 'requirement-link',
              assignment_id: baseAssignment.id,
              type: 'link',
              label: 'Link',
              instructions: '',
              required: true,
              position: 0,
              validation_policy_json: {},
              created_at: '2025-01-01T00:00:00.000Z',
              updated_at: '2025-01-01T00:00:00.000Z',
            }],
          }}
          onClose={vi.fn()}
          onSuccess={vi.fn()}
        />
      )

      const requirementsGroup = within(screen.getByRole('group', { name: 'Submission Requirement' }))
      fireEvent.click(requirementsGroup.getByRole('button', { name: 'Remove attachment' }))

      let dialog = screen.getByRole('dialog', { name: 'Remove attachment?' })
      expect(within(dialog).getByText('This removes "Link" from the assignment.')).toBeInTheDocument()

      fireEvent.click(within(dialog).getByRole('button', { name: 'Keep' }))
      expect(screen.queryByRole('dialog', { name: 'Remove attachment?' })).not.toBeInTheDocument()
      expect(requirementsGroup.getByDisplayValue('Link')).toBeInTheDocument()

      fireEvent.click(requirementsGroup.getByRole('button', { name: 'Remove attachment' }))
      dialog = screen.getByRole('dialog', { name: 'Remove attachment?' })
      fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }))

      expect(screen.queryByRole('dialog', { name: 'Remove attachment?' })).not.toBeInTheDocument()
      expect(requirementsGroup.queryByDisplayValue('Link')).not.toBeInTheDocument()
      expect(screen.getByText('Unsaved')).toBeInTheDocument()
    })

    it('preserves existing helper text and non-default link policy while hiding their controls', () => {
      render(
        <AssignmentModal
          isOpen={true}
          classroomId="classroom-1"
          assignment={{
            ...baseAssignment,
            submission_requirements: [{
              id: 'requirement-link',
              assignment_id: baseAssignment.id,
              type: 'link',
              label: 'Published project',
              instructions: 'Use the public view.',
              required: false,
              position: 0,
              validation_policy_json: { mode: 'expected_domain', expected_domains: ['codehs.com'] },
              created_at: '2025-01-01T00:00:00.000Z',
              updated_at: '2025-01-01T00:00:00.000Z',
            }],
          }}
          onClose={vi.fn()}
          onSuccess={vi.fn()}
        />
      )

      const requirementsGroup = within(screen.getByRole('group', { name: 'Submission Requirement' }))
      expect(requirementsGroup.getByDisplayValue('Published project')).toBeInTheDocument()
      expect(requirementsGroup.queryByLabelText('Check')).not.toBeInTheDocument()
      expect(requirementsGroup.queryByText('Use the public view.')).not.toBeInTheDocument()

      fireEvent.change(requirementsGroup.getByDisplayValue('Published project'), {
        target: { value: 'Final project' },
      })
      expect(requirementsGroup.getByDisplayValue('Final project')).toBeInTheDocument()
    })

    it('shows save status indicator', () => {
      render(
        <AssignmentModal
          isOpen={true}
          classroomId="classroom-1"
          assignment={baseAssignment}
          onClose={vi.fn()}
          onSuccess={vi.fn()}
        />
      )

      expect(screen.getByText('Saved')).toBeInTheDocument()
    })

    it('shows split button controls for draft assignments', () => {
      render(
        <AssignmentModal
          isOpen={true}
          classroomId="classroom-1"
          assignment={baseAssignment}
          onClose={vi.fn()}
          onSuccess={vi.fn()}
        />
      )

      expect(screen.getByRole('button', { name: 'Post' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Choose assignment action' })).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Done' })).not.toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'Choose assignment action' }))
      expect(screen.queryByRole('menuitem', { name: 'Post' })).not.toBeInTheDocument()
      expect(screen.getByRole('menuitem', { name: 'Schedule' })).toBeInTheDocument()
      expect(screen.getByRole('menuitem', { name: 'Draft' })).toBeInTheDocument()
    })

    it('does not show release or scheduling controls for live assignments', () => {
      render(
        <AssignmentModal
          isOpen={true}
          classroomId="classroom-1"
          assignment={{
            ...baseAssignment,
            is_draft: false,
            released_at: '2025-01-01T12:00:00.000Z',
          }}
          onClose={vi.fn()}
          onSuccess={vi.fn()}
        />
      )

      expect(screen.getByText('Saved')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Close assignment modal' })).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Post' })).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Schedule' })).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Choose assignment action' })).not.toBeInTheDocument()
    })

    it('saves live assignment edits without sending release fields', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      const liveAssignment = {
        ...baseAssignment,
        is_draft: false,
        released_at: '2025-01-01T12:00:00.000Z',
      }
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          assignment: {
            ...liveAssignment,
            title: 'Updated live title',
          },
        }),
      })
      const onSuccess = vi.fn()
      const onClose = vi.fn()

      render(
        <AssignmentModal
          isOpen={true}
          classroomId="classroom-1"
          assignment={liveAssignment}
          onClose={onClose}
          onSuccess={onSuccess}
        />
      )

      fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Updated live title' } })
      fireEvent.click(screen.getByRole('button', { name: 'Close assignment modal' }))
      expect(onClose).not.toHaveBeenCalled()
      fireEvent.click(screen.getByRole('button', { name: 'Save and close' }))

      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledTimes(1)
      })

      const [url, options] = fetchMock.mock.calls[0]
      expect(url).toBe('/api/teacher/assignments/assignment-1')
      expect(options.method).toBe('PATCH')
      expect(JSON.parse(options.body)).toEqual({ title: 'Updated live title' })

      await waitFor(() => {
        expect(onSuccess).toHaveBeenCalled()
        expect(onClose).toHaveBeenCalled()
      })
    })

    it('keeps delayed title focus out of the scheduling dialog', async () => {
      vi.useFakeTimers()
      render(
        <AssignmentModal
          isOpen={true}
          classroomId="classroom-1"
          assignment={baseAssignment}
          onClose={vi.fn()}
          onSuccess={vi.fn()}
        />
      )

      fireEvent.click(screen.getByRole('button', { name: 'Choose assignment action' }))
      await act(async () => {
        fireEvent.click(screen.getByRole('menuitem', { name: 'Schedule' }))
      })
      const scheduleDialog = screen.getByRole('dialog', { name: 'Schedule Release' })
      expect(scheduleDialog).toHaveFocus()

      await act(async () => {
        await vi.advanceTimersByTimeAsync(100)
      })
      expect(scheduleDialog).toHaveFocus()
    })

    it('schedules release for draft assignments', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          assignment: {
            ...baseAssignment,
            due_at: toTorontoEndOfDayIso('2099-03-03'),
            is_draft: false,
            released_at: '2099-03-01T14:00:00.000Z',
          },
        }),
      })

      render(
        <AssignmentModal
          isOpen={true}
          classroomId="classroom-1"
          assignment={{ ...baseAssignment, due_at: toTorontoEndOfDayIso('2099-03-03') }}
          onClose={vi.fn()}
          onSuccess={vi.fn()}
        />
      )

      fireEvent.click(screen.getByRole('button', { name: 'Choose assignment action' }))
      fireEvent.click(screen.getByRole('menuitem', { name: 'Schedule' }))

      await waitFor(() => {
        expect(screen.getByText('Schedule Release')).toBeInTheDocument()
      })

      const scheduleDialog = screen.getByRole('dialog', { name: 'Schedule Release' })
      const scheduleScope = within(scheduleDialog)
      // The shared picker ref is opt-in: Assignment keeps DialogPanel focus ownership.
      expect(scheduleDialog).toContainElement(document.activeElement as HTMLElement)
      expect(scheduleDialog).toHaveFocus()

      fireEvent.change(scheduleScope.getByLabelText('Date'), { target: { value: '2099-03-01' } })
      fireEvent.change(scheduleScope.getByLabelText('Time'), { target: { value: '09:00' } })
      fireEvent.click(scheduleScope.getByRole('button', { name: 'Schedule' }))

      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledTimes(1)
      })

      const [url, options] = fetchMock.mock.calls[0]
      expect(url).toBe('/api/teacher/assignments/assignment-1/release')
      expect(options.method).toBe('POST')
      const payload = JSON.parse(options.body)
      expect(payload.release_at).toBeDefined()
    })

    it('blocks scheduled release after the due date', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>

      render(
        <AssignmentModal
          isOpen={true}
          classroomId="classroom-1"
          assignment={{ ...baseAssignment, due_at: toTorontoEndOfDayIso('2099-03-01') }}
          onClose={vi.fn()}
          onSuccess={vi.fn()}
        />
      )

      fireEvent.click(screen.getByRole('button', { name: 'Choose assignment action' }))
      fireEvent.click(screen.getByRole('menuitem', { name: 'Schedule' }))

      await waitFor(() => {
        expect(screen.getByText('Schedule Release')).toBeInTheDocument()
      })

      const scheduleDialog = screen.getByRole('dialog', { name: 'Schedule Release' })
      const scheduleScope = within(scheduleDialog)

      fireEvent.change(scheduleScope.getByLabelText('Date'), { target: { value: '2099-03-02' } })
      fireEvent.change(scheduleScope.getByLabelText('Time'), { target: { value: '09:00' } })

      expect(scheduleScope.getByText('Scheduled release must be on or before the due date.')).toBeInTheDocument()
      expect(scheduleScope.getByRole('button', { name: 'Schedule' })).toBeDisabled()
      fireEvent.click(scheduleScope.getByRole('button', { name: 'Schedule' }))
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it('defaults the schedule dialog date to the next day for draft assignments', async () => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date('2026-03-01T13:00:00.000Z')) // 2026-03-01 08:00 Toronto

      render(
        <AssignmentModal
          isOpen={true}
          classroomId="classroom-1"
          assignment={{ ...baseAssignment, due_at: toTorontoEndOfDayIso('2026-03-02') }}
          onClose={vi.fn()}
          onSuccess={vi.fn()}
        />
      )

      fireEvent.click(screen.getByRole('button', { name: 'Choose assignment action' }))
      fireEvent.click(screen.getByRole('menuitem', { name: 'Schedule' }))

      await act(async () => {
        await Promise.resolve()
      })

      const scheduleDialog = screen.getByRole('dialog', { name: 'Schedule Release' })
      const scheduleScope = within(scheduleDialog)

      expect(scheduleScope.getByText('Due tomorrow')).toBeInTheDocument()
      expect(scheduleScope.getByLabelText('Date')).toHaveValue('2026-03-02')
      expect(scheduleScope.getByLabelText('Time')).toHaveValue('07:00')
    })

    it('manual save sends only changed fields and closes modal', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ assignment: { ...baseAssignment, title: 'Updated title' } }),
      })

      const onSuccess = vi.fn()
      const onClose = vi.fn()

      render(
        <AssignmentModal
          isOpen={true}
          classroomId="classroom-1"
          assignment={baseAssignment}
          onClose={onClose}
          onSuccess={onSuccess}
        />
      )

      fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Updated title' } })
      fireEvent.click(screen.getByRole('button', { name: 'Choose assignment action' }))
      fireEvent.click(screen.getByRole('menuitem', { name: 'Draft' }))
      fireEvent.click(screen.getByRole('button', { name: 'Draft' }))

      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledTimes(1)
      })

      const [url, options] = fetchMock.mock.calls[0]
      expect(url).toBe('/api/teacher/assignments/assignment-1')
      expect(options.method).toBe('PATCH')

      const payload = JSON.parse(options.body)
      expect(payload.title).toBe('Updated title')
      expect(payload.due_at).toBeUndefined()
      expect(payload.instructions_markdown).toBeUndefined()

      await waitFor(() => {
        expect(onSuccess).toHaveBeenCalled()
        expect(onClose).toHaveBeenCalled()
      })
    })

    it('uses Post as the default primary action for draft edits', () => {
      render(
        <AssignmentModal
          isOpen={true}
          classroomId="classroom-1"
          assignment={baseAssignment}
          onClose={vi.fn()}
          onSuccess={vi.fn()}
        />
      )

      expect(screen.getByRole('button', { name: 'Post' })).toBeInTheDocument()
    })

    it('requires a title before posting a draft assignment', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>

      render(
        <AssignmentModal
          isOpen={true}
          classroomId="classroom-1"
          assignment={{ ...baseAssignment, title: 'Untitled Assignment' }}
          onClose={vi.fn()}
          onSuccess={vi.fn()}
        />
      )

      const titleInput = screen.getByPlaceholderText('Title')
      expect(titleInput).toHaveValue('')

      fireEvent.click(screen.getByRole('button', { name: 'Post' }))

      expect(screen.getByText('Add a title before posting or scheduling this assignment.')).toBeInTheDocument()
      expect(document.activeElement).toBe(titleInput)
      expect(screen.queryByText('Post assignment to students?')).not.toBeInTheDocument()
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it('requires a title before opening schedule flow for a draft assignment', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>

      render(
        <AssignmentModal
          isOpen={true}
          classroomId="classroom-1"
          assignment={{ ...baseAssignment, title: 'Untitled Assignment' }}
          onClose={vi.fn()}
          onSuccess={vi.fn()}
        />
      )

      fireEvent.click(screen.getByRole('button', { name: 'Choose assignment action' }))
      fireEvent.click(screen.getByRole('menuitem', { name: 'Schedule' }))

      await waitFor(() => {
        expect(screen.getByText('Add a title before posting or scheduling this assignment.')).toBeInTheDocument()
      })
      expect(screen.queryByText('Schedule Release')).not.toBeInTheDocument()
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it('opens mini schedule modal when scheduled assignment primary is clicked', async () => {
      const scheduledAssignment: Assignment = {
        ...baseAssignment,
        due_at: toTorontoEndOfDayIso('2099-03-03'),
        is_draft: false,
        released_at: '2099-03-01T14:00:00.000Z',
      }
      const onSuccess = vi.fn()

      render(
        <AssignmentModal
          isOpen={true}
          classroomId="classroom-1"
          assignment={scheduledAssignment}
          onClose={vi.fn()}
          onSuccess={onSuccess}
        />
      )

      expect(screen.getByRole('button', { name: 'Schedule' })).toBeInTheDocument()
      expect(screen.getByText(/Mar 1, 9:00 AM/)).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Choose assignment action' })).toBeDisabled()
      fireEvent.click(screen.getByRole('button', { name: 'Choose assignment action' }))
      expect(screen.queryByRole('menuitem', { name: 'Post' })).not.toBeInTheDocument()
      expect(screen.queryByRole('menuitem', { name: 'Schedule' })).not.toBeInTheDocument()
      expect(screen.queryByRole('menuitem', { name: 'Draft' })).not.toBeInTheDocument()

      fireEvent.click(screen.getByRole('button', { name: 'Schedule' }))

      await waitFor(() => {
        expect(screen.getByText('Schedule Release')).toBeInTheDocument()
      })
      expect(screen.getByRole('button', { name: 'Cancel schedule' })).toBeInTheDocument()
      expect(onSuccess).not.toHaveBeenCalled()
    })

    it('keeps an untouched local draft when another tab changed the backing Assignment', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      const newAssignment = { ...baseAssignment, id: 'new-draft-1', title: 'Untitled Assignment' }
      const concurrentlyEditedAssignment = {
        ...newAssignment,
        title: 'Edited in another tab',
        updated_at: '2026-05-15T10:45:00.000Z',
      }
      fetchMock
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ assignment: newAssignment }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ discarded: false, assignment: concurrentlyEditedAssignment }),
        })
      const onClose = vi.fn()
      const onSuccess = vi.fn()

      render(
        <AssignmentModal
          isOpen={true}
          classroomId="classroom-1"
          onClose={onClose}
          onSuccess={onSuccess}
        />
      )

      await screen.findByRole('dialog', { name: 'Edit Draft' })
      fireEvent.click(screen.getByRole('button', { name: 'Close assignment modal' }))

      await waitFor(() => {
        expect(onSuccess).toHaveBeenCalledWith(concurrentlyEditedAssignment)
      })
      expect(onClose).toHaveBeenCalledTimes(1)
    })

    it('blocks moving the due date before an existing scheduled release without autosaving', async () => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date('2026-03-01T13:00:00.000Z'))

      const scheduledAssignment: Assignment = {
        ...baseAssignment,
        due_at: toTorontoEndOfDayIso('2099-03-03'),
        is_draft: false,
        released_at: '2099-03-02T14:00:00.000Z',
      }
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>

      render(
        <AssignmentModal
          isOpen={true}
          classroomId="classroom-1"
          assignment={scheduledAssignment}
          onClose={vi.fn()}
          onSuccess={vi.fn()}
        />
      )

      fireEvent.change(screen.getByDisplayValue('2099-03-03'), { target: { value: '2099-03-01' } })

      expect(screen.getByText('Scheduled release must be on or before the due date.')).toBeInTheDocument()
      expect(screen.getByText('Unsaved')).toBeInTheDocument()

      await act(async () => {
        vi.advanceTimersByTime(3000)
      })

      expect(fetchMock).not.toHaveBeenCalled()
      expect(screen.getByText('Scheduled release must be on or before the due date.')).toBeInTheDocument()
    })

    it('closes both modals when save schedule is confirmed', async () => {
      const scheduledAssignment: Assignment = {
        ...baseAssignment,
        due_at: toTorontoEndOfDayIso('2099-03-03'),
        is_draft: false,
        released_at: '2099-03-01T14:00:00.000Z',
      }
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ assignment: { ...scheduledAssignment, released_at: '2099-03-02T15:00:00.000Z' } }),
      })
      const onSuccess = vi.fn()
      const onClose = vi.fn()

      render(
        <AssignmentModal
          isOpen={true}
          classroomId="classroom-1"
          assignment={scheduledAssignment}
          onClose={onClose}
          onSuccess={onSuccess}
        />
      )

      fireEvent.click(screen.getByRole('button', { name: 'Schedule' }))
      await waitFor(() => {
        expect(screen.getByText('Schedule Release')).toBeInTheDocument()
      })

      const scheduleDialog = screen.getByRole('dialog', { name: 'Schedule Release' })
      const scheduleScope = within(scheduleDialog)
      fireEvent.change(scheduleScope.getByLabelText('Date'), { target: { value: '2099-03-02' } })
      fireEvent.change(scheduleScope.getByLabelText('Time'), { target: { value: '10:00' } })
      fireEvent.click(scheduleScope.getByRole('button', { name: 'Save schedule' }))

      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledTimes(1)
      })

      const [url, options] = fetchMock.mock.calls[0]
      expect(url).toBe('/api/teacher/assignments/assignment-1')
      expect(options.method).toBe('PATCH')
      expect(JSON.parse(options.body).released_at).toBeDefined()

      await waitFor(() => {
        expect(onSuccess).toHaveBeenCalled()
        expect(onClose).toHaveBeenCalled()
      })
    })

    it('clears scheduled release from the schedule modal cancel action', async () => {
      const scheduledAssignment: Assignment = {
        ...baseAssignment,
        due_at: toTorontoEndOfDayIso('2099-03-03'),
        is_draft: false,
        released_at: '2099-03-01T14:00:00.000Z',
      }
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ assignment: { ...scheduledAssignment, is_draft: true, released_at: null } }),
      })
      const onSuccess = vi.fn()
      const onClose = vi.fn()

      render(
        <AssignmentModal
          isOpen={true}
          classroomId="classroom-1"
          assignment={scheduledAssignment}
          onClose={onClose}
          onSuccess={onSuccess}
        />
      )

      fireEvent.click(screen.getByRole('button', { name: 'Schedule' }))
      await waitFor(() => {
        expect(screen.getByText('Schedule Release')).toBeInTheDocument()
      })
      fireEvent.click(screen.getByRole('button', { name: 'Cancel schedule' }))

      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledTimes(1)
      })
      const [url, options] = fetchMock.mock.calls[0]
      expect(url).toBe('/api/teacher/assignments/assignment-1')
      expect(options.method).toBe('PATCH')
      expect(JSON.parse(options.body)).toEqual({ is_draft: true, released_at: null })
      await waitFor(() => {
        expect(onSuccess).toHaveBeenCalledWith(
          expect.objectContaining({ is_draft: true, released_at: null }),
          { closeModal: false }
        )
      })
      expect(onClose).not.toHaveBeenCalled()
      expect(screen.getByRole('button', { name: 'Schedule' })).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'Choose assignment action' }))
      expect(screen.getByRole('menuitem', { name: 'Post' })).toBeInTheDocument()
      expect(screen.getByRole('menuitem', { name: 'Draft' })).toBeInTheDocument()
      expect(screen.queryByRole('menuitem', { name: 'Schedule' })).not.toBeInTheDocument()
    })

    it('saves pending form edits before opening schedule modal from schedule action', async () => {
      const scheduledAssignment: Assignment = {
        ...baseAssignment,
        due_at: toTorontoEndOfDayIso('2099-03-03'),
        is_draft: false,
        released_at: '2099-03-01T14:00:00.000Z',
      }
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ assignment: { ...scheduledAssignment, title: 'Updated title' } }),
      })

      render(
        <AssignmentModal
          isOpen={true}
          classroomId="classroom-1"
          assignment={scheduledAssignment}
          onClose={vi.fn()}
          onSuccess={vi.fn()}
        />
      )

      fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Updated title' } })
      fireEvent.click(screen.getByRole('button', { name: 'Schedule' }))

      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledTimes(1)
      })

      const [url, options] = fetchMock.mock.calls[0]
      expect(url).toBe('/api/teacher/assignments/assignment-1')
      expect(options.method).toBe('PATCH')
      expect(screen.getByText('Schedule Release')).toBeInTheDocument()
    })
  })

  describe('create mode', () => {
    it('keeps close disabled until the backing draft exists', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      let resolveCreate: ((value: unknown) => void) | null = null
      fetchMock.mockImplementationOnce(() => new Promise((resolve) => {
        resolveCreate = resolve
      }))

      render(
        <AssignmentModal
          isOpen={true}
          classroomId="classroom-1"
          onClose={vi.fn()}
          onSuccess={vi.fn()}
        />
      )

      expect(screen.getByRole('button', { name: 'Close assignment modal' })).toBeDisabled()

      await act(async () => {
        resolveCreate?.({
          ok: true,
          json: async () => ({
            assignment: { ...baseAssignment, id: 'new-draft-1', title: 'Untitled Assignment' },
          }),
        })
      })

      await waitFor(() => {
        expect(screen.getByRole('button', { name: 'Close assignment modal' })).toBeEnabled()
      })
    })

    it('discards an untouched backing draft when closed', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      const newAssignment = { ...baseAssignment, id: 'new-draft-1', title: 'Untitled Assignment' }
      fetchMock
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ assignment: newAssignment }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ discarded: true }),
        })
      const onClose = vi.fn()
      const onSuccess = vi.fn()

      render(
        <AssignmentModal
          isOpen={true}
          classroomId="classroom-1"
          onClose={onClose}
          onSuccess={onSuccess}
        />
      )

      await screen.findByRole('dialog', { name: 'Edit Draft' })
      fireEvent.click(screen.getByRole('button', { name: 'Close assignment modal' }))

      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledWith(
          '/api/teacher/assignments/new-draft-1/discard-pristine',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ expected_updated_at: newAssignment.updated_at }),
          },
        )
      })
      expect(onClose).toHaveBeenCalledTimes(1)
      expect(onSuccess).not.toHaveBeenCalled()
    })

    it('automatically creates draft on open', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      const newAssignment = { ...baseAssignment, id: 'new-draft-1', title: 'Untitled Assignment' }
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ assignment: newAssignment }),
      })

      render(
        <AssignmentModal
          isOpen={true}
          classroomId="classroom-1"
          onClose={vi.fn()}
          onSuccess={vi.fn()}
        />
      )

      // Initially shows "Creating Draft..."
      expect(screen.getByText('Creating Draft...')).toBeInTheDocument()
      expect(screen.getByRole('dialog', { name: 'Creating Draft...' })).toHaveClass('h-[90dvh]')

      // After creation, shows "Edit Draft"
      await waitFor(() => {
        expect(screen.getByText('Edit Draft')).toBeInTheDocument()
      })
      expect(screen.getByRole('heading', { name: 'Edit Draft' })).toHaveClass('sr-only')

      expect(screen.getByPlaceholderText('Title')).toHaveValue('')
      expect(screen.getByRole('dialog', { name: 'Edit Draft' })).toHaveClass('h-[90dvh]')
      const details = screen.getByTestId('assignment-editor-details-pane')
      const content = screen.getByTestId('assignment-editor-content-pane')
      expect(details).not.toContainElement(screen.getByRole('button', { name: 'Close assignment modal' }))
      expect(details).toContainElement(screen.getByRole('button', { name: 'Preview' }))
      expect(content).toContainElement(screen.getByRole('textbox', { name: 'Instructions' }))
      expect(screen.queryByDisplayValue('Untitled Assignment')).not.toBeInTheDocument()

      // Should have called POST to create the draft
      expect(fetchMock).toHaveBeenCalledTimes(1)
      const [url, options] = fetchMock.mock.calls[0]
      expect(url).toBe('/api/teacher/assignments')
      expect(options.method).toBe('POST')
    })

    it('shows Saved status after draft is created', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      const newAssignment = { ...baseAssignment, id: 'new-draft-1', title: 'Untitled Assignment' }
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ assignment: newAssignment }),
      })

      render(
        <AssignmentModal
          isOpen={true}
          classroomId="classroom-1"
          onClose={vi.fn()}
          onSuccess={vi.fn()}
        />
      )

      // Initially shows the shared saving status during creation
      expect(screen.getByRole('status')).toHaveTextContent('Saving…')

      // After creation, shows "Saved"
      await waitFor(() => {
        expect(screen.getByText('Saved')).toBeInTheDocument()
      })
    })

    it('closes modal on auto-create failure', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      fetchMock.mockResolvedValueOnce({
        ok: false,
        json: async () => ({ error: 'Failed to create assignment' }),
      })

      const onClose = vi.fn()
      const onSuccess = vi.fn()

      render(
        <AssignmentModal
          isOpen={true}
          classroomId="classroom-1"
          onClose={onClose}
          onSuccess={onSuccess}
        />
      )

      // Should close modal after failed creation
      await waitFor(() => {
        expect(onClose).toHaveBeenCalled()
      })

      // onSuccess should not be called
      expect(onSuccess).not.toHaveBeenCalled()
    })

    it('updates draft and closes on save', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      const newAssignment = { ...baseAssignment, id: 'new-draft-1', title: 'Untitled Assignment' }
      const updatedAssignment = { ...newAssignment, title: 'Updated Title' }

      // First call creates the draft
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ assignment: newAssignment }),
      })
      // Second call updates it
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ assignment: updatedAssignment }),
      })

      const onSuccess = vi.fn()
      const onClose = vi.fn()

      render(
        <AssignmentModal
          isOpen={true}
          classroomId="classroom-1"
          onClose={onClose}
          onSuccess={onSuccess}
        />
      )

      // Wait for draft to be created
      await waitFor(() => {
        expect(screen.getByText('Edit Draft')).toBeInTheDocument()
      })

      // Change the title and choose "Draft" action
      fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Updated Title' } })
      fireEvent.click(screen.getByRole('button', { name: 'Choose assignment action' }))
      fireEvent.click(screen.getByRole('menuitem', { name: 'Draft' }))
      fireEvent.click(screen.getByRole('button', { name: 'Draft' }))

      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledTimes(2)
      })

      // Second call should be a PATCH to update
      const [url, options] = fetchMock.mock.calls[1]
      expect(url).toBe('/api/teacher/assignments/new-draft-1')
      expect(options.method).toBe('PATCH')

      await waitFor(() => {
        expect(onSuccess).toHaveBeenCalled()
        expect(onClose).toHaveBeenCalled()
      })
    })

    it('updates a changed due date and closes on draft save', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      const newAssignment = {
        ...baseAssignment,
        id: 'new-draft-1',
        title: 'Untitled Assignment',
        due_at: toTorontoEndOfDayIso('2099-03-03'),
      }
      const updatedAssignment = {
        ...newAssignment,
        due_at: toTorontoEndOfDayIso('2099-03-04'),
      }

      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ assignment: newAssignment }),
      })
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ assignment: updatedAssignment }),
      })

      const onSuccess = vi.fn()
      const onClose = vi.fn()

      render(
        <AssignmentModal
          isOpen={true}
          classroomId="classroom-1"
          onClose={onClose}
          onSuccess={onSuccess}
        />
      )

      await waitFor(() => {
        expect(screen.getByText('Edit Draft')).toBeInTheDocument()
      })

      fireEvent.change(screen.getByDisplayValue('2099-03-03'), { target: { value: '2099-03-04' } })
      fireEvent.click(screen.getByRole('button', { name: 'Choose assignment action' }))
      fireEvent.click(screen.getByRole('menuitem', { name: 'Draft' }))
      fireEvent.click(screen.getByRole('button', { name: 'Draft' }))

      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledTimes(2)
      })

      const [url, options] = fetchMock.mock.calls[1]
      expect(url).toBe('/api/teacher/assignments/new-draft-1')
      expect(options.method).toBe('PATCH')
      expect(JSON.parse(options.body)).toEqual({ due_at: toTorontoEndOfDayIso('2099-03-04') })

      await waitFor(() => {
        expect(onSuccess).toHaveBeenCalled()
        expect(onClose).toHaveBeenCalled()
      })
    })

    it('blocks closing a draft with an empty due date without throwing an invalid time error', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      const newAssignment = {
        ...baseAssignment,
        id: 'new-draft-1',
        title: 'Untitled Assignment',
        due_at: toTorontoEndOfDayIso('2099-03-03'),
      }
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ assignment: newAssignment }),
      })

      const onSuccess = vi.fn()
      const onClose = vi.fn()

      render(
        <AssignmentModal
          isOpen={true}
          classroomId="classroom-1"
          onClose={onClose}
          onSuccess={onSuccess}
        />
      )

      await waitFor(() => {
        expect(screen.getByText('Edit Draft')).toBeInTheDocument()
      })

      fireEvent.change(screen.getByDisplayValue('2099-03-03'), { target: { value: '' } })

      expect(screen.getByText('Due date is required.')).toBeInTheDocument()

      fireEvent.click(screen.getByRole('button', { name: 'Choose assignment action' }))
      fireEvent.click(screen.getByRole('menuitem', { name: 'Draft' }))
      fireEvent.click(screen.getByRole('button', { name: 'Draft' }))

      expect(screen.getByText('Due date is required.')).toBeInTheDocument()
      expect(fetchMock).toHaveBeenCalledTimes(1)
      expect(onSuccess).not.toHaveBeenCalled()
      expect(onClose).not.toHaveBeenCalled()
    })

    it('opens schedule modal from split action and schedules release', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      const newAssignment = {
        ...baseAssignment,
        id: 'new-draft-1',
        title: 'Essay outline',
        due_at: toTorontoEndOfDayIso('2099-03-03'),
      }
      fetchMock
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ assignment: newAssignment }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            assignment: { ...newAssignment, is_draft: false, released_at: '2099-03-01T14:00:00.000Z' },
          }),
        })

      render(
        <AssignmentModal
          isOpen={true}
          classroomId="classroom-1"
          onClose={vi.fn()}
          onSuccess={vi.fn()}
        />
      )

      await waitFor(() => {
        expect(screen.getByText('Edit Draft')).toBeInTheDocument()
      })

      fireEvent.change(screen.getByPlaceholderText('Title'), { target: { value: 'Essay outline' } })
      fireEvent.click(screen.getByRole('button', { name: 'Choose assignment action' }))
      fireEvent.click(screen.getByRole('menuitem', { name: 'Schedule' }))

      await waitFor(() => {
        expect(screen.getByText('Schedule Release')).toBeInTheDocument()
      })

      const scheduleDialog = screen.getByRole('dialog', { name: 'Schedule Release' })
      const scheduleScope = within(scheduleDialog)
      fireEvent.change(scheduleScope.getByLabelText('Date'), { target: { value: '2099-03-01' } })
      fireEvent.change(scheduleScope.getByLabelText('Time'), { target: { value: '09:00' } })
      fireEvent.click(scheduleScope.getByRole('button', { name: 'Schedule' }))

      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledTimes(2)
      })

      const [url, options] = fetchMock.mock.calls[1]
      expect(url).toBe('/api/teacher/assignments/new-draft-1/release')
      expect(options.method).toBe('POST')
      const payload = JSON.parse(options.body)
      expect(payload.release_at).toBeDefined()

      await waitFor(() => {
        expect(screen.getByText(/Mar 1, 9:00 AM/)).toBeInTheDocument()
      })
    })

    it('closes create modal when save schedule is confirmed', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      const newAssignment = {
        ...baseAssignment,
        id: 'new-draft-1',
        title: 'Research summary',
        due_at: toTorontoEndOfDayIso('2099-03-03'),
      }
      fetchMock
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ assignment: newAssignment }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            assignment: { ...newAssignment, is_draft: false, released_at: '2099-03-01T14:00:00.000Z' },
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            assignment: { ...newAssignment, is_draft: false, released_at: '2099-03-01T15:00:00.000Z' },
          }),
        })

      const onClose = vi.fn()

      render(
        <AssignmentModal
          isOpen={true}
          classroomId="classroom-1"
          onClose={onClose}
          onSuccess={vi.fn()}
        />
      )

      await waitFor(() => {
        expect(screen.getByText('Edit Draft')).toBeInTheDocument()
      })

      fireEvent.change(screen.getByPlaceholderText('Title'), { target: { value: 'Research summary' } })
      fireEvent.click(screen.getByRole('button', { name: 'Choose assignment action' }))
      fireEvent.click(screen.getByRole('menuitem', { name: 'Schedule' }))
      await waitFor(() => {
        expect(screen.getByText('Schedule Release')).toBeInTheDocument()
      })
      let scheduleDialog = screen.getByRole('dialog', { name: 'Schedule Release' })
      let scheduleScope = within(scheduleDialog)
      fireEvent.change(scheduleScope.getByLabelText('Date'), { target: { value: '2099-03-01' } })
      fireEvent.change(scheduleScope.getByLabelText('Time'), { target: { value: '09:00' } })
      fireEvent.click(scheduleScope.getByRole('button', { name: 'Schedule' }))

      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledTimes(2)
      })
      expect(onClose).not.toHaveBeenCalled()

      const editScheduledDialog = screen.getByRole('dialog', { name: 'Edit Scheduled Assignment' })
      fireEvent.click(within(editScheduledDialog).getByRole('button', { name: 'Schedule' }))
      scheduleDialog = await screen.findByRole('dialog', { name: 'Schedule Release' })
      scheduleScope = within(scheduleDialog)
      fireEvent.change(scheduleScope.getByLabelText('Time'), { target: { value: '10:00' } })
      fireEvent.click(scheduleScope.getByRole('button', { name: 'Save schedule' }))

      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledTimes(3)
      })
      await waitFor(() => {
        expect(onClose).toHaveBeenCalled()
      })
    })
  })

  describe('autosave behavior', () => {
    it('saves raw Markdown through the existing assignment update on blur', async () => {
      const source = '# Read this\n\n- Keep **Markdown**'
      const fetchMock = global.fetch as ReturnType<typeof vi.fn>
      fetchMock.mockResolvedValue({ ok: true, json: async () => ({
        assignment: { ...baseAssignment, instructions_markdown: source },
      }) })
      render(<AssignmentModal isOpen classroomId="classroom-1" assignment={baseAssignment}
        onClose={vi.fn()} onSuccess={vi.fn()} />)
      fireEvent.click(screen.getByRole('button', { name: 'Markdown', exact: true }))
      const editor = screen.getByRole('textbox', { name: 'Instructions Markdown' })
      expect(editor).toHaveValue(baseAssignment.instructions_markdown)
      expect(fetchMock).not.toHaveBeenCalled()
      fireEvent.change(editor, { target: { value: source } })
      fireEvent.blur(editor)
      await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce())
      expect(fetchMock.mock.calls[0][0]).toBe('/api/teacher/assignments/assignment-1')
      expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ instructions_markdown: source })
      await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Saved'))
    })

    it('shows "Unsaved" after making changes', async () => {
      render(
        <AssignmentModal
          isOpen={true}
          classroomId="classroom-1"
          assignment={baseAssignment}
          onClose={vi.fn()}
          onSuccess={vi.fn()}
        />
      )

      fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Modified title' } })
      expect(screen.getByText('Unsaved')).toBeInTheDocument()
    })

    it('flushes edited instructions immediately when focus leaves the editor', async () => {
      const user = userEvent.setup()
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          assignment: {
            ...baseAssignment,
            instructions_markdown: 'Updated instructions',
          },
        }),
      })

      render(
        <AssignmentModal
          isOpen={true}
          classroomId="classroom-1"
          assignment={baseAssignment}
          onClose={vi.fn()}
          onSuccess={vi.fn()}
        />
      )

      const instructions = screen.getByRole('textbox', { name: 'Instructions' })
      expect(instructions).toHaveTextContent('Original instructions')
      const title = screen.getByLabelText(/Title/)
      await waitFor(() => {
        expect(title).toHaveFocus()
      })

      const timeoutSpy = vi.spyOn(global, 'setTimeout')
      try {
        instructions.focus()
        await user.keyboard('{Control>}a{/Control}Updated instructions')
        expect(timeoutSpy).toHaveBeenCalledWith(expect.any(Function), 3000)
        expect(fetchMock).not.toHaveBeenCalled()

        title.focus()

        expect(fetchMock).toHaveBeenCalledTimes(1)
        const [url, options] = fetchMock.mock.calls[0]
        expect(url).toBe('/api/teacher/assignments/assignment-1')
        expect(options.method).toBe('PATCH')
        expect(JSON.parse(options.body)).toEqual({
          instructions_markdown: 'Updated instructions',
        })
      } finally {
        timeoutSpy.mockRestore()
      }
    })

    it('saves and closes on Escape key when there are changes', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      fetchMock.mockResolvedValue({
        ok: true,
        json: async () => ({ assignment: { ...baseAssignment, title: 'Modified title' } }),
      })

      const onClose = vi.fn()
      const onSuccess = vi.fn()

      render(
        <AssignmentModal
          isOpen={true}
          classroomId="classroom-1"
          assignment={baseAssignment}
          onClose={onClose}
          onSuccess={onSuccess}
        />
      )

      fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Modified title' } })
      fireEvent.keyDown(screen.getByRole('dialog').parentElement!, { key: 'Escape' })
      fireEvent.keyDown(screen.getByRole('dialog', { name: 'Close assignment?' }), { key: 'Escape' })
      expect(onClose).not.toHaveBeenCalled()
      expect(screen.getByLabelText(/Title/)).toHaveValue('Modified title')
      fireEvent.keyDown(screen.getByRole('dialog').parentElement!, { key: 'Escape' })
      fireEvent.click(screen.getByRole('button', { name: 'Save and close' }))

      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledTimes(1)
      })

      await waitFor(() => {
        expect(onSuccess).toHaveBeenCalled()
        expect(onClose).toHaveBeenCalled()
      })
    })

    it('closes without saving if no changes on Escape key', async () => {
      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      const onClose = vi.fn()
      const onSuccess = vi.fn()

      render(
        <AssignmentModal
          isOpen={true}
          classroomId="classroom-1"
          assignment={baseAssignment}
          onClose={onClose}
          onSuccess={onSuccess}
        />
      )

      fireEvent.keyDown(screen.getByRole('dialog').parentElement!, { key: 'Escape' })

      await waitFor(() => {
        expect(onSuccess).toHaveBeenCalled()
        expect(onClose).toHaveBeenCalled()
      })
      expect(fetchMock).not.toHaveBeenCalled()
    })
  })
})
