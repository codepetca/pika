'use client'

import { AssessmentTitle } from '@/components/gradebook/AssessmentTitle'
import { assessmentLabel } from '@/lib/assignment-labels'
import { useId } from 'react'
import { ClassworkTypeIcon } from '@/components/ClassworkTypeIcon'
import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { GripVertical, Trash2 } from 'lucide-react'
import { AssessmentStatusIcon, type AssessmentStatusIconState } from '@/components/AssessmentStatusIcon'
import { formatDateInToronto, getTodayInToronto } from '@/lib/timezone'
import { addDays, format, parseISO } from 'date-fns'
import { TeacherWorkItemCardFrame } from '@/components/teacher-work-surface/TeacherWorkItemCardFrame'
import { formatDueDate, getAssignmentOwnerScheduleLabel, getAssignmentScheduledReleaseAt } from '@/lib/assignments'
import { Button, Tooltip } from '@/ui'
import type { Assignment, AssignmentStats } from '@/types'

interface AssignmentWithStats extends Assignment {
  stats?: AssignmentStats & { progress?: { submitted: number; review: number; resubmitted: number; ready: number; returned: number } }
}

interface SortableAssignmentCardProps {
  code?: string
  today?: string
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
  const dueDate = formatDateInToronto(new Date(assignment.due_at))
  const tomorrow = format(addDays(parseISO(today), 1), 'yyyy-MM-dd')
  const dueLabel = dueDate === today ? 'Due today' : dueDate === tomorrow ? 'Due tomorrow' : `Due ${formatDueDate(assignment.due_at)}`
  const progress = assignment.stats?.progress
  const stages: { state: AssessmentStatusIconState; label: string }[] = []
  if (progress?.review) stages.push({ state: 'submitted', label: `${progress.review} to review` })
  if (progress?.resubmitted) stages.push({ state: 'resubmitted', label: `${progress.resubmitted} resubmitted` })
  if (progress?.ready) stages.push({ state: 'graded', label: `${progress.ready} to return` })
  if (progress?.returned && stages.length === 0) stages.push({ state: 'returned', label: `${progress.returned} returned` })
  const countLabel = progress
    ? `${progress.submitted}/${assignment.stats!.total_students} submitted`
    : assignment.stats ? `${assignment.stats.submitted} awaiting return`
      : countsUnavailable ? 'Count unavailable' : 'Loading count'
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
      className="cursor-pointer p-0 shadow-none"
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
          className="grid min-h-16 min-w-0 w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 px-3 py-2 text-left min-[921px]:min-h-14 min-[921px]:grid-cols-[minmax(0,1fr)_130px_144px_minmax(232px,auto)] min-[921px]:gap-x-3 min-[921px]:px-4"
          aria-label={editMode ? `Edit ${displayTitle}` : displayTitle}
          aria-describedby={descriptionId}
          disabled={pending}
        >
          <span id={descriptionId} className="sr-only">
            {status ?? (isDraft ? 'Draft' : 'Posted')}{scheduledAt ? `, ${formatScheduledRelease(scheduledAt)}` : ''}. {dueLabel}.{' '}
            {!status && !isDraft ? `${countLabel}. ${stages.map(stage => stage.label).join('. ')}` : ''}
          </span>
          <span className={[
            'flex min-w-0 items-center gap-2 text-sm font-medium min-[921px]:text-base [&_.truncate]:whitespace-normal [&_.truncate]:break-words',
            isDraft || scheduledAt ? 'text-text-muted' : 'text-text-default'
          ].join(' ')}>
            <ClassworkTypeIcon type="assignment" /><AssessmentTitle title={assignment.title} code={code} wrap />
          </span>
          <span className="col-start-1 row-start-2 flex flex-wrap gap-x-1 pl-6 text-xs text-text-muted max-[379px]:pl-0 min-[921px]:contents min-[921px]:text-sm">
            <span>{scheduledAt && <span className="block text-warning">{formatScheduledRelease(scheduledAt)}</span>}<span>{dueLabel}</span></span>
            {!status && !isDraft && <span className="before:mr-1 before:content-['·'] min-[921px]:text-right min-[921px]:before:content-none">{countLabel}</span>}
          </span>
          <span className="col-start-2 row-span-2 row-start-1 flex flex-col items-end justify-center gap-1 min-[921px]:flex-row min-[921px]:flex-wrap min-[921px]:items-center min-[921px]:justify-end min-[921px]:col-start-4 min-[921px]:row-span-1 min-[921px]:row-start-auto">
            {status || isDraft ? (
              <span className={`inline-flex items-center rounded-badge px-2.5 py-1 text-xs font-semibold ${status ? 'bg-warning-bg text-warning' : 'bg-surface-3 text-text-muted'}`}>
                {status ?? 'Draft'}
              </span>
            ) : stages.map(stage => (
              <span key={stage.state} className="inline-flex items-center gap-1 whitespace-nowrap rounded-badge bg-surface-2 px-1.5 py-0.5 text-xs text-text-default">
                <AssessmentStatusIcon state={stage.state} />{stage.label}
              </span>
            ))}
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
