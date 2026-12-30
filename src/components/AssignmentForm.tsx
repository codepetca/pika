'use client'

import { useIsBreakpoint } from '@/hooks/use-is-breakpoint'
import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react'
import { ChevronUp, Eye, ListChecks, X } from 'lucide-react'
import { Button, FormField, IconButton, Input, Tooltip } from '@/ui'
import { MarkdownAuthoringEditor } from '@/components/editor'
import { AuthoringModeControl } from '@/components/creation/AuthoringModeControl'
import { CreationModalContextLabel, CreationModalTopRow } from '@/components/creation/CreationModalShell'
import { DateActionBar } from '@/components/DateActionBar'
import { uploadMarkdownImage } from '@/lib/markdown-image-upload'
import { getRelativeDueDate } from '@/lib/assignment-relative-date'
import type { ClassDay } from '@/types'

interface AssignmentFormProps {
  classroomId?: string
  classroomName?: string
  title: string
  instructionsMarkdown: string
  instructionsMode?: 'visual' | 'markdown'
  dueAt: string
  classDays?: ClassDay[]
  extraFields?: ReactNode
  sourceNote?: ReactNode
  onTitleChange: (next: string) => void
  onInstructionsMarkdownChange: (next: string) => void
  onInstructionsConversionWarningChange?: (warning: string | null) => void
  onDueAtChange: (next: string) => void
  onPreviewInstructions?: () => void
  disabled?: boolean
  /** Retire live editor controls while preserving outgoing field presentation. */
  interactionActive?: boolean
  error?: string
  titleInputRef?: RefObject<HTMLInputElement>
  onBlur?: () => void
  settingsAction?: ReactNode
  topRowActions?: ReactNode
  statusContent?: ReactNode
  saveStatusContent?: ReactNode
  beforeFooter?: ReactNode
  markdownWarning?: string | null
  fillHeight?: boolean
  draftRequirementCount?: number
  desktopSplit?: boolean
}

export function AssignmentForm({
  classroomId,
  classroomName,
  title,
  instructionsMarkdown,
  instructionsMode = 'visual',
  dueAt,
  classDays,
  extraFields,
  sourceNote,
  onTitleChange,
  onInstructionsMarkdownChange,
  onInstructionsConversionWarningChange,
  onDueAtChange,
  onPreviewInstructions,
  disabled = false,
  interactionActive = true,
  error,
  titleInputRef,
  onBlur,
  settingsAction,
  topRowActions,
  statusContent,
  saveStatusContent,
  beforeFooter,
  markdownWarning,
  fillHeight = false,
  draftRequirementCount,
  desktopSplit = false,
}: AssignmentFormProps) {
  const mobile = useIsBreakpoint('max', 640)
  const narrow = useIsBreakpoint('max', 768)
  const draftLayout = draftRequirementCount !== undefined
  const [requirementsOpen, setRequirementsOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const panelId = useId()
  useEffect(() => {
    if (!interactionActive || disabled || !draftLayout) {
      setRequirementsOpen(false)
      return
    }
    if (!requirementsOpen) return
    panelRef.current?.focus({ preventScroll: true })
    function outside(event: Event) {
      const el = event.target
      if (!(el instanceof Element) || panelRef.current?.contains(el) || triggerRef.current?.contains(el)) return
      if (el.closest('[role="dialog"]') === triggerRef.current?.closest('[role="dialog"]')) setRequirementsOpen(false)
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside, true)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside, true)
    }
  }, [requirementsOpen, disabled, interactionActive, draftLayout])
  function dismiss() {
    setRequirementsOpen(false)
    triggerRef.current?.focus()
  }
  const [mode, setMode] = useState(instructionsMode)
  useEffect(() => { setMode(instructionsMode) }, [instructionsMode])
  const relativeDueDate = getRelativeDueDate(dueAt, classDays)
  const relativeDateSubtitle = relativeDueDate
    ? `${relativeDueDate.text.charAt(0).toUpperCase()}${relativeDueDate.text.slice(1)}`
    : null

  const titleField = (
    <FormField className="modal-title-field" label="Title" required hideLabel collapseHiddenLabel>
      <Input
        ref={titleInputRef}
        type="text"
        value={title}
        onChange={(event) => onTitleChange(event.target.value)}
        onBlur={onBlur}
        required
        disabled={disabled}
        placeholder="Title"
      />
    </FormField>
  )
  const modes = (
    <AuthoringModeControl
      iconOnly={draftLayout && mobile}
      ariaLabel="Instructions editing mode"
      value={mode === 'visual' ? 'write' : 'markdown'}
      onChange={(next) => setMode(next === 'write' ? 'visual' : 'markdown')}
      writeDisabled={disabled || !interactionActive}
      markdownDisabled={disabled || !interactionActive}
    />
  )

  const editor = (
    <>
      {markdownWarning && (
        <div className="mb-2 rounded-md border border-warning bg-warning-bg px-3 py-2 text-sm text-warning">
          {markdownWarning}
        </div>
      )}
      <MarkdownAuthoringEditor
        label="Instructions"
        mode={mode}
        onModeChange={setMode}
        markdown={instructionsMarkdown}
        onMarkdownChange={onInstructionsMarkdownChange}
        onConversionWarningChange={onInstructionsConversionWarningChange}
        onBlur={onBlur}
        placeholder="Instructions"
        disabled={disabled}
        editable={!disabled}
        interactionActive={interactionActive}
        fillHeight={fillHeight}
        showModeControl={!desktopSplit && !draftLayout}
        compactFormatOnMobile={draftLayout}
        statusContent={draftLayout ? undefined : saveStatusContent}
        imageUpload={classroomId ? (file, signal) => uploadMarkdownImage(classroomId, file, signal) : undefined}
        className="rounded-control border border-border-strong"
      />
    </>
  )

  if (draftRequirementCount !== undefined) {
    const date = <DateActionBar disabled={disabled} value={dueAt} onChange={onDueAtChange} layout="due" subtitle={relativeDateSubtitle} />
    const label = draftRequirementCount ? `Requirements, ${draftRequirementCount}` : 'Requirements'
    return (
      <div data-testid="assignment-draft-editor" className="relative flex h-full min-h-0 w-full flex-col">
        <header className="flex shrink-0 flex-col gap-1 px-3 pt-3 pb-2 sm:px-4 sm:pt-4 md:mr-14 md:flex-row md:items-start md:gap-3 md:pb-3">
          <div className="mr-14 min-w-0 md:mr-0 md:flex-1">
            <div className="sr-only"><CreationModalContextLabel itemType="Assignment" classroomName={classroomName} /></div>
            <div className="flex min-w-0 items-center gap-1">
              <div className="min-w-0 flex-1">{titleField}</div>
              {settingsAction}
            </div>
          </div>
          <div className="flex items-center justify-between gap-1">
            <div className="shrink-0">{modes}</div>
            {narrow && date}
          </div>
        </header>
        <div className="flex min-h-0 flex-1 flex-col px-3 pb-3 sm:px-4">
          {sourceNote}
          {statusContent}
          {editor}
          {error && <p role="alert" className="max-h-20 shrink-0 overflow-auto text-sm text-danger">{error}</p>}
        </div>
        {beforeFooter && <div className="max-h-32 shrink-0 overflow-y-auto">{beforeFooter}</div>}
        <footer data-testid="assignment-editor-primary-actions" className="flex shrink-0 flex-wrap items-center gap-2 border-t border-border bg-surface-2 px-3 py-2 sm:gap-3 sm:px-4">
          <Tooltip content={label} side="top" disabled={requirementsOpen || !mobile}>
            <Button type="button" ref={triggerRef} aria-label={label} variant="secondary" size="sm" aria-expanded={requirementsOpen}
              aria-haspopup="dialog" aria-controls={panelId} disabled={disabled || !interactionActive} onClick={() => setRequirementsOpen(!requirementsOpen)}
              className="h-11 shrink-0 gap-1.5 px-2 sm:px-3">
              <ListChecks className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">Requirements</span>
              {draftRequirementCount > 0 && <span className="rounded bg-info-bg px-1.5 text-xs text-primary">{draftRequirementCount}</span>}
              <ChevronUp aria-hidden="true" className={requirementsOpen ? 'hidden h-4 w-4 rotate-180 sm:block' : 'hidden h-4 w-4 sm:block'} />
            </Button>
          </Tooltip>
          <div hidden={!requirementsOpen} className="pointer-events-none absolute inset-x-3 bottom-16 top-3 z-popover max-w-sm sm:inset-x-4">
            <div className="flex h-full flex-col justify-end">
              <div id={panelId} ref={panelRef} data-handle-escape tabIndex={-1} role="dialog" aria-label="Requirements"
                className="pointer-events-auto relative flex min-h-0 flex-col rounded-lg bg-surface shadow-lg outline-none"
                onKeyDown={event => {
                  if ((event.target as Element).closest('[role="dialog"]') !== event.currentTarget) return
                  // A nested menu or active reorder owns its own Escape.
                  if (event.key === 'Escape' && !(event.target as Element).closest('[role="menu"]')
                    && !event.currentTarget.querySelector('[data-reordering]')) {
                    event.preventDefault()
                    event.stopPropagation()
                    dismiss()
                  }
                }}>
                {requirementsOpen && extraFields}
                <div className="absolute right-2 top-1.5"><IconButton label="Close requirements" icon={X} variant="ghost" onClick={dismiss} /></div>
              </div>
            </div>
          </div>
          {!narrow && date}
          <div className="ml-auto min-w-0">{saveStatusContent}</div>
          <Tooltip content="Preview" disabled={!mobile}>
            <Button type="button" variant="secondary" size="sm" className="h-11 w-11 shrink-0 px-0 sm:w-auto sm:px-3"
              aria-label="Preview" onClick={onPreviewInstructions} disabled={disabled}>
              <Eye className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">Preview</span>
            </Button>
          </Tooltip>
          {topRowActions}
        </footer>
      </div>
    )
  }

  if (desktopSplit) {
    return (
      <div
        data-testid="assignment-editor-split"
        className="grid h-full min-h-0 w-full auto-rows-max grid-cols-1 overflow-y-auto lg:grid-cols-3 lg:grid-rows-1 lg:overflow-hidden"
      >
        <div
          data-testid="assignment-editor-details-pane"
          className="flex min-w-0 flex-col gap-4 bg-surface-2 p-3 sm:p-4 lg:col-start-1 lg:row-start-1 lg:min-h-0 lg:overflow-y-auto"
        >
          <CreationModalContextLabel itemType="Assignment" classroomName={classroomName} />
          {titleField}
          {modes}
          {statusContent}
          {extraFields}
          {error && <p className="text-sm text-warning">{error}</p>}

          <div className="mt-auto space-y-2">
            <div className={settingsAction ? 'grid grid-cols-2 gap-2' : undefined}>
              {onPreviewInstructions && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  fullWidth
                  className="shrink-0"
                  onClick={onPreviewInstructions}
                  disabled={disabled}
                >
                  <Eye className="h-4 w-4" aria-hidden="true" />
                  Preview
                </Button>
              )}
              {settingsAction}
            </div>

            <div
              data-testid="assignment-editor-primary-actions"
              className={topRowActions
                ? 'grid shrink-0 grid-cols-2 gap-2 lg:mt-auto'
                : 'grid shrink-0 grid-cols-1 gap-2 lg:mt-auto'}
            >
              <DateActionBar
                disabled={disabled}
                value={dueAt}
                onChange={onDueAtChange}
                layout="compact"
                subtitle={relativeDateSubtitle}
                className="min-w-0 [&>div]:w-full [&_button]:w-full"
              />
              {topRowActions && (
                <div className="min-w-0 [&>*]:w-full">
                  {topRowActions}
                </div>
              )}
            </div>
          </div>
        </div>

        <div
          data-testid="assignment-editor-content-pane"
          className="flex min-h-96 flex-col p-3 sm:p-4 lg:col-span-2 lg:col-start-2 lg:row-start-1 lg:min-h-0 lg:overflow-hidden"
        >
          {editor}
        </div>
      </div>
    )
  }

  return (
    <div className={fillHeight ? 'flex h-full min-h-0 w-full flex-col gap-3' : 'space-y-3 w-full'}>
      <CreationModalTopRow
        title={title}
        titlePlaceholder="Title"
        hideTitleLabel
        titleDisabled={disabled}
        titleInputRef={titleInputRef}
        titleInputClassName="flex-1"
        titleFieldClassName="col-span-2 !max-w-none sm:col-span-1 sm:self-start sm:!max-w-[24rem]"
        className="shrink-0 grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(9rem,1fr)_auto_auto]"
        titleStatus={statusContent}
        onTitleChange={onTitleChange}
        onTitleBlur={onBlur}
        afterTitle={(
          <div className="flex items-end gap-2">
            {onPreviewInstructions && (
              <IconButton
                icon={Eye}
                label="Preview"
                variant="secondary"
                onClick={onPreviewInstructions}
                disabled={disabled}
              />
            )}
            <DateActionBar
              disabled={disabled}
              value={dueAt}
              onChange={onDueAtChange}
              layout="compact"
              subtitle={relativeDateSubtitle}
            />
          </div>
        )}
        actions={topRowActions}
      />

      <div className={fillHeight ? 'min-h-0 flex-1 overflow-y-auto' : ''}>
        <div className={fillHeight ? 'flex min-h-full flex-col gap-3' : 'space-y-3'}>
          {extraFields && <div className="shrink-0">{extraFields}</div>}

          <div className={fillHeight ? 'flex min-h-64 flex-1 flex-col' : ''}>
            {editor}
          </div>
        </div>
      </div>

      {error && <p className="shrink-0 text-sm text-warning">{error}</p>}
    </div>
  )
}
