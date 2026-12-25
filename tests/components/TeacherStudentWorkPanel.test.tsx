import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { TeacherStudentWorkPanel } from '@/components/TeacherStudentWorkPanel'
import repoLightFixture from '../unit/repolight/fixture.json'

vi.mock('@/components/Spinner', () => ({
  Spinner: () => <div data-testid="spinner" />,
}))

vi.mock('@/components/editor', () => ({
  RichTextViewer: ({ chrome, content, historyPreviewMode }: any) => (
    <div
      data-testid="rich-text-viewer"
      data-chrome={chrome || 'default'}
      data-history-preview-mode={historyPreviewMode || 'current'}
    >
      {JSON.stringify(content)}
    </div>
  ),
}))

vi.mock('@/components/HistoryList', () => ({
  HistoryList: ({ entries, onEntryClick, onEntryHover, hoverEnabled = true, ...props }: any) => (
    <div
      data-testid="history-list"
      data-has-lifecycle={'lifecycle' in props ? 'yes' : 'no'}
      data-show-heading={props.showHeading === false ? 'no' : 'yes'}
      data-hover-enabled={hoverEnabled ? 'yes' : 'no'}
    >
      {entries.map((entry: any) => (
        <button
          key={entry.id}
          type="button"
          onMouseEnter={() => hoverEnabled && onEntryHover?.(entry)}
          onClick={() => onEntryClick(entry)}
        >
          {entry.id}
        </button>
      ))}
    </div>
  ),
}))

vi.mock('@/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/ui')>()
  return {
    ...actual,
    Button: ({ children, ...props }: any) => <button {...props}>{children}</button>,
    SegmentedControl: ({ ariaLabel, value, options, onChange, testId }: any) => (
      <div role="group" aria-label={ariaLabel} data-testid={testId}>
        {options.map((option: any) => (
          <button
            key={option.value}
            type="button"
            onClick={() => onChange(option.value)}
            disabled={option.disabled}
            aria-pressed={option.value === value}
            aria-label={option.label}
          >
            {option.label}
          </button>
        ))}
      </div>
    ),
    Tooltip: ({ children }: any) => <>{children}</>,
  }
})

function makeStudentWork(
  studentId: string,
  opts: {
    graded: boolean
    repoUrl?: string | null
    githubUsername?: string | null
    aiFeedbackSuggestion?: string | null
    aiFeedbackSuggestedAt?: string | null
    teacherFeedbackDraft?: string | null
    teacherFeedbackDraftUpdatedAt?: string | null
    feedbackEntries?: Array<{ id: string; body: string; returned_at: string }>
    repoReviewResult?: Record<string, any> | null
    authenticityScore?: number | null
    emptyContent?: boolean
    content?: Record<string, any>
    submissionArtifacts?: Array<Record<string, any>>
    submissionRequirements?: Array<Record<string, any>>
  },
) {
  const doc = {
    id: `doc-${studentId}`,
    assignment_id: 'assignment-1',
    student_id: studentId,
    content: opts.content ?? (opts.emptyContent
      ? { type: 'doc', content: [] }
      : {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [{ type: 'text', text: `Work for ${studentId}` }],
            },
          ],
        }),
    repo_url: null,
    github_username: null,
    is_submitted: true,
    submitted_at: '2026-02-20T12:00:00Z',
    viewed_at: '2026-02-20T12:00:00Z',
    score_completion: opts.graded ? 7 : null,
    score_thinking: opts.graded ? 8 : null,
    score_workflow: opts.graded ? 9 : null,
    feedback: opts.graded ? 'Nice work' : null,
    teacher_feedback_draft:
      opts.teacherFeedbackDraft !== undefined
        ? opts.teacherFeedbackDraft
        : opts.graded
          ? 'Nice work'
          : null,
    teacher_feedback_draft_updated_at:
      opts.teacherFeedbackDraftUpdatedAt !== undefined
        ? opts.teacherFeedbackDraftUpdatedAt
        : opts.teacherFeedbackDraft !== undefined || opts.graded
        ? '2026-02-20T13:00:00Z'
        : null,
    feedback_returned_at: null,
    ai_feedback_suggestion: opts.aiFeedbackSuggestion ?? null,
    ai_feedback_suggested_at: opts.aiFeedbackSuggestedAt ?? null,
    ai_feedback_model: null,
    graded_at: opts.graded ? '2026-02-20T13:00:00Z' : null,
    graded_by: opts.graded ? 'teacher@example.com' : null,
    returned_at: null,
    authenticity_score: opts.authenticityScore ?? null,
    authenticity_flags: [],
    created_at: '2026-02-20T12:00:00Z',
    updated_at: '2026-02-20T12:00:00Z',
  }

  return {
    assignment: {
      id: 'assignment-1',
      classroom_id: 'classroom-1',
      title: 'Assignment',
      description: null,
      rich_instructions: null,
      due_at: '2026-02-20T12:00:00Z',
      position: 0,
      is_draft: false,
      released_at: '2026-02-18T12:00:00Z',
      track_authenticity: true,
      submission_requirements: opts.submissionRequirements || [],
      created_by: 'teacher-1',
      created_at: '2026-02-20T12:00:00Z',
      updated_at: '2026-02-20T12:00:00Z',
    },
    classroom: { id: 'classroom-1', title: 'Classroom' },
    student: { id: studentId, email: `${studentId}@example.com`, name: studentId },
    doc,
    submission_artifacts: opts.submissionArtifacts || [],
    status: 'submitted_on_time',
    feedback_entries: opts.feedbackEntries || [],
    repo_target: {
      target: null,
      submittedRepoUrl: opts.repoUrl ?? null,
      submittedGitHubUsername: opts.githubUsername ?? null,
      effectiveRepoUrl: opts.repoUrl ?? null,
      effectiveGitHubUsername: opts.githubUsername ?? null,
      repoOwner: null,
      repoName: null,
      selectionMode: 'auto',
      validationStatus: 'missing',
      validationMessage: 'No GitHub repo link detected in the submission.',
      latest_result: opts.repoReviewResult ?? null,
    },
  }
}

function createDeferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

function mockFetchByStudent(
  studentMap: Record<
    string,
    {
      graded: boolean
      repoUrl?: string | null
      githubUsername?: string | null
      aiFeedbackSuggestion?: string | null
      aiFeedbackSuggestedAt?: string | null
      teacherFeedbackDraft?: string | null
      teacherFeedbackDraftUpdatedAt?: string | null
      feedbackEntries?: Array<{ id: string; body: string; returned_at: string }>
      repoReviewResult?: Record<string, any> | null
      authenticityScore?: number | null
      emptyContent?: boolean
      content?: Record<string, any>
      submissionArtifacts?: Array<Record<string, any>>
      submissionRequirements?: Array<Record<string, any>>
      historyEntries?: Array<Record<string, any>>
    }
  >,
) {
  ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)

    if (url.endsWith('/repolight/runs')) return Promise.resolve({ok:true,json:async()=>({state:'disabled',source:{available:false,repositoryUrl:null,githubUsername:null,usernameProvenance:'none',requirementId:null,period:null,periodDefaulted:false,notice:null},run:null})})

    if (url.includes('/api/teacher/assignments/') && url.includes('/students/')) {
      const match = url.match(/\/students\/([^/?]+)/)
      const studentId = match?.[1] || ''
      const config = studentMap[studentId]
      if (!config) {
        return Promise.resolve({
          ok: false,
          json: async () => ({ error: 'Student not found in test mock' }),
        })
      }

      return Promise.resolve({
        ok: true,
        json: async () => makeStudentWork(studentId, config),
      })
    }

    if (url.includes('/api/assignment-docs/') && url.includes('/history')) {
      const match = url.match(/student_id=([^&]+)/)
      const studentId = match?.[1] || ''
      const config = studentMap[studentId]
      return Promise.resolve({
        ok: true,
        json: async () => ({ history: config?.historyEntries || [{ id: 'history-1' }] }),
      })
    }

    if (url.includes('/api/teacher/assignments/') && url.endsWith('/feedback-return')) {
      const body = JSON.parse(String(init?.body || '{}')) as {
        student_id: string
        feedback: string
        expected_doc_updated_at: string | null
      }
      const config = studentMap[body.student_id]
      const baseDoc = makeStudentWork(body.student_id, config || { graded: false }).doc
      expect(body.expected_doc_updated_at).toBe(baseDoc.updated_at)
      const returnedAt = '2026-02-20T14:05:00Z'

      return Promise.resolve({
        ok: true,
        json: async () => ({
          doc: {
            ...baseDoc,
            feedback: body.feedback,
            teacher_feedback_draft: null,
            teacher_feedback_draft_updated_at: null,
            feedback_returned_at: returnedAt,
            ai_feedback_suggestion: null,
            ai_feedback_suggested_at: null,
            ai_feedback_model: null,
          },
          entry: {
            id: 'feedback-return-1',
            assignment_id: 'assignment-1',
            assignment_doc_id: baseDoc.id,
            student_id: body.student_id,
            entry_kind: 'teacher_feedback',
            body: body.feedback,
            returned_at: returnedAt,
            created_by: 'teacher-1',
            created_at: returnedAt,
          },
        }),
      })
    }

    if (url.includes('/api/teacher/assignments/') && url.endsWith('/grade')) {
      const body = JSON.parse(String(init?.body || '{}')) as {
        student_id: string
        score_completion: number
        score_thinking: number
        score_workflow: number
        feedback: string
        save_mode?: 'draft' | 'graded'
      }
      const config = studentMap[body.student_id]
      const baseDoc = makeStudentWork(body.student_id, config || { graded: false }).doc

      return Promise.resolve({
        ok: true,
        json: async () => ({
          doc: {
            ...baseDoc,
            score_completion: body.score_completion,
            score_thinking: body.score_thinking,
            score_workflow: body.score_workflow,
            teacher_feedback_draft: body.feedback,
            teacher_feedback_draft_updated_at: '2026-02-20T13:05:00Z',
            graded_at: body.save_mode === 'graded' ? '2026-02-20T13:05:00Z' : null,
            graded_by: body.save_mode === 'graded' ? 'teacher@example.com' : null,
          },
        }),
      })
    }

    return Promise.resolve({
      ok: false,
      json: async () => ({ error: `Unhandled fetch in test: ${url}` }),
    })
  })
}

function clearInspectorSectionsCookies() {
  document.cookie = 'pika_teacher_student_work_sections%3Aclassroom-1=; Path=/; Max-Age=0; SameSite=Lax'
  document.cookie = 'pika_teacher_student_work_sections%3Aclassroom-2=; Path=/; Max-Age=0; SameSite=Lax'
  document.cookie = 'pika_teacher_student_work_visible_sections%3Aclassroom-1=; Path=/; Max-Age=0; SameSite=Lax'
  document.cookie = 'pika_teacher_student_work_visible_sections%3Aclassroom-2=; Path=/; Max-Age=0; SameSite=Lax'
}

function writeInspectorSectionsCookie(classroomId: string, value: string) {
  document.cookie = `pika_teacher_student_work_sections%3A${encodeURIComponent(classroomId)}=${encodeURIComponent(value)}; Path=/; SameSite=Lax`
}

function mockVisualViewport(width: number, height = 900) {
  Object.defineProperty(window, 'visualViewport', {
    configurable: true,
    value: {
      width,
      height,
      offsetTop: 0,
      offsetLeft: 0,
      scale: 1,
      addEventListener: () => {},
      removeEventListener: () => {},
    },
  })
}

describe('TeacherStudentWorkPanel', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn())
    clearInspectorSectionsCookies()
    mockVisualViewport(1440)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    clearInspectorSectionsCookies()
  })

  function recoveryHarness() {
    const readState = vi.fn()
    const props = { onWorkReadStateChange: readState, classroomId: 'classroom-1', assignmentId: 'assignment-1', studentId: 'student-1',
      mode: 'details' as const, inspectorWidth: 40, totalWidth: 1200 }
    const baseline = makeStudentWork('student-1', { graded: true })
    let detail = () => Promise.resolve({ ok: true, status: 200, json: async () => baseline })
    const writes: any[] = []
    let write = () => Promise.resolve({ ok: true, json: async () => ({ doc: baseline.doc }) })
    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input, init) => {
      if (init?.method === 'POST') {
        writes.push({ url: String(input), body: JSON.parse(init.body) })
        return write()
      }
      if (String(input).endsWith('/repolight/runs')) return Promise.resolve({ok:true,json:async()=>({state:'disabled',source:{available:false,repositoryUrl:null,githubUsername:null,usernameProvenance:'none',requirementId:null,period:null,periodDefaulted:false,notice:null},run:null})})
      if (String(input).includes('/students/')) return detail()
      return Promise.resolve({ ok: true, json: async () => ({ history: [] }) })
    })
    return { props, baseline, writes, readState, setDetail: (next: typeof detail) => { detail = next },
      setWrite: (next: typeof write) => { write = next } }
  }

  it('identifies the saved score as previous after resubmission, until edited', async () => {
    const h = recoveryHarness()
    h.setDetail(() => Promise.resolve({ ok: true, status: 200, json: async () => ({
      ...h.baseline, status: 'resubmitted',
      doc: { ...h.baseline.doc, submitted_at: '2026-02-21T12:00:00Z' },
    }) }))
    render(<TeacherStudentWorkPanel {...h.props} />)
    expect(await screen.findByText('Previous score')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Completion score'), { target: { value: '6' } })
    expect(screen.queryByText('Previous score')).not.toBeInTheDocument()
  })

  it.each(['503 response', 'interrupted response body'] as const)('retains dirty controls through %s and equal-revision retry', async (failure) => {
    const h = recoveryHarness()
    const { rerender } = render(<TeacherStudentWorkPanel {...h.props} />)
    const comment = await screen.findByPlaceholderText('Leave a comment...') as HTMLTextAreaElement
    fireEvent.change(comment, { target: { value: 'Keep my live comment' } })
    fireEvent.change(screen.getByLabelText('Completion score'), { target: { value: '6' } })
    comment.focus()
    comment.setSelectionRange(2, 8)
    const scroller = screen.getByTestId('grading-inspector-pane').firstElementChild as HTMLElement
    scroller.scrollTop = 120
    h.setDetail(() => Promise.resolve(failure === 'interrupted response body'
      ? new Response(new ReadableStream({ start(controller) { controller.error(new TypeError('Network connection lost')) } }), { status: 200 })
      : { ok: false, status: 503, json: async () => ({ error: 'Unavailable' }) }) as any)
    rerender(<TeacherStudentWorkPanel {...h.props} refreshKey={1} />)
    await screen.findByRole('button', { name: 'Try again' })
    expect(h.readState).toHaveBeenLastCalledWith({ classroomId: 'classroom-1', assignmentId: 'assignment-1', studentId: 'student-1', writesPaused: true })
    expect(screen.getByPlaceholderText('Leave a comment...')).toBe(comment)
    expect(comment).toHaveFocus()
    expect(comment).toHaveValue('Keep my live comment')
    expect([comment.selectionStart, comment.selectionEnd]).toEqual([2, 8])
    expect(scroller.scrollTop).toBe(120)
    expect(comment).toBeEnabled()
    expect(screen.getByLabelText('Completion score')).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Draft' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Final' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Send comment' })).toBeDisabled()
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 1000)) })
    expect(h.writes).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: 'Send comment' }))
    expect(h.writes).toEqual([])
    const held = createDeferred<any>()
    h.setDetail(() => held.promise)
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(screen.getByRole('button', { name: 'Draft' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Send comment' })).toBeDisabled()
    expect(comment).toBeEnabled()
    expect(screen.getByLabelText('Completion score')).toBeEnabled()
    fireEvent.change(comment, { target: { value: 'Edited during retry' } })
    await act(async () => { held.resolve({ ok: true, status: 200, json: async () => h.baseline }) })
    expect(screen.getByPlaceholderText('Leave a comment...')).toBe(comment)
    expect(comment).toHaveValue('Edited during retry')
    expect(screen.getByLabelText('Completion score')).toHaveValue(6)
    expect(screen.getByRole('button', { name: 'Draft' })).toBeEnabled()
    expect(h.readState).toHaveBeenLastCalledWith({ classroomId: 'classroom-1', assignmentId: 'assignment-1', studentId: 'student-1', writesPaused: false })
    expect(screen.getByRole('button', { name: 'Send comment' })).toBeEnabled()
    await waitFor(() => expect(h.writes).toHaveLength(1), { timeout: 1500 })
    expect(h.writes[0].body.expected_doc_updated_at).toBe(h.baseline.doc.updated_at)
    expect(h.writes[0].body.feedback).toBe('Edited during retry')
  })

  it('keeps the draft and blocks dispatch when a warm read finds a changed revision', async () => {
    const h = recoveryHarness()
    const { rerender } = render(<TeacherStudentWorkPanel {...h.props} />)
    const comment = await screen.findByPlaceholderText('Leave a comment...')
    fireEvent.change(comment, { target: { value: 'Local draft' } })
    h.setDetail(() => Promise.resolve({ ok: true, status: 200, json: async () => ({ ...h.baseline,
      doc: { ...h.baseline.doc, updated_at: '2026-02-20T14:00:00Z', teacher_feedback_draft: 'Remote draft' } }) }))
    rerender(<TeacherStudentWorkPanel {...h.props} refreshKey={1} />)
    await screen.findByText(/Student work changed/)
    expect(comment).toHaveValue('Local draft')
    expect(comment).toBeEnabled()
    expect(screen.getByLabelText('Completion score')).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Draft' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Send comment' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Send comment' }))
    fireEvent.click(screen.getByRole('button', { name: 'Draft' }))
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 1000)) })
    expect(h.writes).toEqual([])
  })

  it.each([401, 403, 404, 400])('hides protected content and blocks dispatch after detail status %s', async (status) => {
    const h = recoveryHarness()
    const { rerender } = render(<TeacherStudentWorkPanel {...h.props} />)
    const comment = await screen.findByPlaceholderText('Leave a comment...')
    fireEvent.change(comment, { target: { value: 'Local draft' } })
    h.setDetail(() => Promise.resolve({ ok: false, status, json: async () => ({ error: 'Sensitive server message' }) } as any))
    rerender(<TeacherStudentWorkPanel {...h.props} refreshKey={1} />)
    await screen.findByText('Student work unavailable')
    expect(screen.queryByPlaceholderText('Leave a comment...')).not.toBeInTheDocument()
    expect(screen.queryByText('Sensitive server message')).not.toBeInTheDocument()
    expect(screen.queryByTestId('rich-text-viewer')).not.toBeInTheDocument()
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 1000)) })
    expect(h.writes).toEqual([])
  })

  it('keeps a malformed successful response unavailable instead of offering unsafe retry', async () => {
    const h = recoveryHarness()
    const { rerender } = render(<TeacherStudentWorkPanel {...h.props} />)
    const comment = await screen.findByPlaceholderText('Leave a comment...')
    fireEvent.change(comment, { target: { value: 'Local draft' } })
    h.setDetail(() => Promise.resolve(new Response('Not JSON', { status: 200 })) as any)
    rerender(<TeacherStudentWorkPanel {...h.props} refreshKey={1} />)
    await screen.findByText('Student work unavailable')
    expect(screen.queryByPlaceholderText('Leave a comment...')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
    expect(h.writes).toEqual([])
  })

  it('retries an initial 503 even when the failed response body is malformed', async () => {
    const h = recoveryHarness()
    h.setDetail(() => Promise.resolve({ ok: false, status: 503, json: async () => { throw new SyntaxError('Bad gateway HTML') } } as any))
    render(<TeacherStudentWorkPanel {...h.props} />)
    await screen.findByText('Could not load student work')
    expect(screen.queryByPlaceholderText('Leave a comment...')).not.toBeInTheDocument()
    h.setDetail(() => Promise.resolve({ ok: true, status: 200, json: async () => h.baseline }))
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByPlaceholderText('Leave a comment...')).toHaveValue('Nice work')
    expect(h.writes).toEqual([])
  })

  it.each(['fetch rejection', 'body rejection'] as const)('recovers an initial network %s with a GET retry', async (failure) => {
    const h = recoveryHarness()
    h.setDetail(() => failure === 'fetch rejection'
      ? Promise.reject(new TypeError('Failed to fetch'))
      : Promise.resolve(new Response(new ReadableStream({ start(controller) { controller.error(new TypeError('Network connection lost')) } }), { status: 200 })) as any)
    render(<TeacherStudentWorkPanel {...h.props} />)
    await screen.findByText('Could not load student work')
    h.setDetail(() => Promise.resolve({ ok: true, status: 200, json: async () => h.baseline }))
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await screen.findByPlaceholderText('Leave a comment...')
    expect(h.writes).toEqual([])
  })

  it('defers a refresh until the in-flight grade acknowledgement and retains newer local edits', async () => {
    const h = recoveryHarness()
    const pendingWrite = createDeferred<any>()
    const acknowledged = { ...h.baseline, doc: { ...h.baseline.doc, graded_at: null,
      updated_at: '2026-02-20T14:00:00Z' } }
    h.setWrite(() => pendingWrite.promise)
    const { rerender } = render(<TeacherStudentWorkPanel {...h.props} />)
    const comment = await screen.findByPlaceholderText('Leave a comment...')
    fireEvent.click(screen.getByRole('button', { name: 'Draft' }))
    expect(h.writes).toHaveLength(1)
    const read = vi.fn(() => Promise.resolve({ ok: true, status: 200, json: async () => acknowledged }))
    h.setDetail(read)
    rerender(<TeacherStudentWorkPanel {...h.props} refreshKey={1} />)
    await screen.findByText('Refreshing student work. Saving is paused.')
    expect(read).not.toHaveBeenCalled()
    fireEvent.change(comment, { target: { value: 'Typed after save began' } })
    await act(async () => { pendingWrite.resolve({ ok: true, json: async () => ({ doc: acknowledged.doc }) }) })
    await waitFor(() => expect(read).toHaveBeenCalledTimes(1))
    expect(comment).toHaveValue('Typed after save began')
    h.setWrite(() => Promise.resolve({ ok: true, json: async () => ({ doc: acknowledged.doc }) }))
    await waitFor(() => expect(h.writes).toHaveLength(2), { timeout: 1500 })
    expect(h.writes[1].body.expected_doc_updated_at).toBe(acknowledged.doc.updated_at)
    expect(h.writes[1].body.feedback).toBe('Typed after save began')
  })

  it.each(['classroomId', 'assignmentId', 'studentId'] as const)('blocks stale writes when %s changes and the new owner read fails', async (ownerField) => {
    const h = recoveryHarness()
    const template = vi.fn()
    const { rerender } = render(<TeacherStudentWorkPanel {...h.props} mode="overview" onGradeTemplateChange={template} />)
    const comment = await screen.findByPlaceholderText('Leave a comment...')
    fireEvent.change(comment, { target: { value: 'Old owner draft' } })
    const pending = createDeferred<any>()
    h.setDetail(() => pending.promise)
    rerender(<TeacherStudentWorkPanel {...h.props} {...{ [ownerField]: 'next-owner' }} mode="overview" onGradeTemplateChange={template} />)
    expect(comment).toBeDisabled()
    expect(template).toHaveBeenLastCalledWith(null)
    fireEvent.click(screen.getByRole('button', { name: 'Draft' }))
    await act(async () => { pending.resolve({ ok: false, status: 503, json: async () => ({}) }) })
    await screen.findByText('Could not load student work')
    expect(screen.queryByPlaceholderText('Leave a comment...')).not.toBeInTheDocument()
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 1000)) })
    expect(h.writes).toEqual([])
  })

  it('ignores an old-owner grade acknowledgement after the new student loads', async () => {
    const h = recoveryHarness()
    const template = vi.fn()
    const pendingWrite = createDeferred<any>()
    h.setWrite(() => pendingWrite.promise)
    const { rerender } = render(<TeacherStudentWorkPanel {...h.props} mode="workspace" splitPaneView="content-grading" onGradeTemplateChange={template} />)
    await screen.findByPlaceholderText('Leave a comment...')
    fireEvent.click(screen.getByRole('button', { name: 'Draft' }))
    h.setDetail(() => Promise.resolve({ ok: true, status: 200, json: async () => makeStudentWork('student-2',
      { graded: true, teacherFeedbackDraft: 'Student two draft' }) }))
    rerender(<TeacherStudentWorkPanel {...h.props} studentId="student-2" mode="workspace" splitPaneView="content-grading" onGradeTemplateChange={template} />)
    await waitFor(() => expect(screen.getByPlaceholderText('Leave a comment...')).toHaveValue('Student two draft'))
    await act(async () => { pendingWrite.resolve({ ok: true, json: async () => ({ doc: { ...h.baseline.doc,
      teacher_feedback_draft: 'Old acknowledgement', updated_at: '2026-02-20T15:00:00Z' } }) }) })
    expect(screen.getByPlaceholderText('Leave a comment...')).toHaveValue('Student two draft')
    expect(screen.getByRole('button', { name: 'Final' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('rich-text-viewer')).toHaveTextContent('Work for student-2')
    expect(template).toHaveBeenLastCalledWith(expect.objectContaining({ studentId: 'student-2',
      feedbackDraft: 'Student two draft', expectedDocUpdatedAt: h.baseline.doc.updated_at }))
  })

  it('keeps the named region focused from initial retry through loading and success', async () => {
    const h = recoveryHarness()
    h.setDetail(() => Promise.resolve({ ok: false, status: 503, json: async () => ({}) } as any))
    render(<TeacherStudentWorkPanel {...h.props} />)
    const retry = await screen.findByRole('button', { name: 'Try again' })
    const region = screen.getByRole('region', { name: 'Student work' })
    const pending = createDeferred<any>()
    h.setDetail(() => pending.promise)
    retry.focus()
    fireEvent.click(retry)
    await screen.findByText('Loading student work')
    expect(region).toHaveFocus()
    await act(async () => { pending.resolve({ ok: true, status: 200, json: async () => h.baseline }) })
    expect(await screen.findByPlaceholderText('Leave a comment...')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Student work' })).toBe(region)
    expect(region).toHaveFocus()
  })

  it('ignores a late old-owner read after a different assignment owner has loaded', async () => {
    const h = recoveryHarness()
    const { rerender } = render(<TeacherStudentWorkPanel {...h.props} />)
    await screen.findByPlaceholderText('Leave a comment...')
    const pending = createDeferred<any>()
    h.setDetail(() => pending.promise)
    rerender(<TeacherStudentWorkPanel {...h.props} refreshKey={1} />)
    const next = { ...h.baseline, doc: { ...h.baseline.doc, teacher_feedback_draft: 'New assignment draft' } }
    h.setDetail(() => Promise.resolve({ ok: true, status: 200, json: async () => next }))
    rerender(<TeacherStudentWorkPanel {...h.props} assignmentId="assignment-2" refreshKey={1} />)
    await waitFor(() => expect(screen.getByPlaceholderText('Leave a comment...')).toHaveValue('New assignment draft'))
    await act(async () => { pending.resolve({ ok: true, status: 200, json: async () => h.baseline }) })
    expect(screen.getByPlaceholderText('Leave a comment...')).toHaveValue('New assignment draft')
  })

  it('hydrates a clean same-owner refresh from the confirmed remote revision', async () => {
    const h = recoveryHarness()
    const { rerender } = render(<TeacherStudentWorkPanel {...h.props} />)
    const comment = await screen.findByPlaceholderText('Leave a comment...')
    h.setDetail(() => Promise.resolve({ ok: true, status: 200, json: async () => ({ ...h.baseline,
      doc: { ...h.baseline.doc, teacher_feedback_draft: 'New server comment', updated_at: '2026-02-20T16:00:00Z' } }) }))
    rerender(<TeacherStudentWorkPanel {...h.props} refreshKey={1} />)
    await waitFor(() => expect(comment).toHaveValue('New server comment'))
    expect(h.writes).toEqual([])
  })

  it('keeps the actual grading control, selection, focus and scroller across grading layouts', async () => {
    mockFetchByStudent({ 'student-1': { graded: true, teacherFeedbackDraft: 'Keep this comment draft' } })
    const readState = vi.fn()
    const props = { onWorkReadStateChange: readState, classroomId: 'classroom-1', assignmentId: 'assignment-1', studentId: 'student-1',
      mode: 'workspace' as const, inspectorWidth: 40, totalWidth: 1200 }
    const { rerender } = render(<TeacherStudentWorkPanel {...props} workspaceInspectorOnly splitPaneView="students-grading" />)
    const comment = await screen.findByPlaceholderText('Leave a comment...') as HTMLTextAreaElement
    const scroller = screen.getByTestId('grading-inspector-pane').firstElementChild as HTMLDivElement
    comment.focus()
    comment.setSelectionRange(2, 8)
    scroller.scrollTop = 120
    rerender(<TeacherStudentWorkPanel {...props} workspaceInspectorOnly={false} splitPaneView="content-grading" />)
    expect(screen.getByPlaceholderText('Leave a comment...')).toBe(comment)
    expect(screen.getByTestId('grading-inspector-pane').firstElementChild).toBe(scroller)
    expect(comment).toHaveFocus()
    expect([comment.selectionStart, comment.selectionEnd]).toEqual([2, 8])
    expect(scroller.scrollTop).toBe(120)
    rerender(<TeacherStudentWorkPanel {...props} workspaceInspectorOnly splitPaneView="students-grading" />)
    expect(screen.getByPlaceholderText('Leave a comment...')).toBe(comment)
    expect(comment).toHaveFocus()
    expect([comment.selectionStart, comment.selectionEnd]).toEqual([2, 8])
    expect(scroller.scrollTop).toBe(120)
  })

  it('renders the new inspector sections in order with grade mode actions', async () => {
    mockFetchByStudent({
      'student-1': { graded: false, authenticityScore: 64 },
    })

    render(
      <TeacherStudentWorkPanel
        classroomId="classroom-1"
        assignmentId="assignment-1"
        studentId="student-1"
        mode="details"
        inspectorCollapsed={false}
        inspectorWidth={40}
        totalWidth={1200}
      />,
    )

    await screen.findByTestId('grading-inspector-pane')

    const sectionIds = Array.from(
      document.querySelectorAll('[data-testid^="inspector-section-"]'),
    ).map((element) => element.getAttribute('data-testid'))
    expect(sectionIds).toEqual([
      'inspector-section-grades',
      'inspector-section-comments',
      'inspector-section-history',
    ])

    const gradesSection = screen.getByTestId('inspector-section-grades')
    const authenticitySummary = screen.getByText('Authenticity 64%')
    expect(within(gradesSection).queryByText('0%')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Set Completion score to 0' })).toHaveAttribute('aria-pressed', 'false')
    expect(authenticitySummary).toHaveClass('text-text-muted', 'tabular-nums')
    expect(authenticitySummary.closest('.text-right')).toBeInTheDocument()
    expect(within(gradesSection).getByText('Total')).toBeInTheDocument()
    expect(within(gradesSection).getByText('30')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Comments' })).toBeInTheDocument()
    expect(screen.queryByText('No draft')).not.toBeInTheDocument()
    expect(screen.queryByTestId('inspector-section-repo')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Repo' })).not.toBeInTheDocument()

    expect(screen.getByLabelText('Completion score')).toBeInTheDocument()
    for (const label of ['Completion', 'Thinking', 'Workflow']) {
      fireEvent.click(screen.getByRole('button', { name: `Set ${label} score to 0` }))
    }
    expect(within(gradesSection).getByText('0%')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Set Completion score to 0' })).toHaveAttribute('aria-pressed', 'true')
    const completionQuickScore = screen.getByRole('button', { name: 'Set Completion score to 6' })
    fireEvent.click(completionQuickScore)
    expect(completionQuickScore).toHaveClass('bg-primary-solid', 'text-text-inverse')
    expect(screen.getByPlaceholderText('Leave a comment...')).toBeInTheDocument()
    expect(screen.queryByTestId('history-list')).not.toBeInTheDocument()
    expect(screen.queryByText('Contribution')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Analyze Repo' })).not.toBeInTheDocument()

    expect(within(gradesSection).queryByRole('button', { name: 'AI grade' })).not.toBeInTheDocument()
    const gradeModeToggle = within(gradesSection).getByTestId('grade-mode-toggle')
    expect(within(gradeModeToggle).getByRole('button', { name: 'Draft' })).toHaveAttribute('aria-pressed', 'false')
    expect(within(gradeModeToggle).getByRole('button', { name: 'Final' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(gradesSection).queryByRole('button', { name: 'Save' })).not.toBeInTheDocument()
    const feedbackSection = screen.getByTestId('inspector-section-comments')
    expect(within(feedbackSection).getByRole('button', { name: 'Send comment' })).toBeInTheDocument()
  })

  it('clears the comment draft after sending a comment and shows the sent comment', async () => {
    mockFetchByStudent({
      'student-1': { graded: false },
    })

    const user = userEvent.setup()
    render(
      <TeacherStudentWorkPanel
        classroomId="classroom-1"
        assignmentId="assignment-1"
        studentId="student-1"
        mode="details"
        inspectorCollapsed={false}
        inspectorWidth={40}
        totalWidth={1200}
      />,
    )

    const draft = await screen.findByPlaceholderText('Leave a comment...')
    await user.type(draft, 'Use stronger evidence in the second paragraph.')
    await user.click(screen.getByRole('button', { name: 'Send comment' }))

    await waitFor(() => {
      expect(draft).toHaveValue('')
    })
    expect(screen.getByText('Comments Sent')).toBeInTheDocument()
    expect(screen.getByText('Use stronger evidence in the second paragraph.')).toBeInTheDocument()
  })

  it.each(['feedback_returned_at', 'returned_at'] as const)('keeps sent comments out of the draft after reopening work with %s', async (returnField) => {
    const payload = makeStudentWork('student-1', { graded: true, teacherFeedbackDraft: null, feedbackEntries: [
      { id: 'sent-1', body: 'Nice work', returned_at: '2026-02-20T14:05:00Z' },
    ] })
    Object.assign(payload.doc, { [returnField]: '2026-02-20T14:05:00Z' })
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockImplementation((input: RequestInfo | URL) => Promise.resolve({
      ok: true,
      json: async () => String(input).includes('/history') ? { history: [] } : payload,
    }))
    render(<TeacherStudentWorkPanel classroomId="classroom-1" assignmentId="assignment-1" studentId="student-1" mode="details" inspectorCollapsed={false} inspectorWidth={40} totalWidth={1200} />)
    expect(await screen.findByPlaceholderText('Leave a comment...')).toHaveValue('')
    expect(screen.getByText('Nice work')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Send comment' })).toBeDisabled()
  })

  it('preserves the comment draft when sending fails', async () => {
    mockFetchByStudent({ 'student-1': { graded: false } })
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    const baseFetch = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => String(input).endsWith('/feedback-return')
      ? Promise.resolve({ ok: false, json: async () => ({ error: 'Send failed' }) })
      : baseFetch(input, init))
    render(<TeacherStudentWorkPanel classroomId="classroom-1" assignmentId="assignment-1" studentId="student-1" mode="details" inspectorCollapsed={false} inspectorWidth={40} totalWidth={1200} />)
    const draft = await screen.findByPlaceholderText('Leave a comment...')
    fireEvent.change(draft, { target: { value: 'Keep this comment for retry.' } })
    await userEvent.setup().click(screen.getByRole('button', { name: 'Send comment' }))
    await screen.findByText('Send failed')
    expect(draft).toHaveValue('Keep this comment for retry.')
  })

  it('cancels pending grade autosave before sending a comment', async () => {
    mockFetchByStudent({
      'student-1': { graded: false },
    })
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    const baseFetch = fetchMock.getMockImplementation()!
    const feedbackResponse = createDeferred<any>()
    fetchMock.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/feedback-return')) return feedbackResponse.promise
      return baseFetch(input, init)
    })

    const user = userEvent.setup()
    render(
      <TeacherStudentWorkPanel
        classroomId="classroom-1"
        assignmentId="assignment-1"
        studentId="student-1"
        mode="details"
        inspectorCollapsed={false}
        inspectorWidth={40}
        totalWidth={1200}
      />,
    )

    const draft = await screen.findByPlaceholderText('Leave a comment...')
    await user.type(draft, 'Feedback that should only be sent once.')
    await user.click(screen.getByRole('button', { name: 'Send comment' }))

    expect(screen.getByLabelText('Completion score')).toBeDisabled()
    expect(screen.getByLabelText('Thinking score')).toBeDisabled()
    expect(screen.getByLabelText('Workflow score')).toBeDisabled()
    expect(draft).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Draft' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Final' })).toBeDisabled()

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1100))
    })
    expect(fetchMock.mock.calls.filter(([input]) => String(input).endsWith('/grade'))).toHaveLength(0)

    const returnedAt = '2026-02-20T14:05:00Z'
    feedbackResponse.resolve({
      ok: true,
      json: async () => ({
        doc: {
          ...makeStudentWork('student-1', { graded: false }).doc,
          feedback: 'Feedback that should only be sent once.',
          teacher_feedback_draft: null,
          teacher_feedback_draft_updated_at: null,
          feedback_returned_at: returnedAt,
        },
        entry: {
          id: 'feedback-return-pending-save',
          assignment_id: 'assignment-1',
          student_id: 'student-1',
          entry_kind: 'teacher_feedback',
          author_type: 'teacher',
          body: 'Feedback that should only be sent once.',
          returned_at: returnedAt,
          created_at: returnedAt,
          created_by: 'teacher-1',
        },
      }),
    })

    await waitFor(() => expect(draft).toHaveValue(''))
  })

  it('cancels a pending autosave when grading mutations are disabled externally', async () => {
    mockFetchByStudent({
      'student-1': { graded: false },
    })
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    const user = userEvent.setup()
    const { rerender } = render(
      <TeacherStudentWorkPanel
        classroomId="classroom-1"
        assignmentId="assignment-1"
        studentId="student-1"
        mode="details"
        inspectorCollapsed={false}
        inspectorWidth={40}
        totalWidth={1200}
      />,
    )

    const draft = await screen.findByPlaceholderText('Leave a comment...')
    await user.type(draft, 'Do not persist while the parent is returning work.')
    rerender(
      <TeacherStudentWorkPanel
        classroomId="classroom-1"
        assignmentId="assignment-1"
        studentId="student-1"
        mode="details"
        inspectorCollapsed={false}
        inspectorWidth={40}
        totalWidth={1200}
        mutationsDisabled
      />,
    )

    expect(draft).toBeDisabled()
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1100))
    })
    expect(fetchMock.mock.calls.filter(([input]) => String(input).endsWith('/grade'))).toHaveLength(0)
  })

  it('keeps the focused comment editor active while grade autosave is in flight', async () => {
    mockFetchByStudent({
      'student-1': { graded: false },
    })
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>
    const baseFetch = fetchMock.getMockImplementation()!
    const gradeResponse = createDeferred<any>()
    fetchMock.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/grade')) return gradeResponse.promise
      return baseFetch(input, init)
    })

    const user = userEvent.setup()
    render(
      <TeacherStudentWorkPanel
        classroomId="classroom-1"
        assignmentId="assignment-1"
        studentId="student-1"
        mode="details"
        inspectorCollapsed={false}
        inspectorWidth={40}
        totalWidth={1200}
      />,
    )

    const draft = await screen.findByPlaceholderText('Leave a comment...')
    await user.type(draft, 'Wait for this autosave.')

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1100))
    })
    const sendButton = screen.getByRole('button', { name: 'Send comment' })
    expect(draft).toBeEnabled()
    expect(draft).toHaveFocus()
    expect(sendButton).toBeDisabled()
    expect(screen.getByLabelText('Completion score')).toBeDisabled()
    expect(screen.getByLabelText('Thinking score')).toBeDisabled()
    expect(screen.getByLabelText('Workflow score')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Draft' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Final' })).toBeDisabled()

    gradeResponse.resolve({
      ok: true,
      json: async () => ({
        doc: {
          ...makeStudentWork('student-1', { graded: false }).doc,
          teacher_feedback_draft: 'Wait for this autosave.',
          teacher_feedback_draft_updated_at: '2026-02-20T14:00:00Z',
        },
      }),
    })

    await waitFor(() => expect(sendButton).toBeEnabled())
  })

  it('renders structured artifacts when the written response is empty', async () => {
    mockFetchByStudent({
      'student-1': {
        graded: false,
        emptyContent: true,
        submissionArtifacts: [
          {
            id: 'artifact-1',
            assignment_doc_id: 'doc-student-1',
            requirement_id: 'req-link',
            student_id: 'student-1',
            type: 'link',
            url: 'https://demo.example.com',
            storage_path: null,
            metadata_json: {},
            validation_status: 'valid',
            validation_message: null,
            validated_at: '2026-02-20T12:00:00Z',
            created_at: '2026-02-20T12:00:00Z',
            updated_at: '2026-02-20T12:00:00Z',
          },
        ],
      },
    })

    render(
      <TeacherStudentWorkPanel
        classroomId="classroom-1"
        assignmentId="assignment-1"
        studentId="student-1"
        mode="details"
        inspectorCollapsed={false}
        inspectorWidth={40}
        totalWidth={1200}
      />,
    )

    expect(await screen.findByText('Attachments')).toBeInTheDocument()
    expect(screen.getByText(/Link . demo.example.com/i)).toBeInTheDocument()
    expect(screen.queryByText('No work submitted yet')).not.toBeInTheDocument()
  })

  it('renders an upload-only current document instead of the empty state', async () => {
    mockFetchByStudent({
      'student-1': {
        graded: false,
        content: {
          type: 'doc',
          content: [
            {
              type: 'imageUpload',
              attrs: { accept: 'image/*', limit: 1, maxSize: 10_000_000 },
            },
          ],
        },
      },
    })

    render(
      <TeacherStudentWorkPanel
        classroomId="classroom-1"
        assignmentId="assignment-1"
        studentId="student-1"
        mode="details"
        inspectorCollapsed={false}
        inspectorWidth={40}
        totalWidth={1200}
      />,
    )

    expect(await screen.findByTestId('rich-text-viewer')).toHaveTextContent('imageUpload')
    expect(screen.queryByText('No work submitted yet')).not.toBeInTheDocument()
  })

  it('renders submission artifact titles, kinds, and required status in student details', async () => {
    mockFetchByStudent({
      'student-1': {
        graded: false,
        emptyContent: true,
        submissionRequirements: [
          {
            id: 'req-demo',
            assignment_id: 'assignment-1',
            type: 'link',
            label: 'Published demo',
            instructions: '',
            required: true,
            position: 0,
            validation_policy_json: {},
            created_at: '2026-02-20T12:00:00Z',
            updated_at: '2026-02-20T12:00:00Z',
          },
          {
            id: 'req-repo',
            assignment_id: 'assignment-1',
            type: 'repo_link',
            label: 'Source repo',
            instructions: '',
            required: true,
            position: 1,
            validation_policy_json: {},
            created_at: '2026-02-20T12:00:00Z',
            updated_at: '2026-02-20T12:00:00Z',
          },
          {
            id: 'req-screenshot',
            assignment_id: 'assignment-1',
            type: 'image',
            label: 'Process screenshot',
            instructions: '',
            required: false,
            position: 2,
            validation_policy_json: {},
            created_at: '2026-02-20T12:00:00Z',
            updated_at: '2026-02-20T12:00:00Z',
          },
        ],
        submissionArtifacts: [
          {
            id: 'artifact-1',
            assignment_doc_id: 'doc-student-1',
            requirement_id: 'req-demo',
            student_id: 'student-1',
            type: 'link',
            url: 'https://demo.example.com',
            storage_path: null,
            metadata_json: {},
            validation_status: 'valid',
            validation_message: null,
            validated_at: '2026-02-20T12:00:00Z',
            created_at: '2026-02-20T12:00:00Z',
            updated_at: '2026-02-20T12:00:00Z',
          },
          {
            id: 'artifact-2',
            assignment_doc_id: 'doc-student-1',
            requirement_id: 'req-repo',
            student_id: 'student-1',
            type: 'repo_link',
            url: 'https://github.com/codepetca/pika',
            storage_path: null,
            metadata_json: {
              repo_owner: 'codepetca',
              repo_name: 'pika',
              normalized_url: 'https://github.com/codepetca/pika',
            },
            validation_status: 'valid',
            validation_message: null,
            validated_at: '2026-02-20T12:00:00Z',
            created_at: '2026-02-20T12:00:00Z',
            updated_at: '2026-02-20T12:00:00Z',
          },
          {
            id: 'artifact-3',
            assignment_doc_id: 'doc-student-1',
            requirement_id: 'req-screenshot',
            student_id: 'student-1',
            type: 'image',
            url: 'https://cdn.example.com/submission-images/process.png',
            storage_path: 'student-1/assignment-1/process.png',
            metadata_json: {},
            validation_status: 'valid',
            validation_message: null,
            validated_at: '2026-02-20T12:00:00Z',
            created_at: '2026-02-20T12:00:00Z',
            updated_at: '2026-02-20T12:00:00Z',
          },
        ],
      },
    })

    render(
      <TeacherStudentWorkPanel
        classroomId="classroom-1"
        assignmentId="assignment-1"
        studentId="student-1"
        mode="details"
        inspectorCollapsed={false}
        inspectorWidth={40}
        totalWidth={1200}
      />,
    )

    expect(await screen.findByText('Attachments')).toBeInTheDocument()
    expect(screen.getByText('Published demo')).toBeInTheDocument()
    expect(screen.getByText('Source repo')).toBeInTheDocument()
    expect(screen.getByText('Process screenshot')).toBeInTheDocument()
    expect(screen.getByText(/Link . demo.example.com/i)).toBeInTheDocument()
    expect(screen.getByText(/Repo . github.com\/codepetca\/pika/i)).toBeInTheDocument()
    expect(screen.getByText(/Image . cdn.example.com\/submission-images/i)).toBeInTheDocument()
    expect(screen.queryByText('Required submission')).not.toBeInTheDocument()
    expect(screen.queryByText('Optional submission')).not.toBeInTheDocument()
    expect(screen.queryByText('Public link')).not.toBeInTheDocument()
  })

  it('shows dashed cards for missing configured attachments in student details', async () => {
    mockFetchByStudent({
      'student-1': {
        graded: false,
        emptyContent: true,
        submissionRequirements: [
          {
            id: 'req-demo',
            assignment_id: 'assignment-1',
            type: 'link',
            label: 'Published demo',
            instructions: '',
            required: false,
            position: 0,
            validation_policy_json: {},
            created_at: '2026-02-20T12:00:00Z',
            updated_at: '2026-02-20T12:00:00Z',
          },
        ],
        submissionArtifacts: [],
      },
    })

    render(
      <TeacherStudentWorkPanel
        classroomId="classroom-1"
        assignmentId="assignment-1"
        studentId="student-1"
        mode="details"
        inspectorCollapsed={false}
        inspectorWidth={40}
        totalWidth={1200}
      />,
    )

    expect(await screen.findByText('Attachments')).toBeInTheDocument()
    expect(screen.getByText('Published demo')).toBeInTheDocument()
    expect(screen.getByText('Missing')).toBeInTheDocument()
    expect(screen.queryByText('No work submitted yet')).not.toBeInTheDocument()
  })

  it('uses edit-mode checkboxes to hide inspector cards outside edit mode', async () => {
    mockFetchByStudent({
      'student-1': { graded: false },
    })

    const user = userEvent.setup()
    const panelProps = {
      classroomId: 'classroom-1',
      assignmentId: 'assignment-1',
      studentId: 'student-1',
      mode: 'details' as const,
      inspectorCollapsed: false,
      inspectorWidth: 40,
      totalWidth: 1200,
    }
    const { rerender } = render(
      <TeacherStudentWorkPanel
        {...panelProps}
        inspectorEditMode
      />,
    )

    const historySection = await screen.findByTestId('inspector-section-history')
    const historyVisibility = within(historySection).getByRole('checkbox', { name: 'Show History card' })
    expect(historyVisibility).toBeChecked()
    expect(screen.queryByTestId('inspector-section-repo')).not.toBeInTheDocument()

    await user.click(historyVisibility)

    expect(historyVisibility).not.toBeChecked()

    rerender(<TeacherStudentWorkPanel {...panelProps} />)

    expect(screen.queryByTestId('inspector-section-history')).not.toBeInTheDocument()

    rerender(
      <TeacherStudentWorkPanel
        {...panelProps}
        inspectorEditMode
      />,
    )

    const hiddenHistorySection = screen.getByTestId('inspector-section-history')
    const hiddenHistoryVisibility = within(hiddenHistorySection).getByRole('checkbox', {
      name: 'Show History card',
    })
    expect(hiddenHistoryVisibility).not.toBeChecked()

    await user.click(hiddenHistoryVisibility)

    expect(hiddenHistoryVisibility).toBeChecked()

    rerender(<TeacherStudentWorkPanel {...panelProps} />)

    expect(screen.getByTestId('inspector-section-history')).toBeInTheDocument()
  })

  it('collapses inspector cards when edit mode is entered', async () => {
    mockFetchByStudent({
      'student-1': { graded: false },
    })

    const panelProps = {
      classroomId: 'classroom-1',
      assignmentId: 'assignment-1',
      studentId: 'student-1',
      mode: 'details' as const,
      inspectorCollapsed: false,
      inspectorWidth: 40,
      totalWidth: 1200,
    }
    const { rerender } = render(<TeacherStudentWorkPanel {...panelProps} />)

    expect(await screen.findByLabelText('Completion score')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Leave a comment...')).toBeInTheDocument()

    rerender(
      <TeacherStudentWorkPanel
        {...panelProps}
        inspectorEditMode
      />,
    )

    expect(screen.getByRole('button', { name: 'Grade' })).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByRole('button', { name: 'Comments' })).toHaveAttribute('aria-expanded', 'false')
    await waitFor(() => {
      expect(screen.queryByLabelText('Completion score')).not.toBeInTheDocument()
    })
    expect(screen.queryByPlaceholderText('Leave a comment...')).not.toBeInTheDocument()
  })

  it.each(['11', '5.5'])('keeps an invalid partial score of %s unsaved until corrected', async value => {
    mockFetchByStudent({ 'student-1': { graded: false } })
    const gradeCalls = () => (global.fetch as ReturnType<typeof vi.fn>).mock.calls
      .filter(([url]) => String(url).endsWith('/grade'))
    render(<TeacherStudentWorkPanel classroomId="classroom-1" assignmentId="assignment-1"
      studentId="student-1" mode="details" inspectorCollapsed={false} inspectorWidth={40} totalWidth={1200} />)
    const input = await screen.findByLabelText('Completion score')
    fireEvent.change(input, { target: { value } })
    expect(await screen.findByText('Scores must be integers 0–10', {}, { timeout: 2500 })).toBeInTheDocument()
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(gradeCalls()).toHaveLength(0)
    fireEvent.change(input, { target: { value: '6' } })
    await waitFor(() => expect(gradeCalls()).toHaveLength(1), { timeout: 2500 })
    expect(JSON.parse(String(gradeCalls()[0][1].body))).toMatchObject({ score_completion: 6, save_mode: 'draft' })
  })

  it('autosaves blanks as a draft while keeping an explicit zero and finalizing a complete rubric', async () => {
    mockFetchByStudent({ 'student-1': { graded: false } })
    const gradeBodies = () => (global.fetch as ReturnType<typeof vi.fn>).mock.calls
      .filter(([url]) => String(url).endsWith('/grade'))
      .map(([, init]) => JSON.parse(String(init.body)))
    render(<TeacherStudentWorkPanel classroomId="classroom-1" assignmentId="assignment-1"
      studentId="student-1" mode="details" inspectorCollapsed={false} inspectorWidth={40} totalWidth={1200} />)
    fireEvent.change(await screen.findByLabelText('Completion score'), { target: { value: '0' } })
    await waitFor(() => expect(gradeBodies()[0]).toMatchObject({
      save_mode: 'draft', score_completion: 0, score_thinking: null, score_workflow: null,
    }), { timeout: 2500 })
    expect(screen.getByText('Ungraded')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Thinking score'), { target: { value: '7' } })
    fireEvent.change(screen.getByLabelText('Workflow score'), { target: { value: '8' } })
    await waitFor(() => expect(gradeBodies()[1]).toMatchObject({
      save_mode: 'graded', score_completion: 0, score_thinking: 7, score_workflow: 8,
    }), { timeout: 2500 })
  })

  it('autosaves valid grading edits as final by default without a save button', async () => {
    const gradeBodies: Array<Record<string, unknown>> = []

    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)

      if (url.includes('/api/teacher/assignments/') && url.includes('/students/')) {
        return Promise.resolve({
          ok: true,
          json: async () => makeStudentWork('student-1', { graded: false }),
        })
      }

      if (url.includes('/api/assignment-docs/') && url.includes('/history')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ history: [] }),
        })
      }

      if (url.includes('/api/teacher/assignments/') && url.endsWith('/grade')) {
        const body = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>
        gradeBodies.push(body)
        return Promise.resolve({
          ok: true,
          json: async () => ({
            doc: {
              ...makeStudentWork('student-1', { graded: true }).doc,
              score_completion: 6,
              score_thinking: 7,
              score_workflow: 8,
              teacher_feedback_draft: 'Teacher note',
              teacher_feedback_draft_updated_at: '2026-02-20T13:05:00Z',
              graded_at: '2026-02-20T13:05:00Z',
              graded_by: 'teacher@example.com',
            },
          }),
        })
      }

      return Promise.resolve({
        ok: false,
        json: async () => ({ error: `Unhandled fetch in test: ${url}` }),
      })
    })

    const user = userEvent.setup()
    render(
      <TeacherStudentWorkPanel
        classroomId="classroom-1"
        assignmentId="assignment-1"
        studentId="student-1"
        mode="details"
        inspectorCollapsed={false}
        inspectorWidth={40}
        totalWidth={1200}
      />,
    )

    await screen.findByLabelText('Completion score')

    await user.click(screen.getByRole('button', { name: 'Set Completion score to 6' }))
    await user.click(screen.getByRole('button', { name: 'Set Thinking score to 7' }))
    await user.click(screen.getByRole('button', { name: 'Set Workflow score to 8' }))
    fireEvent.change(screen.getByPlaceholderText('Leave a comment...'), {
      target: { value: 'Teacher note' },
    })

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1100))
    })

    await waitFor(() => {
      expect(gradeBodies).toHaveLength(1)
    })
    expect(gradeBodies[0]).toMatchObject({
      student_id: 'student-1',
      score_completion: 6,
      score_thinking: 7,
      score_workflow: 8,
      feedback: 'Teacher note',
      save_mode: 'graded',
    })
    expect(screen.getByText('Graded Feb 20, 8:05 AM')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument()
  })

  it('autosaves comment-only edits after switching to draft', async () => {
    const gradeBodies: Array<Record<string, unknown>> = []

    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)

      if (url.includes('/api/teacher/assignments/') && url.includes('/students/')) {
        return Promise.resolve({
          ok: true,
          json: async () => makeStudentWork('student-1', { graded: false }),
        })
      }

      if (url.includes('/api/assignment-docs/') && url.includes('/history')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ history: [] }),
        })
      }

      if (url.includes('/api/teacher/assignments/') && url.endsWith('/grade')) {
        const body = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>
        gradeBodies.push(body)
        return Promise.resolve({
          ok: true,
          json: async () => ({
            doc: {
              ...makeStudentWork('student-1', { graded: false }).doc,
              score_completion: body.score_completion ?? null,
              score_thinking: body.score_thinking ?? null,
              score_workflow: body.score_workflow ?? null,
              teacher_feedback_draft: body.feedback ?? null,
              teacher_feedback_draft_updated_at: '2026-02-20T13:05:00Z',
              graded_at: null,
              graded_by: null,
            },
          }),
        })
      }

      return Promise.resolve({
        ok: false,
        json: async () => ({ error: `Unhandled fetch in test: ${url}` }),
      })
    })

    const user = userEvent.setup()
    render(
      <TeacherStudentWorkPanel
        classroomId="classroom-1"
        assignmentId="assignment-1"
        studentId="student-1"
        mode="details"
        inspectorCollapsed={false}
        inspectorWidth={40}
        totalWidth={1200}
      />,
    )

    await screen.findByPlaceholderText('Leave a comment...')
    await user.click(screen.getByRole('button', { name: 'Draft' }))

    await waitFor(() => {
      expect(gradeBodies).toHaveLength(1)
    })
    gradeBodies.length = 0

    await user.type(screen.getByPlaceholderText('Leave a comment...'), 'Teacher note')

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1100))
    })

    await waitFor(() => {
      expect(gradeBodies).toHaveLength(1)
    })
    expect(gradeBodies[0]).toMatchObject({
      student_id: 'student-1',
      score_completion: null,
      score_thinking: null,
      score_workflow: null,
      feedback: 'Teacher note',
      save_mode: 'draft',
    })
    expect(screen.getByText('Draft autosaved')).toBeInTheDocument()
  })

  it('clears the draft autosaved label shortly after a successful autosave', async () => {
    const gradeBodies: Array<Record<string, unknown>> = []

    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)

      if (url.includes('/api/teacher/assignments/') && url.includes('/students/')) {
        return Promise.resolve({
          ok: true,
          json: async () => makeStudentWork('student-1', { graded: false }),
        })
      }

      if (url.includes('/api/assignment-docs/') && url.includes('/history')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ history: [] }),
        })
      }

      if (url.includes('/api/teacher/assignments/') && url.endsWith('/grade')) {
        const body = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>
        gradeBodies.push(body)
        return Promise.resolve({
          ok: true,
          json: async () => ({
            doc: {
              ...makeStudentWork('student-1', { graded: false }).doc,
              score_completion: body.score_completion ?? null,
              score_thinking: body.score_thinking ?? null,
              score_workflow: body.score_workflow ?? null,
              teacher_feedback_draft: body.feedback ?? null,
              teacher_feedback_draft_updated_at: '2026-02-20T13:05:00Z',
              graded_at: null,
              graded_by: null,
            },
          }),
        })
      }

      return Promise.resolve({
        ok: false,
        json: async () => ({ error: `Unhandled fetch in test: ${url}` }),
      })
    })

    const user = userEvent.setup()
    render(
      <TeacherStudentWorkPanel
        classroomId="classroom-1"
        assignmentId="assignment-1"
        studentId="student-1"
        mode="details"
        inspectorCollapsed={false}
        inspectorWidth={40}
        totalWidth={1200}
      />,
    )

    await screen.findByPlaceholderText('Leave a comment...')
    await user.click(screen.getByRole('button', { name: 'Draft' }))

    await waitFor(() => {
      expect(gradeBodies).toHaveLength(1)
    })
    gradeBodies.length = 0

    await user.type(screen.getByPlaceholderText('Leave a comment...'), 'Teacher note')

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1100))
    })

    await waitFor(() => {
      expect(gradeBodies).toHaveLength(1)
    })
    expect(screen.getByText('Draft autosaved')).toBeInTheDocument()

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 2600))
    })

    expect(screen.queryByText('Draft autosaved')).not.toBeInTheDocument()
  })

  it('marks the current grade as graded on demand', async () => {
    const gradeBodies: Array<Record<string, unknown>> = []

    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)

      if (url.includes('/api/teacher/assignments/') && url.includes('/students/')) {
        return Promise.resolve({
          ok: true,
          json: async () => makeStudentWork('student-1', { graded: false }),
        })
      }

      if (url.includes('/api/assignment-docs/') && url.includes('/history')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ history: [] }),
        })
      }

      if (url.includes('/api/teacher/assignments/') && url.endsWith('/grade')) {
        const body = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>
        gradeBodies.push(body)
        return Promise.resolve({
          ok: true,
          json: async () => ({
            doc: {
              ...makeStudentWork('student-1', { graded: true }).doc,
              score_completion: 7,
              score_thinking: 8,
              score_workflow: 9,
              teacher_feedback_draft: 'Nice work',
              teacher_feedback_draft_updated_at: '2026-02-20T13:05:00Z',
              graded_at: '2026-02-20T13:05:00Z',
              graded_by: 'teacher@example.com',
            },
          }),
        })
      }

      return Promise.resolve({
        ok: false,
        json: async () => ({ error: `Unhandled fetch in test: ${url}` }),
      })
    })

    const user = userEvent.setup()
    render(
      <TeacherStudentWorkPanel
        classroomId="classroom-1"
        assignmentId="assignment-1"
        studentId="student-1"
        mode="details"
        inspectorCollapsed={false}
        inspectorWidth={40}
        totalWidth={1200}
      />,
    )

    await screen.findByLabelText('Completion score')
    await user.click(screen.getByRole('button', { name: 'Set Completion score to 7' }))
    await user.click(screen.getByRole('button', { name: 'Set Thinking score to 8' }))
    await user.click(screen.getByRole('button', { name: 'Set Workflow score to 9' }))
    await user.click(screen.getByRole('button', { name: 'Final' }))

    await waitFor(() => {
      expect(gradeBodies.at(-1)).toMatchObject({ save_mode: 'graded' })
    })
    expect(screen.getByText('Graded Feb 20, 8:05 AM')).toBeInTheDocument()
  })

  it('persists expanded and collapsed sections per classroom when switching students', async () => {
    mockFetchByStudent({
      'student-1': { graded: false },
      'student-2': { graded: false },
    })

    const user = userEvent.setup()
    const { rerender } = render(
      <TeacherStudentWorkPanel
        classroomId="classroom-1"
        assignmentId="assignment-1"
        studentId="student-1"
        mode="details"
        inspectorCollapsed={false}
        inspectorWidth={40}
        totalWidth={1200}
      />,
    )

    await user.click(await screen.findByRole('button', { name: 'History' }))
    await user.click(screen.getByRole('button', { name: 'Grade' }))

    expect(await screen.findByTestId('history-list')).toHaveAttribute('data-has-lifecycle', 'no')
    expect(screen.getByTestId('history-list')).toHaveAttribute('data-show-heading', 'no')
    await waitFor(() => {
      expect(screen.queryByLabelText('Completion score')).not.toBeInTheDocument()
    })

    rerender(
      <TeacherStudentWorkPanel
        classroomId="classroom-1"
        assignmentId="assignment-1"
        studentId="student-2"
        mode="details"
        inspectorCollapsed={false}
        inspectorWidth={40}
        totalWidth={1200}
      />,
    )

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        '/api/teacher/assignments/assignment-1/students/student-2',
        undefined,
      )
    })

    expect(await screen.findByTestId('history-list')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.queryByLabelText('Completion score')).not.toBeInTheDocument()
    })
  })

  it('falls back to the default expanded sections when the cookie is invalid', async () => {
    writeInspectorSectionsCookie('classroom-1', 'nope,grades')
    mockFetchByStudent({
      'student-1': { graded: false },
    })

    render(
      <TeacherStudentWorkPanel
        classroomId="classroom-1"
        assignmentId="assignment-1"
        studentId="student-1"
        mode="details"
        inspectorCollapsed={false}
        inspectorWidth={40}
        totalWidth={1200}
      />,
    )

    expect(await screen.findByLabelText('Completion score')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Leave a comment...')).toBeInTheDocument()
    expect(screen.queryByTestId('history-list')).not.toBeInTheDocument()
    expect(screen.queryByText('Contribution')).not.toBeInTheDocument()
  })

  it('keeps classroom-specific section state isolated', async () => {
    writeInspectorSectionsCookie('classroom-2', 'history')
    mockFetchByStudent({
      'student-1': { graded: false },
    })

    render(
      <TeacherStudentWorkPanel
        classroomId="classroom-1"
        assignmentId="assignment-1"
        studentId="student-1"
        mode="details"
        inspectorCollapsed={false}
        inspectorWidth={40}
        totalWidth={1200}
      />,
    )

    expect(await screen.findByLabelText('Completion score')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Leave a comment...')).toBeInTheDocument()
    expect(screen.queryByTestId('history-list')).not.toBeInTheDocument()
  })

  it('keeps legacy repo marking absent and the new Repository review collapsed until explicitly opened', async () => {
    mockFetchByStudent({
      'student-1': {
        graded: false,
        repoUrl: 'https://github.com/example/student-1-repo',
        githubUsername: 'student1',
        repoReviewResult: {
          github_login: 'student1',
          relative_contribution_share: 0.8,
          spread_score: 0.7,
          iteration_score: 0.6,
        },
      },
    })

    render(
      <TeacherStudentWorkPanel
        classroomId="classroom-1"
        assignmentId="assignment-1"
        studentId="student-1"
        mode="details"
        inspectorCollapsed={false}
        inspectorWidth={40}
        totalWidth={1200}
      />,
    )

    await screen.findByTestId('grading-inspector-pane')
    expect(screen.queryByTestId('inspector-section-repo')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Repo' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Analyze Repo' })).not.toBeInTheDocument()
    expect(screen.queryByText('Contribution')).not.toBeInTheDocument()
    expect(screen.queryByText('Consistency')).not.toBeInTheDocument()
    expect(screen.queryByText('Iteration')).not.toBeInTheDocument()
    expect(screen.getByRole('button', {name:'Repository'})).toHaveAttribute('aria-expanded','false')
    expect((global.fetch as ReturnType<typeof vi.fn>).mock.calls.some(([url]) => String(url).includes('/repolight/'))).toBe(false)
  })

  it('keeps TeacherWorkInspector summary clicks and keyboard toggles accessible', async () => {
    mockFetchByStudent({
      'student-1': { graded: false },
    })

    const user = userEvent.setup()
    render(
      <TeacherStudentWorkPanel
        classroomId="classroom-1"
        assignmentId="assignment-1"
        studentId="student-1"
        mode="details"
        inspectorCollapsed={false}
        inspectorWidth={40}
        totalWidth={1200}
      />,
    )

    const historySection = await screen.findByTestId('inspector-section-history')
    expect(screen.queryByTestId('history-list')).not.toBeInTheDocument()

    const historySummary = within(historySection)
      .getAllByText((_, node) => node?.textContent === 'Authenticity —')
      .find((node) => node.tagName.toLowerCase() === 'span')
    expect(historySummary).toBeTruthy()
    await user.click(historySummary!)

    expect(screen.getByTestId('history-list')).toBeInTheDocument()

    const historyHeader = within(historySection).getByRole('button', { name: 'History' })
    historyHeader.focus()
    await user.keyboard('{Enter}')
    expect(historyHeader).toHaveAttribute('aria-expanded', 'false')
    await waitFor(() => {
      expect(screen.queryByTestId('history-list')).not.toBeInTheDocument()
    })
  })

  it('updates the individual-mode preview when hovering a history entry', async () => {
    mockFetchByStudent({
      'student-1': {
        graded: false,
        historyEntries: [
          {
            id: 'history-older',
            assignment_doc_id: 'doc-student-1',
            patch: null,
            snapshot: {
              type: 'doc',
              content: [
                {
                  type: 'paragraph',
                  content: [{ type: 'text', text: 'Older saved work' }],
                },
              ],
            },
            word_count: 3,
            char_count: 16,
            paste_word_count: 0,
            keystroke_count: 10,
            trigger: 'save',
            created_at: '2026-02-20T11:00:00Z',
          },
          {
            id: 'history-newer',
            assignment_doc_id: 'doc-student-1',
            patch: null,
            snapshot: {
              type: 'doc',
              content: [
                {
                  type: 'paragraph',
                  content: [{ type: 'text', text: 'Newer saved work' }],
                },
              ],
            },
            word_count: 3,
            char_count: 16,
            paste_word_count: 0,
            keystroke_count: 10,
            trigger: 'save',
            created_at: '2026-02-20T12:00:00Z',
          },
        ],
      },
    })

    const user = userEvent.setup()
    render(
      <TeacherStudentWorkPanel
        classroomId="classroom-1"
        assignmentId="assignment-1"
        studentId="student-1"
        mode="details"
        inspectorCollapsed={false}
        inspectorWidth={40}
        totalWidth={1200}
      />,
    )

    await user.click(await screen.findByRole('button', { name: 'History' }))

    expect(screen.getByTestId('rich-text-viewer')).toHaveTextContent('Work for student-1')

    await user.hover(screen.getByRole('button', { name: 'history-older' }))

    expect(screen.getByTestId('rich-text-viewer')).toHaveTextContent('Older saved work')
    expect(screen.getByTestId('rich-text-viewer')).toHaveAttribute('data-history-preview-mode', 'focused')
    expect(screen.getByText('Previewing save from Fri Feb 20 6:00 AM')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'history-older' }))

    expect(screen.getByTestId('rich-text-viewer')).toHaveAttribute('data-history-preview-mode', 'locked')
    expect(screen.getByTestId('history-list')).toHaveAttribute('data-hover-enabled', 'no')
    await user.hover(screen.getByRole('button', { name: 'history-newer' }))
    expect(screen.getByTestId('rich-text-viewer')).toHaveTextContent('Older saved work')
    await user.click(screen.getByRole('button', { name: 'Exit preview' }))
    expect(screen.getByTestId('rich-text-viewer')).toHaveAttribute('data-history-preview-mode', 'current')
    expect(screen.getByTestId('rich-text-viewer')).toHaveTextContent('Work for student-1')
  })

  it('renders an upload-only history preview when the current document is empty', async () => {
    mockFetchByStudent({
      'student-1': {
        graded: false,
        emptyContent: true,
        historyEntries: [
          {
            id: 'history-upload',
            assignment_doc_id: 'doc-student-1',
            patch: null,
            snapshot: {
              type: 'doc',
              content: [
                {
                  type: 'imageUpload',
                  attrs: { accept: 'image/*', limit: 1, maxSize: 10_000_000 },
                },
              ],
            },
            word_count: 0,
            char_count: 0,
            paste_word_count: 0,
            keystroke_count: 0,
            trigger: 'save',
            created_at: '2026-02-20T11:00:00Z',
          },
        ],
      },
    })

    const user = userEvent.setup()
    render(
      <TeacherStudentWorkPanel
        classroomId="classroom-1"
        assignmentId="assignment-1"
        studentId="student-1"
        mode="details"
        inspectorCollapsed={false}
        inspectorWidth={40}
        totalWidth={1200}
      />,
    )

    await user.click(await screen.findByRole('button', { name: 'History' }))
    await user.hover(screen.getByRole('button', { name: 'history-upload' }))

    expect(screen.getByTestId('rich-text-viewer')).toHaveTextContent('imageUpload')
    expect(screen.getByTestId('rich-text-viewer')).toHaveAttribute('data-history-preview-mode', 'focused')
    expect(screen.queryByText('No work submitted yet')).not.toBeInTheDocument()
  })

  it('shows no comments summary pills when collapsed and keeps expanded returned feedback details', async () => {
    mockFetchByStudent({
      'student-1': {
        graded: false,
        teacherFeedbackDraft: 'Teacher draft',
        feedbackEntries: [
          {
            id: 'feedback-1',
            body: 'Returned feedback body',
            returned_at: '2026-02-20T14:00:00Z',
          },
        ],
      },
    })

    const user = userEvent.setup()
    render(
      <TeacherStudentWorkPanel
        classroomId="classroom-1"
        assignmentId="assignment-1"
        studentId="student-1"
        mode="details"
        inspectorCollapsed={false}
        inspectorWidth={40}
        totalWidth={1200}
      />,
    )

    expect(await screen.findByText('Returned feedback body')).toBeInTheDocument()
    expect(screen.getByText('Returned feedback body')).toBeInTheDocument()
    expect(screen.getByText('Feb 20')).toBeInTheDocument()
    expect(screen.queryByText('Feb 20, 9:00 AM')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Comments' }))

    await waitFor(() => {
      expect(screen.queryByPlaceholderText('Leave a comment...')).not.toBeInTheDocument()
    })
    expect(screen.queryByText('Draft present')).not.toBeInTheDocument()
    expect(screen.queryByText('1 returned')).not.toBeInTheDocument()
  })

  it('prepends AI comment suggestion into the comment draft and marks it as an AI draft until focus', async () => {
    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)

      if (url.includes('/api/teacher/assignments/') && url.includes('/students/')) {
        return Promise.resolve({
          ok: true,
          json: async () =>
            makeStudentWork('student-1', {
              graded: false,
              teacherFeedbackDraft: 'Teacher note',
              aiFeedbackSuggestion: 'AI feedback suggestion',
            }),
        })
      }

      if (url.includes('/api/assignment-docs/') && url.includes('/history')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ history: [] }),
        })
      }

      return Promise.resolve({
        ok: false,
        json: async () => ({ error: `Unhandled fetch in test: ${url}` }),
      })
    })

    render(
      <TeacherStudentWorkPanel
        classroomId="classroom-1"
        assignmentId="assignment-1"
        studentId="student-1"
        mode="details"
        inspectorCollapsed={false}
        inspectorWidth={40}
        totalWidth={1200}
      />,
    )

    const draft = await screen.findByPlaceholderText('Leave a comment...')
    expect(draft).toHaveValue('AI feedback suggestion\n\nTeacher note')
    expect(draft).toHaveClass('border-primary')
    expect(draft).toHaveClass('bg-info-bg')
    expect(screen.getByText('AI draft')).toBeInTheDocument()

    await userEvent.setup().click(draft)

    expect(draft).toHaveValue('AI feedback suggestion\n\nTeacher note')
    expect(draft).not.toHaveClass('border-primary')
    expect(draft).not.toHaveClass('bg-info-bg')
    expect(screen.queryByText('AI draft')).not.toBeInTheDocument()
  })

  it('does not restore stale AI comments after the teacher edits the draft', async () => {
    mockFetchByStudent({
      'student-1': {
        graded: false,
        teacherFeedbackDraft: 'Edited teacher comment',
        teacherFeedbackDraftUpdatedAt: '2026-02-20T13:05:00Z',
        aiFeedbackSuggestion: 'Original AI feedback',
        aiFeedbackSuggestedAt: '2026-02-20T13:00:00Z',
      },
    })

    render(
      <TeacherStudentWorkPanel
        classroomId="classroom-1"
        assignmentId="assignment-1"
        studentId="student-1"
        mode="details"
        inspectorCollapsed={false}
        inspectorWidth={40}
        totalWidth={1200}
      />,
    )

    const draft = await screen.findByPlaceholderText('Leave a comment...')
    expect(draft).toHaveValue('Edited teacher comment')
    expect(screen.queryByText('AI draft')).not.toBeInTheDocument()
  })

  it('renders overview mode as inspector-only without submission content', async () => {
    mockFetchByStudent({
      'student-1': { graded: false },
    })

    render(
      <TeacherStudentWorkPanel
        classroomId="classroom-1"
        assignmentId="assignment-1"
        studentId="student-1"
        mode="overview"
        inspectorCollapsed={false}
        inspectorWidth={40}
        totalWidth={1200}
      />,
    )

    expect(await screen.findByTestId('grading-inspector-pane')).toBeInTheDocument()
    expect(screen.queryByTestId('rich-text-viewer')).not.toBeInTheDocument()
  })

  it('highlights requested inspector sections', async () => {
    mockFetchByStudent({
      'student-1': { graded: false },
    })

    render(
      <TeacherStudentWorkPanel
        classroomId="classroom-1"
        assignmentId="assignment-1"
        studentId="student-1"
        mode="overview"
        highlightedInspectorSections={['grades', 'comments']}
      />,
    )

    await screen.findByTestId('grading-inspector-pane')

    expect(screen.getByTestId('inspector-section-history')).not.toHaveAttribute('data-highlighted')
    expect(screen.getByTestId('inspector-section-grades')).toHaveAttribute('data-highlighted', 'true')
    expect(screen.getByTestId('inspector-section-comments')).toHaveAttribute('data-highlighted', 'true')
  })

  it('clears the grade template while the next overview student loads', async () => {
    const deferredStudent2 = createDeferred<any>()

    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)

      if (url.includes('/api/teacher/assignments/assignment-1/students/student-1')) {
        return Promise.resolve({
          ok: true,
          json: async () => makeStudentWork('student-1', {
            graded: true,
            teacherFeedbackDraft: 'Student 1 feedback',
          }),
        })
      }

      if (url.includes('/api/teacher/assignments/assignment-1/students/student-2')) {
        return Promise.resolve({
          ok: true,
          json: async () => deferredStudent2.promise,
        })
      }

      if (url.includes('/api/assignment-docs/') && url.includes('/history')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ history: [] }),
        })
      }

      return Promise.resolve({
        ok: false,
        json: async () => ({ error: `Unhandled fetch in test: ${url}` }),
      })
    })

    const onGradeTemplateChange = vi.fn()
    const { rerender } = render(
      <TeacherStudentWorkPanel
        classroomId="classroom-1"
        assignmentId="assignment-1"
        studentId="student-1"
        mode="overview"
        onGradeTemplateChange={onGradeTemplateChange}
      />,
    )

    await waitFor(() => {
      expect(onGradeTemplateChange).toHaveBeenCalledWith(expect.objectContaining({
        studentId: 'student-1',
        feedbackDraft: 'Student 1 feedback',
      }))
    })

    onGradeTemplateChange.mockClear()

    rerender(
      <TeacherStudentWorkPanel
        classroomId="classroom-1"
        assignmentId="assignment-1"
        studentId="student-2"
        mode="overview"
        onGradeTemplateChange={onGradeTemplateChange}
      />,
    )

    await waitFor(() => {
      expect(onGradeTemplateChange).toHaveBeenLastCalledWith(null)
    })

    expect(onGradeTemplateChange).not.toHaveBeenCalledWith(expect.objectContaining({
      studentId: 'student-2',
      feedbackDraft: 'Student 1 feedback',
    }))

    deferredStudent2.resolve(makeStudentWork('student-2', {
      graded: true,
      teacherFeedbackDraft: 'Student 2 feedback',
    }))

    await waitFor(() => {
      expect(onGradeTemplateChange).toHaveBeenCalledWith(expect.objectContaining({
        studentId: 'student-2',
        feedbackDraft: 'Student 2 feedback',
      }))
    })
  })

  it('keeps prior content visible while the next student loads', async () => {
    const deferredStudent2 = createDeferred<any>()

    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)

      if (url.includes('/api/teacher/assignments/assignment-1/students/student-1')) {
        return Promise.resolve({
          ok: true,
          json: async () => makeStudentWork('student-1', { graded: false }),
        })
      }

      if (url.includes('/api/teacher/assignments/assignment-1/students/student-2')) {
        return Promise.resolve({
          ok: true,
          json: async () => deferredStudent2.promise,
        })
      }

      if (url.includes('/api/assignment-docs/') && url.includes('/history')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ history: [] }),
        })
      }

      return Promise.resolve({
        ok: false,
        json: async () => ({ error: `Unhandled fetch in test: ${url}` }),
      })
    })

    const loadingStateSpy = vi.fn()
    const { rerender } = render(
      <TeacherStudentWorkPanel
        classroomId="classroom-1"
        assignmentId="assignment-1"
        studentId="student-1"
        mode="details"
        inspectorCollapsed={false}
        inspectorWidth={40}
        totalWidth={1200}
        onLoadingStateChange={loadingStateSpy}
      />,
    )

    expect(await screen.findByText(/Work for student-1/)).toBeInTheDocument()

    rerender(
      <TeacherStudentWorkPanel
        classroomId="classroom-1"
        assignmentId="assignment-1"
        studentId="student-2"
        mode="details"
        inspectorCollapsed={false}
        inspectorWidth={40}
        totalWidth={1200}
        onLoadingStateChange={loadingStateSpy}
      />,
    )

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        '/api/teacher/assignments/assignment-1/students/student-2',
        undefined,
      )
    })

    expect(screen.getByText(/Work for student-1/)).toBeInTheDocument()
    expect(loadingStateSpy).toHaveBeenCalledWith(true)

    deferredStudent2.resolve(makeStudentWork('student-2', { graded: false }))

    expect(await screen.findByText(/Work for student-2/)).toBeInTheDocument()
  })

  it('renders details mode without the old shared header and keeps content flush', async () => {
    mockFetchByStudent({
      'student-1': { graded: false },
    })

    render(
      <TeacherStudentWorkPanel
        classroomId="classroom-1"
        assignmentId="assignment-1"
        studentId="student-1"
        mode="details"
        inspectorCollapsed={false}
        inspectorWidth={40}
        totalWidth={1200}
      />,
    )

    expect(await screen.findByTestId('rich-text-viewer')).toHaveAttribute('data-chrome', 'flush')
    expect(screen.queryByTestId('grading-workspace-header')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /show student table only/i })).not.toBeInTheDocument()
    expect(screen.queryByTestId('individual-content-header')).not.toBeInTheDocument()
  })

  it('removes student identity and repo metadata from the top content header in details mode', async () => {
    mockFetchByStudent({
      'student-1': {
        graded: false,
        repoUrl: 'https://github.com/example/student-1-repo',
        githubUsername: 'student1',
      },
    })

    render(
      <TeacherStudentWorkPanel
        classroomId="classroom-1"
        assignmentId="assignment-1"
        studentId="student-1"
        mode="details"
        inspectorCollapsed={false}
        inspectorWidth={40}
        totalWidth={1200}
      />,
    )

    await screen.findByTestId('rich-text-viewer')
    expect(screen.queryByTestId('individual-content-header')).not.toBeInTheDocument()
  })

  it('resets the individual pane split to 50/50 on separator double click', async () => {
    mockFetchByStudent({
      'student-1': { graded: false },
    })

    const onLayoutChange = vi.fn()

    render(
      <TeacherStudentWorkPanel
        classroomId="classroom-1"
        assignmentId="assignment-1"
        studentId="student-1"
        mode="details"
        inspectorCollapsed={false}
        inspectorWidth={40}
        totalWidth={1200}
        onLayoutChange={onLayoutChange}
      />,
    )

    await screen.findByTestId('rich-text-viewer')

    fireEvent.doubleClick(screen.getByRole('separator', { name: 'Resize content and grading panes' }))

    expect(onLayoutChange).toHaveBeenCalledTimes(1)
    expect(onLayoutChange.mock.calls[0]?.[0]).toEqual(expect.any(Function))
    expect(onLayoutChange.mock.calls[0][0]({
      inspectorCollapsed: false,
      inspectorWidth: 40,
    })).toEqual({
      inspectorCollapsed: false,
      inspectorWidth: 50,
    })
  })
  it.each(['saved draft','expired plan','already imported','returned work','fresh suggestion','legacy feedback'])('handles the individual repository summary with %s',async draftKind=>{
    const assignmentId = '10000000-0000-4000-8000-000000000001'
    const studentId = '20000000-0000-4000-8000-000000000001'
    const docId = '30000000-0000-4000-8000-000000000001'
    const runId = '40000000-0000-4000-8000-000000000001'
    const contributorId = 'github-sample-student'
    const summary = {scopeKey:`contributor:${contributorId}`,text:'• 1 commit across 1 day\n\nOct 5 · release\nOct 5  █  1\nOct 5 · due',rulesVersion:'1.0.0'}
    const work = makeStudentWork(studentId,{
      graded:false,repoUrl:'https://github.com/sample-student/sky-hop',
      teacherFeedbackDraft:draftKind === 'legacy feedback' ? null : 'Existing comment.',
      aiFeedbackSuggestion:draftKind === 'fresh suggestion' ? 'Fresh grading suggestion.' : null,
      aiFeedbackSuggestedAt:'2026-02-20T14:00:00Z',
      feedbackEntries:draftKind === 'returned work' ? [
        {id:'prior-feedback',body:'Previously returned comment.',returned_at:'2026-02-20T14:00:00Z'},
      ] : undefined,
    })
    if (draftKind === 'legacy feedback') work.doc.feedback = 'Legacy feedback.'
    if (draftKind === 'returned work') {
      Object.assign(work.doc, {
        is_submitted: false,
        submitted_at: '2026-02-20T13:00:00Z',
        returned_at: '2026-02-20T14:00:00Z',
        feedback_returned_at: '2026-02-20T14:00:00Z',
        feedback: 'Previously returned comment.',
      })
      summary.text = '• 0 observed commits across 0 days\n\nOct 5     0  . Start  . Due\n\nAfter the deadline (observed commits):\nOct 6  █  1'
    }
    work.assignment.id = assignmentId
    work.assignment.title = 'Sky Hop Jam'
    const comment = `Sky Hop Jam\n\n${summary.text}`
    const draft = `Existing comment.\n\n${comment}`
    work.doc.id = docId
    work.doc.assignment_id = assignmentId
    const repoUrl = 'https://github.com/sample-student/sky-hop'
    const source = {available:true,repositoryUrl:repoUrl,githubUsername:'sample-student',usernameProvenance:'legacy',requirementId:null,period:null,periodDefaulted:false,notice:null}
    const run = {id:runId,status:'completed',sourceCurrent:true,canAdvance:false,canImport:true,reportAvailable:true,errorCode:null,nextRetryAt:null}
    const bundle = {...repoLightFixture.bundle,selection:{status:'matched',requestedGithubLogin:'sample-student',contributorId,notice:null}}
    const expired = draftKind === 'expired plan' || draftKind === 'already imported'
    let started = expired
    const fetchMock = vi.mocked(global.fetch)
    fetchMock.mockImplementation(async (input,init)=>{
      const url = String(input)
      const reply = (payload:unknown) => ({ok:true,json:async()=>payload}) as Response
      if (url.endsWith('/repolight/runs')) {
        if (init?.method === 'POST') {started = true;return reply({run})}
        return reply({state:expired ? 'access_required' : 'ready',source,run:started ? run : null})
      }
      if (url.endsWith('/report?importReceipt=1')) return reply({run,report:{reportDigest:'a'.repeat(64),bundle,assignmentSummary:summary,...(draftKind === 'already imported' ? {alreadyImported:true} : {})}})
      if (url.endsWith('/import')) {
        expect(JSON.parse(String(init?.body))).toMatchObject({scopeKey:summary.scopeKey,expectedDocUpdatedAt:work.doc.updated_at,expectedReportDigest:'a'.repeat(64),feedbackText:comment})
        return reply({imported:true,replayed:false,doc:{id:docId,assignment_id:assignmentId,student_id:studentId,updated_at:'2026-10-25T12:00:00Z',teacher_feedback_draft:draft,teacher_feedback_draft_updated_at:'2026-10-25T12:00:00Z'}})
      }
      return reply(url.includes('/history') ? {history:[]} : work)
    })
    render(<TeacherStudentWorkPanel classroomId="classroom-1" assignmentId={assignmentId} studentId={studentId} inspectorCollapsed={false} totalWidth={1200} />)
    fireEvent.click(await screen.findByRole('button',{name:'Repository'}))
    if (expired) {
      await screen.findByText('Repository analysis requires an eligible plan or trial.')
      expect(screen.queryByRole('button',{name:'Analyze repository'})).not.toBeInTheDocument()
      if (draftKind === 'already imported') {
        await waitFor(()=>expect(fetchMock.mock.calls.some(([url])=>String(url).endsWith('/report?importReceipt=1'))).toBe(true))
        await act(async()=>{})
        expect(screen.queryByRole('button',{name:'Add saved summary'})).not.toBeInTheDocument()
        expect(fetchMock.mock.calls.some(([,init])=>init?.method === 'POST')).toBe(false)
        return
      }
      fireEvent.click(await screen.findByRole('button',{name:'Add saved summary'}))
    } else {
      await within(screen.getByTestId('inspector-section-repository')).findByText(repoUrl)
      expect(screen.queryByText('GitHub username: sample-student')).not.toBeInTheDocument()
      fireEvent.click(screen.getByRole('button',{name:'Analyze repository'}))
    }
    if (draftKind === 'fresh suggestion' || draftKind === 'legacy feedback') {
      await screen.findByText('Save the current comment text, then select Analyze repository again.')
      expect(screen.getByRole('button',{name:'Analyze repository'})).toBeEnabled()
      expect(screen.getByPlaceholderText('Leave a comment...')).toHaveValue(
        draftKind === 'legacy feedback' ? 'Legacy feedback.' : 'Fresh grading suggestion.\n\nExisting comment.',
      )
      expect(fetchMock.mock.calls.filter(([,init])=>init?.method === 'POST').map(([url])=>String(url).split('/').at(-1))).toEqual(['runs'])
      return
    }
    await screen.findByText('Summary added to the private comment draft.')
    expect(screen.getByPlaceholderText('Leave a comment...')).toHaveValue(draft)
    if (draftKind === 'returned work') {
      expect(screen.getByText('Previously returned comment.')).toBeInTheDocument()
    }
    expect(screen.queryAllByRole('button',{name:'Analyze repository'})).toHaveLength(expired ? 0 : 1)
    expect(screen.queryByRole('button',{name:/copy comment|add saved summary|retry adding summary/i})).not.toBeInTheDocument()
    fireEvent.change(screen.getByPlaceholderText('Leave a comment...'),{target:{value:`${draft}\n\nTeacher edit.`}})
    expect(screen.getByPlaceholderText('Leave a comment...')).toHaveValue(`${draft}\n\nTeacher edit.`)
    expect(screen.queryByRole('button',{name:'View report'})).not.toBeInTheDocument()
    expect(screen.queryByRole('dialog',{name:'Repository report'})).not.toBeInTheDocument()
    expect(screen.getByLabelText('Completion score')).toHaveValue(null)
    expect(fetchMock.mock.calls.filter(([,init])=>init?.method === 'POST').map(([url])=>String(url).split('/').at(-1))).toEqual(expired ? ['import'] : ['runs','import'])
  })

  it.each([
    ['disabled','Repository analysis is disabled.'],
    ['not_configured','Repository analysis is not configured.'],
    ['unavailable','Repository review is unavailable.'],
    ['access_required','Repository analysis requires an eligible plan or trial.'],
  ])('keeps analysis commands absent when repository configuration is %s',async(state,copy)=>{
    const work = makeStudentWork('student-1',{graded:false,repoUrl:'https://github.com/fixture/project'})
    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation(async(input:RequestInfo | URL)=>({ok:true,json:async()=>String(input).endsWith('/repolight/runs') ? {state,source:{available:false,repositoryUrl:null,githubUsername:null,usernameProvenance:'none',requirementId:null,period:null,periodDefaulted:false,notice:null},run:null} : String(input).includes('/history') ? {history:[]} : work}))
    render(<TeacherStudentWorkPanel classroomId="classroom-1" assignmentId="assignment-1" studentId="student-1" inspectorCollapsed={false} totalWidth={1200} />)
    fireEvent.click(await screen.findByRole('button',{name:'Repository'}))
    await screen.findByText(copy)
    expect(screen.queryByRole('button',{name:'Analyze repository'})).not.toBeInTheDocument()
    expect(screen.queryByRole('button',{name:'View report'})).not.toBeInTheDocument()
    expect((global.fetch as ReturnType<typeof vi.fn>).mock.calls.some(([,init])=>init?.method === 'POST')).toBe(false)
  })

  it.each(['access_required', 'disabled', 'not_configured', 'unavailable'].flatMap(state => ['running', 'failed'].map(status => [state, status] as const)))('shows %s analysis status %s without new analysis controls', async (state, status) => {
    const work = makeStudentWork('student-1',{graded:false,repoUrl:'https://github.com/fixture/project'})
    const source = {available:true,repositoryUrl:work.doc.repo_url,githubUsername:null,usernameProvenance:'none',requirementId:null,period:null,periodDefaulted:false,notice:null}
    const run = {id:'70000000-0000-4000-8000-000000000001',status,sourceCurrent:true,canAdvance:false,canImport:false,reportAvailable:false,errorCode:status === 'failed' ? 'repolight_remote_failed' : null,nextRetryAt:null}
    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation(async(input:RequestInfo | URL)=>({ok:true,json:async()=>String(input).endsWith('/repolight/runs') ? {state,source,run} : String(input).includes('/history') ? {history:[]} : work}))
    render(<TeacherStudentWorkPanel classroomId="classroom-1" assignmentId="assignment-1" studentId="student-1" inspectorCollapsed={false} totalWidth={1200} />)
    fireEvent.click(await screen.findByRole('button',{name:'Repository'}))
    await screen.findByText(new RegExp(`Analysis ${status}`))
    expect(screen.queryByRole('button',{name:'Analyze repository'})).not.toBeInTheDocument()
  })

  it.each([true, false])('shows saved analysis status without a current repository link (saved=%s)', async saved => {
    const work = makeStudentWork('student-1',{graded:false})
    const run = {id:'70000000-0000-4000-8000-000000000001',status:'stale',sourceCurrent:false,canAdvance:false,canImport:false,reportAvailable:true,errorCode:null,nextRetryAt:null}
    const source = {available:false,repositoryUrl:null,githubUsername:null,usernameProvenance:'none',requirementId:null,period:null,periodDefaulted:false,notice:'repolight_repository_required'}
    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation(async(input:RequestInfo | URL)=>{
      const url=String(input)
      return {ok:true,json:async()=>url.endsWith('/repolight/runs') ? {state:'access_required',source,run:saved ? run : null} : url.endsWith('/report') ? {run,report:{reportDigest:'a'.repeat(64),bundle:repoLightFixture.bundle}} : url.includes('/history') ? {history:[]} : work}
    })
    render(<TeacherStudentWorkPanel classroomId="classroom-1" assignmentId="assignment-1" studentId="student-1" inspectorCollapsed={false} totalWidth={1200} />)
    await waitFor(()=>expect((global.fetch as ReturnType<typeof vi.fn>).mock.calls.some(([url])=>String(url).endsWith('/repolight/runs'))).toBe(true))
    if (!saved) { await act(async()=>{}); expect(screen.queryByRole('button',{name:'Repository'})).not.toBeInTheDocument(); return }
    fireEvent.click(await screen.findByRole('button',{name:'Repository'}))
    expect(await screen.findByText('Analysis stale')).toBeInTheDocument()
    expect(screen.queryByRole('button',{name:'View report'})).not.toBeInTheDocument()
    expect(screen.queryByRole('button',{name:'Retry adding summary'})).not.toBeInTheDocument()
    expect(screen.queryByRole('button',{name:'Analyze repository'})).not.toBeInTheDocument()
  })

  it('offers retry after analysis status discovery fails', async () => {
    const work = makeStudentWork('student-1',{graded:false})
    const run = {id:'70000000-0000-4000-8000-000000000001',status:'stale',sourceCurrent:false,canAdvance:false,canImport:false,reportAvailable:true,errorCode:null,nextRetryAt:null}
    const source = {available:false,repositoryUrl:null,githubUsername:null,usernameProvenance:'none',requirementId:null,period:null,periodDefaulted:false,notice:'repolight_repository_required'}
    let reads=0
    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation(async(input:RequestInfo | URL)=>{
      const url=String(input)
      if (url.endsWith('/repolight/runs')) { reads++; if (reads<=2) throw new TypeError('Discovery unavailable'); return {ok:true,json:async()=>({state:'disabled',source,run})} }
      return {ok:true,json:async()=>url.includes('/history') ? {history:[]} : work}
    })
    render(<TeacherStudentWorkPanel classroomId="classroom-1" assignmentId="assignment-1" studentId="student-1" inspectorCollapsed={false} totalWidth={1200} />)
    fireEvent.click(await screen.findByRole('button',{name:'Repository'}))
    expect(await screen.findByRole('alert')).toHaveTextContent('Discovery unavailable')
    fireEvent.click(screen.getByRole('button',{name:'Refresh repository status'}))
    expect(await screen.findByText('Analysis stale')).toBeInTheDocument()
    expect(screen.queryByRole('button',{name:'View report'})).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(reads).toBeGreaterThanOrEqual(3)
  })

  it('requires an explicit choice between submitted repositories before Analyze',async()=>{
    const first = '50000000-0000-4000-8000-000000000001'
    const second = '50000000-0000-4000-8000-000000000002'
    const work = makeStudentWork('student-1',{graded:false,repoUrl:'https://github.com/fixture/first'})
    const source = {repositoryChoices:[{requirementId:first,repositoryUrl:'https://github.com/fixture/first',label:'First project'},{requirementId:second,repositoryUrl:'https://github.com/fixture/second',label:'Second project'}],available:false,repositoryUrl:null,githubUsername:null,usernameProvenance:'none',requirementId:null,period:null,periodDefaulted:false,notice:'repolight_requirement_required'}
    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation(async(input:RequestInfo | URL,init?:RequestInit)=>{
      const url = String(input)
      if (url.endsWith('/repolight/runs')) return {ok:true,json:async()=>init?.method === 'POST' ? {run:{id:'60000000-0000-4000-8000-000000000001',status:'queued',sourceCurrent:true,canAdvance:false,canImport:false,reportAvailable:false,errorCode:null,nextRetryAt:null}} : {state:'ready',source,run:null}}
      return {ok:true,json:async()=>url.includes('/history') ? {history:[]} : work}
    })
    render(<TeacherStudentWorkPanel classroomId="classroom-1" assignmentId="assignment-1" studentId="student-1" inspectorCollapsed={false} totalWidth={1200} />)
    fireEvent.click(await screen.findByRole('button',{name:'Repository'}))
    const select = await screen.findByRole('combobox',{name:'Repository source'})
    expect(screen.getByText('Choose a submitted repository.')).toBeInTheDocument()
    expect(screen.queryByText('repolight requirement required')).not.toBeInTheDocument()
    expect(select).toHaveValue('')
    expect(screen.getByRole('button',{name:'Analyze repository'})).toBeDisabled()
    fireEvent.change(select,{target:{value:second}})
    expect(screen.getByRole('combobox',{name:'Repository source'})).toHaveValue(second)
    await waitFor(()=>expect(screen.getByRole('button',{name:'Analyze repository'})).toBeEnabled())
    fireEvent.click(screen.getByRole('button',{name:'Analyze repository'}))
    await waitFor(()=>expect((global.fetch as ReturnType<typeof vi.fn>).mock.calls.some(([url,init])=>String(url).endsWith('/repolight/runs') && init?.method === 'POST')).toBe(true))
    const post = (global.fetch as ReturnType<typeof vi.fn>).mock.calls.find(([url,init])=>String(url).endsWith('/repolight/runs') && init?.method === 'POST')!
    expect(JSON.parse(String(post[1].body)).requirementId).toBe(second)
  })

  it.each(['disabled','not_configured','ready'])('shows analysis status in %s read-only conditions without fetching the full report',async state=>{
    const work = makeStudentWork('student-1',{graded:false,repoUrl:'https://github.com/fixture/project'})
    const run = {id:'70000000-0000-4000-8000-000000000001',status:'completed',sourceCurrent:true,canAdvance:false,canImport:true,reportAvailable:true,errorCode:null,nextRetryAt:null}
    const source = {available:true,repositoryUrl:work.doc.repo_url,githubUsername:null,usernameProvenance:'none',requirementId:null,period:null,periodDefaulted:false,notice:null}
    ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation(async(input:RequestInfo | URL)=>{
      const url = String(input)
      return {ok:true,json:async()=>url.endsWith('/repolight/runs') ? {state,source,run} : url.endsWith('/report') ? {run,report:{reportDigest:'a'.repeat(64),bundle:repoLightFixture.bundle}} : url.includes('/history') ? {history:[]} : work}
    })
    render(<TeacherStudentWorkPanel classroomId="classroom-1" assignmentId="assignment-1" studentId="student-1" inspectorCollapsed={false} totalWidth={1200} mutationsDisabled />)
    fireEvent.click(await screen.findByRole('button',{name:'Repository'}))
    expect(await screen.findByText('Analysis completed')).toBeInTheDocument()
    expect(screen.queryByRole('button',{name:'View report'})).not.toBeInTheDocument()
    expect((global.fetch as ReturnType<typeof vi.fn>).mock.calls.some(([url])=>String(url).endsWith('/report'))).toBe(false)
    expect((global.fetch as ReturnType<typeof vi.fn>).mock.calls.some(([,init])=>init?.method === 'POST')).toBe(false)
  })

})
