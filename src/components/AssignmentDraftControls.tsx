'use client'

import { isValid, parseISO } from 'date-fns'
import { formatInTimeZone } from 'date-fns-tz'
import { CalendarDays, ChevronDown, Send } from 'lucide-react'
import { AssignmentRequirementIcon } from '@/components/AssignmentRequirementIcon'
import { LimitedMarkdown } from '@/components/LimitedMarkdown'
import { TeacherWorkSurfaceMenuButton } from '@/components/teacher-work-surface/TeacherWorkSurfaceActionCluster'
import {
  DEFAULT_REQUIREMENT_LABELS, normalizeAssignmentSubmissionRequirementDrafts,
  type AssignmentSubmissionRequirementDraft,
} from '@/lib/assignment-submission-requirements'
import { toTorontoEndOfDayIso } from '@/lib/timezone'
import { ContentDialog } from '@/ui'

export function AssignmentPublishMenu({ disabled, active, onSelect }: {
  disabled?: boolean
  active: boolean
  onSelect: (action: 'post' | 'schedule') => void
}) {
  return (
    <TeacherWorkSurfaceMenuButton
      label={<span className="inline-flex items-center gap-1">
        <Send className="h-4 w-4 sm:hidden" aria-hidden="true" />
        <span className="hidden sm:inline">Publish</span><ChevronDown className="h-4 w-4" aria-hidden="true" />
      </span>}
      variant="primary" disabled={disabled} interactionActive={active} exitMotion="opacity"
      buttonProps={{ 'aria-label': 'Publish' }} menuAriaLabel="Publish assignment"
      menuPlacement="up" menuAlign="end"
      items={[
        { id: 'post', label: 'Publish now', onSelect: () => onSelect('post') },
        { id: 'schedule', label: 'Schedule assignment', onSelect: () => onSelect('schedule') },
      ]}
    />
  )
}

export function AssignmentPreview({ open, onClose, title, instructions, dueAt, requirements, showDetails, subtitle }: {
  open: boolean
  onClose: () => void
  title: string
  instructions: string
  dueAt: string
  requirements: AssignmentSubmissionRequirementDraft[]
  showDetails: boolean
  subtitle?: string
}) {
  const items = open && showDetails ? normalizeAssignmentSubmissionRequirementDrafts(requirements) : []
  const deadline = open && showDetails && isValid(parseISO(dueAt)) ? toTorontoEndOfDayIso(dueAt) : null
  return (
    <ContentDialog
      isOpen={open}
      exitMotion="opacity"
      onClose={onClose}
      title={showDetails ? title.trim() || 'Untitled assignment' : 'Instructions'}
      subtitle={showDetails ? (
        <span className="mt-1 inline-flex items-center gap-1.5 whitespace-normal text-xs sm:text-sm">
          <CalendarDays className="h-4 w-4 shrink-0" aria-hidden="true" />
          {deadline ? (
            <time dateTime={deadline}>
              Due {formatInTimeZone(deadline, 'America/Toronto', "EEE, MMM d 'at' h:mm a")}
            </time>
          ) : 'Due date not set'}
        </span>
      ) : subtitle}
      panelClassName={showDetails ? '[overflow-wrap:anywhere] sm:[&>div:first-child_h3]:text-lg [&>div:first-child_h3]:line-clamp-3' : undefined}
      maxWidth="!max-w-2xl"
      showFooterClose={false}
    >
      <LimitedMarkdown
        content={instructions}
        className={showDetails ? 'border-t border-border pt-4' : undefined}
        emptyPlaceholder={<div className="text-sm text-text-muted">No assignment details provided.</div>}
      />
      {items.length > 0 && (
        <section aria-label="Turn in" className="mt-5 rounded-lg border border-border">
          <h4 className="rounded-t-lg bg-surface-2 px-4 py-2.5 text-sm font-semibold text-text-default">Turn in</h4>
          <ul className="divide-y divide-border border-t border-border">
            {items.map((item, index) => (
              <li key={item.id ?? index} className="flex items-start gap-2.5 px-4 py-3 text-sm text-text-default">
                <span className="mt-0.5 shrink-0 text-text-muted">
                  <AssignmentRequirementIcon type={item.type} />
                  <span className="sr-only">{DEFAULT_REQUIREMENT_LABELS[item.type]}</span>
                </span>
                <div className="min-w-0">
                  {item.label}
                  {!item.required && <span className="ml-2 text-xs text-text-muted">Optional</span>}
                  {item.instructions && <p className="mt-0.5 text-xs text-text-muted">{item.instructions}</p>}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </ContentDialog>
  )
}
