'use client'

import { useId } from 'react'
import { formatInTimeZone } from 'date-fns-tz'
import { ClipboardList, SquarePen } from 'lucide-react'
import { CalendarChip } from './CalendarMoves'
import { CLASSROOM_CALENDAR_TIMEZONE } from '@/lib/calendar-items'
import type { CalendarItem } from '@/lib/calendar-move'
import { Button, Tooltip } from '@/ui'
import './LessonCalendarPlanning.css'

export function TeacherCalendarChip({ item, onClick, showTooltip = true }: { item: CalendarItem; onClick: () => void; showTooltip?: boolean }) {
  const assignment = 'due_at' in item
  const draft = assignment ? item.is_draft : item.status === 'draft'
  const dueTime = assignment && !Number.isNaN(new Date(item.due_at).getTime())
    ? formatInTimeZone(item.due_at, CLASSROOM_CALENDAR_TIMEZONE, 'h:mm a') : null
  const label = `${assignment ? 'Due' : 'Test'}: ${item.title}${draft ? ' [Draft]' : ''}`
  const descriptionId = useId()
  const Icon = assignment ? ClipboardList : SquarePen

  return <CalendarChip item={item}>
    <Tooltip disabled={!showTooltip} content={`${label}${dueTime ? `, Due ${dueTime} Toronto` : ''}`}>
      <Button variant="ghost" size="sm" aria-label={label} aria-describedby={dueTime ? descriptionId : undefined} onClick={event => { event.stopPropagation(); onClick() }}
        className={`teacher-calendar-chip min-h-control h-auto min-w-0 max-w-full flex-wrap justify-start gap-1 rounded-full px-2 py-1 text-left whitespace-normal [@media(pointer:fine)]:min-h-6 ${assignment ? 'bg-calendar-assessment-bg text-calendar-assessment hover:bg-calendar-assessment-hover' : 'teacher-calendar-chip-test'}`}>
        <Icon aria-hidden="true" className="h-4 w-4 shrink-0" />
        {!assignment && <span className="sr-only">Test: {item.title}</span>}
        <span className="teacher-calendar-chip-title min-w-0 break-words [overflow-wrap:anywhere]">{item.title}</span>
        {dueTime && <span id={descriptionId} className="teacher-calendar-chip-detail text-xs font-normal">Due {dueTime}<span className="sr-only"> Toronto</span></span>}
        {draft && <span className="teacher-calendar-chip-detail rounded-full bg-surface/60 px-1 text-xs">Draft</span>}
      </Button>
    </Tooltip>
  </CalendarChip>
}
