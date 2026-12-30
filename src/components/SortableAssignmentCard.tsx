'use client'

import { AssessmentTitle } from '@/components/gradebook/AssessmentTitle'
import { assessmentLabel } from '@/lib/assignment-labels'
import { useId } from 'react'
import { ClassworkTypeIcon } from '@/components/ClassworkTypeIcon'
import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { GripVertical, Trash2, Inbox, Reply } from 'lucide-react'
import { getTodayInToronto } from '@/lib/timezone'
import { teacherAssignmentCounts, teacherAssignmentDueLabel } from '@/lib/teacher-assignment-presentation'
import styles from './SortableAssignmentCard.module.css'
import { TeacherWorkItemCardFrame } from '@/components/teacher-work-surface/TeacherWorkItemCardFrame'
import { getAssignmentOwnerScheduleLabel, getAssignmentScheduledReleaseAt } from '@/lib/assignments'
import { Button, Tooltip } from '@/ui'
import type { Assignment, AssignmentStats } from '@/types'

interface AssignmentWithStats extends Assignment {
  stats?: AssignmentStats
}

interface SortableAssignmentCardProps {
  code?: string
  today?: string
  now?: number
  onShortcut?: (action: 'inbox' | 'return') => void
  assignment: AssignmentWithStats
  isReadOnly: boolean
  isDragDisabled?: boolean
  countsUnavailable?: boolean
  pending?: boolean
  editMode: boolean
  onOpen: () => void
  onEdit: () => void
  onDelete: () => void
}

function formatScheduledRelease(iso: string): string {
  return new Date(iso).toLocaleString('en-US', {
    timeZone: 'America/Toronto',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
    .replace(/^([A-Za-z]{3}),\s/, '$1 ')
    .replace(/\s([AP]M)$/, '$1')
}

export function SortableAssignmentCard({
  assignment,
  code,
  today = getTodayInToronto(),
  now = Date.now(),
  onShortcut,
  isReadOnly,
  isDragDisabled = false,
  countsUnavailable = false,
  pending = false,
  editMode,
  onOpen,
  onEdit,
  onDelete,
}: SortableAssignmentCardProps) {
  const displayTitle = assessmentLabel(assignment.title, code)
  const descriptionId = useId()
  const showEditActions = editMode && !isReadOnly
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: assignment.id, disabled: isReadOnly || isDragDisabled || !editMode })

  const style = {
    transform: CSS.Transform.toString(transform),
    transition: isDragging ? undefined : transition,
  }

  const isDraft = assignment.is_draft
  const scheduledAt = getAssignmentScheduledReleaseAt(assignment)
  const status = getAssignmentOwnerScheduleLabel(assignment) ?? (scheduledAt ? 'Scheduled' : null)
  const due = teacherAssignmentDueLabel(assignment.due_at, today, now)
  const { action, countLabel } = teacherAssignmentCounts(assignment.stats, countsUnavailable)
  const handleCardAction = () => {
    if (pending) return
    if (editMode) {
      onEdit()
    } else {
      onOpen()
    }
  }

  return (
    <TeacherWorkItemCardFrame
      ref={setNodeRef}
      style={style}
      onClick={handleCardAction}
      tone={isDraft || scheduledAt ? 'muted' : 'default'}
      dragging={isDragging}
      interactive={false}
      className={`cursor-pointer p-0 shadow-none transition-colors hover:bg-surface-hover motion-reduce:transition-none ${
        !isDraft && !scheduledAt && action?.type === 'inbox' ? 'ring-1 ring-inset ring-primary/20' : ''
      }`}
    >
      <div
        className={[
          'grid items-center gap-3',
          showEditActions
            ? 'grid-cols-[auto_minmax(0,1fr)_auto]'
            : 'grid-cols-[minmax(0,1fr)]',
        ].join(' ')}
      >
        {showEditActions && (
          <button
            type="button"
            className={[
              'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-control touch-none transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary',
              isDragDisabled
                ? 'text-text-muted cursor-default'
                : 'text-text-muted hover:text-text-default cursor-grab active:cursor-grabbing',
            ].join(' ')}
            {...attributes}
            {...listeners}
            aria-label="Drag to reorder"
            disabled={isDragDisabled}
            onClick={(e) => e.stopPropagation()}
          >
            <GripVertical className="h-5 w-5" aria-hidden="true" />
          </button>
        )}

        <div className={styles.content}>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              handleCardAction()
            }}
            className={`${styles.row} grid min-h-16 min-w-0 w-full items-center gap-x-2 gap-y-1 px-3 py-2 text-left`}
            aria-label={editMode ? `Edit ${displayTitle}` : displayTitle}
            aria-describedby={descriptionId}
            disabled={pending}
          >
            <span id={descriptionId} className="sr-only">
              {status ?? (isDraft ? 'Draft' : 'Posted')}{scheduledAt ? `, ${formatScheduledRelease(scheduledAt)}` : ''}. {due.label}.{' '}
              {!status && !isDraft ? (action ? `${action.count} of ${action.total} ${action.type === 'inbox' ? 'to review' : 'to return'}` : countLabel) : ''}
            </span>
            <span className={[
              styles.title, 'flex min-w-0 items-center gap-2 text-sm font-medium',
              isDraft || scheduledAt ? 'text-text-muted' : 'text-text-default'
            ].join(' ')}>
              <ClassworkTypeIcon type="assignment" /><AssessmentTitle title={assignment.title} code={code} wrap />
            </span>
            <span className={`${styles.details} text-xs ${due.past ? 'text-primary' : 'text-text-muted'}`}>
              {scheduledAt && <span className="block text-warning">{formatScheduledRelease(scheduledAt)}</span>}
              <span>{due.label}</span>
            </span>
          </button>
          <div className={styles.stages}>
            {status || isDraft ? (
              <span className={`inline-flex items-center rounded-badge px-2.5 py-1 text-xs font-semibold ${status ? 'bg-warning-bg text-warning' : 'bg-surface-3 text-text-muted'}`}>
                {status ?? 'Draft'}
              </span>
            ) : action ? (
              <ClassworkShortcut action={action} past={due.past} title={displayTitle} disabled={pending}
                onClick={onShortcut && !isReadOnly && !editMode ? () => onShortcut(action.type) : undefined} />
            ) : countLabel ? <span className="text-xs text-text-muted">{countLabel}</span> : null}
          </div>
        </div>

        {showEditActions && (
          <Tooltip content="Delete assignment">
            <Button
              variant="ghost"
              size="sm"
              className="p-1.5 text-danger hover:bg-danger-bg"
              aria-label={`Delete ${displayTitle}`}
              disabled={isReadOnly}
              onClick={(e) => {
                e.stopPropagation()
                onDelete()
              }}
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </Button>
          </Tooltip>
        )}
      </div>
    </TeacherWorkItemCardFrame>
  )
}

export function ClassworkShortcut({ action, past, title, onClick, disabled }: {
  action: NonNullable<ReturnType<typeof teacherAssignmentCounts>['action']>
  past: boolean
  title: string
  onClick?: () => void
  disabled?: boolean
}) {
  const inbox = action.type === 'inbox'
  const Icon = inbox ? Inbox : Reply
  const tone = !inbox ? 'bg-success-bg text-success' : past ? 'bg-surface-selected text-primary' : 'bg-surface-2 text-text-muted'
  if (!onClick) return (
    <span className="inline-flex items-center gap-2 text-sm text-text-muted" aria-hidden="true">
      <Icon size={16} /> {action.count}/{action.total}
    </span>
  )
  return (
    <Button
      variant="ghost"
      size="sm"
      type="button"
      className={`inline-flex h-11 min-w-24 items-center justify-center gap-2 rounded-control px-3 text-sm font-semibold tabular-nums hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ${tone}`}
      data-tone={!inbox ? 'success' : past ? 'primary' : 'neutral'}
      aria-label={`${inbox ? 'Review' : 'Return'} ${action.count} of ${action.total} for ${title}`}
      title={inbox ? 'Review submissions' : 'Return work'}
      disabled={disabled}
      onClick={event => {
        event.stopPropagation()
        onClick()
      }}
    >
      <Icon className="h-4 w-4" aria-hidden="true" />
      {action.count}/{action.total}
    </Button>
  )
}
