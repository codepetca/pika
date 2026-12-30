'use client'

import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight, Send } from 'lucide-react'
import { formatInTimeZone } from 'date-fns-tz'
import { HistoryList } from '@/components/HistoryList'
import { Spinner } from '@/components/Spinner'
import { Button, SegmentedControl, Tooltip } from '@/ui'
import type {
  AssignmentDocHistoryEntry,
  AssignmentFeedbackEntry,
  AuthenticityFlag,
} from '@/types'
import type { InspectorSectionId, StudentWorkData } from './types'

type GradeSaveMode = 'draft' | 'graded'
const INSPECTOR_SECTION_TRANSITION_MS = 180

function autoResizeTextarea(textarea: HTMLTextAreaElement | null, minHeightPx: number) {
  if (!textarea) return
  textarea.style.height = `${minHeightPx}px`
  const measuredHeight = textarea.scrollHeight
  const nextHeight = measuredHeight > minHeightPx + 2 ? measuredHeight : minHeightPx
  textarea.style.height = `${nextHeight}px`
}

function AuthenticitySummary({ score, flags }: { score: number | null; flags: AuthenticityFlag[] }) {
  const hasScore = score !== null
  const summary = (
    <span className="whitespace-nowrap text-xs font-medium tabular-nums text-text-muted">
      Authenticity {hasScore ? `${score}%` : '—'}
    </span>
  )

  if (flags.length === 0) return summary

  return (
    <Tooltip
      content={
        <div className="space-y-1 py-0.5">
          {flags.map((flag, index) => (
            <div key={index}>
              {flag.reason === 'paste'
                ? `${flag.wordDelta} words pasted`
                : `${flag.wordDelta} words in ${flag.seconds}s (${Math.round(flag.wps * 60)} wpm)`}
            </div>
          ))}
        </div>
      }
    >
      <span>{summary}</span>
    </Tooltip>
  )
}

export function ScoreInput({
  label,
  value,
  onChange,
  disabled = false,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  disabled?: boolean
}) {
  const quickScores = Array.from({ length: 11 }, (_, index) => index)
  const numericValue = Number(value)
  const selected = value.trim() !== '' && Number.isInteger(numericValue) && numericValue >= 0 && numericValue <= 10
    ? numericValue
    : null

  return (
    <div className="grid grid-cols-[4.75rem_minmax(0,1fr)_4.75rem] items-center gap-x-2">
      <label
        className={[
          'whitespace-nowrap text-[11px] font-medium text-text-muted',
          label === 'Completion' ? 'pr-2' : 'pr-1',
        ].join(' ')}
      >
        {label}
      </label>
      <div className="flex min-w-0 items-center justify-start gap-0">
        {quickScores.map((score) => {
          const isActive = selected === score
          return (
            <Tooltip key={score} content={score} delayDuration={0} side="top">
              <button
                type="button"
                onClick={() => onChange(String(score))}
                disabled={disabled}
                className={[
                  'inline-flex h-6 w-[clamp(0.5rem,calc(100%/11),1.5rem)] flex-none items-center justify-center rounded border px-0 text-[10px] font-semibold leading-none transition-colors',
                  isActive
                    ? 'border-primary bg-primary-solid text-text-inverse'
                    : 'border-border bg-surface text-text-default hover:bg-surface-hover',
                ].join(' ')}
                aria-label={`Set ${label} score to ${score}`}
                aria-pressed={isActive}
              />
            </Tooltip>
          )
        })}
      </div>
      <div className="grid h-8 grid-cols-[1fr_auto] overflow-hidden rounded border border-border bg-surface">
        <input
          type="number"
          min={0}
          max={10}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          disabled={disabled}
          className="min-w-0 border-0 bg-transparent px-2 text-center text-sm font-semibold text-text-default aria-[invalid=true]:bg-danger-bg aria-[invalid=true]:text-danger [appearance:textfield] focus:outline-none [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
          aria-invalid={value.trim() !== '' && selected === null}
          aria-label={`${label} score`}
        />
        <div className="flex min-w-[2rem] items-center justify-center border-l border-border bg-surface-2 px-1.5 text-xs font-medium text-text-muted">
          10
        </div>
      </div>
    </div>
  )
}

function InspectorSection({
  id,
  title,
  expanded,
  visible,
  editMode,
  summary,
  onToggle,
  onVisibleChange,
  action,
  highlighted = false,
  children,
}: {
  id: InspectorSectionId
  title: string
  expanded: boolean
  visible: boolean
  editMode: boolean
  summary?: ReactNode
  onToggle: () => void
  onVisibleChange: () => void
  action?: ReactNode
  highlighted?: boolean
  children?: ReactNode
}) {
  const contentId = `assignment-inspector-section-${id}`
  const effectiveExpanded = visible && expanded
  const isHighlighted = visible && highlighted
  const handleHeaderToggle = () => {
    if (!visible) return
    onToggle()
  }

  return (
    <section
      data-testid={`inspector-section-${id}`}
      data-highlighted={isHighlighted ? 'true' : undefined}
      className={[
        'overflow-hidden rounded-lg transition-colors',
        isHighlighted
          ? 'bg-info-bg'
          : visible
            ? 'bg-surface'
            : 'bg-surface-2',
      ].join(' ')}
    >
      <div
        role="button"
        tabIndex={visible ? 0 : -1}
        aria-label={title}
        aria-expanded={effectiveExpanded}
        aria-controls={contentId}
        aria-disabled={!visible}
        className={[
          'flex items-center gap-3 p-3',
          visible ? 'cursor-pointer' : 'cursor-default',
        ].join(' ')}
        onClick={(event) => {
          const target = event.target
          if (
            target instanceof HTMLElement &&
            target.closest('[data-inspector-header-control="true"]')
          ) {
            return
          }
          handleHeaderToggle()
        }}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return
          if (event.key !== 'Enter' && event.key !== ' ') return
          event.preventDefault()
          handleHeaderToggle()
        }}
      >
        <div className="flex min-w-0 items-center gap-2">
          {editMode ? (
            <input
              type="checkbox"
              checked={visible}
              onChange={onVisibleChange}
              aria-label={`Show ${title} card`}
              data-inspector-header-control="true"
              className="h-4 w-4 shrink-0 rounded border-border text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            />
          ) : null}
          {effectiveExpanded ? (
            <ChevronDown className="h-4 w-4 text-text-muted" aria-hidden="true" />
          ) : (
            <ChevronRight className="h-4 w-4 text-text-muted" aria-hidden="true" />
          )}
          <span
            className={[
              'shrink-0 text-sm font-semibold',
              visible ? 'text-text-default' : 'text-text-muted',
            ].join(' ')}
          >
            {title}
          </span>
        </div>
        <div className="ml-auto min-w-0 text-right">
          {visible && (summary || (effectiveExpanded && action)) ? (
            <div className="flex min-w-0 items-center justify-end gap-2">
              <div className="min-w-0 text-right">{summary}</div>
              {effectiveExpanded && action ? (
                <div
                  className="shrink-0"
                  data-inspector-header-control="true"
                >
                  {action}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
      <AnimatedSectionContent id={contentId} expanded={effectiveExpanded}>
        {children}
      </AnimatedSectionContent>
    </section>
  )
}

function AnimatedSectionContent({
  id,
  expanded,
  children,
}: {
  id: string
  expanded: boolean
  children?: ReactNode
}) {
  const contentRef = useRef<HTMLDivElement | null>(null)
  const [shouldRender, setShouldRender] = useState(expanded)
  const [maxHeight, setMaxHeight] = useState(expanded ? 'none' : '0px')
  const [opacity, setOpacity] = useState(expanded ? 1 : 0)
  const [translateY, setTranslateY] = useState(expanded ? 0 : -6)

  useEffect(() => {
    let frameId = 0
    let frameIdTwo = 0
    let timeoutId: number | undefined

    if (expanded) {
      setShouldRender(true)
      setMaxHeight('0px')
      setOpacity(0)
      setTranslateY(-6)

      frameId = window.requestAnimationFrame(() => {
        const nextHeight = contentRef.current?.scrollHeight ?? 0
        setMaxHeight(`${nextHeight}px`)
        setOpacity(1)
        setTranslateY(0)

        timeoutId = window.setTimeout(() => {
          setMaxHeight('none')
        }, INSPECTOR_SECTION_TRANSITION_MS)
      })
    } else if (shouldRender) {
      const currentHeight = contentRef.current?.scrollHeight ?? 0
      setMaxHeight(`${currentHeight}px`)
      setOpacity(1)
      setTranslateY(0)

      frameId = window.requestAnimationFrame(() => {
        frameIdTwo = window.requestAnimationFrame(() => {
          setMaxHeight('0px')
          setOpacity(0)
          setTranslateY(-6)
        })
      })

      timeoutId = window.setTimeout(() => {
        setShouldRender(false)
      }, INSPECTOR_SECTION_TRANSITION_MS)
    }

    return () => {
      if (frameId) window.cancelAnimationFrame(frameId)
      if (frameIdTwo) window.cancelAnimationFrame(frameIdTwo)
      if (timeoutId) window.clearTimeout(timeoutId)
    }
  }, [expanded, shouldRender])

  if (!shouldRender) return null

  return (
    <div
      id={id}
      aria-hidden={!expanded}
      className={expanded ? '' : 'pointer-events-none'}
      style={{
        maxHeight,
        opacity,
        overflow: 'hidden',
        transform: `translateY(${translateY}px)`,
        transition: `max-height ${INSPECTOR_SECTION_TRANSITION_MS}ms ease, opacity ${INSPECTOR_SECTION_TRANSITION_MS}ms ease, transform ${INSPECTOR_SECTION_TRANSITION_MS}ms ease`,
      }}
    >
      <div ref={contentRef} className="px-3 pb-3">
        {children}
      </div>
    </div>
  )
}

function ScoreTotalBox({ value, total }: { value: number | null; total: number }) {
  return (
    <div className="grid h-8 grid-cols-[1fr_auto] overflow-hidden rounded border border-border bg-surface-2">
      <div className="flex min-w-[2.75rem] items-center justify-center px-2 text-sm font-semibold tabular-nums text-text-muted">
        {value}
      </div>
      <div className="flex min-w-[2rem] items-center justify-center border-l border-border bg-surface-hover px-1.5 text-xs font-medium tabular-nums text-text-muted">
        {total}
      </div>
    </div>
  )
}

export function AutoGrowFeedbackTextarea({
  ariaLabel,
  value,
  onChange,
  onFocus,
  hasFreshAIDraft,
  disabled = false,
}: {
  value: string
  onChange: (value: string) => void
  ariaLabel?: string
  onFocus: () => void
  hasFreshAIDraft: boolean
  disabled?: boolean
}) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)

  useEffect(() => {
    autoResizeTextarea(textareaRef.current, 160)
  }, [value])

  return (
    <textarea
      ref={textareaRef}
      aria-label={ariaLabel}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      onFocus={onFocus}
      disabled={disabled}
      className={[
        'min-h-[10rem] w-full overflow-hidden rounded border px-2 py-1 text-sm text-text-default',
        hasFreshAIDraft ? 'border-primary bg-info-bg' : 'border-border bg-surface',
      ].join(' ')}
      placeholder="Leave a comment..."
    />
  )
}

function GradeSummary({ totalPercent }: { totalPercent: number }) {
  return (
    <span className="whitespace-nowrap text-sm font-semibold tabular-nums text-text-default">
      {totalPercent}%
    </span>
  )
}

export function TeacherWorkInspector({
  data,
  historyEntries,
  historyLoading,
  historyError,
  previewEntry,
  onEntryClick,
  onEntryHover,
  onHistoryMouseLeave,
  isPreviewLocked,
  onExitPreview,
  scoreCompletion,
  setScoreCompletion,
  scoreThinking,
  setScoreThinking,
  scoreWorkflow,
  setScoreWorkflow,
  totalPercent,
  totalScore,
  feedbackEntries,
  feedbackDraft,
  hasFreshAIDraft,
  setFeedbackDraft,
  onAIDraftAcknowledge,
  gradeMode,
  gradeError,
  feedbackReturning,
  gradeSaving,
  mutationsDisabled = false,
  writeActionsDisabled = false,
  repositoryImporting = false,
  repositoryReview,
  showDraftAutosavedNotice,
  highlightedSections = [],
  expandedSections,
  visibleSections,
  editMode = false,
  onToggleSection,
  onToggleSectionVisibility,
  handleReturnFeedback,
  handleSetGradeMode,
}: {
  data: StudentWorkData
  historyEntries: AssignmentDocHistoryEntry[]
  historyLoading: boolean
  historyError: string
  previewEntry: AssignmentDocHistoryEntry | null
  onEntryClick: (entry: AssignmentDocHistoryEntry) => void
  onEntryHover: (entry: AssignmentDocHistoryEntry) => void
  onHistoryMouseLeave: () => void
  isPreviewLocked: boolean
  onExitPreview: () => void
  scoreCompletion: string
  setScoreCompletion: (value: string) => void
  scoreThinking: string
  setScoreThinking: (value: string) => void
  scoreWorkflow: string
  setScoreWorkflow: (value: string) => void
  totalPercent: number
  totalScore: number
  feedbackEntries: AssignmentFeedbackEntry[]
  feedbackDraft: string
  hasFreshAIDraft: boolean
  setFeedbackDraft: (value: string) => void
  onAIDraftAcknowledge: () => void
  gradeMode: GradeSaveMode
  gradeError: string
  feedbackReturning: boolean
  gradeSaving: boolean
  mutationsDisabled?: boolean
  writeActionsDisabled?: boolean
  repositoryImporting?: boolean
  repositoryReview?: ReactNode
  showDraftAutosavedNotice: boolean
  highlightedSections?: readonly InspectorSectionId[]
  expandedSections: InspectorSectionId[]
  visibleSections: InspectorSectionId[]
  editMode?: boolean
  onToggleSection: (section: InspectorSectionId) => void
  onToggleSectionVisibility: (section: InspectorSectionId) => void
  handleReturnFeedback: () => Promise<void>
  handleSetGradeMode: (mode: GradeSaveMode) => Promise<void>
}) {
  const gradeMutationsDisabled = gradeSaving || feedbackReturning || mutationsDisabled || repositoryImporting
  const writeCommandsDisabled = gradeMutationsDisabled || writeActionsDisabled
  const feedbackEditorDisabled = feedbackReturning || mutationsDisabled || repositoryImporting
  const gradeStatusLabel = gradeSaving
    ? `Saving ${gradeMode === 'graded' ? 'graded' : 'draft'}...`
    : data.doc?.graded_at
      ? `Graded ${formatInTimeZone(
          new Date(data.doc.graded_at),
          'America/Toronto',
          'MMM d, h:mm a',
        )}`
      : showDraftAutosavedNotice
        ? 'Draft autosaved'
        : null

  const scores = [scoreCompletion, scoreThinking, scoreWorkflow]
  const hasCompleteScores = scores.every((value) => {
    const score = Number(value)
    return value.trim() !== '' && Number.isInteger(score) && score >= 0 && score <= 10
  })
  const previousGrade = hasCompleteScores && data.status === 'resubmitted' && !!data.doc?.graded_at
    && !!data.doc.submitted_at && Date.parse(data.doc.submitted_at) > Date.parse(data.doc.graded_at)
    && scores.every((value, index) => Number(value) === [data.doc?.score_completion, data.doc?.score_thinking, data.doc?.score_workflow][index])

  const sections: Array<{
    id: InspectorSectionId
    title: string
    summary: ReactNode
    action?: ReactNode
    content: ReactNode
  }> = [
    {
      id: 'history',
      title: 'History',
      summary: (
        <AuthenticitySummary
          score={data.doc?.authenticity_score ?? null}
          flags={data.doc?.authenticity_flags ?? []}
        />
      ),
      content: (
        <Fragment>
          <div className="max-h-[18rem] overflow-y-auto" onMouseLeave={onHistoryMouseLeave}>
            {historyLoading && historyEntries.length === 0 ? (
              <div className="p-4 text-center">
                <Spinner size="sm" />
              </div>
            ) : historyError ? (
              <p className="text-xs text-danger">{historyError}</p>
            ) : historyEntries.length === 0 ? (
              <p className="text-xs text-text-muted">No saves yet</p>
            ) : (
              <HistoryList
                entries={historyEntries}
                activeEntryId={previewEntry?.id ?? null}
                onEntryClick={onEntryClick}
                onEntryHover={onEntryHover}
                audience="teacher"
                showHeading={false}
                hoverEnabled={!isPreviewLocked}
              />
            )}
          </div>
          {isPreviewLocked && previewEntry && (
            <div className="mt-3">
              <Button onClick={onExitPreview} variant="secondary" size="sm" className="w-full">
                Exit preview
              </Button>
            </div>
          )}
        </Fragment>
      ),
    },
    ...(repositoryReview ? [{id:'repository' as const,title:'Repository',summary:null,content:repositoryReview}] : []),
    {
      id: 'grades',
      title: 'Grade',
      summary: hasCompleteScores ? (
        <>
          {previousGrade && <span className="mr-1 text-xs text-text-muted">Previous score</span>}
          <GradeSummary totalPercent={totalPercent} />
        </>
      ) : <span className="text-xs text-text-muted">Ungraded</span>,
      content: (
        <div className="space-y-3">
          <ScoreInput label="Completion" value={scoreCompletion} onChange={setScoreCompletion} disabled={gradeMutationsDisabled} />
          <ScoreInput label="Thinking" value={scoreThinking} onChange={setScoreThinking} disabled={gradeMutationsDisabled} />
          <ScoreInput label="Workflow" value={scoreWorkflow} onChange={setScoreWorkflow} disabled={gradeMutationsDisabled} />
          <div className="grid grid-cols-[4.75rem_minmax(0,1fr)_4.75rem] items-center gap-x-2">
            <div className="whitespace-nowrap text-[11px] font-medium text-text-muted">Total</div>
            <div />
            <ScoreTotalBox value={hasCompleteScores ? totalScore : null} total={30} />
          </div>
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 text-xs text-text-muted">{gradeStatusLabel ?? ''}</div>
            <SegmentedControl<GradeSaveMode>
              ariaLabel="Grade save mode"
              value={gradeMode}
              onChange={(nextMode) => {
                void handleSetGradeMode(nextMode)
              }}
              testId="grade-mode-toggle"
              options={[
                { value: 'draft', label: 'Draft', disabled: writeCommandsDisabled },
                { value: 'graded', label: 'Final', disabled: writeCommandsDisabled },
              ]}
            />
          </div>
        </div>
      ),
    },
    {
      id: 'comments',
      title: 'Comments',
      summary: null,
      content: (
        <div className="space-y-3">
          <div className="space-y-1">
            <AutoGrowFeedbackTextarea
              value={feedbackDraft}
              onChange={setFeedbackDraft}
              onFocus={onAIDraftAcknowledge}
              hasFreshAIDraft={hasFreshAIDraft}
              disabled={feedbackEditorDisabled}
            />
            {hasFreshAIDraft && (
              <div className="flex justify-start">
                <span className="rounded-full border border-primary/40 bg-info-bg px-2 py-0.5 text-[11px] font-medium text-primary">
                  AI draft
                </span>
              </div>
            )}
            <div className="flex justify-end">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  void handleReturnFeedback()
                }}
                disabled={writeCommandsDisabled || !feedbackDraft.trim()}
              >
                {feedbackReturning ? (
                  'Sending...'
                ) : (
                  <>
                    <Send className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Send comment</span>
                  </>
                )}
              </Button>
            </div>
          </div>

          {feedbackEntries.length > 0 ? (
            <div className="space-y-2">
              <div className="text-xs font-medium uppercase tracking-wide text-text-muted">
                Comments Sent
              </div>
              <div className="rounded bg-surface p-3">
                <div className="space-y-3">
                  {feedbackEntries.map((entry) => (
                    <div key={entry.id}>
                      <div className="mb-1 text-[11px] font-medium text-text-muted">
                        {formatInTimeZone(
                          new Date(entry.returned_at),
                          'America/Toronto',
                          'MMM d',
                        )}
                      </div>
                      <div className="whitespace-pre-wrap text-sm text-text-default">
                        {entry.body}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : null}
        </div>
      ),
    },
  ]

  return (
    <div
      data-testid="grading-inspector-pane"
      className="flex h-full min-h-0 flex-col bg-surface"
    >
      <div className="flex-1 overflow-y-auto scrollbar-hover">
        <div>
          {sections
            .sort((a, b) => ['grades', 'comments', 'history', 'repository'].indexOf(a.id) - ['grades', 'comments', 'history', 'repository'].indexOf(b.id))
            .filter((section) => section.id === 'repository' || editMode || visibleSections.includes(section.id))
            .map((section) => {
              const visible = section.id === 'repository' || visibleSections.includes(section.id)

              return (
                <InspectorSection
                  key={section.id}
                  id={section.id}
                  title={section.title}
                  expanded={expandedSections.includes(section.id)}
                  visible={visible}
                  editMode={editMode && section.id !== 'repository'}
                  highlighted={highlightedSections.includes(section.id)}
                  summary={section.summary}
                  action={section.action}
                  onToggle={() => onToggleSection(section.id)}
                  onVisibleChange={() => onToggleSectionVisibility(section.id)}
                >
                  {section.content}
                </InspectorSection>
              )
            })}
        </div>
      </div>

      {gradeError && (
        <div className="border-t border-border bg-surface px-3 py-3">
          <div className="rounded border border-danger bg-danger-bg px-2 py-1.5 text-xs text-danger">
            {gradeError}
          </div>
        </div>
      )}
    </div>
  )
}
