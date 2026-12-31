import { ClassDaysProvider } from '@/contexts/ClassDaysContext'
import { StudentNotificationsProvider } from '@/components/StudentNotificationsProvider'
import { invalidateCachedJSONMatching } from '@/lib/request-cache'
import { act, createRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  StudentAssignmentEditor,
  type StudentAssignmentEditorHandle,
} from '@/components/StudentAssignmentEditor'

const notifyImmediatePalDeliveryMock = vi.hoisted(() => vi.fn())

vi.mock('next/navigation', () => ({
  useRouter: () => ({ back: vi.fn(), push: vi.fn() }),
}))

vi.mock('@/lib/pal-browser-events', () => ({
  notifyImmediatePalDelivery: notifyImmediatePalDeliveryMock,
}))

vi.mock('@/components/Spinner', () => ({
  Spinner: () => <div data-testid="spinner" />,
}))

vi.mock('@/components/HistoryList', () => ({
  HistoryList: ({ entries, hoverEnabled = true, onEntryClick, onEntryHover, ...props }: any) => (
    <div
      data-testid="history-list"
      data-words={entries.map((entry: { word_count: number }) => entry.word_count).join(',')}
      data-has-lifecycle={'lifecycle' in props ? 'yes' : 'no'}
      data-hover-enabled={hoverEnabled ? 'yes' : 'no'}
    >
      {entries[0] && (
        <button
          type="button"
          onMouseEnter={() => hoverEnabled && onEntryHover?.(entries[0])}
          onClick={() => onEntryClick(entries[0])}
        >
          Select saved version
        </button>
      )}
    </div>
  ),
}))

vi.mock('@/lib/assignment-doc-history', () => ({
  reconstructAssignmentDocContent: () => ({
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Restored answer' }] }],
  }),
  buildAssignmentHistoryPreview: () => ({
    content: {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Restored answer' }] }],
    },
    change: {
      changedBlocks: [{ index: 0, kind: 'modified' }],
      deletionAnchors: [],
    },
  }),
}))

const latestDraft = {
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Latest unsaved answer' }] }],
}

const olderInFlightDraft = {
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Older in-flight answer' }] }],
}

const savedDraft = {
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Older saved answer' }] }],
}

const largeDraft = {
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x'.repeat(70_000) }] }],
}

vi.mock('@/components/editor', () => ({
  RichTextEditor: ({ assignmentDocId, content, historyPreviewMode, onBlur, onChange, onKeystroke, onImageUploadPendingChange }: any) => (
    <div>
      <output data-testid="editor-content">{JSON.stringify(content)}</output>
      <output data-testid="editor-assignment-doc-id">{assignmentDocId}</output>
      <output data-testid="editor-history-preview-mode">{historyPreviewMode || 'current'}</output>
      <button type="button" onClick={() => onChange(olderInFlightDraft)}>Edit older response</button>
      <button type="button" onClick={() => onChange(latestDraft)}>Edit response</button>
      <button type="button" onClick={() => onChange(savedDraft)}>Revert response</button>
      <button type="button" onClick={() => onChange(largeDraft)}>Edit large response</button>
      <button type="button" onClick={onKeystroke}>Record keystroke</button>
      <button type="button" onClick={onBlur}>Blur response</button>
      <button type="button" onClick={() => onImageUploadPendingChange?.(true)}>Start editor image upload</button>
      <button type="button" onClick={() => onImageUploadPendingChange?.(false)}>Finish editor image upload</button>
    </div>
  ),
  RichTextViewer: () => <div data-testid="rich-text-viewer" />,
}))

vi.mock('@/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/ui')>()
  return {
    ...actual,
    Button: ({ children, ...props }: any) => <button {...props}>{children}</button>,
    Tooltip: ({ children }: any) => <>{children}</>,
  }
})

function makeAssignment() {
  return {
    id: 'assignment-1',
    classroom_id: 'classroom-1',
    title: 'Assignment Title',
    description: '',
    instructions_markdown: '',
    due_at: '2026-08-01T03:59:59.000Z',
    created_at: '2026-07-01T12:00:00.000Z',
    updated_at: '2026-07-01T12:00:00.000Z',
  } as any
}

function makeDoc() {
  return {
    id: 'doc-1',
    assignment_id: 'assignment-1',
    student_id: 'student-1',
    content: savedDraft,
    is_submitted: false,
    submitted_at: null,
    viewed_at: '2026-07-01T12:00:00.000Z',
    created_at: '2026-07-01T12:00:00.000Z',
    updated_at: '2026-07-01T12:00:00.000Z',
  } as any
}

describe('StudentAssignmentEditor save-before-submit integrity', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn())
    notifyImmediatePalDeliveryMock.mockClear()
    window.sessionStorage.clear()
    window.localStorage.clear()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('keeps instructions in the workspace and preserves edits when students fold them', async () => {
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (url: string) => {
      if (url.endsWith('/history')) return Response.json({ history: [] })
      return Response.json({
        assignment: { ...makeAssignment(), instructions_markdown: 'Compare **two sites**.' },
        doc: makeDoc(),
      })
    })
    render(<StudentAssignmentEditor classroomId="classroom-1" assignmentId="assignment-1" variant="embedded" />)
    const toggle = await screen.findByRole('button', { name: 'Instructions' })
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('two sites')).toBeVisible()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Show history' })).toHaveAttribute('aria-expanded', 'false')
    const editor = screen.getByTestId('editor-content')
    fireEvent.click(screen.getByText('Edit response'))
    fireEvent.click(toggle)
    expect(screen.getByText('two sites')).not.toBeVisible()
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(toggle)
    expect(screen.getByText('two sites')).toBeVisible()
    expect(screen.getByTestId('editor-content')).toBe(editor)
    expect(editor).toHaveTextContent('Latest unsaved answer')
  })

  it.each([false, true])('keeps autosave scheduled when badges arrive after typing (storage blocked=%s)', async blocked => {
    if (blocked) vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    let deliver!: () => void
    let reads = 0
    const writes: unknown[] = []
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/dashboard')) {
        return new Promise(resolve => {
          deliver = () => resolve(Response.json({
            schedule: { class_days: [] },
            notifications: { activeTestsCount: 2, unviewedAssignmentsCount: 1, hasTodayEntry: true },
          }))
        })
      }
      if (url.endsWith('/history')) return Response.json({ history: [] })
      if (!url.endsWith('/assignment-docs/assignment-1')) throw new Error('Unexpected endpoint')
      if (init?.method === 'PATCH') {
        writes.push(JSON.parse(String(init.body)).content)
        return Response.json({ doc: { ...makeDoc(), content: latestDraft, updated_at: '2026-07-01T12:05:00.000Z' } })
      }
      reads++
      return Response.json({ assignment: makeAssignment(), doc: makeDoc(), wasFirstView: false })
    })
    const page = (open: boolean) => (
      <ClassDaysProvider classroomId="classroom-1" dashboardActorId="student-1">
        <StudentNotificationsProvider classroomId="classroom-1">
          {open && <StudentAssignmentEditor classroomId="classroom-1" assignmentId="assignment-1" variant="embedded" />}
        </StudentNotificationsProvider>
      </ClassDaysProvider>
    )
    const view = render(page(false))
    await waitFor(() => expect(deliver).toBeDefined())
    view.rerender(page(true))
    const edit = await screen.findByText('Edit response')
    vi.useFakeTimers()
    try {
      fireEvent.click(edit)
      await act(async () => { deliver() })
      await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
      expect(reads).toBe(1)
      expect(writes).toEqual([latestDraft])
      expect(screen.getByTestId('editor-content')).toHaveTextContent('Latest unsaved answer')
      expect(screen.getByTestId('assignment-save-status')).toHaveTextContent('Saved')
    } finally {
      vi.useRealTimers()
      invalidateCachedJSONMatching('class-days:classroom-1:')
      invalidateCachedJSONMatching('student-notifications:classroom-1:')
    }
  })

  it('retries a failed initial read with stable focus and preserves local recovery', async () => {
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    let resolveRetry!: (response: any) => void
    let reads = 0
    const recoveryKey = 'assignment-draft:student-1:assignment-1'
    const recovery = JSON.stringify({ content: latestDraft, base_revision: makeDoc().updated_at, saved_at: new Date().toISOString() })
    window.localStorage.setItem(recoveryKey, recovery)
    window.sessionStorage.setItem(recoveryKey, recovery)
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      if (String(input).endsWith('/history')) return Promise.resolve({ ok: true, json: async () => ({ history: [] }) })
      reads += 1
      if (reads === 1) return Promise.resolve({ ok: false, status: 503, json: async () => ({ error: 'Private server detail' }) })
      return new Promise((resolve) => { resolveRetry = resolve })
    })
    const onExit = vi.fn()
    render(<StudentAssignmentEditor classroomId="classroom-1" assignmentId="assignment-1" variant="embedded" onExit={onExit} />)
    await screen.findByRole('heading', { name: "Assignment couldn't load" })
    expect(screen.queryByText('Private server detail')).not.toBeInTheDocument()
    expect(window.localStorage.getItem(recoveryKey)).toBe(recovery)
    expect(window.sessionStorage.getItem(recoveryKey)).toBe(recovery)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }))
    const region = screen.getByRole('region', { name: 'Assignment work' })
    expect(region).toHaveFocus()
    expect(region).toHaveAttribute('aria-busy', 'true')
    expect(within(region).getByRole('status')).toHaveTextContent('Loading assignment')
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
    expect(reads).toBe(2)
    expect(fetchMock.mock.calls.every(([, init]) => !init?.method || init.method === 'GET')).toBe(true)
    await act(async () => { resolveRetry({ ok: true, json: async () => ({ assignment: makeAssignment(), doc: makeDoc() }) }) })
    expect(screen.getByTestId('editor-content')).toHaveTextContent('Latest unsaved answer')
    expect(screen.getByTestId('assignment-save-status')).toHaveTextContent('Unsaved')
    expect(region).toHaveFocus()
    expect(region).not.toHaveAttribute('aria-busy', 'true')
    expect(window.localStorage.getItem(recoveryKey)).toBe(recovery)
    expect(reads).toBe(2)
  })

  it('allows another user-initiated read after a repeated failure without writes', async () => {
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => String(input).endsWith('/history')
      ? { ok: true, json: async () => ({ history: [] }) }
      : { ok: false, status: 500, json: async () => ({ error: 'Private server detail' }) })
    const onExit = vi.fn()
    render(<StudentAssignmentEditor classroomId="classroom-1" assignmentId="assignment-1" variant="embedded" onExit={onExit} />)
    await screen.findByRole('button', { name: 'Try again' })
    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }))
    await screen.findByRole('button', { name: 'Try again' })
    expect(fetchMock.mock.calls.filter(([url]) => !String(url).endsWith('/history'))).toHaveLength(2)
    expect(fetchMock.mock.calls.every(([, init]) => !init?.method || init.method === 'GET')).toBe(true)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Back to assignments' }))
    expect(onExit).toHaveBeenCalledOnce()
  })

  it('offers recovery for a network read failure in standalone mode', async () => {
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      if (String(input).endsWith('/history')) return { ok: true, json: async () => ({ history: [] }) }
      throw new TypeError('Failed to fetch')
    })
    render(<StudentAssignmentEditor classroomId="classroom-1" assignmentId="assignment-1" />)
    await screen.findByRole('button', { name: 'Try again' })
    expect(screen.getByRole('button', { name: 'Go back' })).toBeInTheDocument()
    expect(screen.queryByText('Failed to fetch')).not.toBeInTheDocument()
  })

  it.each([401, 403, 404].flatMap((status) => [true, false].map((validJson) => ({ status, validJson }))))(
    'keeps protected $status responses unavailable (valid JSON: $validJson)',
    async ({ status, validJson }) => {
      const fetchMock = global.fetch as ReturnType<typeof vi.fn>
      fetchMock.mockImplementation(async (input: RequestInfo | URL) => String(input).endsWith('/history')
        ? { ok: true, json: async () => ({ history: [] }) }
        : { ok: false, status, json: async () => {
            if (!validJson) throw new SyntaxError('Private server detail')
            return { error: 'Private server detail' }
          } })
      render(<StudentAssignmentEditor classroomId="classroom-1" assignmentId="assignment-1" variant="embedded" />)
      await screen.findByRole('heading', { name: 'Assignment unavailable' })
      expect(screen.getByRole('alert')).toHaveTextContent('This assignment is unavailable.')
      expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
      expect(screen.queryByText('Private server detail')).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Back to assignments' })).toBeInTheDocument()
    },
  )

  it('ignores a retry response after the standalone assignment identity changes', async () => {
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    let resolveStale!: (response: any) => void
    let firstReads = 0
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/history')) return Promise.resolve({ ok: true, json: async () => ({ history: [] }) })
      if (url.endsWith('/assignment-2')) return Promise.resolve({ ok: true, json: async () => ({ assignment: { ...makeAssignment(), id: 'assignment-2', title: 'Second assignment' }, doc: null }) })
      firstReads += 1
      if (firstReads === 1) return Promise.resolve({ ok: false, status: 503, json: async () => ({}) })
      return new Promise((resolve) => { resolveStale = resolve })
    })
    const { rerender } = render(<StudentAssignmentEditor classroomId="classroom-1" assignmentId="assignment-1" />)
    await screen.findByRole('button', { name: 'Try again' })
    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }))
    rerender(<StudentAssignmentEditor classroomId="classroom-1" assignmentId="assignment-2" />)
    await screen.findAllByText('Second assignment')
    await act(async () => { resolveStale({ ok: true, json: async () => ({ assignment: makeAssignment(), doc: makeDoc() }) }) })
    expect(screen.getAllByText('Second assignment')).toHaveLength(2)
    expect(screen.queryByText('Your response')).not.toBeInTheDocument()
    expect(screen.getByTestId('editor-content')).not.toHaveTextContent('Older saved answer')
  })

  it('keeps the current draft unsubmitted when its pre-submit save fails', async () => {
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    let saveAttempts = 0
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)

      if (url.endsWith('/history')) {
        return { ok: true, json: async () => ({ history: [] }) }
      }

      if (
        url.endsWith('/assignment-docs/assignment-1')
        && (!init?.method || init.method === 'GET')
      ) {
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(),
            doc: makeDoc(),
            feedback_entries: [],
            submission_requirements: [],
            submission_artifacts: [],
            wasFirstView: false,
          }),
        }
      }

      if (url.endsWith('/assignment-docs/assignment-1') && init?.method === 'PATCH') {
        saveAttempts += 1
        if (saveAttempts === 1) {
          return { ok: false, json: async () => ({ error: 'Save service unavailable' }) }
        }

        return {
          ok: true,
          json: async () => ({
            doc: { ...makeDoc(), content: latestDraft },
            historyEntry: null,
          }),
        }
      }

      if (url.endsWith('/assignment-docs/assignment-1/submit')) {
        return {
          ok: true,
          json: async () => ({
            doc: { ...makeDoc(), content: latestDraft, is_submitted: true },
            pal_delivery: 'delivered',
          }),
        }
      }

      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    const ref = createRef<StudentAssignmentEditorHandle>()
    const user = userEvent.setup()
    render(
      <StudentAssignmentEditor
        ref={ref}
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )

    await screen.findByText('Your response')
    expect(screen.getByTestId('editor-assignment-doc-id')).toHaveTextContent('doc-1')
    await user.click(screen.getByRole('button', { name: 'Edit response' }))

    await act(async () => {
      await ref.current?.submit()
    })

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/assignment-docs/assignment-1',
      expect.objectContaining({ method: 'PATCH' }),
    )
    expect(fetchMock).not.toHaveBeenCalledWith(
      '/api/assignment-docs/assignment-1/submit',
      expect.anything(),
    )
    expect(screen.getByTestId('editor-content')).toHaveTextContent('Latest unsaved answer')
    const saveStatus = screen.getByTestId('assignment-save-status')
    expect(saveStatus).toHaveTextContent('Unsaved')
    expect(saveStatus).toHaveAttribute('role', 'status')
    expect(saveStatus).toHaveAttribute('aria-live', 'polite')
    expect(saveStatus).toHaveAttribute('aria-atomic', 'true')
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/not submitted.*try again/i)
    })

    await act(async () => {
      await ref.current?.submit()
    })

    expect(saveAttempts).toBe(2)
    expect(fetchMock.mock.calls.filter(([input]) => String(input).endsWith('/submit'))).toHaveLength(1)
    await waitFor(() => {
      expect(ref.current?.isSubmitted).toBe(true)
    })
    expect(screen.getByTestId('editor-content')).toHaveTextContent('Latest unsaved answer')
    expect(screen.queryByText(/not submitted.*try again/i)).not.toBeInTheDocument()
    expect(notifyImmediatePalDeliveryMock).toHaveBeenCalledWith('delivered', 'classroom-1')
  })

  it('submits the pending editor snapshot before React rerenders', async () => {
    const patchBodies: any[] = []
    const submitBodies: any[] = []
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) return { ok: true, json: async () => ({ history: [] }) }
      if (
        url.endsWith('/assignment-docs/assignment-1')
        && (!init?.method || init.method === 'GET')
      ) {
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(),
            doc: makeDoc(),
            feedback_entries: [],
            submission_requirements: [],
            submission_artifacts: [],
            wasFirstView: false,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1') && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body))
        patchBodies.push(body)
        return {
          ok: true,
          json: async () => ({
            doc: { ...makeDoc(), content: body.content, updated_at: '2026-07-01T12:01:00.000Z' },
            historyEntry: null,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1/submit')) {
        const body = JSON.parse(String(init?.body))
        submitBodies.push(body)
        return {
          ok: true,
          json: async () => ({
            doc: { ...makeDoc(), content: body.content, is_submitted: true, updated_at: '2026-07-01T12:02:00.000Z' },
          }),
        }
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    const ref = createRef<StudentAssignmentEditorHandle>()
    render(
      <StudentAssignmentEditor
        ref={ref}
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )
    await screen.findByText('Your response')

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Edit response' }))
      await ref.current?.submit()
    })

    expect(patchBodies[0]?.content).toEqual(latestDraft)
    expect(submitBodies[0]?.content).toEqual(latestDraft)
    expect(window.localStorage.getItem('assignment-draft:student-1:assignment-1')).toBeNull()
  })

  it('does not treat JSONB key reordering as newer local edits after an achievement delivery', async () => {
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) return { ok: true, json: async () => ({ history: [] }) }
      if (url.endsWith('/assignment-docs/assignment-1') && !init?.method) {
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(),
            doc: makeDoc(),
            feedback_entries: [],
            submission_requirements: [],
            submission_artifacts: [],
            wasFirstView: false,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1') && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body))
        return {
          ok: true,
          json: async () => ({
            doc: { ...makeDoc(), content: body.content, updated_at: '2026-07-01T12:01:00.000Z' },
            historyEntry: null,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1/submit')) {
        return {
          ok: true,
          json: async () => ({
            doc: {
              ...makeDoc(),
              content: {
                content: [{
                  content: [{ text: 'Latest unsaved answer', type: 'text' }],
                  type: 'paragraph',
                }],
                type: 'doc',
              },
              is_submitted: true,
              submitted_at: '2026-07-01T12:02:00.000Z',
              updated_at: '2026-07-01T12:02:00.000Z',
            },
            pal_delivery: 'delivered',
          }),
        }
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    const ref = createRef<StudentAssignmentEditorHandle>()
    const user = userEvent.setup()
    render(
      <StudentAssignmentEditor
        ref={ref}
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )
    await screen.findByText('Your response')
    await user.click(screen.getByRole('button', { name: 'Edit response' }))

    await act(async () => {
      await ref.current?.submit()
    })

    expect(ref.current?.isSubmitted).toBe(true)
    expect(notifyImmediatePalDeliveryMock).toHaveBeenCalledWith('delivered', 'classroom-1')
    expect(screen.queryByText(/newer local edits/i)).not.toBeInTheDocument()
    expect(window.localStorage.getItem('assignment-draft:student-1:assignment-1')).toBeNull()
  })

  it.each(['managed metadata recovery', 'external null defaults', 'same-origin absolute ID URL', 'protected path URL', 'legacy public Storage URL'])('accepts submitted %s without preserving a duplicate local draft', async (repair) => {
    const imageId = '11111111-1111-4111-8111-111111111111'
    const storagePath = 'student-1/assignment-1/evidence.png'
    const protectedSrc = `/api/storage/submission-images?object_id=${imageId}`
    const sources: Record<string, string> = {
      'same-origin absolute ID URL': `${window.location.origin}${protectedSrc}`,
      'protected path URL': `/api/storage/submission-images?path=${encodeURIComponent(storagePath)}`,
      'legacy public Storage URL': `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/submission-images/${storagePath}`,
    }
    const imageAttrs = repair === 'external null defaults'
      ? { src: 'https://example.com/evidence.png', managed_object_id: null, storage_bucket: null, storage_path: null, alt: 'Evidence' }
      : { src: sources[repair] ?? protectedSrc, ...(repair === 'managed metadata recovery' ? { managed_object_id: imageId } : {}), alt: 'Evidence' }
    const repairedAttrs = repair === 'external null defaults'
      ? { src: imageAttrs.src, alt: imageAttrs.alt }
      : { src: protectedSrc, managed_object_id: imageId, alt: 'Evidence', storage_bucket: 'submission-images', storage_path: storagePath }
    const localContent = { ...latestDraft, content: [...latestDraft.content, { type: 'image', attrs: imageAttrs }] }
    const submittedContent = { ...latestDraft, content: [...latestDraft.content, { type: 'image', attrs: repairedAttrs }] }
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) return { ok: true, json: async () => ({ history: [] }) }
      if (url.endsWith('/submit')) {
        expect(JSON.parse(String(init?.body)).content).toEqual(localContent)
        return { ok: true, json: async () => ({ doc: {
          ...makeDoc(), content: submittedContent, is_submitted: true,
          submitted_at: '2026-07-01T12:02:00.000Z', updated_at: '2026-07-01T12:02:00.000Z',
        } }) }
      }
      if (url.endsWith('/assignment-docs/assignment-1')) {
        if (init?.method === 'PATCH') {
          return { ok: true, json: async () => ({ doc: { ...makeDoc(), content: localContent }, historyEntry: null }) }
        }
        return { ok: true, json: async () => ({ assignment: makeAssignment(), doc: { ...makeDoc(), content: localContent } }) }
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })
    const ref = createRef<StudentAssignmentEditorHandle>()
    render(<StudentAssignmentEditor ref={ref} classroomId="classroom-1" assignmentId="assignment-1" variant="embedded" />)
    await screen.findByText('Your response')

    await act(async () => { await ref.current?.submit() })

    expect(ref.current?.isSubmitted).toBe(true)
    expect(screen.queryByText(/newer local edits|local draft is preserved/i)).not.toBeInTheDocument()
    expect(window.localStorage.getItem('assignment-draft:student-1:assignment-1')).toBeNull()
    expect(window.sessionStorage.getItem('assignment-draft:student-1:assignment-1')).toBeNull()
  })

  it('preserves an edit made while submit reconciliation is in flight', async () => {
    let docReads = 0
    let rejectSubmit: ((error: Error) => void) | undefined
    const submitResponse = new Promise<never>((_, reject) => {
      rejectSubmit = reject
    })
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) return { ok: true, json: async () => ({ history: [] }) }
      if (
        url.endsWith('/assignment-docs/assignment-1')
        && (!init?.method || init.method === 'GET')
      ) {
        docReads += 1
        const submitted = docReads > 1
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(),
            doc: {
              ...makeDoc(),
              content: submitted ? latestDraft : savedDraft,
              is_submitted: submitted,
              submitted_at: submitted ? '2026-07-01T12:02:00.000Z' : null,
              updated_at: submitted ? '2026-07-01T12:02:00.000Z' : makeDoc().updated_at,
            },
            feedback_entries: [],
            submission_requirements: [],
            submission_artifacts: [],
            wasFirstView: false,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1') && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body))
        return {
          ok: true,
          json: async () => ({
            doc: { ...makeDoc(), content: body.content, updated_at: '2026-07-01T12:01:00.000Z' },
            historyEntry: null,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1/submit')) return submitResponse
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    const ref = createRef<StudentAssignmentEditorHandle>()
    const user = userEvent.setup()
    render(
      <StudentAssignmentEditor
        ref={ref}
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )
    await screen.findByText('Your response')
    await user.click(screen.getByRole('button', { name: 'Edit response' }))

    let submission: Promise<void> | undefined
    act(() => {
      submission = ref.current?.submit()
    })
    await waitFor(() => {
      expect(fetchMock.mock.calls.some(([input]) => String(input).endsWith('/submit'))).toBe(true)
    })
    await user.click(screen.getByRole('button', { name: 'Edit older response' }))
    rejectSubmit?.(new TypeError('submit response lost'))
    await act(async () => {
      await submission
    })

    const recovery = JSON.parse(String(window.localStorage.getItem(
      'assignment-draft:student-1:assignment-1'
    )))
    expect(recovery.content).toEqual(olderInFlightDraft)
    await waitFor(() => {
      expect(screen.getByText(/local draft is preserved/i)).toBeInTheDocument()
    })
  })

  it('bounds a hung pre-submit save and does not deadlock submission', async () => {
    const nativeSetTimeout = globalThis.setTimeout
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((callback: TimerHandler, delay?: number, ...args: any[]) => {
      if (delay === 15000) {
        queueMicrotask(() => typeof callback === 'function' && callback(...args))
        return 999 as any
      }
      return nativeSetTimeout(callback, delay, ...args)
    }) as typeof setTimeout)

    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) return { ok: true, json: async () => ({ history: [] }) }
      if (url.endsWith('/assignment-docs/assignment-1') && !init?.method) {
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(),
            doc: makeDoc(),
            feedback_entries: [],
            submission_requirements: [],
            submission_artifacts: [],
            wasFirstView: false,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1') && init?.method === 'PATCH') {
        return new Promise((_, reject) => {
          init.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'))
          })
        })
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    const ref = createRef<StudentAssignmentEditorHandle>()
    const user = userEvent.setup()
    render(
      <StudentAssignmentEditor
        ref={ref}
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )

    await screen.findByText('Your response')
    await user.click(screen.getByRole('button', { name: 'Edit response' }))
    await act(async () => {
      await ref.current?.submit()
    })

    expect(screen.getByRole('alert')).toHaveTextContent(/timed out.*try again/i)
    expect(fetchMock.mock.calls.some(([input]) => String(input).endsWith('/submit'))).toBe(false)
  })

  it('waits for an older autosave before saving and submitting the latest draft', async () => {
    let resolveOlderSave: ((response: any) => void) | undefined
    const olderSaveResponse = new Promise<any>((resolve) => {
      resolveOlderSave = resolve
    })
    let resolveLatestSave: ((response: any) => void) | undefined
    const latestSaveResponse = new Promise<any>((resolve) => {
      resolveLatestSave = resolve
    })
    let latestSaveAttempts = 0
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>

    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)

      if (url.endsWith('/history')) {
        return { ok: true, json: async () => ({ history: [] }) }
      }

      if (url.endsWith('/assignment-docs/assignment-1') && !init?.method) {
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(),
            doc: makeDoc(),
            feedback_entries: [],
            submission_requirements: [],
            submission_artifacts: [],
            wasFirstView: false,
          }),
        }
      }

      if (url.endsWith('/assignment-docs/assignment-1') && init?.method === 'PATCH') {
        const requestContent = JSON.parse(String(init.body)).content
        if (JSON.stringify(requestContent) === JSON.stringify(olderInFlightDraft)) {
          return olderSaveResponse
        }

        latestSaveAttempts += 1
        if (latestSaveAttempts === 1) {
          return latestSaveResponse
        }

        return {
          ok: true,
          json: async () => ({
            doc: { ...makeDoc(), content: requestContent },
            historyEntry: null,
          }),
        }
      }

      if (url.endsWith('/assignment-docs/assignment-1/submit')) {
        return {
          ok: true,
          json: async () => ({ doc: { ...makeDoc(), content: latestDraft, is_submitted: true } }),
        }
      }

      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    const ref = createRef<StudentAssignmentEditorHandle>()
    const user = userEvent.setup()
    render(
      <StudentAssignmentEditor
        ref={ref}
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )

    await screen.findByText('Your response')
    await user.click(screen.getByRole('button', { name: 'Edit older response' }))
    await user.click(screen.getByRole('button', { name: 'Blur response' }))
    await waitFor(() => {
      expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'PATCH')).toHaveLength(1)
    })

    await user.click(screen.getByRole('button', { name: 'Edit response' }))
    await user.click(screen.getByRole('button', { name: 'Record keystroke' }))
    let submitPromise: Promise<void> | undefined
    await act(async () => {
      submitPromise = ref.current?.submit()
      await Promise.resolve()
    })

    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'PATCH')).toHaveLength(1)
    expect(fetchMock.mock.calls.filter(([input]) => String(input).endsWith('/submit'))).toHaveLength(0)

    resolveOlderSave?.({
      ok: true,
      json: async () => ({
        doc: { ...makeDoc(), content: olderInFlightDraft },
        historyEntry: null,
      }),
    })

    await waitFor(() => {
      expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'PATCH')).toHaveLength(2)
    })
    expect(fetchMock.mock.calls.filter(([input]) => String(input).endsWith('/submit'))).toHaveLength(0)

    resolveLatestSave?.({
      ok: false,
      json: async () => ({ error: 'Latest save failed' }),
    })

    await act(async () => {
      await submitPromise
    })

    expect(fetchMock.mock.calls.filter(([input]) => String(input).endsWith('/submit'))).toHaveLength(0)
    expect(screen.getByRole('alert')).toHaveTextContent(/not submitted.*try again/i)

    await act(async () => {
      await ref.current?.submit()
    })

    const patchCalls = fetchMock.mock.calls.filter(([, init]) => init?.method === 'PATCH')
    expect(patchCalls).toHaveLength(3)
    expect(JSON.parse(String(patchCalls[2]?.[1]?.body)).content).toEqual(latestDraft)
    expect(JSON.parse(String(patchCalls[2]?.[1]?.body)).keystroke_count).toBe(1)
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/assignment-docs/assignment-1/submit',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          content: latestDraft,
          expected_updated_at: '2026-07-01T12:00:00.000Z',
          allow_missing_attachments: false,
          acknowledged_missing_attachment_ids: [],
        }),
      }),
    )
  })

  it('waits for an older autosave before submitting a draft reverted to the prior saved content', async () => {
    let resolveOlderSave: ((response: any) => void) | undefined
    const olderSaveResponse = new Promise<any>((resolve) => {
      resolveOlderSave = resolve
    })
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)

      if (url.endsWith('/history')) {
        return { ok: true, json: async () => ({ history: [] }) }
      }
      if (url.endsWith('/assignment-docs/assignment-1') && !init?.method) {
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(),
            doc: makeDoc(),
            feedback_entries: [],
            submission_requirements: [],
            submission_artifacts: [],
            wasFirstView: false,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1') && init?.method === 'PATCH') {
        const requestContent = JSON.parse(String(init.body)).content
        if (JSON.stringify(requestContent) === JSON.stringify(olderInFlightDraft)) {
          return olderSaveResponse
        }
        return {
          ok: true,
          json: async () => ({ doc: { ...makeDoc(), content: requestContent }, historyEntry: null }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1/submit')) {
        return {
          ok: true,
          json: async () => ({ doc: { ...makeDoc(), content: savedDraft, is_submitted: true } }),
        }
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    const ref = createRef<StudentAssignmentEditorHandle>()
    const user = userEvent.setup()
    render(
      <StudentAssignmentEditor
        ref={ref}
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )

    await screen.findByText('Your response')
    await user.click(screen.getByRole('button', { name: 'Edit older response' }))
    await user.click(screen.getByRole('button', { name: 'Blur response' }))
    await waitFor(() => {
      expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'PATCH')).toHaveLength(1)
    })
    await user.click(screen.getByRole('button', { name: 'Revert response' }))

    let submitPromise: Promise<void> | undefined
    await act(async () => {
      submitPromise = ref.current?.submit()
      await Promise.resolve()
    })

    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'PATCH')).toHaveLength(1)
    expect(fetchMock.mock.calls.filter(([input]) => String(input).endsWith('/submit'))).toHaveLength(0)

    resolveOlderSave?.({
      ok: true,
      json: async () => ({ doc: { ...makeDoc(), content: olderInFlightDraft }, historyEntry: null }),
    })
    await act(async () => {
      await submitPromise
    })

    const patchCalls = fetchMock.mock.calls.filter(([, init]) => init?.method === 'PATCH')
    expect(patchCalls).toHaveLength(2)
    expect(JSON.parse(String(patchCalls[1]?.[1]?.body)).content).toEqual(savedDraft)
    expect(fetchMock.mock.calls.filter(([input]) => String(input).endsWith('/submit'))).toHaveLength(1)
  })

  it('flushes the latest unsaved draft when the editor unmounts', async () => {
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)

      if (url.endsWith('/history')) {
        return { ok: true, json: async () => ({ history: [] }) }
      }
      if (url.endsWith('/assignment-docs/assignment-1') && !init?.method) {
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(),
            doc: makeDoc(),
            feedback_entries: [],
            submission_requirements: [],
            submission_artifacts: [],
            wasFirstView: false,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1') && init?.method === 'PATCH') {
        const requestContent = JSON.parse(String(init.body)).content
        return {
          ok: true,
          json: async () => ({ doc: { ...makeDoc(), content: requestContent }, historyEntry: null }),
        }
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    const user = userEvent.setup()
    const { unmount } = render(
      <StudentAssignmentEditor
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )

    await screen.findByText('Your response')
    await user.click(screen.getByRole('button', { name: 'Edit response' }))
    unmount()

    await waitFor(() => {
      const patchCalls = fetchMock.mock.calls.filter(([, init]) => init?.method === 'PATCH')
      expect(patchCalls).toHaveLength(1)
      expect(JSON.parse(String(patchCalls[0]?.[1]?.body)).content).toEqual(latestDraft)
    })
  })

  it('flushes metrics-only activity when the editor unmounts', async () => {
    const patchBodies: any[] = []
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) return { ok: true, json: async () => ({ history: [] }) }
      if (url.endsWith('/assignment-docs/assignment-1') && !init?.method) {
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(),
            doc: makeDoc(),
            feedback_entries: [],
            submission_requirements: [],
            submission_artifacts: [],
            wasFirstView: false,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1') && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body))
        patchBodies.push(body)
        return {
          ok: true,
          json: async () => ({ doc: { ...makeDoc(), content: body.content }, historyEntry: null }),
        }
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    const user = userEvent.setup()
    const { unmount } = render(
      <StudentAssignmentEditor
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )

    await screen.findByText('Your response')
    await user.click(screen.getByRole('button', { name: 'Record keystroke' }))
    unmount()

    await waitFor(() => expect(patchBodies).toHaveLength(1))
    expect(patchBodies[0]).toEqual(expect.objectContaining({
      content: savedDraft,
      keystroke_count: 1,
    }))
  })

  it('keeps newer edits unsaved when an older in-flight save completes', async () => {
    let resolveOlderSave: ((response: any) => void) | undefined
    const olderSaveResponse = new Promise<any>((resolve) => {
      resolveOlderSave = resolve
    })
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) {
        return { ok: true, json: async () => ({ history: [] }) }
      }
      if (url.endsWith('/assignment-docs/assignment-1') && !init?.method) {
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(),
            doc: makeDoc(),
            feedback_entries: [],
            submission_requirements: [],
            submission_artifacts: [],
            wasFirstView: false,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1') && init?.method === 'PATCH') {
        const requestContent = JSON.parse(String(init.body)).content
        if (JSON.stringify(requestContent) === JSON.stringify(olderInFlightDraft)) {
          return olderSaveResponse
        }
        return {
          ok: true,
          json: async () => ({ doc: { ...makeDoc(), content: requestContent }, historyEntry: null }),
        }
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    const user = userEvent.setup()
    render(
      <StudentAssignmentEditor
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )

    await screen.findByText('Your response')
    await user.click(screen.getByRole('button', { name: 'Edit older response' }))
    await user.click(screen.getByRole('button', { name: 'Blur response' }))
    await waitFor(() => {
      expect(screen.getByText('Saving…')).toBeInTheDocument()
    })
    await user.click(screen.getByRole('button', { name: 'Edit response' }))

    resolveOlderSave?.({
      ok: true,
      json: async () => ({ doc: { ...makeDoc(), content: olderInFlightDraft }, historyEntry: null }),
    })

    await waitFor(() => {
      expect(screen.getByText('Unsaved')).toBeInTheDocument()
    })
    expect(screen.getByTestId('editor-content')).toHaveTextContent('Latest unsaved answer')
  })

  it('records input metrics when edits return to the already saved content', async () => {
    const patchBodies: any[] = []
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) return { ok: true, json: async () => ({ history: [] }) }
      if (url.endsWith('/assignment-docs/assignment-1') && !init?.method) {
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(),
            doc: makeDoc(),
            feedback_entries: [],
            submission_requirements: [],
            submission_artifacts: [],
            wasFirstView: false,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1') && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body))
        patchBodies.push(body)
        return {
          ok: true,
          json: async () => ({
            doc: { ...makeDoc(), content: body.content, updated_at: '2026-07-01T12:01:00.000Z' },
            historyEntry: null,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1/submit')) {
        return {
          ok: true,
          json: async () => ({ doc: { ...makeDoc(), is_submitted: true } }),
        }
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    const ref = createRef<StudentAssignmentEditorHandle>()
    const user = userEvent.setup()
    render(
      <StudentAssignmentEditor
        ref={ref}
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )

    await screen.findByText('Your response')
    await user.click(screen.getByRole('button', { name: 'Record keystroke' }))
    await user.click(screen.getByRole('button', { name: 'Edit response' }))
    await user.click(screen.getByRole('button', { name: 'Revert response' }))
    await act(async () => {
      await ref.current?.submit()
    })

    expect(patchBodies).toHaveLength(1)
    expect(patchBodies[0]).toEqual(expect.objectContaining({
      content: savedDraft,
      keystroke_count: 1,
    }))
  })

  it('reuses an ambiguous save sequence when retrying the same content and metrics', async () => {
    const nativeSetTimeout = globalThis.setTimeout
    let saveTimeoutCount = 0
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((callback: TimerHandler, delay?: number, ...args: any[]) => {
      if (delay === 15000 && saveTimeoutCount++ === 0) {
        queueMicrotask(() => typeof callback === 'function' && callback(...args))
        return 999 as any
      }
      return nativeSetTimeout(callback, delay, ...args)
    }) as typeof setTimeout)

    const patchBodies: any[] = []
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) return { ok: true, json: async () => ({ history: [] }) }
      if (url.endsWith('/assignment-docs/assignment-1') && !init?.method) {
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(),
            doc: makeDoc(),
            feedback_entries: [],
            submission_requirements: [],
            submission_artifacts: [],
            wasFirstView: false,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1') && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body))
        patchBodies.push(body)
        if (patchBodies.length === 1) {
          return new Promise((_, reject) => {
            init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
          })
        }
        return {
          ok: true,
          json: async () => ({
            doc: { ...makeDoc(), content: body.content, updated_at: '2026-07-01T12:01:00.000Z' },
            historyEntry: null,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1/submit')) {
        return {
          ok: true,
          json: async () => ({ doc: { ...makeDoc(), content: latestDraft, is_submitted: true } }),
        }
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    const ref = createRef<StudentAssignmentEditorHandle>()
    const user = userEvent.setup()
    render(
      <StudentAssignmentEditor
        ref={ref}
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )

    await screen.findByText('Your response')
    await user.click(screen.getByRole('button', { name: 'Record keystroke' }))
    await user.click(screen.getByRole('button', { name: 'Edit response' }))
    await act(async () => { await ref.current?.submit() })
    await act(async () => { await ref.current?.submit() })

    expect(patchBodies).toHaveLength(2)
    expect(patchBodies[0].save_sequence).toBe(1)
    expect(patchBodies[1].save_sequence).toBe(1)
    expect(patchBodies[1].keystroke_count).toBe(1)
    expect(patchBodies[1].metric_session_id).toBe(patchBodies[0].metric_session_id)
  })

  it('retires an ambiguous attempt after a definitive revision conflict', async () => {
    let docReads = 0
    const patchBodies: any[] = []
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) return { ok: true, json: async () => ({ history: [] }) }
      if (url.endsWith('/assignment-docs/assignment-1') && !init?.method) {
        docReads += 1
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(),
            doc: {
              ...makeDoc(),
              content: docReads > 1 ? latestDraft : savedDraft,
              updated_at: docReads > 1 ? '2026-07-01T12:01:00.000Z' : makeDoc().updated_at,
            },
            feedback_entries: [], submission_requirements: [], submission_artifacts: [], wasFirstView: false,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1') && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body))
        patchBodies.push(body)
        if (patchBodies.length === 1) throw new TypeError('connection reset')
        if (patchBodies.length === 2) {
          return {
            ok: false,
            status: 409,
            json: async () => ({ error: 'This draft changed elsewhere.' }),
          }
        }
        return {
          ok: true,
          json: async () => ({
            doc: { ...makeDoc(), content: body.content, updated_at: '2026-07-01T12:02:00.000Z' },
            historyEntry: null,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1/submit')) {
        return { ok: true, json: async () => ({ doc: { ...makeDoc(), content: latestDraft, is_submitted: true } }) }
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    const ref = createRef<StudentAssignmentEditorHandle>()
    const user = userEvent.setup()
    render(
      <StudentAssignmentEditor
        ref={ref}
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )
    await screen.findByText('Your response')
    await user.click(screen.getByRole('button', { name: 'Record keystroke' }))
    await user.click(screen.getByRole('button', { name: 'Edit response' }))
    await act(async () => { await ref.current?.submit() })
    await act(async () => { await ref.current?.submit() })
    await act(async () => { await ref.current?.submit() })

    expect(patchBodies.map((body) => body.save_sequence)).toEqual([1, 1, 2])
    expect(patchBodies.map((body) => body.expected_updated_at)).toEqual([
      makeDoc().updated_at,
      makeDoc().updated_at,
      '2026-07-01T12:01:00.000Z',
    ])
  })

  it('reuses an ambiguous save sequence after a non-abort network failure', async () => {
    const patchBodies: any[] = []
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) return { ok: true, json: async () => ({ history: [] }) }
      if (url.endsWith('/assignment-docs/assignment-1') && !init?.method) {
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(),
            doc: makeDoc(),
            feedback_entries: [],
            submission_requirements: [],
            submission_artifacts: [],
            wasFirstView: false,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1') && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body))
        patchBodies.push(body)
        if (patchBodies.length === 1) throw new TypeError('Connection closed after request upload')
        return {
          ok: true,
          json: async () => ({
            doc: { ...makeDoc(), content: body.content, updated_at: '2026-07-01T12:01:00.000Z' },
            historyEntry: null,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1/submit')) {
        return {
          ok: true,
          json: async () => ({ doc: { ...makeDoc(), content: latestDraft, is_submitted: true } }),
        }
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    const ref = createRef<StudentAssignmentEditorHandle>()
    const user = userEvent.setup()
    render(
      <StudentAssignmentEditor
        ref={ref}
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )

    await screen.findByText('Your response')
    await user.click(screen.getByRole('button', { name: 'Record keystroke' }))
    await user.click(screen.getByRole('button', { name: 'Edit response' }))
    await act(async () => { await ref.current?.submit() })
    const persistedAttempt = JSON.parse(String(window.localStorage.getItem(
      'assignment-draft:student-1:assignment-1'
    ))).pending_save
    await act(async () => { await ref.current?.submit() })

    expect(patchBodies.map((body) => body.save_sequence)).toEqual([1, 1])
    expect(patchBodies[1]).toEqual(patchBodies[0])
    expect(persistedAttempt).toEqual(expect.objectContaining({
      sequence: 1,
      keystrokeCount: 1,
      expectedUpdatedAt: makeDoc().updated_at,
    }))
    expect(patchBodies[1].keystroke_count).toBe(1)
    expect(patchBodies[1].metric_session_id).toBe(patchBodies[0].metric_session_id)
  })

  it('preserves the immutable save identity across a transient HTTP failure', async () => {
    const patchBodies: any[] = []
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) return { ok: true, json: async () => ({ history: [] }) }
      if (url.endsWith('/assignment-docs/assignment-1') && !init?.method) {
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(), doc: makeDoc(), feedback_entries: [],
            submission_requirements: [], submission_artifacts: [], wasFirstView: false,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1') && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body))
        patchBodies.push(body)
        if (patchBodies.length === 1) {
          return { ok: false, status: 503, json: async () => ({ error: 'Gateway unavailable' }) }
        }
        return {
          ok: true,
          json: async () => ({
            doc: { ...makeDoc(), content: body.content, updated_at: '2026-07-01T12:01:00.000Z' },
            historyEntry: null,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1/submit')) {
        return { ok: true, json: async () => ({ doc: { ...makeDoc(), content: latestDraft, is_submitted: true } }) }
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    const ref = createRef<StudentAssignmentEditorHandle>()
    const user = userEvent.setup()
    render(
      <StudentAssignmentEditor
        ref={ref}
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )
    await screen.findByText('Your response')
    await user.click(screen.getByRole('button', { name: 'Record keystroke' }))
    await user.click(screen.getByRole('button', { name: 'Edit response' }))
    await act(async () => { await ref.current?.submit() })
    await act(async () => { await ref.current?.submit() })

    expect(patchBodies).toHaveLength(2)
    expect(patchBodies[1]).toEqual(patchBodies[0])
  })

  it('stops submission when an ambiguous save committed before another editor save', async () => {
    let docReads = 0
    const patchBodies: any[] = []
    const submit = vi.fn()
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) return { ok: true, json: async () => ({ history: [] }) }
      if (url.endsWith('/assignment-docs/assignment-1') && !init?.method) {
        docReads += 1
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(),
            doc: {
              ...makeDoc(),
              content: docReads === 1 ? savedDraft : olderInFlightDraft,
              updated_at: docReads === 1
                ? makeDoc().updated_at
                : '2026-07-01T12:02:00.000Z',
            },
            feedback_entries: [],
            submission_requirements: [],
            submission_artifacts: [],
            wasFirstView: false,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1') && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body))
        patchBodies.push(body)
        if (patchBodies.length === 1) throw new TypeError('Connection closed after commit')
        return {
          ok: false,
          status: 409,
          json: async () => ({
            error: 'This save completed, but a newer saved version now exists.',
            error_code: 'assignment_doc_save_replayed',
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1/submit')) {
        submit()
        return { ok: true, json: async () => ({ doc: makeDoc() }) }
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    const ref = createRef<StudentAssignmentEditorHandle>()
    const user = userEvent.setup()
    render(
      <StudentAssignmentEditor
        ref={ref}
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )

    await screen.findByText('Your response')
    await user.click(screen.getByRole('button', { name: 'Record keystroke' }))
    await user.click(screen.getByRole('button', { name: 'Edit response' }))
    await act(async () => { await ref.current?.submit() })
    await act(async () => { await ref.current?.submit() })

    expect(patchBodies.map((body) => body.save_sequence)).toEqual([1, 1])
    expect(submit).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent(/newer saved version exists.*review/i)
  })

  it('preserves a newer in-memory draft when an older save conflicts', async () => {
    let resolveOlderSave: ((response: any) => void) | undefined
    const olderSaveResponse = new Promise<any>((resolve) => {
      resolveOlderSave = resolve
    })
    let docReads = 0
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) return { ok: true, json: async () => ({ history: [] }) }
      if (url.endsWith('/assignment-docs/assignment-1') && !init?.method) {
        docReads += 1
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(),
            doc: {
              ...makeDoc(),
              content: docReads === 1 ? savedDraft : olderInFlightDraft,
              updated_at: docReads === 1
                ? makeDoc().updated_at
                : '2026-07-01T12:01:00.000Z',
            },
            feedback_entries: [],
            submission_requirements: [],
            submission_artifacts: [],
            wasFirstView: false,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1') && init?.method === 'PATCH') {
        return olderSaveResponse
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    const user = userEvent.setup()
    render(
      <StudentAssignmentEditor
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )

    await screen.findByText('Your response')
    await user.click(screen.getByRole('button', { name: 'Edit older response' }))
    await user.click(screen.getByRole('button', { name: 'Blur response' }))
    await screen.findByText('Saving…')
    await user.click(screen.getByRole('button', { name: 'Edit response' }))

    resolveOlderSave?.({
      ok: false,
      status: 409,
      json: async () => ({ error: 'This draft changed elsewhere before the save completed.' }),
    })

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('changed elsewhere')
    })
    expect(screen.getByTestId('editor-content')).toHaveTextContent('Latest unsaved answer')
    expect(screen.getByText('Unsaved')).toBeInTheDocument()
    const recovery = JSON.parse(String(window.localStorage.getItem(
      'assignment-draft:student-1:assignment-1'
    )))
    expect(recovery.content).toEqual(latestDraft)
  })

  it('preserves edits that arrive while a successful submission is in flight', async () => {
    let resolveSubmit: ((response: any) => void) | undefined
    const submitResponse = new Promise<any>((resolve) => {
      resolveSubmit = resolve
    })
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) return { ok: true, json: async () => ({ history: [] }) }
      if (url.endsWith('/assignment-docs/assignment-1') && !init?.method) {
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(),
            doc: makeDoc(),
            feedback_entries: [],
            submission_requirements: [],
            submission_artifacts: [],
            wasFirstView: false,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1') && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body))
        return {
          ok: true,
          json: async () => ({
            doc: {
              ...makeDoc(),
              content: body.content,
              updated_at: '2026-07-01T12:01:00.000Z',
            },
            historyEntry: null,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1/submit')) return submitResponse
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    const ref = createRef<StudentAssignmentEditorHandle>()
    const user = userEvent.setup()
    render(
      <StudentAssignmentEditor
        ref={ref}
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )

    await screen.findByText('Your response')
    await user.click(screen.getByRole('button', { name: 'Edit response' }))
    let submitPromise: Promise<void> | undefined
    await act(async () => {
      submitPromise = ref.current?.submit()
      await Promise.resolve()
    })
    await waitFor(() => {
      expect(fetchMock.mock.calls.filter(([input]) => String(input).endsWith('/submit'))).toHaveLength(1)
    })

    fireEvent.click(screen.getByRole('button', { name: 'Edit older response' }))
    resolveSubmit?.({
      ok: true,
      status: 200,
      json: async () => ({
        doc: {
          ...makeDoc(),
          content: latestDraft,
          is_submitted: true,
          submitted_at: '2026-07-01T12:02:00.000Z',
          updated_at: '2026-07-01T12:02:00.000Z',
        },
      }),
    })
    await act(async () => {
      await submitPromise
    })

    expect(ref.current?.isSubmitted).toBe(true)
    expect(screen.getByTestId('editor-content')).toHaveTextContent('Latest unsaved answer')
    expect(screen.getByRole('alert')).toHaveTextContent(/newer local edits.*preserved/i)
    const recovery = JSON.parse(String(window.localStorage.getItem(
      'assignment-draft:student-1:assignment-1'
    )))
    expect(recovery.content).toEqual(olderInFlightDraft)
  })

  it('keeps a queued-save recovery draft after the earlier submission response succeeds', async () => {
    let resolveSubmit: ((response: any) => void) | undefined
    const submitResponse = new Promise<any>((resolve) => {
      resolveSubmit = resolve
    })
    let docReads = 0
    let patchCount = 0
    const submittedDoc = {
      ...makeDoc(),
      content: latestDraft,
      is_submitted: true,
      submitted_at: '2026-07-01T12:02:00.000Z',
      updated_at: '2026-07-01T12:02:00.000Z',
    }
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) return { ok: true, json: async () => ({ history: [] }) }
      if (url.endsWith('/assignment-docs/assignment-1') && !init?.method) {
        docReads += 1
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(),
            doc: docReads === 1 ? makeDoc() : submittedDoc,
            feedback_entries: [],
            submission_requirements: [],
            submission_artifacts: [],
            wasFirstView: false,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1') && init?.method === 'PATCH') {
        patchCount += 1
        const body = JSON.parse(String(init.body))
        if (patchCount === 1) {
          return {
            ok: true,
            json: async () => ({
              doc: {
                ...makeDoc(),
                content: body.content,
                updated_at: '2026-07-01T12:01:00.000Z',
              },
              historyEntry: null,
            }),
          }
        }
        return {
          ok: false,
          status: 403,
          json: async () => ({ error: 'Cannot edit a submitted document' }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1/submit')) return submitResponse
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    const ref = createRef<StudentAssignmentEditorHandle>()
    const user = userEvent.setup()
    render(
      <StudentAssignmentEditor
        ref={ref}
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )

    await screen.findByText('Your response')
    await user.click(screen.getByRole('button', { name: 'Edit response' }))
    let submitPromise: Promise<void> | undefined
    await act(async () => {
      submitPromise = ref.current?.submit()
      await Promise.resolve()
    })
    await waitFor(() => {
      expect(fetchMock.mock.calls.filter(([input]) => String(input).endsWith('/submit'))).toHaveLength(1)
    })

    fireEvent.click(screen.getByRole('button', { name: 'Edit older response' }))
    fireEvent.click(screen.getByRole('button', { name: 'Blur response' }))
    await waitFor(() => expect(patchCount).toBe(2))
    await waitFor(() => expect(docReads).toBe(2))

    resolveSubmit?.({
      ok: true,
      status: 200,
      json: async () => ({ doc: submittedDoc }),
    })
    await act(async () => {
      await submitPromise
    })

    expect(ref.current?.isSubmitted).toBe(true)
    expect(screen.getByTestId('editor-content')).toHaveTextContent('Latest unsaved answer')
    const recovery = JSON.parse(String(window.localStorage.getItem(
      'assignment-draft:student-1:assignment-1'
    )))
    expect(recovery.content).toEqual(olderInFlightDraft)
  })

  it('uses a keepalive save for the latest draft on pagehide', async () => {
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) {
        return { ok: true, json: async () => ({ history: [] }) }
      }
      if (url.endsWith('/assignment-docs/assignment-1') && !init?.method) {
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(),
            doc: makeDoc(),
            feedback_entries: [],
            submission_requirements: [],
            submission_artifacts: [],
            wasFirstView: false,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1') && init?.method === 'PATCH') {
        const requestContent = JSON.parse(String(init.body)).content
        return {
          ok: true,
          json: async () => ({ doc: { ...makeDoc(), content: requestContent }, historyEntry: null }),
        }
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    const user = userEvent.setup()
    render(
      <StudentAssignmentEditor
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )

    await screen.findByText('Your response')
    await user.click(screen.getByRole('button', { name: 'Edit response' }))
    fireEvent(window, new Event('pagehide'))

    await waitFor(() => {
      expect(fetchMock.mock.calls.some(([, init]) => (
        init?.method === 'PATCH'
        && init.keepalive === true
        && JSON.parse(String(init.body)).content.content[0].content[0].text === 'Latest unsaved answer'
      ))).toBe(true)
    })
  })

  it('uses a keepalive save for metrics-only activity on pagehide', async () => {
    const patchBodies: any[] = []
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) return { ok: true, json: async () => ({ history: [] }) }
      if (url.endsWith('/assignment-docs/assignment-1') && !init?.method) {
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(),
            doc: makeDoc(),
            feedback_entries: [],
            submission_requirements: [],
            submission_artifacts: [],
            wasFirstView: false,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1') && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body))
        patchBodies.push(body)
        return {
          ok: true,
          json: async () => ({ doc: { ...makeDoc(), content: body.content }, historyEntry: null }),
        }
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    const user = userEvent.setup()
    render(
      <StudentAssignmentEditor
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )

    await screen.findByText('Your response')
    await user.click(screen.getByRole('button', { name: 'Record keystroke' }))
    fireEvent(window, new Event('pagehide'))

    await waitFor(() => expect(patchBodies).toHaveLength(1))
    expect(patchBodies[0]).toEqual(expect.objectContaining({
      content: savedDraft,
      keystroke_count: 1,
    }))
  })

  it('does not resend metrics already committed by a pagehide save', async () => {
    let docReads = 0
    const patchBodies: any[] = []
    let resolveKeepalive: ((response: any) => void) | undefined
    const keepaliveResponse = new Promise<any>((resolve) => {
      resolveKeepalive = resolve
    })
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) return { ok: true, json: async () => ({ history: [] }) }
      if (url.endsWith('/assignment-docs/assignment-1') && !init?.method) {
        docReads += 1
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(),
            doc: {
              ...makeDoc(),
              content: docReads > 1 ? latestDraft : savedDraft,
              updated_at: docReads > 1
                ? '2026-07-01T12:01:00.000Z'
                : '2026-07-01T12:00:00.000Z',
            },
            feedback_entries: [],
            submission_requirements: [],
            submission_artifacts: [],
            wasFirstView: false,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1') && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body))
        patchBodies.push(body)
        if (init.keepalive) return keepaliveResponse
        return {
          ok: true,
          json: async () => ({
            doc: {
              ...makeDoc(),
              content: body.content,
              updated_at: init.keepalive
                ? '2026-07-01T12:01:00.000Z'
                : '2026-07-01T12:02:00.000Z',
            },
            historyEntry: null,
          }),
        }
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    const user = userEvent.setup()
    render(
      <StudentAssignmentEditor
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )

    await screen.findByText('Your response')
    await user.click(screen.getByRole('button', { name: 'Record keystroke' }))
    await user.click(screen.getByRole('button', { name: 'Edit response' }))
    fireEvent(window, new Event('pagehide'))
    await waitFor(() => expect(patchBodies).toHaveLength(1))

    fireEvent(window, new Event('pageshow'))
    await waitFor(() => expect(docReads).toBe(2))
    await user.click(screen.getByRole('button', { name: 'Record keystroke' }))
    await user.click(screen.getByRole('button', { name: 'Edit older response' }))
    await user.click(screen.getByRole('button', { name: 'Blur response' }))
    await waitFor(() => expect(patchBodies).toHaveLength(2))

    expect(patchBodies[0].keystroke_count).toBe(1)
    expect(patchBodies[1].keystroke_count).toBe(2)
    expect(patchBodies[1].metric_session_id).toBe(patchBodies[0].metric_session_id)

    await act(async () => {
      resolveKeepalive?.({
        ok: true,
        json: async () => ({
          doc: {
            ...makeDoc(),
            content: latestDraft,
            updated_at: '2026-07-01T12:01:00.000Z',
          },
          historyEntry: null,
        }),
      })
      await Promise.resolve()
    })
    await user.click(screen.getByRole('button', { name: 'Record keystroke' }))
    await user.click(screen.getByRole('button', { name: 'Blur response' }))
    await waitFor(() => expect(patchBodies).toHaveLength(3))
    expect(patchBodies[2].keystroke_count).toBe(1)
  })

  it('fences all older queued saves when pagehide restores the saved draft', async () => {
    let resolveOlderSave: ((response: any) => void) | undefined
    const olderSaveResponse = new Promise<any>((resolve) => {
      resolveOlderSave = resolve
    })
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) {
        return { ok: true, json: async () => ({ history: [] }) }
      }
      if (url.endsWith('/assignment-docs/assignment-1') && !init?.method) {
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(),
            doc: makeDoc(),
            feedback_entries: [],
            submission_requirements: [],
            submission_artifacts: [],
            wasFirstView: false,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1') && init?.method === 'PATCH') {
        if (init.keepalive) {
          const body = JSON.parse(String(init.body))
          return {
            ok: true,
            json: async () => ({ doc: { ...makeDoc(), content: body.content }, historyEntry: null }),
          }
        }
        return olderSaveResponse
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    const user = userEvent.setup()
    render(
      <StudentAssignmentEditor
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )

    await screen.findByText('Your response')
    await user.click(screen.getByRole('button', { name: 'Record keystroke' }))
    await user.click(screen.getByRole('button', { name: 'Edit older response' }))
    await user.click(screen.getByRole('button', { name: 'Blur response' }))
    await screen.findByText('Saving…')
    await user.click(screen.getByRole('button', { name: 'Record keystroke' }))
    await user.click(screen.getByRole('button', { name: 'Edit response' }))
    await user.click(screen.getByRole('button', { name: 'Blur response' }))
    await user.click(screen.getByRole('button', { name: 'Revert response' }))
    fireEvent(window, new Event('pagehide'))

    await waitFor(() => {
      const keepaliveCall = fetchMock.mock.calls.find(([, init]) => init?.keepalive === true)
      expect(keepaliveCall).toBeDefined()
      const body = JSON.parse(String(keepaliveCall?.[1]?.body))
      expect(body.content).toEqual(savedDraft)
      expect(body.save_session_id).toMatch(/^[0-9a-f-]{36}$/)
      expect(body.save_sequence).toBe(2)
      expect(body.keystroke_count).toBe(2)
      const firstPatchCall = fetchMock.mock.calls.find(([, init]) => (
        init?.method === 'PATCH' && init.keepalive !== true
      ))
      const firstPatchBody = JSON.parse(String(firstPatchCall?.[1]?.body))
      expect(body.metric_session_id).toBe(firstPatchBody.metric_session_id)
      expect(body.expected_updated_at).toBe(makeDoc().updated_at)
    })

    expect(fetchMock.mock.calls.filter(([, init]) => (
      init?.method === 'PATCH' && init.keepalive !== true
    ))).toHaveLength(1)

    resolveOlderSave?.({
      ok: false,
      status: 409,
      json: async () => ({ error: 'Superseded by the pagehide save' }),
    })
  })

  it('keeps an oversized pagehide draft in durable storage instead of exceeding keepalive quota', async () => {
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) return { ok: true, json: async () => ({ history: [] }) }
      if (url.endsWith('/assignment-docs/assignment-1') && !init?.method) {
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(),
            doc: makeDoc(),
            feedback_entries: [],
            submission_requirements: [],
            submission_artifacts: [],
            wasFirstView: false,
          }),
        }
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    const user = userEvent.setup()
    render(
      <StudentAssignmentEditor
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )

    await screen.findByText('Your response')
    await user.click(screen.getByRole('button', { name: 'Edit large response' }))
    await user.click(screen.getByRole('button', { name: 'Record keystroke' }))
    fireEvent(window, new Event('pagehide'))

    expect(fetchMock.mock.calls.some(([, init]) => init?.keepalive === true)).toBe(false)
    const stored = JSON.parse(String(window.sessionStorage.getItem(
      'assignment-draft:student-1:assignment-1'
    )))
    expect(stored.content).toEqual(largeDraft)
    const durable = JSON.parse(String(window.localStorage.getItem(
      'assignment-draft:student-1:assignment-1'
    )))
    expect(durable.content).toEqual(largeDraft)
    expect(durable.keystroke_count).toBe(1)
  })

  it('recovers a durable draft after the prior tab is gone', async () => {
    window.localStorage.setItem(
      'assignment-draft:student-1:assignment-1',
      JSON.stringify({
        content: latestDraft,
        base_revision: '2026-06-30T12:00:00.000Z',
        saved_at: new Date().toISOString(),
      })
    )
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) return { ok: true, json: async () => ({ history: [] }) }
      if (url.endsWith('/assignment-docs/assignment-1') && !init?.method) {
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(),
            doc: makeDoc(),
            feedback_entries: [],
            submission_requirements: [],
            submission_artifacts: [],
            wasFirstView: false,
          }),
        }
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    render(
      <StudentAssignmentEditor
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )

    await screen.findByText('Your response')
    expect(screen.getByTestId('editor-content')).toHaveTextContent('Latest unsaved answer')
    expect(screen.getByRole('alert')).toHaveTextContent(/local draft was recovered.*review/i)
    expect(screen.getByText('Unsaved')).toBeInTheDocument()
  })

  it('replays a recovered metrics-only operation before clearing matching content', async () => {
    const pendingSave = {
      content: savedDraft,
      sessionId: '10000000-0000-4000-8000-000000000091',
      sequence: 4,
      metricSessionId: '10000000-0000-4000-8000-000000000092',
      expectedUpdatedAt: makeDoc().updated_at,
      trigger: 'blur',
      pasteWordCount: 0,
      keystrokeCount: 3,
    }
    window.localStorage.setItem('assignment-draft:student-1:assignment-1', JSON.stringify({
      draft_id: '10000000-0000-4000-8000-000000000093',
      generation: Date.now() * 1_000,
      content: savedDraft,
      base_revision: makeDoc().updated_at,
      paste_word_count: 0,
      keystroke_count: 3,
      pending_save: pendingSave,
      saved_at: new Date().toISOString(),
    }))
    const patchBodies: any[] = []
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) return { ok: true, json: async () => ({ history: [] }) }
      if (url.endsWith('/assignment-docs/assignment-1') && !init?.method) {
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(), doc: makeDoc(), feedback_entries: [],
            submission_requirements: [], submission_artifacts: [], wasFirstView: false,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1') && init?.method === 'PATCH') {
        patchBodies.push(JSON.parse(String(init.body)))
        return {
          ok: true,
          json: async () => ({
            doc: { ...makeDoc(), updated_at: '2026-07-01T12:01:00.000Z' },
            historyEntry: null,
          }),
        }
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    render(
      <StudentAssignmentEditor
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )

    await waitFor(() => expect(patchBodies).toHaveLength(1))
    expect(patchBodies[0]).toEqual(expect.objectContaining({
      save_session_id: pendingSave.sessionId,
      save_sequence: pendingSave.sequence,
      metric_session_id: pendingSave.metricSessionId,
      keystroke_count: 3,
    }))
    await screen.findByText('Saved')
    expect(window.localStorage.getItem('assignment-draft:student-1:assignment-1')).toBeNull()
  })

  it('replaces an equal-content recovered operation after a definitive conflict', async () => {
    const pendingSave = {
      content: savedDraft,
      sessionId: '10000000-0000-4000-8000-000000000081',
      sequence: 5,
      metricSessionId: '10000000-0000-4000-8000-000000000082',
      expectedUpdatedAt: makeDoc().updated_at,
      trigger: 'blur',
      pasteWordCount: 0,
      keystrokeCount: 1,
    }
    window.localStorage.setItem('assignment-draft:student-1:assignment-1', JSON.stringify({
      draft_id: '10000000-0000-4000-8000-000000000083',
      generation: Date.now() * 1_000,
      content: savedDraft,
      base_revision: makeDoc().updated_at,
      paste_word_count: 0,
      keystroke_count: 1,
      pending_save: pendingSave,
      saved_at: new Date().toISOString(),
    }))
    let docReads = 0
    const patchBodies: any[] = []
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) return { ok: true, json: async () => ({ history: [] }) }
      if (url.endsWith('/assignment-docs/assignment-1') && !init?.method) {
        docReads += 1
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(),
            doc: {
              ...makeDoc(),
              updated_at: docReads === 1
                ? makeDoc().updated_at
                : '2026-07-01T12:01:00.000Z',
            },
            feedback_entries: [],
            submission_requirements: [], submission_artifacts: [], wasFirstView: false,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1') && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body))
        patchBodies.push(body)
        if (patchBodies.length > 1) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              doc: {
                ...makeDoc(),
                updated_at: '2026-07-01T12:02:00.000Z',
              },
              historyEntry: null,
            }),
          }
        }
        return {
          ok: false,
          status: 409,
          json: async () => ({ error: 'This draft changed elsewhere.' }),
        }
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    render(
      <StudentAssignmentEditor
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )
    await waitFor(() => expect(patchBodies).toHaveLength(1))
    let replacement: any
    await waitFor(() => {
      replacement = JSON.parse(String(window.localStorage.getItem(
        'assignment-draft:student-1:assignment-1'
      )))
      expect(replacement.pending_save.sessionId).not.toBe(pendingSave.sessionId)
    })
    expect(replacement.pending_save.expectedUpdatedAt).toBe('2026-07-01T12:01:00.000Z')
    expect(replacement.pending_save.keystrokeCount).toBe(1)
    expect(replacement.pending_save.metricSessionId).toBe(pendingSave.metricSessionId)

    render(
      <StudentAssignmentEditor
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )
    await waitFor(() => expect(patchBodies).toHaveLength(2))
    expect(patchBodies[1]).toEqual(expect.objectContaining({
      save_session_id: replacement.pending_save.sessionId,
      expected_updated_at: '2026-07-01T12:01:00.000Z',
      keystroke_count: 1,
    }))
    await waitFor(() => {
      expect(window.localStorage.getItem('assignment-draft:student-1:assignment-1')).toBeNull()
    })
  })

  it('expires recovery records without a valid timestamp', async () => {
    window.localStorage.setItem('assignment-draft:student-1:assignment-1', JSON.stringify({
      content: latestDraft,
      saved_at: 'not-a-date',
    }))
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/history')) return { ok: true, json: async () => ({ history: [] }) }
      return {
        ok: true,
        json: async () => ({
          assignment: makeAssignment(), doc: makeDoc(), feedback_entries: [],
          submission_requirements: [], submission_artifacts: [], wasFirstView: false,
        }),
      }
    })

    render(
      <StudentAssignmentEditor
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )

    await screen.findByText('Your response')
    expect(screen.getByTestId('editor-content')).toHaveTextContent('Older saved answer')
    expect(window.localStorage.getItem('assignment-draft:student-1:assignment-1')).toBeNull()
  })

  it('selects the newest recovery generation across both browser stores', async () => {
    const now = Date.now()
    window.sessionStorage.setItem('assignment-draft:student-1:assignment-1', JSON.stringify({
      draft_id: '10000000-0000-4000-8000-000000000001',
      content: olderInFlightDraft,
      saved_at: new Date(now - 1_000).toISOString(),
    }))
    window.localStorage.setItem('assignment-draft:student-1:assignment-1', JSON.stringify({
      draft_id: '10000000-0000-4000-8000-000000000002',
      content: latestDraft,
      saved_at: new Date(now).toISOString(),
    }))
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) return { ok: true, json: async () => ({ history: [] }) }
      if (url.endsWith('/assignment-docs/assignment-1') && !init?.method) {
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(),
            doc: makeDoc(),
            feedback_entries: [],
            submission_requirements: [],
            submission_artifacts: [],
            wasFirstView: false,
          }),
        }
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    render(
      <StudentAssignmentEditor
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )

    await screen.findByText('Your response')
    expect(screen.getByTestId('editor-content')).toHaveTextContent('Latest unsaved answer')
  })

  it('replays a recovered operation identity without adopting it for new tab saves', async () => {
    const recoveredSessionId = '10000000-0000-4000-8000-000000000099'
    window.localStorage.setItem(
      'assignment-draft:student-1:assignment-1',
      JSON.stringify({
        draft_id: '10000000-0000-4000-8000-000000000098',
        content: latestDraft,
        base_revision: makeDoc().updated_at,
        save_session_id: recoveredSessionId,
        paste_word_count: 0,
        keystroke_count: 0,
        saved_at: new Date().toISOString(),
        pending_save: {
          content: latestDraft,
          sessionId: recoveredSessionId,
          sequence: 7,
          metricSessionId: '10000000-0000-4000-8000-000000000097',
          expectedUpdatedAt: makeDoc().updated_at,
          trigger: 'blur',
          pasteWordCount: 0,
          keystrokeCount: 0,
        },
      })
    )
    const patchBodies: any[] = []
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) return { ok: true, json: async () => ({ history: [] }) }
      if (url.endsWith('/assignment-docs/assignment-1') && !init?.method) {
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(),
            doc: makeDoc(),
            feedback_entries: [],
            submission_requirements: [],
            submission_artifacts: [],
            wasFirstView: false,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1') && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body))
        patchBodies.push(body)
        return {
          ok: true,
          json: async () => ({
            doc: { ...makeDoc(), content: body.content, updated_at: '2026-07-01T12:02:00.000Z' },
            historyEntry: null,
          }),
        }
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    const user = userEvent.setup()
    render(
      <StudentAssignmentEditor
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )

    await screen.findByText('Your response')
    await user.click(screen.getByRole('button', { name: 'Edit older response' }))
    await user.click(screen.getByRole('button', { name: 'Blur response' }))
    await waitFor(() => expect(patchBodies).toHaveLength(1))

    expect(patchBodies[0].save_session_id).not.toBe(recoveredSessionId)
    expect(patchBodies[0].metric_session_id).toBe('10000000-0000-4000-8000-000000000097')
  })

  it('ignores a recovered operation whose counters exceed the API contract', async () => {
    const recoveredSessionId = '10000000-0000-4000-8000-000000000099'
    window.localStorage.setItem(
      'assignment-draft:student-1:assignment-1',
      JSON.stringify({
        draft_id: '10000000-0000-4000-8000-000000000098',
        content: latestDraft,
        saved_at: new Date().toISOString(),
        pending_save: {
          content: latestDraft,
          sessionId: recoveredSessionId,
          sequence: 7,
          metricSessionId: '10000000-0000-4000-8000-000000000097',
          expectedUpdatedAt: makeDoc().updated_at,
          trigger: 'blur',
          pasteWordCount: 32_768,
          keystrokeCount: 0,
        },
      })
    )
    const patchBodies: any[] = []
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) return { ok: true, json: async () => ({ history: [] }) }
      if (url.endsWith('/assignment-docs/assignment-1') && !init?.method) {
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(),
            doc: makeDoc(),
            feedback_entries: [],
            submission_requirements: [],
            submission_artifacts: [],
            wasFirstView: false,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1') && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body))
        patchBodies.push(body)
        return {
          ok: true,
          json: async () => ({
            doc: { ...makeDoc(), content: body.content, updated_at: '2026-07-01T12:02:00.000Z' },
            historyEntry: null,
          }),
        }
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    const user = userEvent.setup()
    render(
      <StudentAssignmentEditor
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )

    await screen.findByText('Your response')
    await user.click(screen.getByRole('button', { name: 'Edit older response' }))
    await user.click(screen.getByRole('button', { name: 'Blur response' }))
    await waitFor(() => expect(patchBodies).toHaveLength(1))

    expect(patchBodies[0].save_session_id).not.toBe(recoveredSessionId)
    expect(patchBodies[0].metric_session_id).not.toBe('10000000-0000-4000-8000-000000000097')
  })

  it('preserves a newer recovery draft while the server document is submitted', async () => {
    window.localStorage.setItem(
      'assignment-draft:student-1:assignment-1',
      JSON.stringify({
        content: latestDraft,
        base_revision: makeDoc().updated_at,
        save_session_id: '10000000-0000-4000-8000-000000000099',
        saved_at: new Date().toISOString(),
      })
    )
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) return { ok: true, json: async () => ({ history: [] }) }
      if (url.endsWith('/assignment-docs/assignment-1') && !init?.method) {
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(),
            doc: { ...makeDoc(), is_submitted: true, submitted_at: '2026-07-01T12:01:00.000Z' },
            feedback_entries: [],
            submission_requirements: [],
            submission_artifacts: [],
            wasFirstView: false,
          }),
        }
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    render(
      <StudentAssignmentEditor
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )

    await screen.findByText('Your response')
    expect(screen.getByRole('alert')).toHaveTextContent(/local draft is preserved/i)
    expect(window.localStorage.getItem('assignment-draft:student-1:assignment-1')).not.toBeNull()
    expect(screen.getByTestId('editor-content')).toHaveTextContent('Older saved answer')
  })

  it('shows a preserved local draft when a returned submission cannot be unsubmitted', async () => {
    window.localStorage.setItem(
      'assignment-draft:student-1:assignment-1',
      JSON.stringify({
        content: latestDraft,
        base_revision: makeDoc().updated_at,
        save_session_id: '10000000-0000-4000-8000-000000000099',
        saved_at: new Date().toISOString(),
      })
    )
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) return { ok: true, json: async () => ({ history: [] }) }
      if (url.endsWith('/assignment-docs/assignment-1') && !init?.method) {
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(),
            doc: {
              ...makeDoc(),
              is_submitted: true,
              submitted_at: '2026-07-01T12:01:00.000Z',
              returned_at: '2026-07-01T12:02:00.000Z',
            },
            feedback_entries: [],
            submission_requirements: [],
            submission_artifacts: [],
            wasFirstView: false,
          }),
        }
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    render(
      <StudentAssignmentEditor
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )

    await screen.findByText('Preserved local draft')
    expect(screen.getByRole('alert')).toHaveTextContent(/preserved below for review/i)
    expect(screen.getByTestId('rich-text-viewer')).toBeInTheDocument()
  })

  it('clears matching recovery drafts from both browser stores', async () => {
    const recovery = JSON.stringify({
      content: savedDraft,
      base_revision: makeDoc().updated_at,
    })
    window.sessionStorage.setItem('assignment-draft:student-1:assignment-1', recovery)
    window.localStorage.setItem('assignment-draft:student-1:assignment-1', recovery)
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) return { ok: true, json: async () => ({ history: [] }) }
      if (url.endsWith('/assignment-docs/assignment-1') && !init?.method) {
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(),
            doc: makeDoc(),
            feedback_entries: [],
            submission_requirements: [],
            submission_artifacts: [],
            wasFirstView: false,
          }),
        }
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    render(
      <StudentAssignmentEditor
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )

    await screen.findByText('Your response')
    expect(window.sessionStorage.getItem('assignment-draft:student-1:assignment-1')).toBeNull()
    expect(window.localStorage.getItem('assignment-draft:student-1:assignment-1')).toBeNull()
  })

  it('does not clear a durable recovery draft owned by another editor session', async () => {
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) return { ok: true, json: async () => ({ history: [] }) }
      if (url.endsWith('/assignment-docs/assignment-1') && !init?.method) {
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(),
            doc: makeDoc(),
            feedback_entries: [],
            submission_requirements: [],
            submission_artifacts: [],
            wasFirstView: false,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1') && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body))
        return {
          ok: true,
          json: async () => ({
            doc: { ...makeDoc(), content: body.content, updated_at: '2026-07-01T12:01:00.000Z' },
            historyEntry: null,
          }),
        }
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    const user = userEvent.setup()
    render(
      <StudentAssignmentEditor
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )

    await screen.findByText('Your response')
    await user.click(screen.getByRole('button', { name: 'Edit response' }))
    const claimedDraft = JSON.parse(String(window.localStorage.getItem(
      'assignment-draft:student-1:assignment-1'
    )))
    const otherSessionDraft = JSON.stringify({
      content: olderInFlightDraft,
      base_revision: makeDoc().updated_at,
      save_session_id: '10000000-0000-4000-8000-000000000099',
      draft_id: '10000000-0000-4000-8000-000000000099',
      saved_at: new Date(Date.parse(claimedDraft.saved_at) + 1_000).toISOString(),
    })
    window.localStorage.setItem('assignment-draft:student-1:assignment-1', otherSessionDraft)
    await user.click(screen.getByRole('button', { name: 'Blur response' }))
    await screen.findByText('Saved')

    expect(window.localStorage.getItem('assignment-draft:student-1:assignment-1')).toBe(otherSessionDraft)
  })

  it('does not clear a newer durable draft generation from the same editor session', async () => {
    let resolveSave: ((response: any) => void) | undefined
    const saveResponse = new Promise<any>((resolve) => {
      resolveSave = resolve
    })
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) return { ok: true, json: async () => ({ history: [] }) }
      if (url.endsWith('/assignment-docs/assignment-1') && !init?.method) {
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(),
            doc: makeDoc(),
            feedback_entries: [],
            submission_requirements: [],
            submission_artifacts: [],
            wasFirstView: false,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1') && init?.method === 'PATCH') {
        return saveResponse
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    const user = userEvent.setup()
    render(
      <StudentAssignmentEditor
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )

    await screen.findByText('Your response')
    await user.click(screen.getByRole('button', { name: 'Edit response' }))
    await user.click(screen.getByRole('button', { name: 'Blur response' }))
    await waitFor(() => {
      expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'PATCH')).toHaveLength(1)
    })
    const claimedDraft = JSON.parse(String(window.localStorage.getItem(
      'assignment-draft:student-1:assignment-1'
    )))
    const newerGeneration = JSON.stringify({
      ...claimedDraft,
      draft_id: '10000000-0000-4000-8000-000000000099',
      generation: claimedDraft.generation + 1,
      content: olderInFlightDraft,
      saved_at: new Date(Date.parse(claimedDraft.saved_at) + 1_000).toISOString(),
    })
    window.localStorage.setItem('assignment-draft:student-1:assignment-1', newerGeneration)
    resolveSave?.({
      ok: true,
      json: async () => ({
        doc: { ...makeDoc(), content: latestDraft, updated_at: '2026-07-01T12:01:00.000Z' },
        historyEntry: null,
      }),
    })
    await screen.findByText('Saved')

    expect(window.localStorage.getItem('assignment-draft:student-1:assignment-1')).toBe(newerGeneration)
  })

  it('uses a fresh writer fence after remount even when tab writer state was cloned', async () => {
    const patchBodies: any[] = []
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) return { ok: true, json: async () => ({ history: [] }) }
      if (url.endsWith('/assignment-docs/assignment-1') && !init?.method) {
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(), doc: makeDoc(), feedback_entries: [],
            submission_requirements: [], submission_artifacts: [], wasFirstView: false,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1') && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body))
        patchBodies.push(body)
        return {
          ok: true,
          json: async () => ({
            doc: { ...makeDoc(), content: body.content, updated_at: `2026-07-01T12:0${patchBodies.length}:00.000Z` },
            historyEntry: null,
          }),
        }
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    const user = userEvent.setup()
    const first = render(
      <StudentAssignmentEditor
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )
    await screen.findByText('Your response')
    await user.click(screen.getByRole('button', { name: 'Edit response' }))
    await user.click(screen.getByRole('button', { name: 'Blur response' }))
    await waitFor(() => expect(patchBodies).toHaveLength(1))
    first.unmount()
    window.sessionStorage.setItem(
      'assignment-save-writer:student-1:assignment-1',
      JSON.stringify({
        session_id: patchBodies[0].save_session_id,
        sequence: patchBodies[0].save_sequence,
      })
    )

    render(
      <StudentAssignmentEditor
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )
    await screen.findByText('Your response')
    await user.click(screen.getByRole('button', { name: 'Edit older response' }))
    await user.click(screen.getByRole('button', { name: 'Blur response' }))
    await waitFor(() => expect(patchBodies).toHaveLength(2))

    expect(patchBodies[1].save_session_id).not.toBe(patchBodies[0].save_session_id)
    expect(patchBodies.map((body) => body.save_sequence)).toEqual([1, 1])
  })

  it('refreshes the saved revision after a pre-submit save conflict so retry can succeed', async () => {
    const serverDraft = {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Saved in another tab' }] }],
    }
    const revisions = {
      initial: '2026-07-01T12:00:00.000Z',
      conflict: '2026-07-01T12:02:00.000Z',
      retrySave: '2026-07-01T12:03:00.000Z',
      submitted: '2026-07-01T12:04:00.000Z',
    }
    let docGetCount = 0
    let patchCount = 0
    let submitCount = 0
    const patchBodies: any[] = []
    const submitBodies: any[] = []
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>

    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) {
        return { ok: true, json: async () => ({ history: [] }) }
      }
      if (url.endsWith('/assignment-docs/assignment-1') && !init?.method) {
        docGetCount += 1
        const refreshed = docGetCount > 1
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(),
            doc: {
              ...makeDoc(),
              content: refreshed ? serverDraft : savedDraft,
              updated_at: refreshed ? revisions.conflict : revisions.initial,
            },
            feedback_entries: [],
            submission_requirements: [],
            submission_artifacts: [],
            wasFirstView: false,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1') && init?.method === 'PATCH') {
        patchCount += 1
        patchBodies.push(JSON.parse(String(init.body)))
        if (patchCount === 1) {
          return {
            ok: false,
            status: 409,
            json: async () => ({ error: 'This draft changed elsewhere before the save completed.' }),
          }
        }
        return {
          ok: true,
          json: async () => ({
            doc: {
              ...makeDoc(),
              content: latestDraft,
              updated_at: revisions.retrySave,
            },
            historyEntry: null,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1/submit')) {
        submitCount += 1
        submitBodies.push(JSON.parse(String(init?.body)))
        return {
          ok: true,
          status: 200,
          json: async () => ({
            doc: {
              ...makeDoc(),
              content: latestDraft,
              is_submitted: true,
              updated_at: revisions.submitted,
            },
          }),
        }
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    const ref = createRef<StudentAssignmentEditorHandle>()
    const user = userEvent.setup()
    render(
      <StudentAssignmentEditor
        ref={ref}
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )

    await screen.findByText('Your response')
    await user.click(screen.getByRole('button', { name: 'Edit response' }))
    await act(async () => {
      await ref.current?.submit()
    })

    expect(screen.getByRole('alert')).toHaveTextContent('changed elsewhere')
    expect(screen.getByTestId('editor-content')).toHaveTextContent('Latest unsaved answer')
    expect(screen.getByText('Unsaved')).toBeInTheDocument()

    await act(async () => {
      await ref.current?.submit()
    })

    expect(patchBodies.map((body) => body.expected_updated_at)).toEqual([
      revisions.initial,
      revisions.conflict,
    ])
    expect(submitBodies.map((body) => body.expected_updated_at)).toEqual([
      revisions.retrySave,
    ])
    await waitFor(() => expect(ref.current?.isSubmitted).toBe(true))
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/history'))).toBe(false)
  })

  it('requires reload when a revision conflict cannot refresh the saved document', async () => {
    let docReads = 0
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) return { ok: true, json: async () => ({ history: [] }) }
      if (url.endsWith('/assignment-docs/assignment-1') && !init?.method) {
        docReads += 1
        if (docReads > 1) {
          return { ok: false, status: 503, json: async () => ({ error: 'Unavailable' }) }
        }
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(),
            doc: makeDoc(),
            feedback_entries: [],
            submission_requirements: [],
            submission_artifacts: [],
            wasFirstView: false,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1') && init?.method === 'PATCH') {
        return {
          ok: false,
          status: 409,
          json: async () => ({ error: 'This draft changed elsewhere.' }),
        }
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    const ref = createRef<StudentAssignmentEditorHandle>()
    const user = userEvent.setup()
    render(
      <StudentAssignmentEditor
        ref={ref}
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )

    await screen.findByText('Your response')
    await user.click(screen.getByRole('button', { name: 'Edit response' }))
    await act(async () => {
      await ref.current?.submit()
    })

    expect(screen.getByRole('alert')).toHaveTextContent(/could not be reloaded.*reload/i)
    expect(fetchMock.mock.calls.some(([input]) => String(input).endsWith('/submit'))).toBe(false)
  })

  it('bounds a hung revision-conflict reconciliation read', async () => {
    const nativeSetTimeout = globalThis.setTimeout
    let requestTimeoutCount = 0
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((callback: TimerHandler, delay?: number, ...args: any[]) => {
      if (delay === 15000 && requestTimeoutCount++ === 1) {
        queueMicrotask(() => typeof callback === 'function' && callback(...args))
        return 999 as any
      }
      return nativeSetTimeout(callback, delay, ...args)
    }) as typeof setTimeout)

    let docReads = 0
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) return { ok: true, json: async () => ({ history: [] }) }
      if (url.endsWith('/assignment-docs/assignment-1') && !init?.method) {
        docReads += 1
        if (docReads > 1) {
          return { ok: true, status: 200, json: async () => new Promise(() => undefined) }
        }
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(), doc: makeDoc(), feedback_entries: [],
            submission_requirements: [], submission_artifacts: [], wasFirstView: false,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1') && init?.method === 'PATCH') {
        return {
          ok: false,
          status: 409,
          json: async () => ({ error: 'This draft changed elsewhere.' }),
        }
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    const ref = createRef<StudentAssignmentEditorHandle>()
    const user = userEvent.setup()
    render(
      <StudentAssignmentEditor
        ref={ref}
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )
    await screen.findByText('Your response')
    await user.click(screen.getByRole('button', { name: 'Edit response' }))
    await act(async () => { await ref.current?.submit() })

    expect(screen.getByRole('alert')).toHaveTextContent(/could not be reloaded.*reload/i)
    expect(fetchMock.mock.calls.some(([input]) => String(input).endsWith('/submit'))).toBe(false)
  })

  it('refreshes submitted state and preserves the local draft when another tab submits first', async () => {
    let docReads = 0
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) return { ok: true, json: async () => ({ history: [] }) }
      if (url.endsWith('/assignment-docs/assignment-1') && !init?.method) {
        docReads += 1
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(),
            doc: {
              ...makeDoc(),
              is_submitted: docReads > 1,
              submitted_at: docReads > 1 ? '2026-07-01T12:01:00.000Z' : null,
              updated_at: docReads > 1 ? '2026-07-01T12:01:00.000Z' : makeDoc().updated_at,
            },
            feedback_entries: [],
            submission_requirements: [],
            submission_artifacts: [],
            wasFirstView: false,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1') && init?.method === 'PATCH') {
        return {
          ok: false,
          status: 403,
          json: async () => ({ error: 'Cannot edit a submitted document' }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1/unsubmit')) {
        return {
          ok: true,
          json: async () => ({
            doc: { ...makeDoc(), is_submitted: false, updated_at: '2026-07-01T12:02:00.000Z' },
          }),
        }
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    const ref = createRef<StudentAssignmentEditorHandle>()
    const user = userEvent.setup()
    render(
      <StudentAssignmentEditor
        ref={ref}
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )

    await screen.findByText('Your response')
    await user.click(screen.getByRole('button', { name: 'Edit response' }))
    await act(async () => { await ref.current?.submit() })

    await waitFor(() => expect(ref.current?.isSubmitted).toBe(true))
    expect(screen.getByRole('alert')).toHaveTextContent(/submitted in another tab/i)
    expect(screen.getByTestId('editor-content')).toHaveTextContent('Older saved answer')
    const recovery = JSON.parse(String(window.localStorage.getItem(
      'assignment-draft:student-1:assignment-1'
    )))
    expect(recovery.content).toEqual(latestDraft)
    expect(fetchMock.mock.calls.some(([input]) => String(input).endsWith('/submit'))).toBe(false)

    await act(async () => { await ref.current?.unsubmit() })
    expect(ref.current?.isSubmitted).toBe(false)
    expect(screen.getByTestId('editor-content')).toHaveTextContent('Latest unsaved answer')
    expect(screen.getByText('Unsaved')).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent(/preserved local draft was restored/i)
  })

  it('requires reload when a submit conflict cannot refresh the saved document', async () => {
    let docReads = 0
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) return { ok: true, json: async () => ({ history: [] }) }
      if (url.endsWith('/assignment-docs/assignment-1') && !init?.method) {
        docReads += 1
        if (docReads > 1) {
          return { ok: false, status: 503, json: async () => ({ error: 'Unavailable' }) }
        }
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(),
            doc: makeDoc(),
            feedback_entries: [],
            submission_requirements: [],
            submission_artifacts: [],
            wasFirstView: false,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1/submit')) {
        return {
          ok: false,
          status: 409,
          json: async () => ({ error: 'Your saved draft changed before submission.' }),
        }
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    const ref = createRef<StudentAssignmentEditorHandle>()
    render(
      <StudentAssignmentEditor
        ref={ref}
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )

    await screen.findByText('Your response')
    await act(async () => {
      await ref.current?.submit()
    })

    expect(screen.getByRole('alert')).toHaveTextContent(/could not be reloaded.*reload/i)
  })

  it('bounds a hung submit request', async () => {
    const nativeSetTimeout = globalThis.setTimeout
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((callback: TimerHandler, delay?: number, ...args: any[]) => {
      if (delay === 15000) {
        queueMicrotask(() => typeof callback === 'function' && callback(...args))
        return 999 as any
      }
      return nativeSetTimeout(callback, delay, ...args)
    }) as typeof setTimeout)

    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) return { ok: true, json: async () => ({ history: [] }) }
      if (url.endsWith('/assignment-docs/assignment-1') && !init?.method) {
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(),
            doc: makeDoc(),
            feedback_entries: [],
            submission_requirements: [],
            submission_artifacts: [],
            wasFirstView: false,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1/submit')) {
        return { ok: true, status: 200, json: async () => new Promise(() => undefined) }
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    const ref = createRef<StudentAssignmentEditorHandle>()
    render(
      <StudentAssignmentEditor
        ref={ref}
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )

    await screen.findByText('Your response')
    await act(async () => {
      await ref.current?.submit()
    })

    expect(screen.getByRole('alert')).toHaveTextContent(/submission timed out/i)
  })

  it('reconciles a committed submission after its response is lost', async () => {
    const nativeSetTimeout = globalThis.setTimeout
    let requestTimeoutCount = 0
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((callback: TimerHandler, delay?: number, ...args: any[]) => {
      if (delay === 15000 && requestTimeoutCount++ === 0) {
        queueMicrotask(() => typeof callback === 'function' && callback(...args))
        return 999 as any
      }
      return nativeSetTimeout(callback, delay, ...args)
    }) as typeof setTimeout)

    let docReads = 0
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) return { ok: true, json: async () => ({ history: [] }) }
      if (
        url.endsWith('/assignment-docs/assignment-1')
        && (!init?.method || init.method === 'GET')
      ) {
        docReads += 1
        const submitted = docReads > 1
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(),
            doc: {
              ...makeDoc(),
              is_submitted: submitted,
              submitted_at: submitted ? '2026-07-01T12:01:00.000Z' : null,
              updated_at: submitted
                ? '2026-07-01T12:01:00.000Z'
                : makeDoc().updated_at,
            },
            feedback_entries: [],
            submission_requirements: [],
            submission_artifacts: [],
            wasFirstView: false,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1/submit')) {
        return new Promise(() => undefined)
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    const ref = createRef<StudentAssignmentEditorHandle>()
    render(
      <StudentAssignmentEditor
        ref={ref}
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )

    await screen.findByText('Your response')
    await act(async () => { await ref.current?.submit() })

    expect(ref.current?.isSubmitted).toBe(true)
    expect(screen.queryByText(/submission timed out/i)).not.toBeInTheDocument()
    expect(docReads).toBe(2)
  })

  it('bounds a hung unsubmit request', async () => {
    const nativeSetTimeout = globalThis.setTimeout
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((callback: TimerHandler, delay?: number, ...args: any[]) => {
      if (delay === 15000) {
        queueMicrotask(() => typeof callback === 'function' && callback(...args))
        return 999 as any
      }
      return nativeSetTimeout(callback, delay, ...args)
    }) as typeof setTimeout)

    let docReads = 0
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) return { ok: true, json: async () => ({ history: [] }) }
      if (
        url.endsWith('/assignment-docs/assignment-1')
        && (!init?.method || init.method === 'GET')
      ) {
        docReads += 1
        if (docReads > 1) return new Promise(() => undefined)
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(),
            doc: {
              ...makeDoc(),
              is_submitted: true,
              submitted_at: '2026-07-01T12:01:00.000Z',
            },
            feedback_entries: [],
            submission_requirements: [],
            submission_artifacts: [],
            wasFirstView: false,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1/unsubmit')) {
        return { ok: true, status: 200, json: async () => new Promise(() => undefined) }
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    const ref = createRef<StudentAssignmentEditorHandle>()
    render(
      <StudentAssignmentEditor
        ref={ref}
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )

    await screen.findByText('Your response')
    await act(async () => { await ref.current?.unsubmit() })

    expect(screen.getByRole('alert')).toHaveTextContent(/unsubmit timed out/i)
    expect(ref.current?.submitting).toBe(false)
  })

  it('reconciles a committed unsubmit after its response is lost', async () => {
    const nativeSetTimeout = globalThis.setTimeout
    let requestTimeoutCount = 0
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((callback: TimerHandler, delay?: number, ...args: any[]) => {
      if (delay === 15000 && requestTimeoutCount++ === 0) {
        queueMicrotask(() => typeof callback === 'function' && callback(...args))
        return 999 as any
      }
      return nativeSetTimeout(callback, delay, ...args)
    }) as typeof setTimeout)

    let docReads = 0
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) return { ok: true, json: async () => ({ history: [] }) }
      if (
        url.endsWith('/assignment-docs/assignment-1')
        && (!init?.method || init.method === 'GET')
      ) {
        docReads += 1
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(),
            doc: {
              ...makeDoc(),
              is_submitted: docReads === 1,
              submitted_at: docReads === 1 ? '2026-07-01T12:01:00.000Z' : null,
              updated_at: docReads === 1
                ? '2026-07-01T12:01:00.000Z'
                : '2026-07-01T12:02:00.000Z',
            },
            feedback_entries: [],
            submission_requirements: [],
            submission_artifacts: [],
            wasFirstView: false,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1/unsubmit')) {
        return new Promise(() => undefined)
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    const ref = createRef<StudentAssignmentEditorHandle>()
    render(
      <StudentAssignmentEditor
        ref={ref}
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )

    await screen.findByText('Your response')
    await act(async () => { await ref.current?.unsubmit() })

    expect(ref.current?.isSubmitted).toBe(false)
    expect(screen.queryByText(/unsubmit timed out/i)).not.toBeInTheDocument()
    expect(docReads).toBe(2)
  })

  it('loads embedded history only on demand and reuses pending and empty reads', async () => {
    let finish!: (response: Response) => void
    const history = vi.fn(() => new Promise<Response>(resolve => { finish = resolve }))
    vi.mocked(fetch).mockImplementation(async url => String(url).endsWith('/history')
      ? history()
      : Response.json({ assignment: makeAssignment(), doc: makeDoc() }))

    render(<StudentAssignmentEditor classroomId="classroom-1" assignmentId="assignment-1" variant="embedded" />)
    fireEvent.click(await screen.findByText('Edit response'))
    expect(history).not.toHaveBeenCalled()
    const toggle = screen.getByRole('button', { name: 'Show history' })
    fireEvent.click(toggle)
    fireEvent.click(toggle)
    fireEvent.click(toggle)
    expect(history).toHaveBeenCalledTimes(1)
    await act(async () => finish(Response.json({ docId: makeDoc().id, history: [] })))
    fireEvent.click(toggle)
    fireEvent.click(toggle)
    expect(screen.getAllByText('No saves yet').length).toBeGreaterThan(0)
    expect(history).toHaveBeenCalledTimes(1)
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(screen.getByTestId('editor-content')).toHaveTextContent('Latest unsaved answer')
  })

  it('loads visible standalone history immediately and retries on reopen after failure', async () => {
    const history = vi.fn()
      .mockResolvedValueOnce(Response.json({ error: 'History unavailable' }, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ docId: makeDoc().id, history: [] }))
    vi.mocked(fetch).mockImplementation(async url => String(url).endsWith('/history')
      ? history()
      : Response.json({ assignment: makeAssignment(), doc: makeDoc() }))

    render(<StudentAssignmentEditor classroomId="classroom-1" assignmentId="assignment-1" />)
    await screen.findAllByText('History unavailable')
    fireEvent.click(screen.getByRole('button', { name: 'Hide history' }))
    fireEvent.click(screen.getByRole('button', { name: 'Show history' }))
    await screen.findAllByText('No saves yet')
    expect(history).toHaveBeenCalledTimes(2)
  })

  it('ignores delayed history from the previous standalone assignment', async () => {
    let finish!: (response: Response) => void
    vi.mocked(fetch).mockImplementation(async url => {
      if (String(url).endsWith('/assignment-1/history')) {
        return new Promise<Response>(resolve => { finish = resolve })
      }
      if (String(url).endsWith('/history')) return Response.json({ docId: 'doc-2', history: [] })
      const id = String(url).split('/').pop()
      const doc = { ...makeDoc(), assignment_id: id, id: id === 'assignment-1' ? 'doc-1' : 'doc-2' }
      return Response.json({ assignment: { ...makeAssignment(), id }, doc })
    })
    const { rerender } = render(<StudentAssignmentEditor classroomId="classroom-1" assignmentId="assignment-1" />)
    await screen.findByTestId('editor-content')
    rerender(<StudentAssignmentEditor classroomId="classroom-1" assignmentId="assignment-2" />)
    await screen.findAllByText('No saves yet')
    await act(async () => finish(Response.json({ docId: 'doc-1', history: [{ id: 'stale', assignment_doc_id: 'doc-1' }] })))
    expect(screen.queryByTestId('history-list')).not.toBeInTheDocument()
    expect(screen.getAllByText('No saves yet').length).toBeGreaterThan(0)
  })

  it('waits for a document before loading history and keeps an empty draft editable', async () => {
    vi.mocked(fetch).mockImplementation(async () => Response.json({ assignment: makeAssignment(), doc: null }))
    render(<StudentAssignmentEditor classroomId="classroom-1" assignmentId="assignment-1" />)
    await screen.findAllByText('No saves yet')
    fireEvent.click(screen.getByText('Edit response'))
    expect(screen.getByTestId('editor-content')).toHaveTextContent('Latest unsaved answer')
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['other-doc', 'other-doc'],
    ['other-doc', 'doc-1'],
    ['doc-1', 'other-doc'],
  ])('rejects mismatched history for document %s with row owner %s', async (docId, rowOwner) => {
    vi.mocked(fetch).mockImplementation(async url => String(url).endsWith('/history')
      ? Response.json({ docId, history: [{ id: 'foreign', assignment_doc_id: rowOwner }] })
      : Response.json({ assignment: makeAssignment(), doc: makeDoc() }))
    render(<StudentAssignmentEditor classroomId="classroom-1" assignmentId="assignment-1" variant="embedded" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Show history' }))
    await screen.findAllByText('Failed to load history')
    expect(screen.queryByTestId('history-list')).not.toBeInTheDocument()
    expect(screen.getByTestId('editor-content')).toHaveTextContent('Older saved answer')
  })

  it.each([
    ['new', '3,2'],
    ['coalesced', '3'],
    ['older than the coalesced read', '2'],
  ])('reconciles a save that is %s during the first history read', async (kind, words) => {
    const returned = {
      id: 'first', assignment_doc_id: 'doc-1', created_at: '2026-07-01T12:00:00.123456+00:00', word_count: 2,
    }
    const confirmed = {
      ...returned,
      id: kind === 'new' ? 'next' : returned.id,
      created_at: kind.startsWith('older') ? '2026-07-01T12:00:00.12345Z' : '2026-07-01T12:00:01Z',
      word_count: 3,
    }
    let finish!: (response: Response) => void
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      if (String(url).endsWith('/history')) return new Promise<Response>(resolve => { finish = resolve })
      if (init?.method === 'PATCH') {
        return Response.json({ doc: { ...makeDoc(), content: latestDraft }, historyEntry: confirmed })
      }
      return Response.json({ assignment: makeAssignment(), doc: makeDoc() })
    })
    render(<StudentAssignmentEditor classroomId="classroom-1" assignmentId="assignment-1" variant="embedded" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Show history' }))
    fireEvent.click(screen.getByText('Edit response'))
    fireEvent.click(screen.getByText('Blur response'))
    await waitFor(() => expect(screen.getByTestId('assignment-save-status')).toHaveTextContent('Saved'))
    await act(async () => finish(Response.json({ docId: 'doc-1', history: [returned] })))
    const panel = within(screen.getByRole('region', { name: 'Version history' }))
    expect(panel.getByTestId('history-list')).toHaveAttribute('data-words', words)
    expect(screen.getByTestId('editor-content')).toHaveTextContent('Latest unsaved answer')
  })

  it('focuses hovered history, pins clicked history at reading size, and exits to the draft', async () => {
    const historyEntry = {
      id: 'history-1',
      assignment_doc_id: 'doc-1',
      patch: null,
      snapshot: savedDraft,
      word_count: 3,
      char_count: 18,
      paste_word_count: 0,
      keystroke_count: 0,
      trigger: 'autosave',
      created_at: '2026-07-01T11:00:00.000Z',
    }
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) {
        return { ok: true, json: async () => ({ docId: makeDoc().id, history: [historyEntry] }) }
      }
      if (url.endsWith('/assignment-docs/assignment-1') && !init?.method) {
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(),
            doc: makeDoc(),
            feedback_entries: [],
            submission_requirements: [],
            submission_artifacts: [],
            wasFirstView: false,
          }),
        }
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    const user = userEvent.setup()
    render(
      <StudentAssignmentEditor
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )

    await screen.findByText('Your response')
    await user.click(screen.getByRole('button', { name: 'Show history' }))
    const history = screen.getByRole('region', { name: 'Version history' })
    const savedVersionButtons = await within(history).findAllByRole('button', { name: 'Select saved version' })
    expect(
      screen.getAllByTestId('history-list').every((element) => element.dataset.hasLifecycle === 'no'),
    ).toBe(true)

    await user.hover(savedVersionButtons[0])
    expect(screen.getByTestId('editor-history-preview-mode')).toHaveTextContent('focused')
    expect(screen.getByTestId('editor-content')).toHaveTextContent('Restored answer')

    await user.click(savedVersionButtons[0])
    expect(screen.getByTestId('editor-history-preview-mode')).toHaveTextContent('locked')
    expect(
      screen.getAllByTestId('history-list').every((element) => element.dataset.hoverEnabled === 'no'),
    ).toBe(true)

    await user.unhover(savedVersionButtons[0])
    await user.hover(savedVersionButtons[0])
    expect(screen.getByTestId('editor-history-preview-mode')).toHaveTextContent('locked')

    await user.click(screen.getAllByRole('button', { name: 'Cancel' })[0])
    expect(screen.getByTestId('editor-history-preview-mode')).toHaveTextContent('current')
    expect(screen.getByTestId('editor-content')).toHaveTextContent('Older saved answer')
  })

  it('saves a debounce-pending draft before restoring history', async () => {
    const operations: string[] = []
    const patchBodies: any[] = []
    const historyEntry = {
      id: 'history-1',
      assignment_doc_id: 'doc-1',
      patch: null,
      snapshot: savedDraft,
      word_count: 3,
      char_count: 18,
      paste_word_count: 0,
      keystroke_count: 0,
      trigger: 'autosave',
      created_at: '2026-07-01T11:00:00.000Z',
    }
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) {
        return { ok: true, json: async () => ({ docId: makeDoc().id, history: [historyEntry] }) }
      }
      if (url.endsWith('/assignment-docs/assignment-1') && !init?.method) {
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(),
            doc: makeDoc(),
            feedback_entries: [],
            submission_requirements: [],
            submission_artifacts: [],
            wasFirstView: false,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1') && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body))
        operations.push('save')
        patchBodies.push(body)
        return {
          ok: true,
          json: async () => ({
            doc: { ...makeDoc(), content: body.content, updated_at: '2026-07-01T12:01:00.000Z' },
            historyEntry: null,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1/restore')) {
        operations.push('restore')
        return {
          ok: true,
          json: async () => ({
            doc: {
              ...makeDoc(),
              content: savedDraft,
              updated_at: '2026-07-01T12:02:00.000Z',
            },
          }),
        }
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    const user = userEvent.setup()
    render(
      <StudentAssignmentEditor
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )

    await screen.findByText('Your response')
    await user.click(screen.getByRole('button', { name: 'Edit response' }))
    await user.click(screen.getByRole('button', { name: 'Show history' }))
    await user.click(screen.getAllByRole('button', { name: 'Select saved version' })[0])
    await user.click(screen.getAllByRole('button', { name: 'Restore' })[0])
    const restoreDialog = screen.getByRole('dialog', { name: 'Restore this version?' })
    expect(restoreDialog).toHaveAttribute('aria-modal', 'true')
    await waitFor(() => {
      expect(within(restoreDialog).getByRole('button', { name: 'Cancel' })).toHaveFocus()
    })
    await user.click(within(restoreDialog).getByRole('button', { name: 'Restore' }))

    await waitFor(() => expect(operations).toEqual(['save', 'restore']))
    expect(patchBodies[0].content).toEqual(latestDraft)
  })

  it('bounds a hung history restore request', async () => {
    const nativeSetTimeout = globalThis.setTimeout
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((callback: TimerHandler, delay?: number, ...args: any[]) => {
      if (delay === 15000) {
        queueMicrotask(() => typeof callback === 'function' && callback(...args))
        return 999 as any
      }
      return nativeSetTimeout(callback, delay, ...args)
    }) as typeof setTimeout)
    const historyEntry = {
      id: 'history-1',
      assignment_doc_id: 'doc-1',
      patch: null,
      snapshot: savedDraft,
      word_count: 3,
      char_count: 18,
      paste_word_count: 0,
      keystroke_count: 0,
      trigger: 'autosave',
      created_at: '2026-07-01T11:00:00.000Z',
    }
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) {
        return { ok: true, json: async () => ({ docId: makeDoc().id, history: [historyEntry] }) }
      }
      if (url.endsWith('/assignment-docs/assignment-1') && !init?.method) {
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(),
            doc: makeDoc(),
            feedback_entries: [],
            submission_requirements: [],
            submission_artifacts: [],
            wasFirstView: false,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1/restore')) {
        return { ok: true, status: 200, json: async () => new Promise(() => undefined) }
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    const user = userEvent.setup()
    render(
      <StudentAssignmentEditor
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )

    await screen.findByText('Your response')
    await user.click(screen.getByRole('button', { name: 'Show history' }))
    await user.click(screen.getAllByRole('button', { name: 'Select saved version' })[0])
    await user.click(screen.getAllByRole('button', { name: 'Restore' })[0])
    const restoreDialog = screen.getByRole('dialog', { name: 'Restore this version?' })
    expect(restoreDialog).toHaveAttribute('aria-modal', 'true')
    await user.click(within(restoreDialog).getByRole('button', { name: 'Restore' }))

    await waitFor(() => {
      expect(screen.getAllByRole('alert')[0]).toHaveTextContent(/restore timed out/i)
    })
  })

  it('waits for an in-flight save before restoring history', async () => {
    let resolveSave: ((response: any) => void) | undefined
    const saveResponse = new Promise<any>((resolve) => {
      resolveSave = resolve
    })
    let restoreCalls = 0
    const patchBodies: any[] = []
    const historyEntry = {
      id: 'history-1',
      assignment_doc_id: 'doc-1',
      patch: null,
      snapshot: savedDraft,
      word_count: 3,
      char_count: 18,
      paste_word_count: 0,
      keystroke_count: 0,
      trigger: 'autosave',
      created_at: '2026-07-01T11:00:00.000Z',
    }
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) {
        return { ok: true, json: async () => ({ docId: makeDoc().id, history: [historyEntry] }) }
      }
      if (url.endsWith('/assignment-docs/assignment-1') && !init?.method) {
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(),
            doc: makeDoc(),
            feedback_entries: [],
            submission_requirements: [],
            submission_artifacts: [],
            wasFirstView: false,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1') && init?.method === 'PATCH') {
        patchBodies.push(JSON.parse(String(init.body)))
        return saveResponse
      }
      if (url.endsWith('/assignment-docs/assignment-1/restore')) {
        restoreCalls += 1
        return {
          ok: true,
          json: async () => ({
            doc: {
              ...makeDoc(),
              content: {
                type: 'doc',
                content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Restored answer' }] }],
              },
              updated_at: '2026-07-01T12:05:00.000Z',
            },
          }),
        }
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    const user = userEvent.setup()
    render(
      <StudentAssignmentEditor
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )

    await screen.findByText('Your response')
    await user.click(screen.getByRole('button', { name: 'Record keystroke' }))
    await user.click(screen.getByRole('button', { name: 'Edit response' }))
    await user.click(screen.getByRole('button', { name: 'Blur response' }))
    await waitFor(() => expect(screen.getByText('Saving…')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'Show history' }))
    await user.click(screen.getAllByRole('button', { name: 'Select saved version' })[0])
    await user.click(screen.getAllByRole('button', { name: 'Restore' })[0])
    const restoreDialog = screen.getByRole('dialog', { name: 'Restore this version?' })
    expect(restoreDialog).toHaveAttribute('aria-modal', 'true')
    await user.click(within(restoreDialog).getByRole('button', { name: 'Restore' }))

    expect(restoreCalls).toBe(0)

    resolveSave?.({
      ok: true,
      json: async () => ({ doc: { ...makeDoc(), content: latestDraft }, historyEntry: null }),
    })

    await waitFor(() => expect(restoreCalls).toBe(1))
    await waitFor(() => {
      expect(screen.getByTestId('editor-content')).toHaveTextContent('Restored answer')
    })
    await user.click(screen.getByRole('button', { name: 'Edit older response' }))
    await user.click(screen.getByRole('button', { name: 'Blur response' }))
    await waitFor(() => expect(patchBodies).toHaveLength(2))
    expect(patchBodies[0].keystroke_count).toBe(1)
    expect(patchBodies[1].keystroke_count).toBe(0)
  })

  it('keeps a background autosave rejection visible and handled', async () => {
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)

      if (url.endsWith('/history')) {
        return { ok: true, json: async () => ({ history: [] }) }
      }

      if (url.endsWith('/assignment-docs/assignment-1') && !init?.method) {
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(),
            doc: makeDoc(),
            feedback_entries: [],
            submission_requirements: [],
            submission_artifacts: [],
            wasFirstView: false,
          }),
        }
      }

      if (url.endsWith('/assignment-docs/assignment-1') && init?.method === 'PATCH') {
        return { ok: false, json: async () => ({ error: 'Save service unavailable' }) }
      }

      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    const user = userEvent.setup()
    render(
      <StudentAssignmentEditor
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )

    await screen.findByText('Your response')
    await user.click(screen.getByRole('button', { name: 'Edit response' }))
    await user.click(screen.getByRole('button', { name: 'Blur response' }))

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Save service unavailable')
    })
    expect(screen.getByText('Unsaved')).toBeInTheDocument()
    expect(fetchMock.mock.calls.filter(([input]) => String(input).endsWith('/submit'))).toHaveLength(0)
  })

  it('combines missing attachments into one confirmation before submitting anyway', async () => {
    const submitBodies: Array<Record<string, unknown>> = []
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    const requirements = [
      {
        id: 'req-repo', assignment_id: 'assignment-1', type: 'repo_link', label: 'Repo link',
        instructions: '', required: true, position: 0, validation_policy_json: {},
        created_at: '2026-07-01T12:00:00.000Z', updated_at: '2026-07-01T12:00:00.000Z',
      },
      {
        id: 'req-image', assignment_id: 'assignment-1', type: 'image', label: 'Image',
        instructions: '', required: false, position: 1, validation_policy_json: {},
        created_at: '2026-07-01T12:00:00.000Z', updated_at: '2026-07-01T12:00:00.000Z',
      },
    ]

    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) return { ok: true, json: async () => ({ history: [] }) }
      if (url.endsWith('/assignment-docs/assignment-1') && !init?.method) {
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(), doc: makeDoc(), feedback_entries: [],
            submission_requirements: requirements, submission_artifacts: [], wasFirstView: false,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1') && init?.method === 'PATCH') {
        return { ok: true, json: async () => ({ doc: makeDoc(), historyEntry: null }) }
      }
      if (url.endsWith('/assignment-docs/assignment-1/submit')) {
        submitBodies.push(JSON.parse(String(init?.body)))
        return {
          ok: true,
          json: async () => ({
            doc: { ...makeDoc(), is_submitted: true, submitted_at: '2026-07-01T12:05:00.000Z' },
          }),
        }
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    const ref = createRef<StudentAssignmentEditorHandle>()
    const user = userEvent.setup()
    render(
      <StudentAssignmentEditor
        ref={ref}
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )

    await screen.findByText('Your response')
    expect(ref.current?.canSubmit).toBe(true)
    await act(async () => { await ref.current?.submit() })

    const dialog = screen.getByRole('dialog', { name: 'Submit without attachments?' })
    expect(within(dialog).getByText('Repo link and Image are missing. Submit anyway?')).toBeInTheDocument()
    expect(submitBodies).toHaveLength(0)

    await user.click(within(dialog).getByRole('button', { name: 'Submit anyway' }))
    await waitFor(() => expect(submitBodies).toHaveLength(1))
    expect(submitBodies[0].allow_missing_attachments).toBe(true)
    expect(submitBodies[0].acknowledged_missing_attachment_ids).toEqual(['req-repo', 'req-image'])
    await waitFor(() => expect(ref.current?.isSubmitted).toBe(true))
  })

  it.each(['content', 'attachment'])('stops Submit after leaving during the pending %s save', async (phase) => {
    const fetchMock = vi.mocked(fetch)
    let finishHeldSave: (() => void) | undefined
    const timestamp = makeDoc().updated_at
    const attachment = {
      id: 'artifact-1', assignment_doc_id: 'doc-1', student_id: 'student-1', requirement_id: 'req-link',
      type: 'link', url: 'https://example.com/saved', storage_path: null, metadata_json: {},
      validation_status: 'valid', validation_message: null, validated_at: timestamp,
      created_at: timestamp, updated_at: timestamp,
    }
    const requirement = {
      id: 'req-link', assignment_id: 'assignment-1', type: 'link', label: 'Link', instructions: '',
      required: true, position: 0, validation_policy_json: {}, created_at: timestamp, updated_at: timestamp,
    }
    const savedDoc = { ...makeDoc(), content: latestDraft }
    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input)
      if (url.endsWith('/history')) return Response.json({ history: [] })
      if (url.endsWith('/assignment-docs/assignment-1') && !init?.method) {
        return Response.json({
          assignment: makeAssignment(), doc: makeDoc(), feedback_entries: [],
          submission_requirements: [requirement], submission_artifacts: [attachment], wasFirstView: false,
        })
      }
      if (url.endsWith('/assignment-docs/assignment-1') && init?.method === 'PATCH') {
        const reply = () => Response.json({ doc: savedDoc, historyEntry: null })
        if (phase === 'content') return new Promise((resolve) => { finishHeldSave = () => resolve(reply()) })
        return reply()
      }
      if (url.endsWith('/artifacts/req-link') && init?.method === 'PUT' && phase === 'attachment') {
        return new Promise((resolve) => {
          finishHeldSave = () => resolve(Response.json({
            artifact: { ...attachment, url: 'https://example.com/in-flight' },
          }))
        })
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })
    const ref = createRef<StudentAssignmentEditorHandle>()
    const { unmount } = render(
      <StudentAssignmentEditor
        ref={ref} classroomId="classroom-1" assignmentId="assignment-1" variant="embedded"
      />,
    )

    const input = await screen.findByLabelText('URL')
    fireEvent.click(screen.getByRole('button', { name: 'Edit response' }))
    if (phase === 'attachment') {
      fireEvent.change(input, { target: { value: 'https://example.com/in-flight' } })
      fireEvent.blur(input)
    }
    fireEvent.change(input, { target: { value: 'https://example.com/latest' } })

    let submission!: Promise<void>
    await act(async () => { submission = ref.current!.submit() })
    await waitFor(() => expect(finishHeldSave).toBeTypeOf('function'))
    unmount()
    await act(async () => {
      finishHeldSave!()
      await submission
    })

    expect(fetchMock.mock.calls.filter(([input]) => String(input).endsWith('/submit'))).toHaveLength(0)
    expect(window.sessionStorage.getItem('assignment-link-edits:student-1:assignment-1')).toContain('https://example.com/latest')
  })

  it('waits for a pending image upload and blocks submission when that upload fails', async () => {
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    let resolveUpload: ((value: any) => void) | undefined
    const requirements = [{
      id: 'req-image', assignment_id: 'assignment-1', type: 'image', label: 'Image',
      instructions: '', required: true, position: 0, validation_policy_json: {},
      created_at: '2026-07-01T12:00:00.000Z', updated_at: '2026-07-01T12:00:00.000Z',
    }]

    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) return { ok: true, json: async () => ({ history: [] }) }
      if (url.endsWith('/assignment-docs/assignment-1') && !init?.method) {
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(), doc: makeDoc(), feedback_entries: [],
            submission_requirements: requirements, submission_artifacts: [], wasFirstView: false,
          }),
        }
      }
      if (url.endsWith('/assignment-docs/assignment-1') && init?.method === 'PATCH') {
        return { ok: true, json: async () => ({ doc: makeDoc(), historyEntry: null }) }
      }
      if (url.endsWith('/artifacts/req-image') && init?.method === 'POST') {
        return await new Promise((resolve) => { resolveUpload = resolve })
      }
      if (url.endsWith('/assignment-docs/assignment-1/submit')) {
        throw new Error('Submission API must not run after a failed image upload')
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    const ref = createRef<StudentAssignmentEditorHandle>()
    const user = userEvent.setup()
    render(
      <StudentAssignmentEditor
        ref={ref}
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )

    await screen.findByText('Your response')
    await user.upload(
      screen.getByLabelText('Upload Image'),
      new File(['image'], 'work.png', { type: 'image/png' }),
    )
    await waitFor(() => expect(resolveUpload).toBeTypeOf('function'))

    let pendingSubmit: Promise<void> | undefined
    await act(async () => {
      pendingSubmit = ref.current!.submit()
      await Promise.resolve()
    })
    expect(screen.queryByRole('dialog', { name: 'Submit without attachments?' })).not.toBeInTheDocument()

    await act(async () => {
      resolveUpload!({ ok: false, json: async () => ({ error: 'Image upload failed' }) })
      await pendingSubmit
    })

    expect(screen.getByRole('alert')).toHaveTextContent('Retry the failed image upload')
    expect(screen.queryByRole('dialog', { name: 'Submit without attachments?' })).not.toBeInTheDocument()
    expect(fetchMock.mock.calls.filter(([input]) => String(input).endsWith('/submit'))).toHaveLength(0)
  })

  it('blocks assignment submission while an editor image still needs attention', async () => {
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/history')) return { ok: true, json: async () => ({ history: [] }) }
      if (url.endsWith('/assignment-docs/assignment-1') && !init?.method) {
        return {
          ok: true,
          json: async () => ({
            assignment: makeAssignment(), doc: makeDoc(), feedback_entries: [],
            submission_requirements: [], submission_artifacts: [], wasFirstView: false,
          }),
        }
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
    })

    const ref = createRef<StudentAssignmentEditorHandle>()
    const user = userEvent.setup()
    render(
      <StudentAssignmentEditor
        ref={ref}
        classroomId="classroom-1"
        assignmentId="assignment-1"
        variant="embedded"
      />,
    )

    await screen.findByText('Your response')
    expect(ref.current?.canSubmit).toBe(true)

    await user.click(screen.getByRole('button', { name: 'Start editor image upload' }))
    expect(ref.current?.canSubmit).toBe(false)

    await act(async () => { await ref.current?.submit() })
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Finish the image upload, retry it, or remove it before submitting.',
    )
    expect(fetchMock.mock.calls.filter(([input]) => String(input).endsWith('/submit'))).toHaveLength(0)

    await user.click(screen.getByRole('button', { name: 'Finish editor image upload' }))
    expect(ref.current?.canSubmit).toBe(true)
  })
})
