import userEvent from '@testing-library/user-event'
import { renderWithTooltips as render } from '../helpers/renderWithTooltips'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { StudentTestForm } from '@/components/StudentTestForm'
import { createMockTestQuestion } from '../helpers/mocks'

describe('StudentTestForm', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn())
    localStorage.clear()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    localStorage.clear()
  })

  it('simulates submit without saving data', async () => {
    const onSubmitted = vi.fn()

    render(
      <StudentTestForm
        initialDraftRevision={1}
        testId="test-preview-id"
        questions={[
          createMockTestQuestion({
            id: 'q1',
            question_text: 'Which option is correct?',
            options: ['A', 'B'],
            question_type: 'multiple_choice',
            position: 0,
          }),
        ]}
        previewMode
        onSubmitted={onSubmitted}
      />
    )

    fireEvent.click(screen.getByText('A'))
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
    fireEvent.click(screen.getByRole('button', { name: 'Simulate Submit' }))

    await waitFor(() => {
      expect(screen.getByText('Preview mode only. Submission was not saved.')).toBeInTheDocument()
    })

    expect(global.fetch).not.toHaveBeenCalled()
    expect(onSubmitted).not.toHaveBeenCalled()
  })

  it('labels open-response textboxes for assistive technology', () => {
    render(
      <StudentTestForm
        initialDraftRevision={1}
        testId="test-open-response-label-id"
        questions={[
          createMockTestQuestion({
            id: 'q1',
            question_text: 'Explain your reasoning.',
            options: [],
            question_type: 'open_response',
            position: 0,
          }),
        ]}
        previewMode
      />
    )

    expect(screen.getByRole('textbox', { name: 'Response for question 1' })).toBeInTheDocument()
  })

  it('requires non-blank open responses before enabling submit', () => {
    render(
      <StudentTestForm
        initialDraftRevision={1}
        testId="test-open-response-submit-id"
        questions={[
          createMockTestQuestion({
            id: 'q1',
            question_text: 'Explain your reasoning.',
            options: [],
            question_type: 'open_response',
            position: 0,
          }),
        ]}
        previewMode
        onSubmitted={vi.fn()}
      />
    )

    const textbox = screen.getByRole('textbox', { name: 'Response for question 1' })

    expect(screen.queryByRole('button', { name: 'Submit' })).not.toBeInTheDocument()

    fireEvent.change(textbox, { target: { value: '   ' } })
    expect(screen.queryByRole('button', { name: 'Submit' })).not.toBeInTheDocument()

    fireEvent.change(textbox, { target: { value: 'A clear explanation.' } })
    expect(screen.getByRole('button', { name: 'Submit' })).toBeEnabled()
  })

  it('exposes a named flag toggle and persists pointer changes', () => {
    const onSubmitted = vi.fn()

    render(
      <StudentTestForm
        initialDraftRevision={1}
        testId="test-flag-id"
        questions={[
          createMockTestQuestion({
            id: 'q1',
            question_text: 'Which option is correct?',
            options: ['A', 'B'],
            question_type: 'multiple_choice',
            position: 0,
          }),
        ]}
        previewMode
        onSubmitted={onSubmitted}
      />
    )

    const flagToggle = screen.getByRole('button', { name: 'Flag question 1 for review' })
    const flagStatus = screen.getByTestId('student-test-flag-status')

    expect(flagToggle).toHaveAttribute('aria-pressed', 'false')
    expect(flagStatus).toHaveTextContent('')
    expect(flagStatus).toHaveAttribute('role', 'status')
    expect(flagStatus).toHaveAttribute('aria-live', 'polite')
    expect(flagStatus).toHaveAttribute('aria-atomic', 'true')

    fireEvent.click(flagToggle)

    const flaggedQuestions = JSON.parse(localStorage.getItem('pika:flagged-questions:test-flag-id') || '[]')
    expect(flaggedQuestions).toEqual(['q1'])
    expect(flagToggle).toHaveAttribute('aria-pressed', 'true')
    expect(flagStatus).toHaveTextContent('Question 1 flagged for review.')
    expect(screen.getAllByText('Question 1 flagged for review.')).toHaveLength(1)

    fireEvent.click(flagToggle)

    const updatedFlaggedQuestions = JSON.parse(localStorage.getItem('pika:flagged-questions:test-flag-id') || '[]')
    expect(updatedFlaggedQuestions).not.toContain('q1')
    expect(flagToggle).toHaveAttribute('aria-pressed', 'false')
    expect(flagStatus).toHaveTextContent('Question 1 removed from review.')
    expect(screen.getAllByText('Question 1 removed from review.')).toHaveLength(1)
  })

  it('does not announce flags loaded from local storage', () => {
    localStorage.setItem('pika:flagged-questions:test-existing-flag-id', JSON.stringify(['q1']))

    render(
      <StudentTestForm
        initialDraftRevision={1}
        testId="test-existing-flag-id"
        questions={[
          createMockTestQuestion({
            id: 'q1',
            question_text: 'Which option is correct?',
            options: ['A', 'B'],
            question_type: 'multiple_choice',
            position: 0,
          }),
        ]}
        previewMode
        onSubmitted={vi.fn()}
      />
    )

    expect(screen.getByRole('button', { name: 'Flag question 1 for review' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    expect(screen.getByTestId('student-test-flag-status')).toHaveTextContent('')
  })

  it('toggles flagged state exactly once for Enter and Space', async () => {
    const user = userEvent.setup()
    render(
      <StudentTestForm
        initialDraftRevision={1}
        testId="test-flag-keyboard-id"
        questions={[
          createMockTestQuestion({
            id: 'q1',
            question_text: 'Which option is correct?',
            options: ['A', 'B'],
            question_type: 'multiple_choice',
            position: 0,
          }),
        ]}
        previewMode
        onSubmitted={vi.fn()}
      />
    )

    const flagToggle = screen.getByRole('button', { name: 'Flag question 1 for review' })
    const flagStatus = screen.getByTestId('student-test-flag-status')

    flagToggle.focus()
    await user.keyboard('{Enter}')

    expect(flagToggle).toHaveAttribute('aria-pressed', 'true')
    expect(JSON.parse(localStorage.getItem('pika:flagged-questions:test-flag-keyboard-id') || '[]')).toEqual(['q1'])
    expect(flagStatus).toHaveTextContent('Question 1 flagged for review.')
    expect(screen.getAllByText('Question 1 flagged for review.')).toHaveLength(1)

    await user.keyboard(' ')

    expect(flagToggle).toHaveAttribute('aria-pressed', 'false')
    expect(JSON.parse(localStorage.getItem('pika:flagged-questions:test-flag-keyboard-id') || '[]')).toEqual([])
    expect(flagStatus).toHaveTextContent('Question 1 removed from review.')
    expect(screen.getAllByText('Question 1 removed from review.')).toHaveLength(1)
  })

  it('announces actual autosave transitions with controlled timers and promises', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-10T12:00:00Z'))

    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    let resolveSave!: (value: { ok: boolean; json: () => Promise<{ attempt: { draft_revision: number } }> }) => void
    const saveResponse = new Promise<{ ok: boolean; json: () => Promise<{ attempt: { draft_revision: number } }> }>(
      (resolve) => {
        resolveSave = resolve
      }
    )
    fetchMock.mockReturnValueOnce(saveResponse)

    render(
      <StudentTestForm
        initialDraftRevision={1}
        testId="test-autosave-status-id"
        questions={[
          createMockTestQuestion({
            id: 'q1',
            question_text: 'Explain your reasoning.',
            options: [],
            question_type: 'open_response',
            position: 0,
          }),
        ]}
        enableDraftAutosave
        onSubmitted={vi.fn()}
      />
    )

    const textbox = screen.getByRole('textbox', { name: 'Response for question 1' })
    const autosaveStatus = screen.getByTestId('student-test-autosave-status')

    expect(screen.getByText('Saved')).toBeInTheDocument()
    expect(autosaveStatus).toHaveTextContent('')
    expect(autosaveStatus).toHaveAttribute('role', 'status')
    expect(autosaveStatus).toHaveAttribute('aria-live', 'polite')
    expect(autosaveStatus).toHaveAttribute('aria-atomic', 'true')

    fireEvent.change(textbox, { target: { value: 'A retained response.' } })

    expect(screen.getByText('Unsaved', { selector: '.text-xs' })).toBeInTheDocument()
    expect(autosaveStatus).toHaveTextContent('Unsaved changes')

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000)
    })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(screen.getByText('Saving…')).toBeInTheDocument()
    expect(autosaveStatus).toHaveTextContent('Saving')

    await act(async () => {
      resolveSave({ ok: true, json: async () => ({ attempt: { draft_revision: 42 } }) })
      await saveResponse
      await Promise.resolve()
    })

    expect(screen.getByText('Saved', { selector: '.text-xs' })).toBeInTheDocument()
    expect(autosaveStatus).toHaveTextContent('Saved')
  })

  it.each([
    ['succeeds', { ok: true, json: async () => ({ attempt: { draft_revision: 42 } }) }],
    ['fails', { ok: false, json: async () => ({ error: 'Stale save failed' }) }],
  ])(
    'keeps newer changes unsaved when an older autosave %s',
    async (_outcome, firstSaveResult) => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date('2026-08-10T12:00:00Z'))
      vi.spyOn(console, 'error').mockImplementation(() => {})

      const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
      let resolveFirstSave!: (value: typeof firstSaveResult) => void
      let resolveSecondSave!: (value: { ok: boolean; json: () => Promise<{ attempt: { draft_revision: number } }> }) => void
      const firstSaveResponse = new Promise<typeof firstSaveResult>((resolve) => {
        resolveFirstSave = resolve
      })
      const secondSaveResponse = new Promise<{
        ok: boolean
        json: () => Promise<{ attempt: { draft_revision: number } }>
      }>((resolve) => {
        resolveSecondSave = resolve
      })
      fetchMock
        .mockReturnValueOnce(firstSaveResponse)
        .mockReturnValueOnce(secondSaveResponse)

      render(
        <StudentTestForm
          initialDraftRevision={1}
        testId="test-stale-autosave-id"
          questions={[
            createMockTestQuestion({
              id: 'q1',
              question_text: 'Explain your reasoning.',
              options: [],
              question_type: 'open_response',
              position: 0,
            }),
          ]}
          enableDraftAutosave
          onSubmitted={vi.fn()}
        />
      )

      const textbox = screen.getByRole('textbox', { name: 'Response for question 1' })
      const autosaveStatus = screen.getByTestId('student-test-autosave-status')

      fireEvent.change(textbox, { target: { value: 'First response.' } })
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000)
      })

      expect(fetchMock).toHaveBeenCalledTimes(1)
      expect(autosaveStatus).toHaveTextContent('Saving')

      fireEvent.change(textbox, { target: { value: 'Newer response.' } })
      expect(autosaveStatus).toHaveTextContent('Unsaved changes')

      await act(async () => {
        resolveFirstSave(firstSaveResult)
        await firstSaveResponse
        await Promise.resolve()
      })

      expect(textbox).toHaveValue('Newer response.')
      expect(screen.getByText('Unsaved', { selector: '.text-xs' })).toBeInTheDocument()
      expect(autosaveStatus).toHaveTextContent('Unsaved changes')
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()

      await act(async () => {
        await vi.advanceTimersByTimeAsync(15000)
      })

      expect(fetchMock).toHaveBeenCalledTimes(2)
      expect(autosaveStatus).toHaveTextContent('Saving')

      await act(async () => {
        resolveSecondSave({ ok: true, json: async () => ({ attempt: { draft_revision: 42 } }) })
        await secondSaveResponse
        await Promise.resolve()
      })

      expect(screen.getByText('Saved', { selector: '.text-xs' })).toBeInTheDocument()
      expect(autosaveStatus).toHaveTextContent('Saved')
    }
  )

  it('exposes failed autosaves as alerts and preserves the student response', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-10T12:00:00Z'))
    vi.spyOn(console, 'error').mockImplementation(() => {})

    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    fetchMock.mockResolvedValueOnce({
      ok: false,
      json: async () => ({ error: 'Failed to save draft' }),
    })

    render(
      <StudentTestForm
        initialDraftRevision={1}
        testId="test-autosave-error-id"
        questions={[
          createMockTestQuestion({
            id: 'q1',
            question_text: 'Explain your reasoning.',
            options: [],
            question_type: 'open_response',
            position: 0,
          }),
        ]}
        enableDraftAutosave
        onSubmitted={vi.fn()}
      />
    )

    const textbox = screen.getByRole('textbox', { name: 'Response for question 1' })
    fireEvent.change(textbox, { target: { value: 'Keep this response.' } })

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000)
    })

    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('Failed to save draft')
    expect(alert).toHaveAttribute('aria-live', 'assertive')
    expect(alert).toHaveAttribute('aria-atomic', 'true')
    expect(textbox).toHaveValue('Keep this response.')
    expect(screen.getByTestId('student-test-autosave-status')).toHaveTextContent(
      'Unsaved changes'
    )
  })

  it('attempts a save after 20 seconds of uninterrupted editing', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-28T12:00:00Z'))
    const fetchMock = vi.mocked(fetch)
    fetchMock.mockResolvedValueOnce(Response.json({ attempt: { draft_revision: 2 } }))
    render(
      <StudentTestForm
        testId="continuous-draft"
        initialDraftRevision={1}
        questions={[createMockTestQuestion({ id: 'q1', question_type: 'open_response' })]}
        enableDraftAutosave
        onSubmitted={vi.fn()}
      />
    )
    const textbox = screen.getByRole('textbox', { name: 'Response for question 1' })
    for (const value of ['First', 'Still', 'Writing', 'My', 'Answer']) {
      expect(fetchMock).not.toHaveBeenCalled()
      fireEvent.change(textbox, { target: { value } })
      await act(async () => { await vi.advanceTimersByTimeAsync(4_000) })
    }
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toMatchObject({
      expected_revision: 1, responses: { q1: { response_text: 'Answer' } },
    })
    expect(screen.getByTestId('student-test-autosave-status')).toHaveTextContent('Saved')
  })

  it('checks a lost save receipt and submits the confirmed draft without another PATCH', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-28T12:00:00Z'))
    const fetchMock = vi.mocked(fetch)
    const answers = { q1: { question_type: 'open_response', response_text: 'Saved on the server.' } }
    fetchMock
      .mockRejectedValueOnce(new TypeError('Connection interrupted'))
      .mockResolvedValueOnce(Response.json({ attempt: {
        draft_revision: 2, responses: answers, is_submitted: false,
      } }))
      .mockResolvedValueOnce(Response.json({ success: true }, { status: 201 }))
    const submitted = vi.fn()
    render(
      <StudentTestForm
        testId="lost-save-receipt"
        initialDraftRevision={1}
        questions={[createMockTestQuestion({ id: 'q1', question_type: 'open_response' })]}
        enableDraftAutosave
        onSubmitted={submitted}
      />
    )
    fireEvent.change(screen.getByRole('textbox', { name: 'Response for question 1' }), {
      target: { value: answers.q1.response_text },
    })
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000) })
    expect(fetchMock).toHaveBeenNthCalledWith(2, '/api/student/tests/lost-save-receipt/attempt', expect.objectContaining({ cache: 'no-store' }))
    expect(screen.getByTestId('student-test-autosave-status')).toHaveTextContent('Saved')

    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
    await act(async () => { fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Submit' })) })

    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(fetchMock.mock.calls[2][0]).toBe('/api/student/tests/lost-save-receipt/respond')
    expect(JSON.parse(String(fetchMock.mock.calls[2][1]?.body))).toEqual({ expected_revision: 2, responses: answers })
    expect(submitted).toHaveBeenCalledOnce()
  })

  it('retries a transient busy autosave once after the student stops typing', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-28T12:00:00Z'))
    const fetchMock = vi.mocked(fetch)
    fetchMock.mockImplementation(async () => Response.json({ error: 'Test is busy. Try again.' }, { status: 409 }))
    render(
      <StudentTestForm
        testId="busy-autosave"
        initialDraftRevision={1}
        questions={[createMockTestQuestion({ id: 'q1', question_type: 'open_response' })]}
        enableDraftAutosave
        onSubmitted={vi.fn()}
      />
    )
    const textbox = screen.getByRole('textbox', { name: 'Response for question 1' })
    fireEvent.change(textbox, { target: { value: 'Keep this draft.' } })
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000) })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock.mock.calls[1][1]?.body).toEqual(fetchMock.mock.calls[0][1]?.body)
    expect(textbox).toHaveValue('Keep this draft.')
    expect(screen.getByTestId('student-test-autosave-status')).toHaveTextContent('Unsaved changes')
  })

  it('does not render autosave status in preview mode', () => {
    render(
      <StudentTestForm
        initialDraftRevision={1}
        testId="test-preview-autosave-id"
        questions={[
          createMockTestQuestion({
            id: 'q1',
            question_text: 'Explain your reasoning.',
            options: [],
            question_type: 'open_response',
            position: 0,
          }),
        ]}
        enableDraftAutosave
        previewMode
        onSubmitted={vi.fn()}
      />
    )

    fireEvent.change(screen.getByRole('textbox', { name: 'Response for question 1' }), {
      target: { value: 'Preview response.' },
    })

    expect(screen.queryByTestId('student-test-autosave-status')).not.toBeInTheDocument()
    expect(screen.queryByText('Saved')).not.toBeInTheDocument()
    expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument()
    expect(global.fetch).not.toHaveBeenCalled()
  })

  it('exposes locked flag controls as disabled and does not toggle them', () => {
    render(
      <StudentTestForm
        initialDraftRevision={1}
        testId="test-flag-locked-id"
        questions={[
          createMockTestQuestion({
            id: 'q1',
            question_text: 'Which option is correct?',
            options: ['A', 'B'],
            question_type: 'multiple_choice',
            position: 0,
          }),
        ]}
        previewMode
        isInteractionLocked
        onSubmitted={vi.fn()}
      />
    )

    const flagToggle = screen.getByRole('button', { name: 'Flag question 1 for review' })

    expect(flagToggle).toHaveAttribute('aria-pressed', 'false')
    expect(flagToggle).toBeDisabled()

    fireEvent.click(flagToggle)
    fireEvent.keyDown(flagToggle, { key: 'Enter' })
    fireEvent.keyUp(flagToggle, { key: 'Enter' })
    fireEvent.keyDown(flagToggle, { key: ' ' })
    fireEvent.keyUp(flagToggle, { key: ' ' })

    expect(flagToggle).toHaveAttribute('aria-pressed', 'false')
    expect(localStorage.getItem('pika:flagged-questions:test-flag-locked-id')).toBeNull()
  })

  it('keeps flags independent of answers and jumps from each filter without changing the draft', async () => {
    const user = userEvent.setup()
    render(<StudentTestForm testId="nav" questions={['q1', 'q2', 'q3'].map((id, position) =>
      createMockTestQuestion({ id, position, question_type: 'open_response', question_text: id, options: [] })
    )} onSubmitted={vi.fn()} />)
    const [first, second] = screen.getAllByRole('textbox')
    fireEvent.change(first, { target: { value: 'My answer' } })
    fireEvent.change(second, { target: { value: '    ' } })
    await user.click(screen.getByRole('button', { name: 'Flag question 1 for review' }))
    await user.click(screen.getByRole('button', { name: 'Flag question 2 for review' }))
    const progress = screen.getByRole('button', { name: '1 of 3 answered' })
    await user.click(progress)
    await user.click(screen.getByRole('tab', { name: 'Unanswered 2' }))
    expect(within(screen.getByRole('tabpanel')).getAllByRole('button')).toHaveLength(2)
    expect(screen.queryByRole('button', { name: 'Question 1, Answered, flagged' })).toBeNull()
    await user.keyboard('{ArrowRight}')
    expect(screen.getByRole('tab', { name: 'Flagged 2' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('button', { name: 'Question 1, Answered, flagged' })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Question 2, Unanswered, flagged' }))
    expect(second).toHaveFocus()
    await user.tab()
    expect(screen.getByRole('button', { name: 'Flag question 3 for review' })).toHaveFocus()
    expect(second).toHaveValue('    ')
    expect(first).toHaveValue('My answer')
    expect(progress).toHaveAttribute('aria-expanded', 'false')
    await user.click(progress)
    await user.keyboard('{Escape}')
    expect(progress).toHaveFocus()
    expect(screen.queryByRole('tabpanel')).toBeNull()
  })

  it('keeps code indentation and lets keyboard users leave a code response', async () => {
    const user = userEvent.setup()
    render(<StudentTestForm testId="code" questions={[
      createMockTestQuestion({ id: 'q1', question_type: 'open_response', response_monospace: true, options: [] }),
    ]} onSubmitted={vi.fn()} />)
    const answer = screen.getByRole('textbox')
    expect(answer).toHaveAccessibleDescription('Tab indents code. Press Control+M to switch Tab to navigation.')
    await user.click(answer)
    await user.tab()
    expect(answer).toHaveFocus()
    expect(answer).toHaveValue('\t')
    await user.keyboard('{Control>}m{/Control}')
    await user.tab()
    expect(answer).not.toHaveFocus()
    expect(answer).toHaveValue('\t')
  })

  it('shows warning when submitting with flagged questions', async () => {
    const onSubmitted = vi.fn()

    render(
      <StudentTestForm
        initialDraftRevision={1}
        testId="test-warning-id"
        questions={[
          createMockTestQuestion({
            id: 'q1',
            question_text: 'Which option is correct?',
            options: ['A', 'B'],
            question_type: 'multiple_choice',
            position: 0,
          }),
        ]}
        onSubmitted={onSubmitted}
      />
    )

    // Select an option to enable submit
    fireEvent.click(screen.getByText('A'))

    // Flag the question
    fireEvent.click(screen.getByRole('button', { name: 'Flag question 1 for review' }))

    // Try to submit
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))

    const dialog = screen.getByRole('dialog', { name: 'Submit your answers?' })
    expect(dialog).toHaveTextContent('Question 1 is flagged for review. You cannot change your answers after submitting.')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Review Q1' }))
    await waitFor(() => expect(screen.getByRole('radio', { name: 'A' })).toHaveFocus())
    expect(onSubmitted).not.toHaveBeenCalled()
  })

  it('renders test submit actions inline after the last question', async () => {
    const onSubmitted = vi.fn()

    render(
      <StudentTestForm
        initialDraftRevision={1}
        testId="test-footer-id"
        questions={[
          createMockTestQuestion({
            id: 'q1',
            question_text: 'Question 1?',
            options: ['A', 'B'],
            question_type: 'multiple_choice',
            position: 0,
          }),
          createMockTestQuestion({
            id: 'q2',
            question_text: 'Question 2?',
            options: ['C', 'D'],
            question_type: 'multiple_choice',
            position: 1,
          }),
        ]}
        initialResponses={{
          q1: {
            question_type: 'multiple_choice',
            selected_option: 1,
          },
        }}
        enableDraftAutosave
        onSubmitted={onSubmitted}
      />
    )

    const actionPanel = screen.getByTestId('student-test-action-footer')
    const questionsStack = screen.getByText('Question 2?').closest('[data-question-id="q2"]')
      ?.parentElement

    expect(questionsStack?.lastElementChild).toBe(actionPanel)
    expect(actionPanel.className).not.toContain('sticky')
    expect(within(actionPanel).getByText('Saved')).toBeInTheDocument()
    fireEvent.click(within(actionPanel).getByRole('button', { name: 'Go to question 2' }))
    expect(screen.getByRole('radio', { name: 'C' })).toHaveFocus()
    expect(onSubmitted).not.toHaveBeenCalled()
  })

  it('keeps multiple-choice radios anchored inside their option rows', async () => {
    const onSubmitted = vi.fn()

    render(
      <StudentTestForm
        initialDraftRevision={1}
        testId="test-radio-position-id"
        questions={[
          createMockTestQuestion({
            id: 'q1',
            question_text: 'Which option is correct?',
            options: ['A', 'B'],
            question_type: 'multiple_choice',
            position: 0,
          }),
        ]}
        previewMode
        onSubmitted={onSubmitted}
      />
    )

    const optionRow = screen.getByText('A').closest('[data-question-option]')
    const radio = within(optionRow as HTMLElement).getByRole('radio')

    expect(optionRow).toHaveClass('relative')
    expect(radio).not.toHaveClass('sr-only')
    expect(radio).toHaveClass('absolute')
    expect(radio).toHaveClass('left-3')
  })

  it('renders markdown inside multiple-choice options', async () => {
    const onSubmitted = vi.fn()

    render(
      <StudentTestForm
        initialDraftRevision={1}
        testId="test-markdown-options-id"
        questions={[
          createMockTestQuestion({
            id: 'q1',
            question_text: 'Which code compiles?',
            options: [
              '`public static void main`',
              '```java\npublic class Main {}\n```',
            ],
            question_type: 'multiple_choice',
            position: 0,
          }),
        ]}
        previewMode
        onSubmitted={onSubmitted}
      />
    )

    expect(screen.getByText('public static void main')).toHaveClass('font-mono')
    expect(screen.getByText('public class Main {}')).toBeInTheDocument()
    expect(screen.queryByText(/```/)).not.toBeInTheDocument()
  })

  it('notifies the parent when a submit fails because the test is no longer active', async () => {
    const onSubmitted = vi.fn()
    const onAvailabilityLoss = vi.fn()
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    fetchMock.mockResolvedValueOnce({
      ok: false,
      json: async () => ({ error: 'Test is not active' }),
    })

    render(
      <StudentTestForm
        initialDraftRevision={1}
        testId="test-closed-id"
        questions={[
          createMockTestQuestion({
            id: 'q1',
            question_text: 'Which option is correct?',
            options: ['A', 'B'],
            question_type: 'multiple_choice',
            position: 0,
          }),
        ]}
        apiBasePath="/api/student/tests"
        onAvailabilityLoss={onAvailabilityLoss}
        onSubmitted={onSubmitted}
      />
    )

    fireEvent.click(screen.getByText('A'))
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
    const confirmDialog = screen.getByRole('dialog')
    fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Submit' }))

    await waitFor(() => {
      expect(onAvailabilityLoss).toHaveBeenCalledTimes(1)
    })

    expect(onSubmitted).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('Test is not active')
  })
})
