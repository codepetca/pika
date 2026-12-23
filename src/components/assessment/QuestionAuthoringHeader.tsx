'use client'

import type { ReactNode } from 'react'
import { cn, SaveStatus, type SaveStatusState } from '@/ui'

interface QuestionAuthoringHeaderProps {
  questionNumber: number
  points?: ReactNode
  navigation: ReactNode
  actions?: ReactNode
  status: SaveStatusState
  testId?: string
}

/** Shared test/survey question context and navigation; draft ownership stays with each workspace. */
export function QuestionAuthoringHeader({
  questionNumber, points, navigation, actions, status, testId,
}: QuestionAuthoringHeaderProps) {
  return (
    <div data-testid={testId} className="modal-question-controls-row grid shrink-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 px-3 py-3 sm:min-h-[76px] sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:px-4 sm:py-4">
      <div className="col-start-1 row-start-1 flex min-w-0 flex-wrap items-center gap-1 sm:flex-nowrap sm:gap-3">
        <strong className="shrink-0 text-base text-text-default">Q{questionNumber}</strong>
        {points}
      </div>
      <div className="col-span-2 col-start-1 row-start-2 justify-self-center sm:col-span-1 sm:col-start-2 sm:row-start-1">
        {navigation}
      </div>
      {/* On phones with points, keep the whole first row available for the score and actions. */}
      <div className={cn(
        'col-start-2 row-start-1 items-center justify-self-end gap-2 sm:col-start-3',
        points ? 'contents sm:flex' : 'flex',
      )}>
        <SaveStatus
          presentation="indicator"
          status={status}
          className={status === 'error' ? 'col-span-2 row-start-3' : 'col-start-1 row-start-2 justify-self-start'}
        />
        <div className="modal-question-controls-tail col-start-2 row-start-1 justify-self-end pr-14">
          {actions}
        </div>
      </div>
    </div>
  )
}
