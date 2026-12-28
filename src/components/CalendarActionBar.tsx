'use client'

import type { ReactNode } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight, MoreVertical } from 'lucide-react'
import { format } from 'date-fns'
import { Button, IconButton, SegmentedControl, cn } from '@/ui'
import { PageActionBar } from '@/components/PageLayout'
import { TeacherWorkSurfaceIconMenuButton, type TeacherWorkSurfaceActionItem } from '@/components/teacher-work-surface/TeacherWorkSurfaceActionCluster'
import type { CalendarViewMode } from '@/components/LessonCalendar'

const compactControlSurface = 'rounded-control border border-border bg-surface-2 py-0.5 text-sm'
const viewOptionClassName = 'bg-transparent px-2 py-0 text-sm hover:bg-transparent [&>span]:rounded-control [&>span]:px-1 [&>span]:py-0.5'

interface CalendarActionBarProps {
  teacher?: boolean
  viewMode: CalendarViewMode
  currentDate: Date
  rangeStart?: string | null
  rangeEnd?: string | null
  onPrev: () => void
  onNext: () => void
  onToday: () => void
  onViewModeChange: (mode: CalendarViewMode) => void
  trailing?: ReactNode
  context?: ReactNode
  moreActions?: TeacherWorkSurfaceActionItem[]
  className?: string
}

export function CalendarActionBar({ teacher = false, viewMode, currentDate, rangeStart, rangeEnd, onPrev, onNext, onToday, onViewModeChange, trailing, context, moreActions, className = '' }: CalendarActionBarProps) {
  if (teacher) return <div className={cn('flex min-w-0 items-center gap-0 bg-page', className)}>
    <div className="flex min-w-0 flex-1 items-center">
      <span role="status" aria-live="polite" aria-atomic="true" className="sr-only">{format(currentDate, 'MMMM yyyy')}</span>
      <span aria-hidden="true" className="hidden whitespace-nowrap font-semibold md:inline">{format(currentDate, 'MMMM yyyy')}</span>
      <IconButton variant="ghost" size="sm" icon={ChevronLeft} label="Previous month" onClick={onPrev} />
      <span aria-hidden="true" className="whitespace-nowrap text-sm font-semibold md:hidden">{format(currentDate, 'MMM yyyy')}</span>
      <IconButton variant="ghost" size="sm" icon={ChevronRight} label="Next month" onClick={onNext} />
      <Button variant="ghost" size="sm" aria-label="Today" title="Today" className="min-w-control px-1" onClick={onToday}><CalendarDays aria-hidden="true" className="teacher-calendar-today-icon h-4 w-4" /><span className="teacher-calendar-today-text">Today</span></Button>
      {context}
    </div>
    <SegmentedControl<CalendarViewMode> ariaLabel="Calendar view" value={viewMode} onChange={onViewModeChange}
      options={[{ value: 'list', label: 'List', className: 'px-1' }, { value: 'grid', label: 'Grid', className: 'px-1' }]} />
    <div className="flex justify-end md:flex-1">{trailing}{moreActions && moreActions.length > 0 && <TeacherWorkSurfaceIconMenuButton
      ariaLabel="More actions" menuAriaLabel="Calendar actions" tooltip="More actions"
      icon={<MoreVertical className="h-5 w-5" aria-hidden="true" />} items={moreActions} menuPlacement="down" menuAlign="end" menuClassName="w-64" />}</div>
  </div>
  return <PageActionBar className={cn('py-0', className)} primary={context ?? null} center={<>
    <div className="relative inline-flex shrink-0">
      <span aria-hidden="true" className={cn('pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2', compactControlSurface)}>&nbsp;</span>
      <SegmentedControl<CalendarViewMode> ariaLabel="Calendar view" value={viewMode} onChange={onViewModeChange} className="relative gap-0 bg-transparent p-0"
        options={[
          { value: 'list', label: 'List', className: viewOptionClassName, activeClassName: '[&>span]:bg-info-bg [&>span]:text-primary', inactiveClassName: '[&>span]:text-text-muted' },
          { value: 'grid', label: 'Grid', className: viewOptionClassName, activeClassName: '[&>span]:bg-info-bg [&>span]:text-primary', inactiveClassName: '[&>span]:text-text-muted' },
        ]} />
    </div>
    {(!rangeStart || !rangeEnd) && <>
      <span role="status" aria-live="polite" aria-atomic="true" className="sr-only">{format(currentDate, 'MMMM yyyy')}</span>
      <IconButton variant="ghost" size="sm" icon={ChevronLeft} label="Previous month" onClick={onPrev} />
      <IconButton variant="ghost" size="sm" icon={ChevronRight} label="Next month" onClick={onNext} />
    </>}
    <Button variant="ghost" size="sm" className="px-0 py-0 hover:bg-transparent" onClick={onToday}><span className={cn(compactControlSurface, 'px-2 text-text-default')}>Today</span></Button>
    {trailing}
  </>} trailing={moreActions && moreActions.length > 0 ? <TeacherWorkSurfaceIconMenuButton
    ariaLabel="More actions" menuAriaLabel="Calendar actions" tooltip="More actions"
    icon={<MoreVertical className="h-5 w-5" aria-hidden="true" />} items={moreActions} menuPlacement="down" menuAlign="end" menuClassName="w-64" className="h-6 min-h-0 w-11" /> : null} />
}
