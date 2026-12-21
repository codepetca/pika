'use client'

import { AssessmentTitle } from '@/components/gradebook/AssessmentTitle'
import { assessmentLabel } from '@/lib/assignment-labels'
import { useId } from 'react'
import { ClassworkTypeIcon } from '@/components/ClassworkTypeIcon'
import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { CheckCircle2, GripVertical, Trash2 } from 'lucide-react'
import { TeacherWorkItemCardFrame } from '@/components/teacher-work-surface/TeacherWorkItemCardFrame'
import { formatDueDate, getAssignmentOwnerScheduleLabel, getAssignmentScheduledReleaseAt } from '@/lib/assignments'
import { Button, Tooltip } from '@/ui'
import type { Assignment, AssignmentStats } from '@/types'

interface AssignmentWithStats extends Assignment {
  stats?: AssignmentStats
}

interface SortableAssignmentCardProps {
  code?: string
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
      className="cursor-pointer"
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

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            handleCardAction()
          }}
          className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 text-left"
          aria-label={editMode ? `Edit ${displayTitle}` : displayTitle}
          aria-describedby={descriptionId}
          disabled={pending}
        >
          <span id={descriptionId} className="sr-only">
            {status ?? (isDraft ? 'Draft' : 'Posted')}{scheduledAt ? `, ${formatScheduledRelease(scheduledAt)}` : ''}. Due: {formatDueDate(assignment.due_at)}.{' '}
            {!status && !isDraft ? (assignment.stats ? `${assignment.stats.submitted}/${assignment.stats.total_students} submitted` : countsUnavailable ? 'Count unavailable' : 'Loading count') : ''}
          </span>
          <span className="min-w-0">
            <span className={[
              'flex items-center gap-2 font-medium',
              isDraft || scheduledAt ? 'text-text-muted' : 'text-text-default'
            ].join(' ')}>
              <ClassworkTypeIcon type="assignment" /><AssessmentTitle title={assignment.title} code={code} />
            </span>
            {scheduledAt && (
              <span className="block text-xs text-warning">{formatScheduledRelease(scheduledAt)}</span>
            )}
            <span className="block text-xs text-text-muted">
              Due: {formatDueDate(assignment.due_at)}
            </span>
          </span>

          <span className="whitespace-nowrap px-2 text-center">
            {status ? (
              <span className="inline-flex items-center rounded-badge bg-warning-bg px-2.5 py-1 text-xs font-semibold text-warning">
                {status}
              </span>
            ) : isDraft ? (
              <span className="inline-flex items-center rounded-badge bg-surface-3 px-2.5 py-1 text-xs font-semibold text-text-muted">
                Draft
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-xs text-text-muted">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                {assignment.stats ? `${assignment.stats.submitted}/${assignment.stats.total_students}` : countsUnavailable ? 'Count unavailable' : 'Loading count'}
              </span>
            )}
          </span>
        </button>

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
