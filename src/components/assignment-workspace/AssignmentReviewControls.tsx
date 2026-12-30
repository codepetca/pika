import { ArrowRight, ChevronDown, ChevronLeft, ChevronRight, Sparkles, Users } from 'lucide-react'
import { Button, ConfirmDialog, cn } from '@/ui'
import { AssessmentStatusIcon } from '@/components/AssessmentStatusIcon'
import { TeacherWorkSurfaceMenuButton } from '@/components/teacher-work-surface/TeacherWorkSurfaceActionCluster'
import { ASSIGNMENT_GRADING_BATCH_LIMIT } from '@/lib/assignment-grading-limits'
import type { ReviewGroup, reviewTargets } from '@/lib/assignment-review'

const labels = {
  review: 'To review',
  resubmitted: 'Resubmitted',
  return: 'To return',
  batch: 'Last batch',
  all: 'All students',
}

function groupIcon(group: ReviewGroup) {
  if (group === 'all') return <Users className="text-text-muted" size={16} />
  return <AssessmentStatusIcon state={group === 'review' ? 'submitted' : group === 'resubmitted' ? 'resubmitted' : 'graded'} />
}

type Groups = Record<ReviewGroup, readonly unknown[]>

export function ReviewGroupMenu({ group, groups, disabled, narrow, onChoose }: {
  narrow: boolean
  disabled: boolean
  group: ReviewGroup
  groups: Groups
  onChoose: (group: ReviewGroup) => void
}) {
  const options = (Object.keys(labels) as ReviewGroup[]).filter(key => key !== 'batch' || groups.batch.length)
  return (
    <TeacherWorkSurfaceMenuButton
      label={<>{groupIcon(group)}{labels[group]}<ChevronDown size={15} /></>}
      buttonProps={{ 'aria-label': 'Group: ' + labels[group] }}
      variant="surface"
      disabled={disabled}
      menuAlign="start"
      menuAriaLabel="Review group"
      menuClassName={cn('w-60 [&_[role=menuitemradio]]:min-h-11', narrow && '-left-6 w-56')}
      className={cn('whitespace-nowrap px-2 sm:px-3', narrow && 'gap-1 px-1.5 text-xs [&>svg:first-child]:hidden')}
      items={options.map(key => ({
        id: key,
        checked: key === group,
        checkedRole: 'menuitemradio',
        dividerBefore: key === 'all',
        disabled: !groups[key].length,
        onSelect: () => onChoose(key),
        label: (
          <span className="grid grid-cols-[18px_1fr_auto] items-center gap-2">
            {groupIcon(key)}<span>{labels[key]}</span>
            <span className="text-text-muted tabular-nums">{groups[key].length}</span>
          </span>
        ),
      }))}
    />
  )
}

export function ReviewPager({ index, count, disabled, onPrevious, onNext }: {
  disabled: boolean
  index: number
  count: number
  onPrevious: () => void
  onNext: () => void
}) {
  return (
    <div className="flex shrink-0 items-center gap-1">
      <Button variant="surface" size="sm" className="w-11 px-0" aria-label="Previous student" disabled={disabled || index <= 0} onClick={onPrevious}>
        <ChevronLeft size={17} />
      </Button>
      <span className="min-w-11 whitespace-nowrap text-center text-xs font-medium tabular-nums" aria-live="polite">
        {index + 1} of {count}
      </span>
      <Button variant="surface" size="sm" className="w-11 px-0" aria-label="Next student" disabled={disabled || index < 0 || index + 1 >= count} onClick={onNext}>
        <ChevronRight size={17} />
      </Button>
    </div>
  )
}

export function ReviewActions({ aiCount, reviewCount, reviewDisabled, disabled, narrow, onGrade, onReview }: {
  narrow: boolean
  aiCount: number
  reviewCount: number
  reviewDisabled: boolean
  disabled: boolean
  onGrade: () => void
  onReview?: () => void
}) {
  return (
    <>
      {aiCount > 0 && (
        <Button size="sm" variant="primary" disabled={disabled} onClick={onGrade}
          className={cn('whitespace-nowrap px-2 sm:px-3', narrow && 'gap-1 px-1.5 text-xs')}>
          <Sparkles size={16} /> {aiCount > ASSIGNMENT_GRADING_BATCH_LIMIT ? 'AI grade…' : 'AI grade ' + aiCount}
        </Button>
      )}
      {onReview && (
        <Button size="sm" variant={aiCount ? 'surface' : 'primary'} disabled={reviewDisabled} onClick={onReview} className="whitespace-nowrap px-2 sm:px-3">
          Review{aiCount ? '' : ' ' + reviewCount} <ArrowRight size={16} />
        </Button>
      )}
    </>
  )
}

export type ReviewConfirmation = {
  inbox?: boolean
  owner: string
  group: ReviewGroup
  targets: ReturnType<typeof reviewTargets>
}

export function ReviewGradeDialog({ confirmation, disabled, onConfirm, onCancel }: {
  confirmation: ReviewConfirmation
  disabled: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  const { names, excluded, visible, overwrite } = confirmation.targets
  const count = names.length
  const noun = confirmation.group === 'resubmitted' ? 'resubmission' : 'submission'
  return (
    <ConfirmDialog
      isOpen
      title={`AI grade ${count} ${noun}${count === 1 ? '' : 's'}?`}
      description={[
        count <= 8 ? new Intl.ListFormat('en').format(names)
          : confirmation.inbox ? count + ' selected inbox submissions'
            : labels[confirmation.group] + ' · ' + count + ' submissions',
        excluded > 0 && excluded + ' excluded without gradable submissions.',
        overwrite ? 'AI will replace existing grades, draft comments and teacher edits.' : 'AI will replace any draft comments.',
        visible && 'Students may see changes to previously returned grades immediately.',
        'No work will be returned.',
      ].filter(Boolean).join('\n\n')}
      confirmLabel={'AI grade ' + count}
      confirmVariant={overwrite ? 'danger' : 'default'}
      isConfirmDisabled={disabled}
      onCancel={onCancel}
      onConfirm={onConfirm}
    />
  )
}
