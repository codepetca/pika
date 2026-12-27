'use client'

import { Fragment, useCallback, useEffect, useLayoutEffect, useState, useRef, type ComponentProps, type MutableRefObject } from 'react'
import { Trash2, Plus, ChevronDown, Calendar, MoreVertical } from 'lucide-react'
import { Button, ConfirmDialog, FormField, Input, PageState, RefreshingIndicator, SplitButton } from '@/ui'
import { getCalendarAnnouncementDate } from '@/lib/calendar-items'
import { postDateInputSchema } from '@/lib/validations/post-date'
import { CLASSROOM_ANNOUNCEMENTS_UPDATED_EVENT } from '@/lib/events'
import { groupTeacherAnnouncements } from '@/lib/teacher-announcements'
import { TeacherAnnouncementRow } from './TeacherAnnouncementRow'
import { ScheduleDateTimePicker } from '@/components/ScheduleDateTimePicker'
import { TeacherWorkSurfaceContextBar } from '@/components/teacher-work-surface/TeacherWorkSurfaceContextBar'
import {
  TeacherWorkSurfaceActionCluster,
  TeacherWorkSurfaceIconMenuButton,
} from '@/components/teacher-work-surface/TeacherWorkSurfaceActionCluster'
import type { Announcement, Classroom } from '@/types'
import { fetchCachedJSON, invalidateCachedJSON } from '@/lib/request-cache'
import { cn } from '@/ui'
import {
  ANNOUNCEMENT_TITLE_MAX_LENGTH,
  formatAnnouncementTimestamp,
  normalizeAnnouncementTitle,
} from '@/lib/announcements'
import {
  combineScheduleDateTimeToIso,
  DEFAULT_SCHEDULE_TIME,
  getTodayInSchedulingTimezone,
  isScheduleIsoInFuture,
  parseScheduleIsoToParts,
} from '@/lib/scheduling'

interface Props {
  classroom: Classroom
  isActive?: boolean
  className?: string
}

type ScheduleFocusSession = { context: string; initiator: HTMLElement | null }

type AnnouncementsResponse = { announcements?: Announcement[] }

const ANNOUNCEMENT_TEXTAREA_MIN_HEIGHT_PX = 160

function autoResizeAnnouncementTextarea(textarea: HTMLTextAreaElement | null) {
  if (!textarea) return
  textarea.style.height = `${ANNOUNCEMENT_TEXTAREA_MIN_HEIGHT_PX}px`
  const measuredHeight = textarea.scrollHeight
  const nextHeight = measuredHeight > ANNOUNCEMENT_TEXTAREA_MIN_HEIGHT_PX
    ? measuredHeight
    : ANNOUNCEMENT_TEXTAREA_MIN_HEIGHT_PX
  textarea.style.height = `${nextHeight}px`
}

// Helper to get today's date in YYYY-MM-DD format
function getTodayDate(): string {
  return getTodayInSchedulingTimezone()
}

// Helper to combine date and optional time into Date object
function combineDateTimeToDate(date: string, time?: string): Date {
  return new Date(combineScheduleDateTimeToIso(date, time))
}

// Helper to combine date and optional time into ISO string
function combineDateTime(date: string, time?: string): string {
  return combineScheduleDateTimeToIso(date, time)
}

// Helper to check if date/time is in the future
function isScheduleInFuture(date: string, time?: string): boolean {
  return isScheduleIsoInFuture(combineDateTime(date, time))
}

// Helper to parse ISO datetime into date and time parts
function parseDateTime(isoString: string): { date: string; time: string } {
  return parseScheduleIsoToParts(isoString)
}

type SchedulePickerBounds = Pick<DOMRect, 'x' | 'y' | 'width' | 'height'>

type SchedulePickerValues = Pick<ComponentProps<typeof ScheduleDateTimePicker>, 'date' | 'time' | 'minDate' | 'isFutureValid'>

type AnnouncementSchedulePopoverProps = ComponentProps<typeof ScheduleDateTimePicker> & {
  open: boolean
  active: boolean
  className: string
  pickerRef: MutableRefObject<HTMLDivElement | null>
  exitBounds: MutableRefObject<SchedulePickerBounds | null>
  onDismiss: (returnFocus: boolean) => void
}

const ignoreScheduleInput = () => {}

// This known pure picker keeps its native segmented fields during the fade.
// Only scalar presentation survives logical dismissal; commands and focus refs retire immediately.
function AnnouncementSchedulePopover({ open, active, className, pickerRef, exitBounds, onDismiss, ...picker }: AnnouncementSchedulePopoverProps) {
  const rootRef = useRef<HTMLDivElement | null>(null)
  const lastValues = useRef<SchedulePickerValues>({ date: picker.date, time: picker.time, minDate: picker.minDate, isFutureValid: picker.isFutureValid })
  const [retained, setRetained] = useState(false)
  const live = active && open
  const closing = active && !open && retained

  useLayoutEffect(() => {
    if (!live) return
    lastValues.current = { date: picker.date, time: picker.time, minDate: picker.minDate, isFutureValid: picker.isFutureValid }
    setRetained(true)
  }, [live, picker.date, picker.time, picker.minDate, picker.isFutureValid])

  useLayoutEffect(() => {
    pickerRef.current = live ? rootRef.current : null
    return () => { pickerRef.current = null }
  }, [live, pickerRef])

  useLayoutEffect(() => {
    if (!active) {
      setRetained(false)
      return
    }
    if (!closing) return
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const token = rootRef.current ? window.getComputedStyle(rootRef.current).getPropertyValue('--motion-duration-fast').trim() : ''
    const parsed = token.match(/^(\d+(?:\.\d+)?|\.\d+)(ms|s)$/)
    const duration = parsed ? Number(parsed[1]) * (parsed[2] === 's' ? 1000 : 1) : 0
    let timer: number | undefined
    let current = true
    const finish = () => {
      if (!current) return
      current = false
      window.clearTimeout(timer)
      media.removeEventListener('change', onMotionChange)
      setRetained(false)
    }
    const onMotionChange = () => { if (media.matches) finish() }
    if (media.matches || !Number.isFinite(duration) || duration <= 0) {
      finish()
      return
    }
    timer = window.setTimeout(finish, duration)
    media.addEventListener('change', onMotionChange)
    return () => {
      current = false
      window.clearTimeout(timer)
      media.removeEventListener('change', onMotionChange)
    }
  }, [active, closing])

  if (!live && !closing) return null
  const values = live ? picker : lastValues.current
  return (
    <div
      ref={(element) => {
        rootRef.current = element
        if (element) element.inert = !live
      }}
      className={cn(className, 'transition-opacity duration-fast ease-standard motion-reduce:transition-none', closing && 'pointer-events-none opacity-0')}
      style={closing && exitBounds.current ? {
        position: 'fixed', left: exitBounds.current.x, top: exitBounds.current.y,
        width: exitBounds.current.width, height: exitBounds.current.height,
        right: 'auto', bottom: 'auto', margin: 0,
      } : undefined}
      aria-hidden={closing ? true : undefined}
      data-schedule-picker-closing={closing ? '' : undefined}
      onKeyDown={live ? (event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          onDismiss(true)
        }
      } : undefined}
      onBlur={live ? (event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget as Node)) onDismiss(false)
      } : undefined}
    >
      <ScheduleDateTimePicker
        {...values}
        dateInputRef={live ? picker.dateInputRef : undefined}
        onDateChange={live ? picker.onDateChange : ignoreScheduleInput}
        onTimeChange={live ? picker.onTimeChange : ignoreScheduleInput}
        onCancel={live ? picker.onCancel : ignoreScheduleInput}
        onConfirm={live ? picker.onConfirm : ignoreScheduleInput}
      />
    </div>
  )
}

export function TeacherAnnouncementsSection({ classroom, className, isActive = true }: Props) {
  const [announcements, setAnnouncements] = useState<Announcement[]>([])
  const [loadedClassroomId, setLoadedClassroomId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadErrorClassroomId, setLoadErrorClassroomId] = useState<string | null>(null)
  const [releaseTick, refreshRelease] = useState(0)
  const [showAll, setShowAll] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editTitle, setEditTitle] = useState('')
  const [editPostDate, setEditPostDate] = useState('')
  const validPostDate = postDateInputSchema.safeParse(editPostDate).success
  const [originalTitle, setOriginalTitle] = useState<string | null>(null)
  const [editContent, setEditContent] = useState('')
  const [originalContent, setOriginalContent] = useState('')
  const [editScheduleDateTime, setEditScheduleDateTime] = useState('')
  const [originalScheduledFor, setOriginalScheduledFor] = useState<string | null>(null)
  const [isCreating, setIsCreating] = useState(false)
  const [newTitle, setNewTitle] = useState('')
  const [newPostDate, setNewPostDate] = useState(getTodayDate)
  const validNewPostDate = postDateInputSchema.safeParse(newPostDate).success
  const [newContent, setNewContent] = useState('')
  const [saving, setSaving] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<Announcement | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)
  const [editError, setEditError] = useState<{ announcementId: string; message: string } | null>(null)
  const [deleteError, setDeleteError] = useState<Announcement | null>(null)
  const [scheduleDateTime, setScheduleDateTime] = useState('')
  const [pendingScheduleDate, setPendingScheduleDate] = useState('')
  const [pendingScheduleTime, setPendingScheduleTime] = useState('')
  const [pendingEditScheduleDate, setPendingEditScheduleDate] = useState('')
  const [pendingEditScheduleTime, setPendingEditScheduleTime] = useState('')
  const [showScheduleDropdown, setShowScheduleDropdown] = useState(false)
  const [showEditScheduleDropdown, setShowEditScheduleDropdown] = useState(false)
  const rowFocusTargets = useRef(new Map<string, HTMLButtonElement>())
  const historyButton = useRef<HTMLButtonElement>(null)
  const restoreRowFocus = useRef<string | null>(null)
  const editTextareaRef = useRef<HTMLTextAreaElement>(null)
  const newTextareaRef = useRef<HTMLTextAreaElement>(null)
  const dropdownRef = useRef<HTMLDivElement>(null)
  const editDropdownRef = useRef<HTMLDivElement>(null)
  const createDateInputRef = useRef<HTMLInputElement>(null)
  const editDateInputRef = useRef<HTMLInputElement>(null)
  const createPickerRef = useRef<HTMLDivElement | null>(null)
  const editPickerRef = useRef<HTMLDivElement | null>(null)
  const createPickerExitBounds = useRef<SchedulePickerBounds | null>(null)
  const editPickerExitBounds = useRef<SchedulePickerBounds | null>(null)
  const createScheduleFocusRef = useRef<ScheduleFocusSession | null>(null)
  const editScheduleFocusRef = useRef<ScheduleFocusSession | null>(null)
  const committedFocusContextRef = useRef<string | null>(null)
  const pendingScheduleReturnRef = useRef<{
    session: ScheduleFocusSession
    owner: 'create' | 'edit'
    dismissedFrom: Element | null
  } | null>(null)
  const loadRequestIdRef = useRef(0)
  const saveRequestIdRef = useRef(0)
  const deleteRequestIdRef = useRef(0)
  const createFeedbackSessionRef = useRef(0)
  const editFeedbackSessionRef = useRef(0)
  const currentClassroomIdRef = useRef(classroom.id)

  const isReadOnly = !!classroom.archived_at
  const focusContext = `${classroom.id}:${isActive}:${isReadOnly}:${isCreating}:${editingId ?? 'list'}`

  const ownsScheduleFocus = useCallback((session: ScheduleFocusSession | null, owner: 'create' | 'edit') => {
    return !!session && session.context === committedFocusContextRef.current &&
      session === (owner === 'create' ? createScheduleFocusRef.current : editScheduleFocusRef.current)
  }, [])

  const closeSchedulePicker = useCallback((owner: 'create' | 'edit', session: ScheduleFocusSession | null, returnFocus = false) => {
    if (!ownsScheduleFocus(session, owner)) return
    // Capture before Done can change the toolbar layout. Expiry never reads or moves focus.
    const picker = (owner === 'create' ? createPickerRef : editPickerRef).current
    const bounds = owner === 'create' ? createPickerExitBounds : editPickerExitBounds
    bounds.current = picker?.getBoundingClientRect() ?? null
    if (returnFocus) {
      pendingScheduleReturnRef.current = { session: session!, owner, dismissedFrom: document.activeElement }
    }
    if (owner === 'create') {
      createScheduleFocusRef.current = null
      setShowScheduleDropdown(false)
    } else {
      editScheduleFocusRef.current = null
      setShowEditScheduleDropdown(false)
    }
  }, [ownsScheduleFocus])

  // Only committed owners can grant focus authority. Abandoned renders must not
  // retire the currently visible picker or invalidate an in-flight save.
  useLayoutEffect(() => {
    committedFocusContextRef.current = isActive && !isReadOnly ? focusContext : null
    if (createScheduleFocusRef.current?.context !== committedFocusContextRef.current) {
      createScheduleFocusRef.current = null
      setShowScheduleDropdown(false)
    }
    if (editScheduleFocusRef.current?.context !== committedFocusContextRef.current) {
      editScheduleFocusRef.current = null
      setShowEditScheduleDropdown(false)
    }
    pendingScheduleReturnRef.current = null
  }, [focusContext, isActive, isReadOnly])

  useLayoutEffect(() => () => {
    committedFocusContextRef.current = null
    createScheduleFocusRef.current = null
    editScheduleFocusRef.current = null
    pendingScheduleReturnRef.current = null
  }, [])

  useLayoutEffect(() => {
    if (showScheduleDropdown && ownsScheduleFocus(createScheduleFocusRef.current, 'create')) {
      createDateInputRef.current?.focus()
    }
    if (showEditScheduleDropdown && ownsScheduleFocus(editScheduleFocusRef.current, 'edit')) {
      editDateInputRef.current?.focus()
    }
    const pending = pendingScheduleReturnRef.current
    pendingScheduleReturnRef.current = null
    if (!pending || pending.session.context !== committedFocusContextRef.current) return
    // A focus destination chosen outside the picker always wins.
    if (document.activeElement !== document.body && document.activeElement !== pending.dismissedFrom) return
    const controls = pending.owner === 'create' ? dropdownRef.current : editDropdownRef.current
    const target = pending.session.initiator
    if (target?.isConnected && !target.matches(':disabled')) target.focus()
    else controls?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
  }, [showScheduleDropdown, showEditScheduleDropdown, scheduleDateTime, editScheduleDateTime, ownsScheduleFocus])

  const createPickerSession = createScheduleFocusRef.current
  const editPickerSession = editScheduleFocusRef.current

  const loadAnnouncements = useCallback(async () => {
    const requestId = loadRequestIdRef.current + 1
    loadRequestIdRef.current = requestId
    setLoading(true)
    setLoadErrorClassroomId(null)
    try {
      const data = await fetchCachedJSON<AnnouncementsResponse>(
        `teacher-announcements:${classroom.id}`,
        `/api/teacher/classrooms/${classroom.id}/announcements`,
        { ttlMs: 20_000, errorMessage: 'Failed to load announcements' },
      )
      if (loadRequestIdRef.current !== requestId || currentClassroomIdRef.current !== classroom.id) return
      setAnnouncements(data.announcements || [])
      setLoadedClassroomId(classroom.id)
    } catch (err) {
      if (loadRequestIdRef.current !== requestId || currentClassroomIdRef.current !== classroom.id) return
      setLoadErrorClassroomId(classroom.id)
      console.error('Error loading announcements:', err)
    } finally {
      if (loadRequestIdRef.current === requestId && currentClassroomIdRef.current === classroom.id) {
        setLoading(false)
      }
    }
  }, [classroom.id])

  useEffect(() => {
    loadAnnouncements()
  }, [loadAnnouncements])

  useLayoutEffect(() => {
    currentClassroomIdRef.current = classroom.id
    loadRequestIdRef.current += 1
    saveRequestIdRef.current += 1
    deleteRequestIdRef.current += 1
    restoreRowFocus.current = null
    setShowAll(false)
    setEditingId(null)
    setEditTitle('')
    setEditPostDate('')
    setOriginalTitle(null)
    setEditContent('')
    setOriginalContent('')
    setEditScheduleDateTime('')
    setOriginalScheduledFor(null)
    setIsCreating(false)
    setNewTitle('')
    setNewPostDate(getTodayDate())
    setNewContent('')
    setSaving(false)
    setDeleteTarget(null)
    setDeleting(false)
    setCreateError(null)
    setEditError(null)
    setDeleteError(null)
    setScheduleDateTime('')
    setShowScheduleDropdown(false)
    setShowEditScheduleDropdown(false)
  }, [classroom.id])

  // Focus textarea when editing starts
  useEffect(() => {
    if (editingId && editTextareaRef.current) {
      editTextareaRef.current.focus()
      editTextareaRef.current.setSelectionRange(
        editTextareaRef.current.value.length,
        editTextareaRef.current.value.length
      )
    }
  }, [editingId])

  useEffect(() => {
    if (!editingId) return
    autoResizeAnnouncementTextarea(editTextareaRef.current)
  }, [editingId, editContent])

  // Focus textarea when creating
  useEffect(() => {
    if (isCreating && newTextareaRef.current) {
      newTextareaRef.current.focus()
    }
  }, [isCreating])

  useEffect(() => {
    if (!isCreating) return
    autoResizeAnnouncementTextarea(newTextareaRef.current)
  }, [isCreating, newContent])

  // Close dropdown when clicking or focusing outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        closeSchedulePicker('create', createPickerSession)
      }
    }
    function handleFocusOutside(event: FocusEvent) {
      const target = event.target
      // A native date control/browser-chrome excursion may have no page target.
      // Retire only when focus actually lands on another DOM control.
      if (target instanceof Element && target !== document.body && target !== document.documentElement &&
        createPickerRef.current && !createPickerRef.current.contains(target)) {
        closeSchedulePicker('create', createPickerSession)
      }
    }
    if (showScheduleDropdown) {
      document.addEventListener('mousedown', handleClickOutside)
      document.addEventListener('focusin', handleFocusOutside)
      return () => {
        document.removeEventListener('mousedown', handleClickOutside)
        document.removeEventListener('focusin', handleFocusOutside)
      }
    }
  }, [showScheduleDropdown, createPickerSession, closeSchedulePicker])

  // Close edit dropdown when clicking or focusing outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (editDropdownRef.current && !editDropdownRef.current.contains(event.target as Node)) {
        closeSchedulePicker('edit', editPickerSession)
      }
    }
    function handleFocusOutside(event: FocusEvent) {
      const target = event.target
      // A native date control/browser-chrome excursion may have no page target.
      // Retire only when focus actually lands on another DOM control.
      if (target instanceof Element && target !== document.body && target !== document.documentElement &&
        editPickerRef.current && !editPickerRef.current.contains(target)) {
        closeSchedulePicker('edit', editPickerSession)
      }
    }
    if (showEditScheduleDropdown) {
      document.addEventListener('mousedown', handleClickOutside)
      document.addEventListener('focusin', handleFocusOutside)
      return () => {
        document.removeEventListener('mousedown', handleClickOutside)
        document.removeEventListener('focusin', handleFocusOutside)
      }
    }
  }, [showEditScheduleDropdown, editPickerSession, closeSchedulePicker])

  function startEditing(announcement: Announcement) {
    if (isReadOnly || saving) return
    setEditingId(announcement.id)
    setEditTitle(announcement.title ?? '')
    setEditPostDate(announcement.posted_on ?? getCalendarAnnouncementDate(announcement) ?? getTodayDate())
    setOriginalTitle(announcement.title ?? null)
    setEditContent(announcement.content)
    setOriginalContent(announcement.content)
    // Convert ISO to local datetime-local format if scheduled
    if (announcement.scheduled_for) {
      setEditScheduleDateTime(announcement.scheduled_for)
      setOriginalScheduledFor(announcement.scheduled_for)
    } else {
      setEditScheduleDateTime('')
      setOriginalScheduledFor(null)
    }
  }

  useLayoutEffect(() => {
    const id = restoreRowFocus.current
    if (!id || editingId) return
    restoreRowFocus.current = null
    if (isActive && !isReadOnly) (rowFocusTargets.current.get(id) ?? historyButton.current)?.focus()
  }, [editingId, isActive, isReadOnly])

  function dismissEditor() {
    restoreRowFocus.current = editingId
    cancelEditing()
  }

  function cancelEditing() {
    editFeedbackSessionRef.current += 1
    setEditError(null)
    setEditingId(null)
    setEditTitle('')
    setEditPostDate('')
    setOriginalTitle(null)
    setEditContent('')
    setOriginalContent('')
    setEditScheduleDateTime('')
    setOriginalScheduledFor(null)
    setShowEditScheduleDropdown(false)
  }

  async function saveEdit(mode: 'preserve' | 'publish' | 'draft' | 'schedule' = 'preserve') {
    if (!editingId || !editContent.trim() || saving) return
    const classroomId = classroom.id
    const announcementId = editingId
    const feedbackSession = editFeedbackSessionRef.current
    const requestId = saveRequestIdRef.current + 1
    saveRequestIdRef.current = requestId

    // Check if anything changed
    const normalizedEditTitle = normalizeAnnouncementTitle(editTitle)
    const contentChanged = editContent.trim() !== originalContent.trim()
    const titleChanged = normalizedEditTitle !== normalizeAnnouncementTitle(originalTitle)
    const existingAnnouncement = announcements.find((announcement) => announcement.id === announcementId)
    if (!existingAnnouncement) return
    const originalPostDate = existingAnnouncement.posted_on ?? getCalendarAnnouncementDate(existingAnnouncement) ?? getTodayDate()
    const hasPostDateEdit = editPostDate !== originalPostDate
    if (!validPostDate) return
    const newIsDraft = mode === 'draft'
      ? true
      : mode === 'publish' || mode === 'schedule'
        ? false
        : !!existingAnnouncement.is_draft
    const newScheduledFor = newIsDraft || mode === 'publish'
      ? null
      : editScheduleDateTime
        ? new Date(editScheduleDateTime).toISOString()
        : null
    const scheduleChanged = newScheduledFor !== (originalScheduledFor ? new Date(originalScheduledFor).toISOString() : null)
    const draftChanged = newIsDraft !== !!existingAnnouncement.is_draft
    const persistPostDate = hasPostDateEdit || (existingAnnouncement.posted_on == null
      && (mode !== 'preserve' || scheduleChanged || draftChanged))

    // Don't save if nothing changed
    if (!contentChanged && !titleChanged && !scheduleChanged && !draftChanged && !persistPostDate) {
      cancelEditing()
      return
    }

    setSaving(true)
    const prevAnnouncements = announcements
    const optimisticPublishedAt = newIsDraft
      ? null
      : newScheduledFor ?? (
        draftChanged || scheduleChanged
          ? new Date().toISOString()
          : existingAnnouncement.published_at ?? existingAnnouncement.created_at
      )
    setAnnouncements((prev) =>
      prev.map((a) =>
        a.id === announcementId
          ? {
              ...a,
              title: normalizedEditTitle,
              content: editContent.trim(),
              is_draft: newIsDraft,
              ...(persistPostDate ? { posted_on: editPostDate } : {}),
              published_at: optimisticPublishedAt,
              scheduled_for: newScheduledFor,
              updated_at: new Date().toISOString(),
            }
          : a,
      ),
    )
    try {
      const body: {
        content?: string
        is_draft?: boolean
        scheduled_for?: string | null
        title?: string | null
        posted_on?: string
      } = {}
      if (persistPostDate) body.posted_on = editPostDate
      if (titleChanged) {
        body.title = normalizedEditTitle
      }
      if (contentChanged) {
        body.content = editContent.trim()
      }
      if (scheduleChanged) {
        body.scheduled_for = newScheduledFor
      }
      if (draftChanged) {
        body.is_draft = newIsDraft
      }

      const res = await fetch(
        `/api/teacher/classrooms/${classroomId}/announcements/${announcementId}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      )
      if (!res.ok) throw new Error('Failed to update')
      const data = await res.json()
      invalidateCachedJSON(`teacher-announcements:${classroomId}`)
      invalidateCachedJSON(`student-announcements:${classroomId}`)
      if (saveRequestIdRef.current !== requestId || currentClassroomIdRef.current !== classroomId) return
      setAnnouncements((prev) =>
        prev.map((a) => (a.id === data.announcement.id ? data.announcement : a))
      )
      window.dispatchEvent(new CustomEvent(CLASSROOM_ANNOUNCEMENTS_UPDATED_EVENT, { detail: { classroomId } }))
      cancelEditing()
    } catch (err) {
      if (saveRequestIdRef.current !== requestId || currentClassroomIdRef.current !== classroomId) return
      setAnnouncements(prevAnnouncements)
      const operation = mode === 'publish' ? 'posting this announcement'
        : mode === 'draft' ? 'saving this draft'
          : mode === 'schedule' ? 'scheduling this announcement'
            : 'saving changes to this announcement'
      if (editFeedbackSessionRef.current === feedbackSession) {
        setEditError({
          announcementId,
          message: `Pika could not confirm ${operation}. Review the announcement list before using the current save or publication action again.`,
        })
      }
      console.error('Error updating announcement:', err)
    } finally {
      if (saveRequestIdRef.current === requestId && currentClassroomIdRef.current === classroomId) {
        setSaving(false)
      }
    }
  }

  function startCreating() {
    if (!isCreating) setNewPostDate(getTodayDate())
    setIsCreating(true)
  }

  async function createAnnouncement(
    mode: 'publish' | 'draft' | 'schedule',
    scheduledFor?: string,
  ) {
    if (!newContent.trim() || saving || !validNewPostDate) return
    const classroomId = classroom.id
    const feedbackSession = createFeedbackSessionRef.current
    const requestId = saveRequestIdRef.current + 1
    saveRequestIdRef.current = requestId

    setSaving(true)
    const normalizedNewTitle = normalizeAnnouncementTitle(newTitle)
    const tempId = `temp-${Date.now()}`
    const now = new Date().toISOString()
    const optimisticAnnouncement: Announcement = {
      id: tempId,
      classroom_id: classroomId,
      title: normalizedNewTitle,
      content: newContent.trim(),
      created_by: classroom.teacher_id,
      posted_on: newPostDate,
      is_draft: mode === 'draft',
      published_at: mode === 'draft'
        ? null
        : scheduledFor
          ? new Date(scheduledFor).toISOString()
          : now,
      scheduled_for: mode === 'schedule' && scheduledFor
        ? new Date(scheduledFor).toISOString()
        : null,
      created_at: now,
      updated_at: now,
    }
    setAnnouncements((prev) => [optimisticAnnouncement, ...prev])
    try {
      const body: {
        content: string
        is_draft?: boolean
        scheduled_for?: string
        title?: string
        posted_on?: string
      } = { content: newContent.trim(), posted_on: newPostDate }
      if (normalizedNewTitle) {
        body.title = normalizedNewTitle
      }
      if (mode === 'draft') {
        body.is_draft = true
      }
      if (mode === 'schedule' && scheduledFor) {
        body.scheduled_for = new Date(scheduledFor).toISOString()
      }

      const res = await fetch(`/api/teacher/classrooms/${classroomId}/announcements`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!res.ok) throw new Error('Failed to create')
      const data = await res.json()
      invalidateCachedJSON(`teacher-announcements:${classroomId}`)
      invalidateCachedJSON(`student-announcements:${classroomId}`)
      if (saveRequestIdRef.current !== requestId || currentClassroomIdRef.current !== classroomId) return
      setAnnouncements((prev) =>
        prev.map((a) => (a.id === tempId ? data.announcement : a))
      )
      setCreateError(null)
      setIsCreating(false)
      setNewTitle('')
      setNewPostDate(getTodayDate())
      setNewContent('')
      setScheduleDateTime('')
      setShowScheduleDropdown(false)
    } catch (err) {
      if (saveRequestIdRef.current !== requestId || currentClassroomIdRef.current !== classroomId) return
      setAnnouncements((prev) => prev.filter((a) => a.id !== tempId))
      const operation = mode === 'publish' ? 'posting this announcement'
        : mode === 'draft' ? 'saving this draft' : 'scheduling this announcement'
      const action = mode === 'publish' ? 'Post' : mode === 'draft' ? 'Save draft' : 'Schedule'
      if (createFeedbackSessionRef.current === feedbackSession) {
        setCreateError(`Pika could not confirm ${operation}. Review the announcement list before using ${action} again.`)
      }
      console.error('Error creating announcement:', err)
    } finally {
      if (saveRequestIdRef.current === requestId && currentClassroomIdRef.current === classroomId) {
        setSaving(false)
      }
    }
  }

  async function handleDelete() {
    if (!deleteTarget || deleting || isReadOnly || deleteTarget.classroom_id !== classroom.id) return
    const classroomId = classroom.id
    const requestId = deleteRequestIdRef.current + 1
    deleteRequestIdRef.current = requestId

    setDeleting(true)
    const target = deleteTarget
    try {
      const res = await fetch(
        `/api/teacher/classrooms/${classroomId}/announcements/${target.id}`,
        { method: 'DELETE' }
      )
      if (!res.ok) throw new Error('Failed to delete')
      invalidateCachedJSON(`teacher-announcements:${classroomId}`)
      invalidateCachedJSON(`student-announcements:${classroomId}`)
      if (deleteRequestIdRef.current !== requestId || currentClassroomIdRef.current !== classroomId) return
      if (editingId === target.id) cancelEditing()
      setAnnouncements((prev) => prev.filter((a) => a.id !== target.id))
      setDeleteTarget(null)
      setDeleteError((error) => error?.id === target.id ? null : error)
      window.dispatchEvent(new CustomEvent(CLASSROOM_ANNOUNCEMENTS_UPDATED_EVENT, { detail: { classroomId } }))
    } catch (err) {
      if (deleteRequestIdRef.current !== requestId || currentClassroomIdRef.current !== classroomId) return
      console.error('Delete error:', err)
      setDeleteError(target)
      setDeleteTarget(null)
    } finally {
      if (deleteRequestIdRef.current === requestId && currentClassroomIdRef.current === classroomId) {
        setDeleting(false)
      }
    }
  }

  function handleEditKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Escape') {
      dismissEditor()
    }
  }

  function handleNewKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Escape') {
      createFeedbackSessionRef.current += 1
      setCreateError(null)
      setIsCreating(false)
      setNewTitle('')
      setNewPostDate(getTodayDate())
      setNewContent('')
    }
  }

  function openCreateSchedulePicker(initiator?: HTMLElement, scheduledValue?: string) {
    if (committedFocusContextRef.current !== focusContext) return
    createScheduleFocusRef.current = {
      context: focusContext,
      initiator: initiator ?? dropdownRef.current?.querySelector<HTMLElement>('[aria-label="Choose announcement action"]') ?? null,
    }
    editScheduleFocusRef.current = null
    setShowEditScheduleDropdown(false)
    const parts = scheduledValue ? parseDateTime(scheduledValue) : { date: getTodayDate(), time: DEFAULT_SCHEDULE_TIME }
    setPendingScheduleDate(parts.date)
    setPendingScheduleTime(parts.time)
    setShowScheduleDropdown(true)
  }

  function openEditSchedulePicker(initiator?: HTMLElement, scheduledValue?: string) {
    if (committedFocusContextRef.current !== focusContext) return
    editScheduleFocusRef.current = {
      context: focusContext,
      initiator: initiator ?? editDropdownRef.current?.querySelector<HTMLElement>('[aria-label="Choose announcement action"]') ?? null,
    }
    createScheduleFocusRef.current = null
    setShowScheduleDropdown(false)
    const parts = scheduledValue ? parseDateTime(scheduledValue) : { date: getTodayDate(), time: DEFAULT_SCHEDULE_TIME }
    setPendingEditScheduleDate(parts.date)
    setPendingEditScheduleTime(parts.time)
    setShowEditScheduleDropdown(true)
  }

  const currentAnnouncements = loadedClassroomId === classroom.id ? announcements : []
  const currentDeleteError = deleteError?.classroom_id === classroom.id ? deleteError : null
  const retryDeleteTarget = currentDeleteError
    ? currentAnnouncements.find((announcement) => announcement.id === currentDeleteError.id)
    : undefined
  const hasCurrentClassroomData = loadedClassroomId === classroom.id
  const loadError = loadErrorClassroomId === classroom.id
  const isInitialLoading = !hasCurrentClassroomData && !loadError
  const { pending, posted, nextRelease } = groupTeacherAnnouncements(currentAnnouncements, Date.now())
  // Keep an open editor mounted if another message goes live while the teacher is writing.
  const visiblePosted = showAll ? posted : posted.filter((item, index) => index < 5 || item.id === editingId)

  const olderCount = posted.length - visiblePosted.length

  useEffect(() => {
    if (!isActive || !nextRelease) return
    const timer = window.setTimeout(() => refreshRelease(value => value + 1),
      Math.min(Math.max(0, Date.parse(nextRelease) - Date.now()), 2_147_483_647))
    return () => window.clearTimeout(timer)
  }, [isActive, nextRelease, releaseTick])

  function retryLoadAnnouncements() {
    invalidateCachedJSON(`teacher-announcements:${classroom.id}`)
    void loadAnnouncements()
  }

  if (isInitialLoading) {
    return <PageState kind="loading" title="Loading announcements" />
  }

  if (loadError && currentAnnouncements.length === 0) {
    return (
      <PageState
        kind="error"
        title="Announcements couldn't load"
        description="Pika couldn't load this classroom's announcements. Nothing was changed."
        action={<Button onClick={retryLoadAnnouncements}>Retry</Button>}
      />
    )
  }

  return (
    <div className={cn('space-y-4', className ?? 'max-w-2xl mx-auto')}>
      {loading ? <RefreshingIndicator label="Refreshing announcements" /> : null}
      {loadError ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-danger bg-danger-bg px-3 py-2 text-sm text-danger">
          <span>Pika could not refresh announcements. The last loaded announcements are still shown.</span>
          <Button variant="secondary" size="sm" onClick={retryLoadAnnouncements}>Retry</Button>
        </div>
      ) : null}
      {!isReadOnly && (
        <TeacherWorkSurfaceContextBar
          ariaLabel="Announcement controls"
          testId="announcements-actionbar-center"
          primary={
            <TeacherWorkSurfaceActionCluster>
              <Button type="button" size="sm" onClick={startCreating} disabled={isCreating || saving} aria-label="Create announcement">
                <Plus className="h-4 w-4" aria-hidden="true" />
                Create announcement
              </Button>
            </TeacherWorkSurfaceActionCluster>
          }
        />
      )}

      {isReadOnly && (
        <div className="rounded-md border border-warning bg-warning-bg px-3 py-2 text-sm text-warning">
          This classroom is archived. Announcements are read-only.
        </div>
      )}

      {currentDeleteError ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-danger bg-danger-bg px-3 py-2 text-sm text-danger">
          <span>Pika could not confirm deleting “{normalizeAnnouncementTitle(currentDeleteError.title) ?? currentDeleteError.content.trim().slice(0, 80)}”. Review the announcement list before trying again.</span>
          <Button
            variant="secondary"
            size="sm"
            disabled={isReadOnly || deleting || !retryDeleteTarget}
            onClick={() => {
              if (!isReadOnly && !deleting && retryDeleteTarget?.classroom_id === currentClassroomIdRef.current) {
                setDeleteTarget(retryDeleteTarget)
              }
            }}
          >
            Retry delete
          </Button>
        </div>
      ) : null}

      {/* New announcement form */}
      {isCreating ? (
        <div hidden={isReadOnly} className="bg-surface rounded-lg p-4">
          <FormField label="Title" className="mb-3" hideLabel>
            <Input
              value={newTitle}
              onChange={(event) => setNewTitle(event.target.value)}
              disabled={saving}
              maxLength={ANNOUNCEMENT_TITLE_MAX_LENGTH}
              placeholder="Title (optional)"
            />
          </FormField>
          <textarea
            ref={newTextareaRef}
            aria-label="Announcement body"
            value={newContent}
            onChange={(e) => setNewContent(e.target.value)}
            onKeyDown={handleNewKeyDown}
            disabled={saving}
            rows={6}
            className="max-h-[50vh] min-h-[10rem] w-full resize-y overflow-y-auto rounded-md border border-border bg-surface-2 px-3 py-2 text-sm leading-6 text-text-default focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-50"
            placeholder="Write an announcement..."
          />
          <FormField label="Calendar date (Toronto)" error={!validNewPostDate ? 'Choose a valid date.' : undefined}>
            <Input type="date" value={newPostDate} min="0001-01-01" disabled={saving}
              onChange={event => setNewPostDate(event.target.value)} />
          </FormField>
          {createError ? (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-danger bg-danger-bg px-3 py-2 text-sm text-danger">
              <span>{createError}</span>
            </div>
          ) : null}
          {scheduleDateTime && (
            <div className="mt-2 flex items-center gap-2">
              <button
                type="button"
                onClick={(event) => openCreateSchedulePicker(event.currentTarget, scheduleDateTime)}
                className="flex items-center gap-2 text-sm text-warning hover:underline"
              >
                <Calendar className="h-4 w-4 flex-shrink-0" />
                <span>Releases {formatAnnouncementTimestamp(scheduleDateTime)}</span>
              </button>
              <button
                type="button"
                onClick={() => setScheduleDateTime('')}
                className="text-xs text-text-muted hover:text-text-default"
              >
                Clear
              </button>
            </div>
          )}
          <div className="mt-2 flex items-center justify-between">
            <button
              type="button"
              onClick={() => {
                createFeedbackSessionRef.current += 1
                setCreateError(null)
                setIsCreating(false)
                setNewTitle('')
                setNewPostDate(getTodayDate())
                setNewContent('')
                setScheduleDateTime('')
                setShowScheduleDropdown(false)
              }}
              className="text-sm text-text-muted hover:text-text-default"
            >
              Cancel
            </button>
            <div className="relative flex items-center" ref={dropdownRef}>
              {scheduleDateTime ? (
                <Button
                  variant="primary"
                  size="sm"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => createAnnouncement('schedule', scheduleDateTime)}
                  disabled={saving || !newContent.trim() || !validNewPostDate}
                >
                  {saving ? 'Scheduling...' : 'Schedule'}
                </Button>
              ) : (
                <SplitButton
                  key={`${classroom.id}:new`}
                  interactionActive={isActive && !isReadOnly}
                  exitMotion={showScheduleDropdown ? 'immediate' : 'opacity'}
                  label={saving ? 'Posting...' : 'Post'}
                  onPrimaryClick={() => createAnnouncement('publish')}
                  disabled={saving || !newContent.trim()}
                  options={[
                    {
                      id: 'draft',
                      label: 'Save draft',
                      onSelect: () => createAnnouncement('draft'),
                    },
                    {
                      id: 'schedule',
                      label: 'Schedule...',
                      onSelect: openCreateSchedulePicker,
                    },
                  ]}
                  toggleAriaLabel="Choose announcement action"
                  primaryButtonProps={{
                    disabled: saving || !newContent.trim() || !validNewPostDate,
                    onMouseDown: (e) => e.preventDefault(),
                  }}
                />
              )}

              <AnnouncementSchedulePopover
                key={focusContext}
                open={showScheduleDropdown && createPickerSession?.context === focusContext}
                active={isActive && !isReadOnly}
                pickerRef={createPickerRef}
                exitBounds={createPickerExitBounds}
                className="absolute bottom-full right-0 z-10 mb-1 min-w-[220px]"
                onDismiss={(returnFocus) => closeSchedulePicker('create', createPickerSession, returnFocus)}
                dateInputRef={createDateInputRef}
                date={pendingScheduleDate}
                time={pendingScheduleTime}
                minDate={getTodayDate()}
                isFutureValid={!pendingScheduleDate ? false : isScheduleInFuture(pendingScheduleDate, pendingScheduleTime)}
                onDateChange={(value) => ownsScheduleFocus(createPickerSession, 'create') && setPendingScheduleDate(value)}
                onTimeChange={(value) => ownsScheduleFocus(createPickerSession, 'create') && setPendingScheduleTime(value)}
                onCancel={() => closeSchedulePicker('create', createPickerSession, true)}
                onConfirm={() => {
                  if (ownsScheduleFocus(createPickerSession, 'create') && pendingScheduleDate && isScheduleInFuture(pendingScheduleDate, pendingScheduleTime)) {
                    setScheduleDateTime(combineDateTime(pendingScheduleDate, pendingScheduleTime))
                    closeSchedulePicker('create', createPickerSession, true)
                  }
                }}
              />
            </div>
          </div>
        </div>
      ) : null}

      {/* Empty state */}
      {currentAnnouncements.length === 0 && !isCreating && (
        <div className="rounded-lg bg-surface-2 p-4">
          <p className="text-sm text-text-muted">
            No announcements yet.{!isReadOnly && ' Create one to share updates with your students.'}
          </p>
        </div>
      )}

      {/* Announcements list */}
      {currentAnnouncements.length > 0 && (
        <div>
          {[...pending, ...visiblePosted].map((announcement, index) => {
            const firstPosted = index === pending.length
            const first = index === 0 || firstPosted
            const last = index === pending.length - 1 || index === pending.length + visiblePosted.length - 1

            return (
              <Fragment key={announcement.id}>
                {firstPosted && (
                  <h2 className={cn('mb-2 text-sm font-semibold text-text-default', pending.length > 0 && 'mt-5')}>Posted</h2>
                )}
                <div className={cn('border-x border-b border-border bg-surface',
                  first && 'rounded-t-lg border-t', last && 'rounded-b-lg')}>
                {editingId === announcement.id && (
                  <div hidden={isReadOnly} className="space-y-3 p-3 sm:p-4">
                    <div className="flex items-start gap-2">
                      <FormField label="Title" hideLabel collapseHiddenLabel className="min-w-0 flex-1">
                        <Input
                          value={editTitle}
                          onChange={(event) => setEditTitle(event.target.value)}
                          disabled={saving}
                          maxLength={ANNOUNCEMENT_TITLE_MAX_LENGTH}
                          placeholder="Title (optional)"
                        />
                      </FormField>
                      <TeacherWorkSurfaceIconMenuButton
                        interactionActive={isActive && !isReadOnly}
                        exitMotion="opacity"
                        ariaLabel="More actions"
                        menuAriaLabel="Announcement actions"
                        tooltip="More actions"
                        icon={<MoreVertical className="h-4 w-4" aria-hidden="true" />}
                        items={[{
                          id: 'delete',
                          label: 'Delete announcement',
                          destructive: true,
                          icon: <Trash2 className="h-4 w-4" aria-hidden="true" />,
                          onSelect: () => setDeleteTarget(announcement),
                        }]}
                        disabled={saving || deleting}
                        menuAlign="end"
                        menuClassName="w-56"
                      />
                    </div>
                    <textarea
                      ref={editTextareaRef}
                      aria-label="Edit announcement body"
                      value={editContent}
                      onChange={(e) => setEditContent(e.target.value)}
                      onKeyDown={handleEditKeyDown}
                      disabled={saving}
                      rows={6}
                      className="max-h-[50vh] min-h-[10rem] w-full resize-y overflow-y-auto rounded-md border border-border bg-surface-2 px-3 py-2 text-sm leading-6 text-text-default focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-50"
                    />
                      <FormField label="Calendar date (Toronto)" error={!validPostDate ? 'Choose a valid date.' : undefined}>
                        <Input type="date" value={editPostDate} min="0001-01-01"
                          disabled={saving} onChange={(event) => setEditPostDate(event.target.value)} />
                      </FormField>
                    {editError?.announcementId === announcement.id ? (
                      <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-danger bg-danger-bg px-3 py-2 text-sm text-danger">
                        <span>{editError.message}</span>
                      </div>
                    ) : null}
                    {/* Show scheduled date if set */}
                    {editScheduleDateTime && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={(event) => openEditSchedulePicker(event.currentTarget, editScheduleDateTime)}
                          className="flex items-center gap-2 text-sm text-warning hover:underline"
                        >
                          <Calendar className="h-4 w-4 flex-shrink-0" />
                          <span>Releases {formatAnnouncementTimestamp(editScheduleDateTime)}</span>
                        </button>
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => setEditScheduleDateTime('')}
                          disabled={saving}
                          className="text-xs text-text-muted hover:text-text-default whitespace-nowrap"
                        >
                          Clear
                        </button>
                      </div>
                    )}
                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        onClick={dismissEditor}
                        className="text-sm text-text-muted hover:text-text-default"
                      >
                        Cancel
                      </button>
                      <div className="relative flex items-center" ref={editDropdownRef}>
                        {editScheduleDateTime ? (
                          <Button
                            variant="primary"
                            size="sm"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => saveEdit(announcement.is_draft ? 'schedule' : 'preserve')}
                            disabled={saving || !editContent.trim() || !validPostDate}
                          >
                            {saving ? 'Saving...' : 'Save'}
                          </Button>
                        ) : announcement.is_draft ? (
                          <SplitButton
                            key={`${classroom.id}:${announcement.id}:draft`}
                            interactionActive={isActive && !isReadOnly}
                            exitMotion={showEditScheduleDropdown ? 'immediate' : 'opacity'}
                            label={saving ? 'Posting...' : 'Post'}
                            onPrimaryClick={() => saveEdit('publish')}
                            disabled={saving || !editContent.trim()}
                            options={[
                              {
                                id: 'draft',
                                label: 'Save draft',
                                onSelect: () => saveEdit('draft'),
                              },
                              {
                                id: 'schedule',
                                label: 'Schedule...',
                                onSelect: openEditSchedulePicker,
                              },
                            ]}
                            toggleAriaLabel="Choose announcement action"
                            primaryButtonProps={{
                              disabled: saving || !editContent.trim() || !validPostDate,
                              onMouseDown: (e) => e.preventDefault(),
                            }}
                          />
                        ) : (
                          <SplitButton
                            key={`${classroom.id}:${announcement.id}:posted`}
                            interactionActive={isActive && !isReadOnly}
                            exitMotion={showEditScheduleDropdown ? 'immediate' : 'opacity'}
                            label={saving ? 'Saving...' : 'Save'}
                            onPrimaryClick={() => saveEdit('preserve')}
                            disabled={saving || !editContent.trim()}
                            options={[
                              {
                                id: 'schedule',
                                label: 'Schedule...',
                                onSelect: openEditSchedulePicker,
                              },
                            ]}
                            toggleAriaLabel="Choose announcement action"
                            primaryButtonProps={{
                              disabled: saving || !editContent.trim() || !validPostDate,
                              onMouseDown: (e) => e.preventDefault(),
                            }}
                          />
                        )}

                        {/* Schedule dropdown */}
                        <AnnouncementSchedulePopover
                          key={focusContext}
                          open={showEditScheduleDropdown && editPickerSession?.context === focusContext}
                          active={isActive && !isReadOnly}
                          pickerRef={editPickerRef}
                          exitBounds={editPickerExitBounds}
                          className="absolute bottom-full right-0 z-10 mb-1 min-w-[220px]"
                          onDismiss={(returnFocus) => closeSchedulePicker('edit', editPickerSession, returnFocus)}
                          dateInputRef={editDateInputRef}
                          date={pendingEditScheduleDate}
                          time={pendingEditScheduleTime}
                          minDate={getTodayDate()}
                          isFutureValid={!pendingEditScheduleDate ? false : isScheduleInFuture(pendingEditScheduleDate, pendingEditScheduleTime)}
                          onDateChange={(value) => ownsScheduleFocus(editPickerSession, 'edit') && setPendingEditScheduleDate(value)}
                          onTimeChange={(value) => ownsScheduleFocus(editPickerSession, 'edit') && setPendingEditScheduleTime(value)}
                          onCancel={() => closeSchedulePicker('edit', editPickerSession, true)}
                          onConfirm={() => {
                            if (ownsScheduleFocus(editPickerSession, 'edit') && pendingEditScheduleDate && isScheduleInFuture(pendingEditScheduleDate, pendingEditScheduleTime)) {
                              setEditScheduleDateTime(combineDateTime(pendingEditScheduleDate, pendingEditScheduleTime))
                              closeSchedulePicker('edit', editPickerSession, true)
                            }
                          }}
                        />
                      </div>
                    </div>
                  </div>
                )}
                {(isReadOnly || editingId !== announcement.id) && (
                  <TeacherAnnouncementRow
                    announcement={announcement}
                    pending={index < pending.length}
                    returnFocusRef={(button) => {
                      if (button) rowFocusTargets.current.set(announcement.id, button)
                      else rowFocusTargets.current.delete(announcement.id)
                    }}
                    onEdit={isReadOnly ? undefined : startEditing}
                    saving={saving}
                  />
                )}
                </div>
              </Fragment>
            )
          })}

          {!showAll && olderCount > 0 && (
            <Button
              variant="ghost"
              size="sm"
              ref={historyButton}
              onClick={() => setShowAll(true)}
              className="mx-auto mt-1 flex text-primary"
            >
              Show {olderCount} older announcement{olderCount === 1 ? '' : 's'}
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            </Button>
          )}
        </div>
      )}

      {/* Delete confirmation dialog */}
      <ConfirmDialog
        isOpen={!!deleteTarget && !isReadOnly}
        title="Delete announcement?"
        description={`This will permanently remove “${deleteTarget ? normalizeAnnouncementTitle(deleteTarget.title) ?? deleteTarget.content.trim().slice(0, 80) : 'this announcement'}”.`}
        confirmLabel={deleting ? 'Deleting...' : 'Delete'}
        cancelLabel="Cancel"
        confirmVariant="danger"
        isConfirmDisabled={deleting}
        isCancelDisabled={deleting}
        onCancel={() => !deleting && setDeleteTarget(null)}
        onConfirm={handleDelete}
      />
    </div>
  )
}
