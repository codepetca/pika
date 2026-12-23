'use client'

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { ChevronDown, ChevronRight, Copy, GripVertical, Plus, Trash2 } from 'lucide-react'
import { Button, Input } from '@/ui'
import { AutoGrowingTextarea } from '@/components/assessment/AutoGrowingTextarea'
import { MarkdownContentEditor } from '@/components/editor'
import { QuestionMarkdown } from '@/components/QuestionMarkdown'
import { defaultPointsForQuestionType } from '@/lib/test-questions'
import { MAX_TEST_OPTIONS } from '@/lib/tests'
import type { TestAssessmentQuestion, TestQuestionType } from '@/types'

interface Props {
  question: TestAssessmentQuestion
  imageUpload?: (file: File, signal?: AbortSignal) => Promise<string>
  questionNumber: number
  isEditable: boolean
  structureLocked?: boolean
  choiceSavePending?: boolean
  onChange: (question: TestAssessmentQuestion, options?: { force?: boolean }) => void
  onDelete: (questionId: string) => void
  onDuplicate?: (questionId: string) => void
  variant?: 'card' | 'detail' | 'accordion' | 'split'
  isExpanded?: boolean
  onToggleExpanded?: () => void
}

type LocalQuestionState = {
  question_type: TestQuestionType
  question_text: string
  options: string[]
  correct_option: number
  points: string
  response_monospace: boolean
  answer_key: string
  sample_solution: string
}

export interface TestQuestionEditorHandle {
  flush: () => boolean
}

function summarizeHeaderLine(questionText: string | null | undefined): string {
  const firstMeaningfulLine =
    (questionText || '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line.length > 0) || ''

  const flattened = firstMeaningfulLine.replace(/[#>*_`~-]/g, ' ').replace(/\s+/g, ' ').trim()
  return flattened || 'Untitled question'
}

function toLocalState(question: TestAssessmentQuestion): LocalQuestionState {
  const questionType = question.question_type === 'open_response' ? 'open_response' : 'multiple_choice'
  return {
    question_type: questionType,
    question_text: question.question_text ?? '',
    options: Array.isArray(question.options) ? question.options : ['Option 1', 'Option 2'],
    correct_option:
      typeof question.correct_option === 'number' &&
      Number.isInteger(question.correct_option) &&
      question.correct_option >= 0
        ? question.correct_option
        : 0,
    points: String(question.points ?? defaultPointsForQuestionType(questionType)),
    response_monospace: questionType === 'open_response' && question.response_monospace === true,
    answer_key:
      questionType === 'open_response' && typeof question.answer_key === 'string'
        ? question.answer_key
        : '',
    sample_solution:
      questionType === 'open_response' && typeof question.sample_solution === 'string'
        ? question.sample_solution
        : '',
  }
}

export const TestQuestionEditor = forwardRef<TestQuestionEditorHandle, Props>(function TestQuestionEditor({
  question,
  imageUpload,
  questionNumber,
  isEditable,
  structureLocked = false,
  choiceSavePending = false,
  onChange,
  onDelete,
  onDuplicate,
  variant = 'card',
  isExpanded = true,
  onToggleExpanded,
}: Props, ref) {
  const isStructureEditable = isEditable && !structureLocked
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: question.id,
    disabled: !isStructureEditable,
  })

  const sortableStyle = {
    transform: CSS.Transform.toString(transform),
    transition: isDragging ? undefined : transition,
  }

  const [state, setState] = useState<LocalQuestionState>(() => toLocalState(question))
  const [error, setError] = useState('')
  const [isAnswerSectionOpen, setIsAnswerSectionOpen] = useState(variant !== 'card')
  const optionHandleRefs = useRef<Array<HTMLButtonElement | null>>([])
  const draggedOptionRef = useRef<number | null>(null)
  const codeToggleId = `question-${question.id}-code-toggle`
  const defaultPointsId = `question-${question.id}-points`
  const toggleLabel = `${isExpanded ? 'Collapse' : 'Expand'} question ${questionNumber}`
  const questionPlaceholder = `Question ${questionNumber}`
  const questionPromptLabel = `Question ${questionNumber} prompt`
  const answerKeyLabel = `Question ${questionNumber} answer key`
  const sampleSolutionLabel = `Question ${questionNumber} sample solution`
  const pointsLabel = `${Number.parseInt(state.points, 10) || question.points || defaultPointsForQuestionType(state.question_type)} pts`
  const collapsedSummary = summarizeHeaderLine(state.question_text)

  useEffect(() => {
    setState(toLocalState(question))
    setError('')
    setIsAnswerSectionOpen(variant !== 'card')
  }, [question, variant])

  function updateState(partial: Partial<LocalQuestionState>) {
    setState((prev) => ({ ...prev, ...partial }))
  }

  function updateOption(index: number, value: string) {
    setState((prev) => {
      const options = [...prev.options]
      options[index] = value
      return { ...prev, options }
    })
  }

  function addOption() {
    setState((prev) => ({ ...prev, options: [...prev.options, `Option ${prev.options.length + 1}`] }))
  }

  function removeOption(index: number) {
    setState((prev) => {
      const options = prev.options.filter((_, optionIndex) => optionIndex !== index)
      const nextCorrect = Math.min(prev.correct_option, Math.max(0, options.length - 1))
      return { ...prev, options, correct_option: nextCorrect }
    })
  }

  function persistQuestion(current: LocalQuestionState, options?: { force?: boolean }): boolean {
    if (!isEditable) return true

    const state = current

    const questionText = state.question_text.trim()
    if (structureLocked) {
      if (!questionText) { setError('Question text is required'); return false }
      const nextOptions = state.question_type === 'multiple_choice'
        ? state.options.map((option) => option.trim())
        : question.options
      if (state.question_type === 'multiple_choice') {
        if (nextOptions.length !== question.options.length) {
          setError('Choice count is locked after a student starts')
          return false
        }
        if (nextOptions.some((option) => !option)) {
          setError('Options cannot be empty')
          return false
        }
      }
      setError('')
      const choiceChanged = JSON.stringify(nextOptions) !== JSON.stringify(question.options)
      if (questionText !== question.question_text || choiceChanged) {
        onChange(
          { ...question, question_text: questionText, options: nextOptions },
          { force: options?.force === true || choiceChanged },
        )
      }
      return true
    }
    if (!questionText && variant !== 'split') {
      setError('Question text is required')
      return false
    }

    const points = Number(state.points)
    if (!Number.isFinite(points) || points <= 0) {
      setError('Points must be greater than 0')
      return false
    }

    if (state.question_type === 'multiple_choice') {
      const nextOptions = state.options.map((option) => option.trim())
      if (nextOptions.length < 2) {
        setError('At least 2 options are required')
        return false
      }
      if (nextOptions.length > MAX_TEST_OPTIONS) {
        setError(`Maximum ${MAX_TEST_OPTIONS} options allowed`)
        return false
      }
      if (nextOptions.some((option) => !option)) {
        setError('Options cannot be empty')
        return false
      }
      if (
        !Number.isInteger(state.correct_option) ||
        state.correct_option < 0 ||
        state.correct_option >= nextOptions.length
      ) {
        setError('Select a correct option')
        return false
      }

      setError('')
      if (variant === 'split' && JSON.stringify(state) === JSON.stringify(toLocalState(question))) return true
      onChange(
        {
          ...question,
          question_type: 'multiple_choice',
          question_text: questionText,
          options: nextOptions,
          correct_option: state.correct_option,
          answer_key: null,
          sample_solution: null,
          points,
          response_monospace: false,
        },
        { force: options?.force === true }
      )
      return true
    }

    setError('')
    if (variant === 'split' && JSON.stringify(state) === JSON.stringify(toLocalState(question))) return true
    onChange(
      {
        ...question,
        question_type: 'open_response',
        question_text: questionText,
        options: [],
        correct_option: null,
        answer_key: state.answer_key.trim() ? state.answer_key.trim() : null,
        sample_solution: state.sample_solution.trim() ? state.sample_solution.trim() : null,
        points,
        response_monospace: state.response_monospace,
      },
      { force: options?.force === true }
    )
    return true
  }

  useImperativeHandle(ref, () => ({ flush: () => persistQuestion(state) }))

  function handleSave(options?: { force?: boolean }) {
    persistQuestion(state, options)
  }

  function updateAndSave(nextState: LocalQuestionState) {
    setState(nextState)
    persistQuestion(nextState)
  }

  function moveOption(from: number, to: number) {
    if (!isStructureEditable || from === to || from < 0 || to < 0 || from >= state.options.length || to >= state.options.length) return
    const options = [...state.options]
    const [moved] = options.splice(from, 1)
    options.splice(to, 0, moved)
    const correctOption = state.correct_option === from
      ? to
      : from < state.correct_option && to >= state.correct_option
        ? state.correct_option - 1
        : from > state.correct_option && to <= state.correct_option
          ? state.correct_option + 1
          : state.correct_option
    updateAndSave({ ...state, options, correct_option: correctOption })
  }

  const splitMultipleChoiceEditor = state.question_type === 'multiple_choice' ? (
    <div className="space-y-2 rounded-md bg-surface-2 p-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">Answer options</p>
      {(isStructureEditable && state.options.length < MAX_TEST_OPTIONS
        ? [...state.options, '']
        : state.options).map((option, index) => {
        const letter = String.fromCharCode(65 + index)
        const isBlankRow = index === state.options.length
        return (
          <div key={index} className="flex items-center gap-2">
            <Button
              ref={(element) => { optionHandleRefs.current[index] = element }}
              type="button"
              variant="ghost"
              size="sm"
              draggable={isStructureEditable && !isBlankRow}
              disabled={!isStructureEditable || isBlankRow}
              aria-label={`Reorder option ${letter}; use Up and Down arrow keys`}
              aria-keyshortcuts="ArrowUp ArrowDown"
              onDragStart={() => { draggedOptionRef.current = index }}
              onDragEnd={() => { draggedOptionRef.current = null }}
              onKeyDown={(event) => {
                const nextIndex = event.key === 'ArrowUp' ? index - 1 : event.key === 'ArrowDown' ? index + 1 : index
                if (nextIndex === index || nextIndex < 0 || nextIndex >= state.options.length) return
                event.preventDefault()
                moveOption(index, nextIndex)
                window.requestAnimationFrame(() => optionHandleRefs.current[nextIndex]?.focus())
              }}
              className="h-11 w-11 shrink-0 cursor-grab p-0 text-text-muted"
            >
              <GripVertical className="h-4 w-4" aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant={!isBlankRow && state.correct_option === index ? 'subtle' : 'surface'}
              size="sm"
              disabled={!isStructureEditable || isBlankRow}
              aria-label={`Mark option ${letter} correct`}
              aria-pressed={!isBlankRow && state.correct_option === index}
              onClick={() => updateAndSave({ ...state, correct_option: index })}
              className="h-11 w-11 shrink-0 p-0"
            >
              {letter}
            </Button>
            <div
              className="min-w-0 flex-1"
              onDragOver={(event) => { if (draggedOptionRef.current !== null) event.preventDefault() }}
              onDrop={(event) => {
                event.preventDefault()
                if (draggedOptionRef.current !== null) moveOption(draggedOptionRef.current, index)
                draggedOptionRef.current = null
              }}
            >
              <Input
                value={option}
                disabled={!isEditable || isBlankRow || (structureLocked && choiceSavePending)}
                aria-label={`Question ${questionNumber} option ${letter}`}
                placeholder={`Option ${letter}`}
                onChange={(event) => {
                  if (isBlankRow) {
                    if (event.target.value) setState({ ...state, options: [...state.options, event.target.value] })
                  } else {
                    updateOption(index, event.target.value)
                  }
                }}
                onBlur={() => handleSave()}
              />
            </div>
            {isStructureEditable && !isBlankRow && state.options.length > 2 ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={`Remove question ${questionNumber} option ${letter}`}
                onClick={() => {
                  const options = state.options.filter((_, optionIndex) => optionIndex !== index)
                  const correctOption = state.correct_option === index
                    ? 0
                    : state.correct_option > index ? state.correct_option - 1 : state.correct_option
                  updateAndSave({ ...state, options, correct_option: correctOption })
                }}
                className="h-11 w-11 shrink-0 p-0 text-text-muted hover:text-danger"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </Button>
            ) : <span className="h-11 w-11 shrink-0" aria-hidden="true" />}
          </div>
        )
      })}
    </div>
  ) : null

  const multipleChoiceEditor = state.question_type === 'multiple_choice' ? (
    <div
      className={
        variant === 'accordion'
          ? 'space-y-2 border-t border-border bg-surface-2 px-4 py-4'
          : 'space-y-2 rounded-md border border-border bg-surface-2 px-4 py-4'
      }
    >
      <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">Answer Options</p>
      {state.options.map((option, index) => {
        const optionLetter = String.fromCharCode(65 + index)

        return (
          <div key={index} className="flex items-center gap-2">
            <input
              type="radio"
              name={`correct-option-${question.id}`}
              checked={state.correct_option === index}
              disabled={!isStructureEditable}
              aria-label={`Question ${questionNumber} option ${optionLetter} correct answer`}
              onChange={() => {
                updateState({ correct_option: index })
                setTimeout(() => handleSave(), 0)
              }}
              className="h-4 w-4"
            />
            {isEditable ? (
              <Input
                type="text"
                value={option}
                disabled={structureLocked && choiceSavePending}
                onChange={(event) => updateOption(index, event.target.value)}
                onBlur={() => handleSave()}
                aria-label={`Question ${questionNumber} option ${optionLetter}`}
                placeholder={`Option ${optionLetter}`}
                className="flex-1"
              />
            ) : (
              <div className="flex-1 rounded-md border border-border bg-surface px-3 py-2 text-sm text-text-default">
                {option}
              </div>
            )}
            {isStructureEditable && state.options.length > 2 ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={`Remove question ${questionNumber} option ${optionLetter}`}
                onClick={() => {
                  removeOption(index)
                  setTimeout(() => handleSave(), 0)
                }}
                className="p-1 text-text-muted hover:text-danger"
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            ) : null}
          </div>
        )
      })}
      {isStructureEditable && state.options.length < MAX_TEST_OPTIONS ? (
        <Button type="button" variant="secondary" size="sm" onClick={addOption} className="gap-1.5">
          <Plus className="h-4 w-4" />
          Option
        </Button>
      ) : null}
    </div>
  ) : null

  const openResponseEditor =
    state.question_type === 'open_response' ? (
      <div
        data-testid={`question-${question.id}-answer-section`}
        className={
          variant === 'accordion'
            ? 'border-t border-border bg-surface p-px'
            : 'space-y-3 rounded-md border border-border bg-surface-2 px-4 py-4'
        }
      >
        <div
          className={
            variant === 'accordion'
              ? 'space-y-3 rounded-md bg-surface-2 px-4 py-4'
              : ''
          }
        >
          {variant === 'card' && isStructureEditable ? (
            <button
              type="button"
              onClick={() => setIsAnswerSectionOpen((prev) => !prev)}
              className="w-full text-left text-xs font-semibold uppercase tracking-wide text-text-muted hover:text-text-default"
            >
              {isAnswerSectionOpen
                ? 'Hide Grading Notes'
                : state.answer_key.trim() || state.sample_solution.trim()
                  ? 'Grading Notes Added'
                  : 'Add Grading Notes'}
            </button>
          ) : (
            <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">Answer Key</p>
          )}

          {variant !== 'card' || isAnswerSectionOpen ? (
            <div className="space-y-3">
              {variant === 'card' && isStructureEditable ? null : (
                <div>
                  {variant !== 'card' ? null : (
                    <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">Answer Key</p>
                  )}
                  {isStructureEditable ? (
                    <AutoGrowingTextarea
                      value={state.answer_key}
                      onChange={(event) => updateState({ answer_key: event.target.value })}
                      onBlur={() => handleSave()}
                      aria-label={answerKeyLabel}
                      placeholder="Enter an optional answer key for AI-assisted grading..."
                      rows={4}
                      className="w-full min-h-[96px] resize-none overflow-hidden rounded-md border border-border bg-surface px-3 py-2 text-sm text-text-default focus:outline-none focus:ring-2 focus:ring-primary"
                    />
                  ) : (
                    <div className="min-h-[96px] rounded-md border border-border bg-surface px-3 py-2 text-sm text-text-default whitespace-pre-wrap">
                      {state.answer_key || 'No answer key provided.'}
                    </div>
                  )}
                </div>
              )}

              {variant === 'card' && isStructureEditable ? (
                <>
                  <AutoGrowingTextarea
                    value={state.answer_key}
                    onChange={(event) => updateState({ answer_key: event.target.value })}
                    onBlur={() => handleSave()}
                    aria-label={answerKeyLabel}
                    placeholder="Enter an optional answer key for AI-assisted grading..."
                    rows={4}
                    className="w-full min-h-[96px] resize-none overflow-hidden rounded-md border border-border bg-surface px-3 py-2 text-sm text-text-default focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                  <AutoGrowingTextarea
                    value={state.sample_solution}
                    onChange={(event) => updateState({ sample_solution: event.target.value })}
                    onBlur={() => handleSave()}
                    aria-label={sampleSolutionLabel}
                    placeholder="Optional sample solution. Coding sample solutions will be shown to students when the returned test is released."
                    rows={6}
                    className="w-full min-h-[128px] resize-none overflow-hidden rounded-md border border-border bg-surface px-3 py-2 font-mono text-sm leading-6 text-text-default focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                </>
              ) : (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">Sample Solution</p>
                  {isStructureEditable ? (
                    <AutoGrowingTextarea
                      value={state.sample_solution}
                      onChange={(event) => updateState({ sample_solution: event.target.value })}
                      onBlur={() => handleSave()}
                      aria-label={sampleSolutionLabel}
                      placeholder="Optional sample solution. Coding sample solutions will be shown to students when the returned test is released."
                      rows={6}
                      className="w-full min-h-[128px] resize-none overflow-hidden rounded-md border border-border bg-surface px-3 py-2 font-mono text-sm leading-6 text-text-default focus:outline-none focus:ring-2 focus:ring-primary"
                    />
                  ) : (
                    <div className="min-h-[128px] rounded-md border border-border bg-surface px-3 py-2 font-mono text-sm leading-6 text-text-default whitespace-pre-wrap">
                      {state.sample_solution || 'No sample solution provided.'}
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : null}
        </div>
      </div>
    ) : null

  if (variant === 'split') {
    return (
      <div className="flex min-h-0 flex-col gap-3">
        {isEditable ? (
          <MarkdownContentEditor
            imageUpload={imageUpload}
            markdown={state.question_text}
            onMarkdownChange={(questionText) => updateState({ question_text: questionText })}
            onBlur={() => handleSave()}
            aria-label={questionPromptLabel}
            placeholder={questionPlaceholder}
            toolbarPreset="markdown-authoring"
            compactFormatOnMobile
            className="shrink-0 overflow-hidden rounded-md border border-border bg-surface [&_.ProseMirror]:!min-h-32"
          />
        ) : (
          <div className="rounded-md border border-border bg-surface p-3">
            <QuestionMarkdown content={state.question_text} />
          </div>
        )}
        {state.question_type === 'multiple_choice' ? splitMultipleChoiceEditor : (
          <div className="space-y-3">
            <div className="rounded-md bg-surface-2 p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">Student response</p>
              <p className="mt-2 rounded-md border border-dashed border-border-strong bg-surface p-3 text-sm text-text-muted">
                {state.response_monospace
                  ? 'Students write code in a monospace response field.'
                  : 'Students write a paragraph response in a standard text field.'}
              </p>
            </div>
            {openResponseEditor}
          </div>
        )}
        {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
      </div>
    )
  }

  if (variant === 'detail' && isEditable) {
    return (
      <div className="flex h-full min-h-0 w-full max-w-none flex-col gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-text-muted">
            <span>Q{questionNumber}</span>
            <span aria-hidden="true">•</span>
            <span>{state.question_type === 'open_response' ? 'Open Response' : 'Multiple Choice'}</span>
          </div>
        </div>

        <MarkdownContentEditor
          imageUpload={imageUpload}
          markdown={state.question_text}
          onMarkdownChange={(questionText) => updateState({ question_text: questionText })}
          onBlur={() => handleSave()}
          aria-label={questionPromptLabel}
          placeholder={questionPlaceholder}
          toolbarPreset="markdown-authoring"
          className="overflow-hidden rounded-md border border-border bg-surface [&_.ProseMirror]:!min-h-[144px]"
        />

        {multipleChoiceEditor}
        {openResponseEditor}

        {error ? <p className="text-sm text-danger">{error}</p> : null}
      </div>
    )
  }

  if (variant === 'accordion') {
    return (
      <div
        ref={setNodeRef}
        style={sortableStyle}
        className={`rounded-lg border border-border bg-surface ${isDragging ? 'z-50 border-primary opacity-90 shadow-xl' : ''}`}
      >
        <div className="flex flex-wrap items-center gap-2 px-3 py-3">
          <div className="flex min-h-8 items-center">
            {isStructureEditable ? (
              <button
                type="button"
                className="cursor-grab touch-none p-0 text-text-muted hover:text-text-default active:cursor-grabbing"
                {...attributes}
                {...listeners}
                aria-label="Drag to reorder"
              >
                <GripVertical className="h-4 w-4" />
              </button>
            ) : (
              <span className="text-xs font-semibold text-text-muted">Q{questionNumber}</span>
            )}
          </div>

          <button
            type="button"
            onClick={onToggleExpanded}
            aria-expanded={isExpanded}
            aria-label={toggleLabel}
            className="flex min-w-0 flex-1 items-center gap-2 text-left"
          >
            <span className="text-text-muted">
              {isExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            </span>
            {isStructureEditable ? (
              <span className="text-xs font-semibold uppercase tracking-wide text-text-muted">Q{questionNumber}</span>
            ) : null}
            {state.question_type === 'multiple_choice' ? (
              <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-text-muted">
                MC
              </span>
            ) : null}
            {!isExpanded ? (
              <span
                data-testid={`question-${question.id}-collapsed-summary`}
                className="min-w-0 flex-1 truncate text-sm font-medium text-text-default"
              >
                {collapsedSummary}
              </span>
            ) : null}
          </button>

          <div className="flex basis-full flex-wrap items-center justify-end gap-3 pl-6 sm:ml-auto sm:basis-auto sm:pl-0">
            {isStructureEditable ? (
              <>
                <label
                  htmlFor={`question-${question.id}-accordion-points`}
                  className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-text-muted"
                >
                  <span>Pts</span>
                  <Input
                    id={`question-${question.id}-accordion-points`}
                    type="number"
                    min="1"
                    step="1"
                    value={state.points}
                    aria-label={`Question ${questionNumber} points`}
                    onClick={(event) => event.stopPropagation()}
                    onChange={(event) => updateState({ points: event.target.value })}
                    onBlur={() => handleSave()}
                    className="h-8 w-16 px-2 text-sm"
                  />
                </label>
                {state.question_type === 'open_response' ? (
                  <label
                    htmlFor={`${codeToggleId}-accordion`}
                    className="inline-flex items-center gap-2 text-sm text-text-default"
                  >
                    <input
                      id={`${codeToggleId}-accordion`}
                      type="checkbox"
                      checked={state.response_monospace}
                      aria-label={`Question ${questionNumber} code response`}
                      onClick={(event) => event.stopPropagation()}
                      onChange={(event) => {
                        updateState({ response_monospace: event.target.checked })
                        setTimeout(() => handleSave(), 0)
                      }}
                      className="h-3.5 w-3.5 rounded border-border text-primary focus:ring-primary"
                    />
                    <span>Code</span>
                  </label>
                ) : null}
              </>
            ) : (
              <>
                <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-text-muted">
                  {pointsLabel}
                </span>
                {state.question_type === 'open_response' && state.response_monospace ? (
                  <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-text-muted">
                    Code
                  </span>
                ) : null}
              </>
            )}

            {isStructureEditable ? (
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={`Duplicate question ${questionNumber}`}
                  className="h-8 w-8 shrink-0 p-0 text-text-muted hover:text-text-default"
                  onClick={() => onDuplicate?.(question.id)}
                >
                  <Copy className="h-4 w-4" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={`Delete question ${questionNumber}`}
                  className="h-8 w-8 shrink-0 p-0 text-text-muted hover:text-danger"
                  onClick={() => onDelete(question.id)}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ) : null}
          </div>
        </div>

        {isExpanded ? (
          <div className="space-y-0 border-t border-border">
            {isEditable ? (
              <>
                <div className="bg-surface">
                  <MarkdownContentEditor
                    imageUpload={imageUpload}
                    markdown={state.question_text}
                    onMarkdownChange={(questionText) => updateState({ question_text: questionText })}
                    onBlur={() => handleSave()}
                    aria-label={questionPromptLabel}
                    placeholder={questionPlaceholder}
                    toolbarPreset="markdown-authoring"
                    className="[&_.ProseMirror]:!min-h-[112px]"
                  />
                </div>
                {multipleChoiceEditor}
                {openResponseEditor}
              </>
            ) : (
              <>
                <div className="bg-surface">
                  <QuestionMarkdown content={state.question_text} className="px-4 py-4" />
                </div>
                {multipleChoiceEditor}
                {openResponseEditor}
              </>
            )}

            {error ? <p className="text-sm text-danger">{error}</p> : null}
          </div>
        ) : null}
      </div>
    )
  }

  return (
    <div
      ref={setNodeRef}
      style={sortableStyle}
      className={`rounded-lg border border-border bg-surface p-3 ${isDragging ? 'z-50 scale-[1.02] border-primary opacity-90 shadow-xl' : ''}`}
    >
      <div className="grid gap-2 md:grid-cols-[16px_24px_minmax(0,1fr)_112px] md:gap-x-0">
        <div className="flex items-center justify-start md:self-center">
          {isStructureEditable ? (
            <button
              type="button"
              className="cursor-grab touch-none p-0 text-text-muted hover:text-text-default active:cursor-grabbing"
              {...attributes}
              {...listeners}
              aria-label="Drag to reorder"
            >
              <GripVertical className="h-4 w-4" />
            </button>
          ) : (
            <GripVertical className="h-4 w-4 text-text-muted" aria-hidden="true" />
          )}
        </div>

        <div className="flex items-start justify-start pt-1">
          <span className="text-sm font-medium text-text-muted">Q{questionNumber}</span>
        </div>

        <div className="space-y-3 md:ml-2">
          {isEditable ? (
            <>
              <MarkdownContentEditor
                imageUpload={imageUpload}
                markdown={state.question_text}
                onMarkdownChange={(questionText) => updateState({ question_text: questionText })}
                onBlur={() => handleSave()}
                aria-label={questionPromptLabel}
                placeholder={questionPlaceholder}
                toolbarPreset="markdown-authoring"
                className="overflow-hidden rounded-md border border-border bg-surface [&_.ProseMirror]:!min-h-[88px]"
              />
              {multipleChoiceEditor}
              {openResponseEditor}
            </>
          ) : (
            <>
              <QuestionMarkdown content={state.question_text} />
              <p className="text-xs text-text-muted">
                {state.question_type === 'open_response' ? 'Open response' : 'Multiple choice'} · {state.points} pts
              </p>
              {state.question_type === 'multiple_choice' ? (
                <ul className="space-y-1">
                  {state.options.map((option, index) => (
                    <li key={index} className="text-sm text-text-muted">
                      {String.fromCharCode(65 + index)}. {option}
                    </li>
                  ))}
                </ul>
              ) : null}
            </>
          )}
        </div>

        {isStructureEditable ? (
          <div className="w-full min-w-0 space-y-2 rounded-md border border-border bg-surface-2 p-2.5 md:self-start">
            <div className="grid min-w-0 grid-cols-[1fr_52px] items-center gap-2">
              <label htmlFor={defaultPointsId} className="text-[11px] font-medium uppercase leading-none tracking-wide text-text-muted">
                Points
              </label>
              <Input
                id={defaultPointsId}
                type="text"
                inputMode="decimal"
                value={state.points}
                onChange={(event) => updateState({ points: event.target.value })}
                onBlur={() => handleSave()}
                aria-label={`Question ${questionNumber} points`}
                className="h-8 min-w-0 w-full px-2 text-sm"
              />
            </div>

            {state.question_type === 'open_response' ? (
              <div className="grid min-w-0 grid-cols-[1fr_52px] items-center gap-2">
                <label
                  htmlFor={codeToggleId}
                  className="text-[11px] font-medium uppercase leading-none tracking-wide text-text-muted"
                >
                  Code
                </label>
                <div className="flex h-8 items-center justify-start">
                  <input
                    id={codeToggleId}
                    type="checkbox"
                    checked={state.response_monospace}
                    onChange={(event) => {
                      updateState({ response_monospace: event.target.checked })
                      setTimeout(() => handleSave(), 0)
                    }}
                    className="h-3.5 w-3.5 rounded border-border text-primary focus:ring-primary"
                  />
                </div>
              </div>
            ) : null}

            <Button
              type="button"
              variant="danger"
              size="sm"
              onClick={() => onDelete(question.id)}
              className="w-full min-w-0 px-2"
            >
              Delete
            </Button>
          </div>
        ) : (
          <div />
        )}
      </div>

      {error ? <p className="mt-2 pl-7 text-sm text-danger">{error}</p> : null}
    </div>
  )
})
