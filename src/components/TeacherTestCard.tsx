'use client'

import { AssessmentTitle } from '@/components/gradebook/AssessmentTitle'
import { assessmentLabel } from '@/lib/assignment-labels'
import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useId } from 'react'
import { Eye, GripVertical, Trash2 } from 'lucide-react'
import { format } from 'date-fns'
import { TeacherWorkItemCardFrame } from '@/components/teacher-work-surface/TeacherWorkItemCardFrame'
import { getTeacherTestCardPresentation } from '@/lib/teacher-test-presentation'
import { Button, IconButton, Tooltip, cn } from '@/ui'
import { getTodayInToronto } from '@/lib/timezone'
import type { TestAssessment, TestAssessmentWithStats } from '@/types'

interface TeacherTestCardProps {
  test: TestAssessment | TestAssessmentWithStats
  gradebookCode?: string
  today?: string
  statsPending?: boolean
  statsUnavailable?: boolean
  isReadOnly: boolean
  isDragDisabled?: boolean
  editMode: boolean
  showDeleteAction?: boolean
  onSelect: () => void
  onRequestPreview: () => void
  onRequestDelete: () => void
}

export function TeacherTestCard({
  test,
  gradebookCode,
  today = getTodayInToronto(),
  statsPending = false,
  statsUnavailable = false,
  isReadOnly,
  isDragDisabled = false,
  editMode,
  showDeleteAction = true,
  onSelect,
  onRequestPreview,
  onRequestDelete,
}: TeacherTestCardProps) {
  const label = assessmentLabel(test.title, gradebookCode)
  const showEditActions = editMode && !isReadOnly
  const showDeleteButton = showEditActions && showDeleteAction
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: test.id, disabled: isReadOnly || isDragDisabled || !editMode })

  const style = {
    transform: CSS.Transform.toString(transform),
    transition: isDragging ? undefined : transition,
  }

  const statusId = useId()
  const countId = useId()
  const state = getTeacherTestCardPresentation(test, today, statsPending, statsUnavailable)
  const { futureDate, tone } = state
  const counts = 'counts' in state ? state.counts : null
  const showCount = !!counts || (statsPending && test.status !== 'draft')
  const showDate = futureDate && tone !== 'scheduled'
  const countLabel = counts
    ? `${counts.submitted} of ${counts.total} submitted`
    : statsUnavailable ? 'Submitted count unavailable' : 'Submitted count loading'

  return (
    <TeacherWorkItemCardFrame
      ref={setNodeRef}
      style={style}
      interactive={false}
      className="flex items-center p-0 shadow-none transition-colors hover:bg-surface-hover motion-reduce:transition-none"
      dragging={isDragging}
    >
      {showEditActions ? (
        <button
          type="button"
          className={[
            'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-control touch-none text-text-muted transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary',
            isDragDisabled
              ? 'cursor-default'
              : 'cursor-grab hover:text-text-default active:cursor-grabbing',
          ].join(' ')}
          {...attributes}
          {...listeners}
          aria-label={`Drag to reorder ${label}`}
          disabled={isDragDisabled}
          onClick={(event) => event.stopPropagation()}
        >
          <GripVertical className="h-5 w-5" aria-hidden="true" />
        </button>
      ) : null}

      <button
        type="button"
        onClick={onSelect}
        disabled={statsPending}
        className={cn(
          'flex min-h-16 min-w-0 flex-1 items-center gap-2 rounded-card py-2 pl-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary md:min-h-14 md:gap-4 md:py-3 md:pl-4',
          showEditActions && 'flex-col items-start pl-0 md:flex-row md:items-center md:pl-0',
        )}
        aria-label={`${editMode ? `Open ${label}` : label}${futureDate ? `, test date ${format(futureDate, 'MMMM d, yyyy')}` : ''}`}
        aria-describedby={showCount ? `${countId} ${statusId}` : statusId}
      >
        <span className="flex min-w-0 max-w-full flex-1 flex-col gap-0.5 md:flex-row md:items-center md:gap-4">
          <span className="min-w-0 flex-1">
            <span role="heading" aria-level={3} className={cn('block text-sm font-medium md:text-base', test.status === 'draft' ? 'text-text-muted' : 'text-text-default')}>
              <AssessmentTitle title={test.title} code={gradebookCode} wrap />
            </span>
            {showDate && <span className="mt-1 block text-xs text-text-muted">{format(futureDate, 'MMM d, yyyy')}</span>}
          </span>
          {showCount && (
            <span
              role="img"
              className={cn('text-xs tabular-nums text-text-muted md:text-sm', gradebookCode && 'ml-9 md:ml-0')}
              aria-label={countLabel}
            >
              {counts ? `${counts.submitted}/${counts.total} submitted` : '—/—'}
            </span>
          )}
        </span>
        {showCount && <span id={countId} hidden>{countLabel}</span>}
        <span className="flex shrink-0 justify-end md:w-32">
          <span
            id={statusId}
            className={cn(
              'rounded-badge px-2 py-1 text-center text-xs font-semibold md:px-2.5',
              tone === 'all' && 'bg-success-bg text-success',
              tone === 'individual' && 'bg-info-bg text-info',
              tone === 'scheduled' && 'bg-surface-2 text-text-default',
              tone === 'neutral' && 'bg-surface-2 text-text-muted',
            )}
          >
            {state.label}
          </span>
        </span>
      </button>

      <div className="flex shrink-0 items-center justify-end pr-1 md:px-2">
        <IconButton
          icon={Eye}
          label={`Preview ${label}`}
          variant="ghost"
          onClick={(event) => {
            event.stopPropagation()
            onRequestPreview()
          }}
        />
        {showDeleteButton ? (
          <Tooltip content="Delete test">
            <Button
              variant="ghost"
              size="sm"
              className="p-1.5 text-danger hover:bg-danger-bg"
              aria-label={`Delete ${label}`}
              disabled={isReadOnly}
              onClick={(event) => {
                event.stopPropagation()
                if (isReadOnly) return
                onRequestDelete()
              }}
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </Button>
          </Tooltip>
        ) : null}
      </div>
    </TeacherWorkItemCardFrame>
  )
}
