'use client'

import { AssessmentTitle } from '@/components/gradebook/AssessmentTitle'
import { forwardRef } from 'react'
import { ChevronRight, Lock } from 'lucide-react'
import { Button, cn } from '@/ui'
import { groupStudentTests, type getStudentTestPresentation, type StudentTestSummary } from '@/lib/student-test-presentation'

interface ListProps<T extends StudentTestSummary> {
  tests: T[]
  today: string
  rowKey: (test: T) => string
  onSelect: (test: T) => void
  selectedKey?: string | null
  itemRef?: (test: T, element: HTMLButtonElement | null) => void
}

export function StudentTestList<T extends StudentTestSummary>({
  tests, today, rowKey, onSelect, selectedKey, itemRef,
}: ListProps<T>) {
  return (
    <div className="flex flex-col gap-5 pb-5 pt-1 sm:gap-6 sm:pt-1.5">
      {groupStudentTests(tests, today).map(({ title, rows }) => (
        <section key={title} aria-label={title} className="flex flex-col gap-2">
          <h2 className="pl-1 text-base font-semibold text-text-default">{title}</h2>
          {rows.map(({ test, state }) => (
            <StudentTestListItem
              key={rowKey(test)}
              ref={element => itemRef?.(test, element)}
              test={test}
              state={state}
              selected={selectedKey === rowKey(test)}
              onClick={() => onSelect(test)}
            />
          ))}
        </section>
      ))}
    </div>
  )
}

interface Props {
  test: StudentTestSummary
  state: ReturnType<typeof getStudentTestPresentation>
  selected: boolean
  onClick: () => void
}

const StudentTestListItem = forwardRef<HTMLButtonElement, Props>(function StudentTestListItem(
  { test, state, selected, onClick },
  ref,
) {
  const available = state.label === 'Available'
  const waiting = state.label === 'Not open'
  const closed = state.label === 'Closed'
  return (
    <Button
      ref={ref}
      type="button"
      variant="surface"
      fullWidth
      onClick={onClick}
      disabled={waiting || closed}
      aria-current={selected ? 'true' : undefined}
      className={cn(
        'justify-between gap-2 rounded-card border-0 bg-surface-panel px-3 py-3 text-left disabled:opacity-100 sm:gap-3 sm:px-5',
        available || waiting ? 'min-h-16' : 'min-h-14',
        closed && 'disabled:bg-surface-2',
        waiting && 'disabled:bg-surface-panel',
        selected && 'bg-surface-selected',
      )}
    >
      <span className="min-w-0">
        <span role="heading" aria-level={3} className={cn('block break-words text-base font-semibold', closed ? 'text-text-muted' : 'text-text-default')}>
          <AssessmentTitle title={test.title} code={test.gradebook_code} wrap />
        </span>
        {state.label === 'Submitted' && state.accessClosed && (
          <span className="mt-0.5 block text-sm font-normal text-text-muted">Access closed</span>
        )}
      </span>
      <span className={cn('flex shrink-0 items-center gap-1.5 text-sm sm:gap-3', available ? 'text-primary' : 'text-text-muted')}>
        {available ? (
          <span className="font-semibold">View details</span>
        ) : waiting ? (
          <span className="flex items-center gap-1.5"><Lock className="h-4 w-4" aria-hidden="true" />Not open</span>
        ) : (
          <span className={cn('rounded-badge px-2.5 py-1 text-xs font-semibold', state.badgeClass)}>{state.label}</span>
        )}
        {waiting || closed ? <span className="w-4" aria-hidden="true" /> : <ChevronRight className="h-4 w-4" aria-hidden="true" />}
      </span>
    </Button>
  )
})
