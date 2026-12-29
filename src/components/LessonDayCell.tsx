'use client'

import { CalendarChip } from './CalendarMoves'
import { TeacherCalendarChip } from './TeacherCalendarChip'
import { getTodayInToronto } from '@/lib/timezone'
import { ClassworkTypeIcon } from '@/components/ClassworkTypeIcon'
import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { format } from 'date-fns'
import { Megaphone, Pencil, Plus } from 'lucide-react'
import { AnnouncementContent } from '@/components/AnnouncementContent'
import { useLessonCellMotion } from './useLessonCellMotion'
import { MarkdownContentEditor } from '@/components/editor'
import { LimitedMarkdown } from '@/components/LimitedMarkdown'
import { getAnnouncementCalendarLabel, normalizeAnnouncementTitle } from '@/lib/announcements'
import { isCalendarAnnouncementScheduled, isCalendarMaterialScheduled } from '@/lib/calendar-items'
import { useMarkdownPreference } from '@/contexts/MarkdownPreferenceContext'
import { getLessonPlanMarkdown } from '@/lib/lesson-plan-content'
import { Button, IconButton, Tooltip } from '@/ui'
import type { Announcement, CalendarAssignment, ClassworkMaterial, LessonPlan, CalendarTest } from '@/types'

// Month/Term use dense rows on fine pointers; touch and unknown pointers keep
// the standard target. Week agenda and the day dialog do not use this style.
export const CALENDAR_GRID_CHIP_CLASS_NAME = 'min-h-control [@media(pointer:fine)]:h-6 [@media(pointer:fine)]:min-h-6 [@media(pointer:fine)]:py-0 [@media(pointer:fine)]:text-xs [@media(pointer:fine)]:leading-4'

// Helper to check if announcement is scheduled (not yet published)
function isScheduled(announcement: Announcement): boolean {
  return isCalendarAnnouncementScheduled(announcement)
}

function AnnouncementTooltipContent({ announcement }: { announcement: Announcement }) {
  const title = normalizeAnnouncementTitle(announcement.title)
  return (
    <div className="w-[min(14rem,calc(100vw-2rem))] md:w-[28rem] text-left text-sm leading-5 break-words">
      {title && <p className="mb-1 text-xs font-semibold text-text-default">{title}</p>}
      <AnnouncementContent content={announcement.content} />
    </div>
  )
}

interface LessonDayCellProps {
  date: string // YYYY-MM-DD
  day: Date
  lessonPlan: LessonPlan | null
  tests?: CalendarTest[]
  assignments?: CalendarAssignment[]
  materials?: ClassworkMaterial[]
  announcements?: Announcement[]
  isWeekend: boolean
  isToday: boolean
  isClassDay?: boolean // undefined means class days not initialized
  editable: boolean
  teacherPlanning?: boolean
  showMonth?: boolean
  showAddLesson?: boolean
  plainTextOnly?: boolean
  layout?: 'grid' | 'agenda'
  denseAgenda?: boolean
  onPresentDay?: () => void
  onContentChange?: (date: string, contentMarkdown: string) => void
  onEditStart?: (date: string, markdown: string, plan: LessonPlan | null) => void
  onEditEnd?: (date: string, markdown: string) => void
  onTestClick?: (test: CalendarTest) => void
  onAssignmentClick?: (assignment: CalendarAssignment) => void
  onMaterialClick?: (material: ClassworkMaterial) => void
  onAnnouncementClick?: () => void
}

export const LessonDayCell = memo(function LessonDayCell({
  date,
  day,
  lessonPlan,
  tests = [],
  assignments = [],
  materials = [],
  announcements = [],
  isWeekend,
  isToday,
  isClassDay,
  editable,
  teacherPlanning = false,
  showMonth = false,
  showAddLesson = false,
  plainTextOnly = false,
  layout = 'grid',
  denseAgenda = false,
  onPresentDay,
  onContentChange,
  onEditStart,
  onEditEnd,
  onTestClick,
  onAssignmentClick,
  onMaterialClick,
  onAnnouncementClick,
}: LessonDayCellProps) {
  const markdown = useMemo(() => getLessonPlanMarkdown(lessonPlan).markdown, [lessonPlan])
  const { showMarkdown } = useMarkdownPreference()
  const [editingDate, setEditingDate] = useState<string | null>(null)
  const canEdit = editable && !isWeekend
  const isEditing = editingDate === date && canEdit
  const { outerRef, innerRef, prepare, settle: settleMotion } = useLessonCellMotion(isEditing, `${date}:${layout}:${canEdit}`)
  const [localMarkdown, setLocalMarkdown] = useState(markdown)
  const localMarkdownRef = useRef(markdown)
  const agendaHeadingId = useId()
  const editActionRef = useRef<HTMLButtonElement | null>(null)
  const agendaDateRef = useRef<HTMLButtonElement | null>(null)
  const renderPlainText = plainTextOnly || !showMarkdown
  const isEarlier = teacherPlanning && date < getTodayInToronto()

  useEffect(() => {
    if (!isEditing) {
      setLocalMarkdown(markdown)
    }
  }, [markdown, isEditing])

  const focusReturnRef = useRef(false)
  useLayoutEffect(() => {
    setEditingDate(null)
    focusReturnRef.current = false
  }, [date, layout, canEdit])
  useLayoutEffect(() => {
    if (!isEditing && focusReturnRef.current) {
      focusReturnRef.current = false
      editActionRef.current?.focus({ preventScroll: true })
    }
  }, [isEditing])

  const handleStartEditing = useCallback(() => {
    if (!canEdit || isEditing) return
    focusReturnRef.current = false
    prepare()
    localMarkdownRef.current = markdown
    onEditStart?.(date, markdown, lessonPlan)
    setLocalMarkdown(markdown)
    setEditingDate(date)
  }, [date, canEdit, isEditing, markdown, prepare, onEditStart, lessonPlan])

  const finishEditing = (restoreFocus = false) => {
    if (!isEditing) return
    onEditEnd?.(date, localMarkdownRef.current)
    prepare()
    setEditingDate(null)
    focusReturnRef.current = restoreFocus
  }

  function handleEditorBlur() {
    // TipTap may move its focused DOM node during a touch mount. Only finish
    // once the editor has had a frame to restore focus inside the same cell.
    const cell = outerRef.current
    if (!cell || !window.matchMedia?.('(pointer: coarse)').matches) return finishEditing()
    requestAnimationFrame(() => {
      if (cell.isConnected && !cell.contains(document.activeElement)) finishEditing()
    })
  }

  const handleMarkdownChange = useCallback((nextMarkdown: string) => {
    settleMotion()
    localMarkdownRef.current = nextMarkdown
    setLocalMarkdown(nextMarkdown)
    onContentChange?.(date, nextMarkdown)
  }, [date, onContentChange, settleMotion])

  const hasContent = markdown.trim().length > 0
  const plainText = useMemo(() => {
    if (!renderPlainText || !hasContent) return ''
    return markdown
      .replace(/^#{1,6}\s+/gm, '')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/\*([^*]+)\*/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/^\s*[-*]\s+/gm, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  }, [renderPlainText, hasContent, markdown])
  const testLinks = tests.map(test => teacherPlanning ? (
    <TeacherCalendarChip key={test.id} item={test} onClick={() => onTestClick?.(test)} />
  ) : (
    <CalendarChip key={test.id} item={test}>
      <Tooltip content={`Test: ${test.title}${test.status === 'draft' ? ' [Draft]' : ''}`}>
        <Button variant="ghost" size="sm" aria-label={`Test: ${test.title}${test.status === 'draft' ? ' [Draft]' : ''}`}
          onClick={event => { event.stopPropagation(); onTestClick?.(test) }}
          className={`w-full overflow-hidden bg-calendar-assessment-bg px-0.5 text-calendar-assessment hover:bg-calendar-assessment-hover ${CALENDAR_GRID_CHIP_CLASS_NAME}`}>
          <span className="truncate">Test: {test.title}{test.status === 'draft' ? ' [Draft]' : ''}</span>
        </Button>
      </Tooltip>
    </CalendarChip>
  ))

  const materialLinks = materials.map(material => {
    const title = `${material.title}${isCalendarMaterialScheduled(material) ? ' [Scheduled]' : ''}`
    const label = `Material: ${title}`
    return (
      <Tooltip key={material.id} content={label}>
        <Button variant="ghost" size="sm" aria-label={label}
          onClick={event => { event.stopPropagation(); onMaterialClick?.(material) }}
          className={layout === 'agenda'
            ? 'h-auto min-w-0 max-w-full whitespace-normal bg-calendar-resource-bg px-3 py-2 text-left text-calendar-resource hover:bg-calendar-resource-hover'
            : `w-full min-w-0 overflow-hidden bg-calendar-resource-bg px-0.5 text-calendar-resource hover:bg-calendar-resource-hover ${CALENDAR_GRID_CHIP_CLASS_NAME}`}>
          <ClassworkTypeIcon type="material" /><span className={layout === 'agenda' ? 'min-w-0 break-words' : 'truncate'}>{title}</span>
        </Button>
      </Tooltip>
    )
  })

  if (layout === 'agenda') {
    const nonClassDay = isWeekend || isClassDay === false

    return (
      <article
        aria-labelledby={agendaHeadingId}
        aria-describedby={nonClassDay ? `${agendaHeadingId}-status` : undefined}
        onClick={denseAgenda ? event => {
          if (!event.currentTarget.contains(event.target as Node)) return
          if (!isEditing && onPresentDay && !(event.target as Element).closest('a, button, input, textarea, select, [contenteditable="true"], [role="button"]')) {
            agendaDateRef.current?.focus({ preventScroll: true })
            onPresentDay()
          }
        } : undefined}
        className={`${teacherPlanning ? 'teacher-calendar-agenda-day' : ''} group flex min-w-0 gap-3 px-3 sm:gap-6 sm:px-5 ${
          denseAgenda ? `${isEditing ? 'items-start' : 'items-center'} py-0 ${onPresentDay && !isEditing ? `cursor-pointer ${nonClassDay ? 'hover:bg-surface' : 'hover:bg-surface-hover'}` : ''}` : nonClassDay && !hasContent && assignments.length === 0 && announcements.length === 0 && tests.length === 0 && materials.length === 0 ? 'py-3' : 'py-5'
        } ${nonClassDay || isEarlier ? 'bg-surface-3' : ''} ${isToday ? 'ring-2 ring-inset ring-primary' : ''}`}
      >
        {nonClassDay && <span id={`${agendaHeadingId}-status`} hidden>No class</span>}
        <div className={denseAgenda ? 'w-24 shrink-0' : 'flex w-11 shrink-0 flex-col items-start gap-1 sm:w-24'}>
          <Button
            id={agendaHeadingId}
            ref={agendaDateRef}
            variant="ghost"
            size="sm"
            onClick={onPresentDay}
            aria-label={`Open ${format(day, 'EEEE, MMMM d, yyyy')}`}
            className={denseAgenda ? 'w-16 justify-between gap-1 px-0 text-left hover:bg-transparent' : 'flex-col items-start px-0 text-left'}
          >
            <span className="text-xs font-medium text-text-muted">{teacherPlanning && isToday ? 'Today' : format(day, 'EEE')}</span>
            <time dateTime={date} aria-current={isToday ? 'date' : undefined} className={`${denseAgenda ? 'text-sm' : 'text-xl'} font-semibold leading-tight ${nonClassDay ? 'text-text-muted' : 'text-text-default'}`}>{format(day, 'd')}</time>
          </Button>
        </div>

        <div className={denseAgenda ? 'flex min-w-0 flex-1 flex-wrap items-center gap-x-2' : 'flex min-w-0 flex-1 flex-col gap-3'}>
          <div
            ref={outerRef}
            className={`transition-[height] duration-standard ease-standard motion-reduce:transition-none calendar-day-text relative min-w-0 ${denseAgenda ? `max-w-full flex-1 ${hasContent || isEditing ? 'basis-48' : 'basis-0'}` : 'flex-none'} break-words text-sm leading-relaxed text-text-default [&_pre]:max-w-full [&_pre]:overflow-x-auto ${!isEditing ? 'flex flex-col justify-center' : ''} ${canEdit && !isEditing ? 'min-h-control cursor-text' : ''} ${denseAgenda && canEdit ? 'min-w-control' : ''}`}
            onClick={event => {
              if (canEdit && !isEditing && !(event.target as Element).closest('a, button')) {
                event.stopPropagation()
                handleStartEditing()
              }
            }}
          >
            {canEdit && !isEditing && (
              denseAgenda && teacherPlanning && showAddLesson ? (
                <Button ref={editActionRef} variant="ghost" size="sm"
                  aria-label={`Add lesson for ${format(day, 'MMMM d, yyyy')}`}
                  onClick={handleStartEditing} className="teacher-calendar-add">
                  <Plus aria-hidden="true" className="h-4 w-4" /> Add lesson
                </Button>
              ) : denseAgenda ? (
                <IconButton ref={editActionRef} variant="ghost" size="sm" icon={Pencil}
                  label={`${hasContent ? 'Edit' : 'Add'} lesson for ${format(day, 'MMMM d, yyyy')}`}
                  tooltip={hasContent ? 'Edit lesson' : 'Add lesson'}
                  onClick={handleStartEditing}
                  className="absolute right-0 top-1/2 -translate-y-1/2 text-text-muted [@media(hover:hover)]:pointer-events-none [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:pointer-events-auto [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:focus:pointer-events-auto [@media(hover:hover)]:focus:opacity-100" />
              ) : <Button
                ref={editActionRef}
                variant="ghost"
                size="sm"
                aria-label={`${hasContent ? 'Edit' : 'Add'} lesson for ${format(day, 'MMMM d, yyyy')}`}
                onClick={handleStartEditing}
                className="absolute inset-0 h-full w-full cursor-text p-0"
              />
            )}
            <div ref={innerRef} className={`${denseAgenda ? '' : 'relative'} min-w-0 ${denseAgenda && canEdit && !isEditing ? 'pr-11' : ''}`}>
              {isEditing && canEdit ? (
                <MarkdownContentEditor
                  markdown={localMarkdown}
                  onMarkdownChange={handleMarkdownChange}
                  onBlur={handleEditorBlur}
                  onEscape={() => finishEditing(true)}
                  toolbarPreset="brief"
                  autoFocus
                  autoFocusScrollIntoView={false}
                  placeholder=""
                  aria-label={`Lesson plan for ${format(day, 'MMMM d, yyyy')}`}
                  className="[&_.ProseMirror]:min-h-control [&_.ProseMirror]:text-sm [&_.ProseMirror]:leading-relaxed"
                />
              ) : hasContent ? (
                renderPlainText ? <div className={canEdit ? 'relative whitespace-pre-wrap' : 'whitespace-pre-wrap'}>{plainText}</div> : (
                  <LimitedMarkdown
                    content={markdown}
                    className={`space-y-3 text-sm leading-relaxed [&_p]:text-sm [&_ul]:text-sm [&_ol]:text-sm [&_h1]:text-lg [&_h2]:text-base [&_h3]:text-base ${canEdit ? 'relative' : ''}`}
                    emptyPlaceholder={null}
                  />
                )
              ) : teacherPlanning && !isWeekend && isClassDay === false ? <span className="text-sm text-text-muted">No class</span> : null}
            </div>
          </div>

          {(assignments.length > 0 || announcements.length > 0 || tests.length > 0 || materials.length > 0) && (
            <div className={denseAgenda ? 'flex min-w-0 flex-wrap items-center gap-x-1' : 'flex min-w-0 flex-wrap gap-2'}>
              {tests.map(test => teacherPlanning ? (
                <TeacherCalendarChip key={test.id} item={test} onClick={() => onTestClick?.(test)} />
              ) : (
                <CalendarChip key={test.id} item={test}>
                  <Button variant="ghost" size="sm" onClick={() => onTestClick?.(test)}
                    className="max-w-full whitespace-normal bg-calendar-assessment-bg px-3 py-2 text-left text-calendar-assessment hover:bg-calendar-assessment-hover">
                    <span className="min-w-0 break-words">Test: {test.title}{test.status === 'draft' ? ' [Draft]' : ''}</span>
                  </Button>
                </CalendarChip>
              ))}
              {assignments.map(assignment => teacherPlanning ? (
                <TeacherCalendarChip key={assignment.id} item={assignment} onClick={() => onAssignmentClick?.(assignment)} />
              ) : (
                <CalendarChip key={assignment.id} item={assignment}>
                  <Button variant="ghost" size="sm" onClick={() => onAssignmentClick?.(assignment)}
                    className="h-auto min-w-0 max-w-full whitespace-normal bg-calendar-assessment-bg px-3 py-2 text-left text-calendar-assessment hover:bg-calendar-assessment-hover">
                    <span className="min-w-0 break-words">Due: {assignment.title}{assignment.is_draft ? ' [Draft]' : ''}</span>
                  </Button>
                </CalendarChip>
              ))}
              {materialLinks}
              {announcements.map(announcement => {
                const calendarLabel = getAnnouncementCalendarLabel(announcement, isScheduled(announcement))
                return (
                  <Tooltip key={announcement.id} content={<AnnouncementTooltipContent announcement={announcement} />}
                    className="md:max-w-none" align="start" interactive>
                    <Button variant="ghost" size="sm" onClick={onAnnouncementClick} aria-label={calendarLabel}
                      className="h-auto min-w-0 max-w-full whitespace-normal bg-calendar-announcement-bg px-3 py-2 text-left text-calendar-announcement hover:bg-calendar-announcement-hover">
                      <Megaphone className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="min-w-0 break-words">{calendarLabel}</span>
                    </Button>
                  </Tooltip>
                )
              })}
            </div>
          )}
        </div>
      </article>
    )
  }

  const isNonClassDay = isClassDay === false
  const lessonPreview = hasContent ? (
    renderPlainText ? (
      <div className="text-text-muted">
        {plainText.split('\n').map((line, index, lines) => (
          <span key={index} className="block overflow-hidden text-ellipsis whitespace-pre">{index < lines.length - 1 ? line + '\n' : line}</span>
        ))}
      </div>
    ) : (
      <LimitedMarkdown content={markdown} className="calendar-lesson-markdown" emptyPlaceholder={null} />
    )
  ) : null

  return (
    <div
      onClick={event => {
        if (canEdit) {
          event.stopPropagation()
          if (!isEditing) handleStartEditing()
        }
      }}
      className={`
        ${teacherPlanning ? 'teacher-calendar-grid-day' : ''} relative h-full min-w-0 overflow-hidden flex flex-col
        ${isToday ? 'ring-2 ring-inset ring-blue-500' : ''}
        ${isEditing && !isToday ? 'ring-2 ring-inset ring-primary' : ''}
        ${isEarlier ? 'bg-surface-3' : isWeekend ? 'bg-surface-2' : isNonClassDay || (!editable && !hasContent) ? 'bg-surface-2/50' : ''}
      `}
    >
      <div ref={canEdit ? outerRef : undefined} className="relative shrink-0 transition-[height] duration-standard ease-standard motion-reduce:transition-none">
        <div ref={canEdit ? innerRef : undefined} className={teacherPlanning ? 'teacher-calendar-day-parts' : undefined}>
          {/* Date header */}
          <div className={`${teacherPlanning ? `teacher-calendar-date ${isWeekend ? 'teacher-calendar-date-weekend' : ''}` : ''} ${isWeekend ? 'px-0.5 py-0 text-center' : 'px-1 py-0 text-right'}`}>
            {teacherPlanning && showMonth && <span className="text-xs font-semibold text-text-muted">{format(day, 'MMM')}</span>}
            {teacherPlanning && isToday && <span className="teacher-calendar-today-label">Today</span>}
            <span
              aria-current={teacherPlanning && isToday ? 'date' : undefined}
              className={`
                font-medium
                text-xs
                ${isToday && !isWeekend ? 'text-primary' : 'text-text-muted'}
              `}
            >
              {format(day, 'd')}
            </span>
          </div>

          {tests.length > 0 && <div className="space-y-0.5 px-0.5">{testLinks}</div>}
          {materials.length > 0 && <div className="space-y-0.5 px-0.5">{materialLinks}</div>}
          {/* Assignment due dates - shown first */}
          {assignments.length > 0 && (
            <div className="min-w-0 px-0.5 space-y-0.5">
              {assignments.map((assignment) => teacherPlanning ? (
                <TeacherCalendarChip key={assignment.id} item={assignment} onClick={() => onAssignmentClick?.(assignment)} />
              ) : (
                <CalendarChip key={assignment.id} item={assignment}>
                  <Tooltip content={assignment.is_draft ? `[Draft] ${assignment.title}` : assignment.title}>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        onAssignmentClick?.(assignment)
                      }}
                      className={`w-full min-w-0 rounded bg-calendar-assessment-bg text-calendar-assessment font-medium hover:bg-calendar-assessment-hover text-center text-[10px] px-0.5 py-px ${CALENDAR_GRID_CHIP_CLASS_NAME} ${assignment.is_draft ? 'opacity-50' : ''}`}
                    >
                      <span className="block truncate">Due: {assignment.title}</span>
                    </button>
                  </Tooltip>
                </CalendarChip>
              ))}
            </div>
          )}

          {/* Announcements - shown after assignments */}
          {announcements.length > 0 && (
            <div className="min-w-0 px-0.5 space-y-0.5">
              {announcements.map((announcement) => {
                const scheduled = isScheduled(announcement)
                const calendarLabel = getAnnouncementCalendarLabel(announcement, scheduled)

                return (
                  <Tooltip
                    key={announcement.id}
                    content={<AnnouncementTooltipContent announcement={announcement} />}
                    className="md:max-w-none"
                    align="start"
                    interactive
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        onAnnouncementClick?.()
                      }}
                      title={calendarLabel}
                      aria-label={calendarLabel}
                      className={`inline-flex w-full min-w-0 items-center justify-center gap-1 rounded font-medium text-center text-[10px] px-0.5 py-px ${CALENDAR_GRID_CHIP_CLASS_NAME} ${
                        scheduled
                          ? 'bg-calendar-announcement-bg text-calendar-announcement hover:bg-calendar-announcement-hover ring-1 ring-inset ring-calendar-announcement'
                          : 'bg-calendar-announcement-bg text-calendar-announcement hover:bg-calendar-announcement-hover'
                      }`}
                    >
                      <Megaphone className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="min-w-0 truncate">{calendarLabel}</span>
                    </button>
                  </Tooltip>
                )
              })}
            </div>
          )}

          {/* Preview stays painted until the lazy editor can replace it in place. */}
          <div className="calendar-day-text calendar-grid-text min-h-0 overflow-hidden px-0.5 text-[10px] leading-tight text-text-default">
            {canEdit ? (
              <button
                ref={element => {
                  editActionRef.current = element
                  element?.toggleAttribute('inert', isEditing)
                }}
                type="button"
                disabled={isEditing}
                aria-hidden={isEditing || undefined}
                aria-label={`${hasContent ? 'Edit' : 'Add'} lesson for ${format(day, 'MMMM d, yyyy')}`}
                onClick={handleStartEditing}
                className={`calendar-lesson-preview block w-full cursor-text text-left ${teacherPlanning && showAddLesson && !isEditing ? 'teacher-calendar-add' : ''}`}
              >
                {teacherPlanning && showAddLesson && !isEditing ? <><Plus aria-hidden="true" className="h-4 w-4" /> Add lesson</> : lessonPreview}
              </button>
            ) : lessonPreview && <div className="calendar-lesson-preview">{lessonPreview}</div>}
            {teacherPlanning && !hasContent && !isEditing && !isWeekend && isClassDay === false && <span className="text-sm text-text-muted">No class</span>}
            {isEditing && (
              <MarkdownContentEditor
                markdown={localMarkdown}
                onMarkdownChange={handleMarkdownChange}
                onBlur={handleEditorBlur}
                onEscape={() => finishEditing(true)}
                toolbarPreset="brief"
                autoFocus
                autoFocusScrollIntoView={false}
                placeholder=""
                aria-label={`Lesson plan for ${format(day, 'MMMM d, yyyy')}`}
                className="[&_.simple-editor-content]:overflow-hidden [&_.ProseMirror]:!min-h-0 [&_.ProseMirror]:!p-0"
              />
            )}
          </div>
        </div>
      </div>
    </div>
  )
})
