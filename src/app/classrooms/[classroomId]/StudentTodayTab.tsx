'use client'

import { useEffect, useLayoutEffect, useState, useRef, useCallback, useMemo, type ReactNode } from 'react'
import { format, parseISO } from 'date-fns'
import { Button, PageState, SaveStatus } from '@/ui'
import { Spinner } from '@/components/Spinner'
import { RichTextEditor } from '@/components/editor'
import { PageContent, PageLayout, PageStack } from '@/components/PageLayout'
import { getTodayInToronto } from '@/lib/timezone'
import { isClassDayOnDate } from '@/lib/class-days'
import { useClassDaysContext } from '@/hooks/useClassDays'
import { StudentPastLogs } from './StudentPastLogs'
import { safeSessionRemove } from '@/lib/client-storage'
import {
  discardLegacyStudentEntryHistory,
  getStudentEntryHistoryCacheKey,
  isStudentEntryInScope,
  readStudentEntryHistory,
  upsertEntryIntoHistory,
  writeStudentEntryHistory,
} from '@/lib/student-entry-history'
import { fetchCachedJSON } from '@/lib/request-cache'
import { ApiError } from '@/lib/api-error'
import {
  DAILY_LOG_ACCOUNT_CHANGED,
  EXPECTED_DAILY_LOG_STUDENT_HEADER,
  isDailyLogAccessDenied,
} from '@/lib/contracts/daily-log-request'
import {
  fetchStudentEntriesForClassroom,
  invalidateStudentEntriesForClassroom,
} from '@/lib/student-entries-client'
import {
  redirectToLoginForReauth,
  SESSION_CHANGED_REASON,
  SESSION_EXPIRED_MESSAGE,
} from '@/lib/client-auth'
import { useStudentNotifications } from '@/components/StudentNotificationsProvider'
import { countCharacters, extractPlainText, isEmpty, plainTextToTiptapContent } from '@/lib/tiptap-content'
import { createJsonPatch, shouldStoreSnapshot } from '@/lib/json-patch'
import { STUDENT_TODAY_ENTRY_DATE_LIMIT, withinDailyLogWireLimit } from '@/lib/validations/daily-log'
import { notifyImmediatePalDelivery } from '@/lib/pal-browser-events'
import {
  discardLegacyDailyLogDrafts,
  listDailyLogDrafts,
  readDailyLogDraft,
  removeDailyLogDraft,
  writeDailyLogDraft,
  type DailyLogDraft,
} from '@/lib/daily-log-drafts'
import { useTorontoToday } from '@/hooks/use-toronto-today'
import type { Classroom, Entry, JsonPatchOperation, LessonPlan, TiptapContent } from '@/types'

const EMPTY_DOC: TiptapContent = { type: 'doc', content: [] }

function parseSavedContent(contentString: string | null): TiptapContent {
  if (!contentString) return EMPTY_DOC
  try {
    return JSON.parse(contentString) as TiptapContent
  } catch {
    return EMPTY_DOC
  }
}

function resolveEntryContent(entry: Entry | null): TiptapContent {
  if (entry?.rich_content) {
    return entry.rich_content
  }
  if (entry?.text) {
    return plainTextToTiptapContent(entry.text)
  }
  return EMPTY_DOC
}

const DAILY_LOG_TITLE = 'Daily Log'

type ClassroomAccessState = { denied: boolean }
type QueuedSave = { content: string; access: ClassroomAccessState | undefined }

interface StudentTodayTabProps {
  classroom: Classroom
  studentId: string
  layout?: 'page' | 'pane'
  mobilePlan?: ReactNode
  onLessonPlanLoad?: (plan: LessonPlan | null, classroomId: string) => void
  onLessonPlanLoading?: (classroomId: string) => void
  onLessonPlanError?: (classroomId: string) => void
  lessonPlanRequestVersion?: number
}

export function StudentTodayTab(props: StudentTodayTabProps) {
  return <StudentTodayWorkspace key={props.studentId} {...props} />
}

function StudentTodayWorkspace({
  classroom,
  studentId,
  layout = 'page',
  mobilePlan,
  onLessonPlanLoad,
  onLessonPlanLoading,
  onLessonPlanError,
  lessonPlanRequestVersion = 0,
}: StudentTodayTabProps) {
  const scheduledTorontoDate = useTorontoToday()
  const [currentTorontoDate, setCurrentTorontoDate] = useState(scheduledTorontoDate)
  const notifications = useStudentNotifications()

  useEffect(() => {
    setCurrentTorontoDate(scheduledTorontoDate)
  }, [scheduledTorontoDate])
  const {
    classDays,
    error: classDaysError,
    hasLoadedSnapshot: hasClassDaysSnapshot,
    isLoading: classDaysLoading,
    refresh: refreshClassDays,
  } = useClassDaysContext()

  // Constants
  const historyLimit = STUDENT_TODAY_ENTRY_DATE_LIMIT
  const historyScope = useMemo(() => ({
    studentId, classroomId: classroom.id, limit: historyLimit,
  }), [classroom.id, historyLimit, studentId])
  const entryDates = useMemo(() => {
    const pastDates = new Set(classDays
      .filter(day => day.classroom_id === classroom.id && day.is_class_day && day.date < currentTorontoDate)
      .map(day => day.date))
    return [currentTorontoDate, ...[...pastDates].sort().reverse().slice(0, historyLimit - 1)]
  }, [classDays, classroom.id, currentTorontoDate, historyLimit])
  const AUTOSAVE_DEBOUNCE_MS = 5000
  const AUTOSAVE_MIN_INTERVAL_MS = 15000
  const MAX_CHARS = 2000

  // State
  const [loading, setLoading] = useState(true)
  const [entriesError, setEntriesError] = useState<string | null>(null)
  const [entriesRequestVersion, setEntriesRequestVersion] = useState(0)
  const [entriesSnapshotClassroomId, setEntriesSnapshotClassroomId] = useState<string | null>(null)
  const [today, setToday] = useState('')
  const [content, setContent] = useState<TiptapContent>(EMPTY_DOC)
  const [historyEntries, setHistoryEntries] = useState<Entry[]>([])
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'unsaved'>('saved')
  const [saveError, setSaveError] = useState('')
  const [draftStorageUnavailable, setDraftStorageUnavailable] = useState(false)
  const [restoredDraftVersion, setRestoredDraftVersion] = useState(0)
  const [conflictEntry, setConflictEntry] = useState<Entry | null>(null)
  const [olderDrafts, setOlderDrafts] = useState<DailyLogDraft[]>([])
  const [olderDraftError, setOlderDraftError] = useState<Record<string, string>>({})
  const [olderConflicts, setOlderConflicts] = useState<Record<string, Entry>>({})
  const [olderDraftSavingDate, setOlderDraftSavingDate] = useState<string | null>(null)

  // Refs for autosave
  const saveTimeoutRef = useRef<NodeJS.Timeout | null>(null)
  const lastSavedContentRef = useRef('')
  const throttledSaveTimeoutRef = useRef<NodeJS.Timeout | null>(null)
  const lastSaveAttemptAtRef = useRef(0)
  const saveQueuesByDateRef = useRef(new Map<string, Promise<void>>())
  const queuedContentByDateRef = useRef(new Map<string, QueuedSave>())
  const saveInFlightDatesRef = useRef(new Set<string>())
  const initialSaveRequestedRef = useRef(false)
  const olderDraftAttemptsRef = useRef(new Set<string>())
  const rolloverDraftRef = useRef<DailyLogDraft | null>(null)
  const unverifiedDraftRef = useRef<DailyLogDraft | null>(null)
  const pendingContentRef = useRef<TiptapContent | null>(null)
  const restoredDraftAutosaveRef = useRef<TiptapContent | null>(null)
  const currentContentRef = useRef<TiptapContent>(EMPTY_DOC)
  const entryIdRef = useRef<string | null>(null)
  const entryVersionRef = useRef(1)
  const confirmedSaveRevisionRef = useRef(0)
  const todayRef = useRef('')
  const mountedRef = useRef(false)
  const entryDatesRef = useRef(entryDates)
  const hasLocalEditSinceLoadRef = useRef(false)
  const loadRequestIdRef = useRef(0)
  const currentClassroomIdRef = useRef(classroom.id)
  const entriesSnapshotClassroomIdRef = useRef<string | null>(null)
  const entriesSnapshotDateRef = useRef<string | null>(null)
  const classroomAccessRef = useRef(new Map<string, ClassroomAccessState>())
  const conflictEntryRef = useRef<Entry | null>(null)
  const provisionalReadConflictRef = useRef(false)
  const resumeAfterOwnAcknowledgementRef = useRef(false)
  const setCurrentConflictEntry = useCallback((entry: Entry | null, provisionalRead = false) => {
    conflictEntryRef.current = entry
    provisionalReadConflictRef.current = provisionalRead
    setConflictEntry(entry)
  }, [])
  currentClassroomIdRef.current = classroom.id
  entryDatesRef.current = entryDates

  const denyEntriesAccess = useCallback((status: number, error?: string) => {
    classroomAccessRef.current.set(classroom.id, { denied: true })
    safeSessionRemove(getStudentEntryHistoryCacheKey(historyScope))
    invalidateStudentEntriesForClassroom(classroom.id, studentId)
    if (currentClassroomIdRef.current !== classroom.id) return

    if (pendingContentRef.current && todayRef.current) {
      unverifiedDraftRef.current = {
        studentId, classroomId: classroom.id, date: todayRef.current, content: pendingContentRef.current,
        entryId: entryIdRef.current, version: entryVersionRef.current, updatedAt: new Date().toISOString(),
      }
    }
    loadRequestIdRef.current += 1
    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current)
    if (throttledSaveTimeoutRef.current) clearTimeout(throttledSaveTimeoutRef.current)
    saveTimeoutRef.current = null
    throttledSaveTimeoutRef.current = null
    restoredDraftAutosaveRef.current = null
    olderDraftAttemptsRef.current.clear()
    entriesSnapshotClassroomIdRef.current = null
    entriesSnapshotDateRef.current = null
    setEntriesSnapshotClassroomId(null)
    setHistoryEntries([])
    setLoading(false)
    setEntriesError(status === 401 && error !== DAILY_LOG_ACCOUNT_CHANGED ? SESSION_EXPIRED_MESSAGE : error || 'The daily log is unavailable.')
  }, [classroom.id, historyScope, studentId])

  useLayoutEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  useEffect(() => {
    discardLegacyStudentEntryHistory()
    discardLegacyDailyLogDrafts()
  }, [])

  useEffect(() => {
    let cancelled = false
    const requestedClassroomId = classroom.id
    const requestedDate = currentTorontoDate
    const isCurrent = () => !cancelled && mountedRef.current &&
      currentClassroomIdRef.current === requestedClassroomId && entryDatesRef.current[0] === requestedDate

    onLessonPlanLoading?.(requestedClassroomId)
    void fetchCachedJSON<{ lesson_plans?: LessonPlan[]; lessonPlans?: LessonPlan[] }>(
      `student-lesson-plans:${requestedClassroomId}:${requestedDate}:${requestedDate}`,
      `/api/student/classrooms/${requestedClassroomId}/lesson-plans?start=${requestedDate}&end=${requestedDate}`,
      { ttlMs: 20_000, errorMessage: 'Failed to load lesson plan' },
    ).then(data => {
      if (!isCurrent()) return
      const plans = data.lesson_plans || data.lessonPlans || []
      const todayPlan = plans.find(plan => plan.date === requestedDate) ?? null
      onLessonPlanLoad?.(todayPlan, requestedClassroomId)
    }).catch(err => {
      if (!isCurrent()) return
      console.error('Error loading lesson plan:', err)
      onLessonPlanError?.(requestedClassroomId)
    })

    return () => { cancelled = true }
  }, [classroom.id, currentTorontoDate, lessonPlanRequestVersion, onLessonPlanError, onLessonPlanLoad, onLessonPlanLoading])

  useEffect(() => {
    if (!hasClassDaysSnapshot) return

    async function load() {
      const requestId = loadRequestIdRef.current + 1
      loadRequestIdRef.current = requestId
      const requestedClassroomId = classroom.id
      const todayDate = currentTorontoDate
      setOlderDrafts(listDailyLogDrafts(studentId, requestedClassroomId, todayDate))
      const hasCurrentClassroom = entriesSnapshotClassroomIdRef.current === requestedClassroomId
      const hasCurrentSnapshot = hasCurrentClassroom && entriesSnapshotDateRef.current === todayDate
      const isCurrentLoad = () => (
        mountedRef.current &&
        loadRequestIdRef.current === requestId &&
        currentClassroomIdRef.current === requestedClassroomId &&
        entryDatesRef.current === entryDates
      )

      setEntriesError(null)
      if (!hasCurrentClassroom) {
        setOlderDraftError({})
        setOlderConflicts({})
        setOlderDraftSavingDate(null)
      }
      if (!hasCurrentSnapshot) {
        setLoading(true)
        setHistoryEntries([])
        setEntriesSnapshotClassroomId(null)
        setToday(todayDate)
        setContent(EMPTY_DOC)
        currentContentRef.current = EMPTY_DOC
        pendingContentRef.current = null
        restoredDraftAutosaveRef.current = null
        hasLocalEditSinceLoadRef.current = false
        lastSavedContentRef.current = JSON.stringify(EMPTY_DOC)
        entryIdRef.current = null
        entryVersionRef.current = 1
        confirmedSaveRevisionRef.current = 0
        resumeAfterOwnAcknowledgementRef.current = false
        initialSaveRequestedRef.current = false
        setSaveStatus('saved')
        setSaveError('')
        if (rolloverDraftRef.current?.date !== todayDate) setDraftStorageUnavailable(false)
        setCurrentConflictEntry(null)
      }
      try {
        todayRef.current = todayDate
        setToday(todayDate)
        const relevantHistoryDates = new Set(entryDates)
        const selectRelevantEntries = (entries: Entry[]) => (
          entries.filter(entry => relevantHistoryDates.has(entry.date))
        )

        const cached = classroomAccessRef.current.get(requestedClassroomId)?.denied
          ? null
          : readStudentEntryHistory(historyScope)

        const applyEntryState = (todayEntry: Entry | null, authoritative: boolean) => {
          if (!isCurrentLoad()) return

          const loadedContent = resolveEntryContent(todayEntry)
          const durableDraft = readDailyLogDraft(studentId, requestedClassroomId, todayDate)
          const rolloverDraft = rolloverDraftRef.current
          const matchingRolloverDraft = rolloverDraft?.studentId === studentId &&
            rolloverDraft.classroomId === requestedClassroomId && rolloverDraft.date === todayDate
            ? rolloverDraft
            : null
          const unverifiedDraft = unverifiedDraftRef.current
          const matchingUnverifiedDraft = unverifiedDraft?.classroomId === requestedClassroomId &&
            unverifiedDraft.date === todayDate ? unverifiedDraft : null
          const recoverableDraft = matchingUnverifiedDraft ?? matchingRolloverDraft ?? durableDraft
          if (authoritative && matchingUnverifiedDraft) unverifiedDraftRef.current = null
          if (!authoritative && recoverableDraft) {
            // The browser snapshot can render the draft while offline, but
            // only an authoritative read can confirm or replace its base.
            unverifiedDraftRef.current = recoverableDraft
            setContent(recoverableDraft.content)
            currentContentRef.current = recoverableDraft.content
            pendingContentRef.current = recoverableDraft.content
            entryIdRef.current = recoverableDraft.entryId
            entryVersionRef.current = recoverableDraft.version
            setSaveStatus('unsaved')
            return
          }
          const draftContent = recoverableDraft?.content
          let draftConflict = false
          if (
            draftContent &&
            (todayEntry || !isEmpty(draftContent)) &&
            JSON.stringify(draftContent) !== JSON.stringify(loadedContent)
          ) {
            setContent(draftContent)
            currentContentRef.current = draftContent
            pendingContentRef.current = draftContent
            restoredDraftAutosaveRef.current = draftContent
            setRestoredDraftVersion(version => version + 1)
            hasLocalEditSinceLoadRef.current = true
            setSaveStatus('unsaved')
            if (recoverableDraft && todayEntry && (
              recoverableDraft.entryId !== todayEntry.id || recoverableDraft.version !== (todayEntry.version ?? 1)
            )) {
              draftConflict = true
              restoredDraftAutosaveRef.current = null
              setCurrentConflictEntry(todayEntry)
              setSaveError('This log changed elsewhere. Review before replacing the newer version.')
            }
          }

          if (!draftContent || (!todayEntry && isEmpty(draftContent)) || JSON.stringify(draftContent) === JSON.stringify(loadedContent)) {
            setContent(loadedContent)
            currentContentRef.current = loadedContent
            pendingContentRef.current = null
            hasLocalEditSinceLoadRef.current = false
            setSaveStatus('saved')
            if (durableDraft) removeDailyLogDraft(studentId, requestedClassroomId, todayDate)
          }

          lastSavedContentRef.current = JSON.stringify(loadedContent)
          if (!recoverableDraft || !todayEntry || (
            recoverableDraft.entryId === todayEntry.id && recoverableDraft.version === (todayEntry.version ?? 1)
          )) {
            setSaveError('')
            setCurrentConflictEntry(null)
          }
          entryIdRef.current = draftConflict ? recoverableDraft?.entryId ?? null : todayEntry?.id ?? null
          entryVersionRef.current = draftConflict ? recoverableDraft?.version ?? 1 : todayEntry?.version ?? 1
          initialSaveRequestedRef.current = Boolean(todayEntry && !isEmpty(loadedContent))
        }

        if (cached) {
          if (!isCurrentLoad()) return
          const relevantCachedEntries = selectRelevantEntries(cached)
          if (!hasCurrentSnapshot) {
            setHistoryEntries(relevantCachedEntries)
            const todayEntry = relevantCachedEntries.find((e: Entry) => e.date === todayDate) || null
            applyEntryState(todayEntry, false)
            entriesSnapshotClassroomIdRef.current = requestedClassroomId
            entriesSnapshotDateRef.current = todayDate
            setEntriesSnapshotClassroomId(requestedClassroomId)
            setLoading(Boolean(restoredDraftAutosaveRef.current))
          } else {
            // A late schedule can make cached past dates relevant. Reconcile
            // history without reinitializing the editor or replacing live rows.
            setHistoryEntries(prev => {
              if (!isCurrentLoad()) return prev
              return selectRelevantEntries(prev).reduce(
                (next, entry) => upsertEntryIntoHistory(next, entry, historyLimit),
                relevantCachedEntries,
              )
            })
          }
        }

        const confirmedSaveRevisionAtReadStart = confirmedSaveRevisionRef.current
        const awaitingDraftBase = unverifiedDraftRef.current?.classroomId === requestedClassroomId &&
          unverifiedDraftRef.current.date === todayDate
        await fetchStudentEntriesForClassroom(requestedClassroomId, {
          studentId, dates: entryDates, revalidate: !hasCurrentSnapshot || awaitingDraftBase,
        })
          .then(entries => {
            if (!isCurrentLoad()) return
            if (classroomAccessRef.current.get(requestedClassroomId)?.denied) {
              classroomAccessRef.current.set(requestedClassroomId, { denied: false })
            }
            const relevantEntries = selectRelevantEntries(entries)
            entriesSnapshotClassroomIdRef.current = requestedClassroomId
            entriesSnapshotDateRef.current = todayDate
            setEntriesSnapshotClassroomId(requestedClassroomId)
            const todayEntry = relevantEntries.find((e: Entry) => e.date === todayDate) || null
            if (awaitingDraftBase) {
              setHistoryEntries(relevantEntries)
              writeStudentEntryHistory(historyScope, relevantEntries, relevantHistoryDates)
              applyEntryState(todayEntry, true)
              return
            }
            // A read may have started before our own save completed. Never replace
            // its confirmed base with an older snapshot from that read.
            const isOlderSavedSnapshot = (
              todayEntry?.id === entryIdRef.current &&
              (todayEntry?.version ?? 1) < entryVersionRef.current
            ) || (
              !todayEntry && entryIdRef.current !== null &&
              confirmedSaveRevisionRef.current !== confirmedSaveRevisionAtReadStart
            )
            if (hasLocalEditSinceLoadRef.current || isOlderSavedSnapshot) {
              // The mounted editor owns this draft, even when durable storage
              // failed. Only cold initialization restores content from storage.
              const saveKey = `${studentId}:${requestedClassroomId}:${todayDate}`
              const hasOutstandingSave = saveInFlightDatesRef.current.has(saveKey) ||
                queuedContentByDateRef.current.has(saveKey)
              const savedContent = todayEntry ? resolveEntryContent(todayEntry) : null
              if (!isOlderSavedSnapshot && todayEntry && !hasOutstandingSave &&
                JSON.stringify(savedContent) === JSON.stringify(currentContentRef.current)) {
                // A successful read can confirm a save whose response was lost.
                // Acknowledge it without restoring storage into the live editor.
                if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current)
                if (throttledSaveTimeoutRef.current) clearTimeout(throttledSaveTimeoutRef.current)
                saveTimeoutRef.current = null
                throttledSaveTimeoutRef.current = null
                lastSavedContentRef.current = JSON.stringify(savedContent)
                entryIdRef.current = todayEntry.id
                entryVersionRef.current = todayEntry.version ?? 1
                initialSaveRequestedRef.current = !isEmpty(currentContentRef.current)
                pendingContentRef.current = null
                restoredDraftAutosaveRef.current = null
                hasLocalEditSinceLoadRef.current = false
                if (rolloverDraftRef.current?.studentId === studentId &&
                  rolloverDraftRef.current.classroomId === requestedClassroomId &&
                  rolloverDraftRef.current.date === todayDate) {
                  rolloverDraftRef.current = null
                }
                removeDailyLogDraft(studentId, requestedClassroomId, todayDate)
                setSaveStatus('saved')
                setSaveError('')
                setDraftStorageUnavailable(false)
                setCurrentConflictEntry(null)
                setHistoryEntries(relevantEntries)
                writeStudentEntryHistory(historyScope, relevantEntries, relevantHistoryDates)
                return
              }
              if (!isOlderSavedSnapshot && todayEntry && (
                todayEntry.id !== entryIdRef.current ||
                (todayEntry.version ?? 1) !== entryVersionRef.current
              )) {
                if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current)
                if (throttledSaveTimeoutRef.current) clearTimeout(throttledSaveTimeoutRef.current)
                saveTimeoutRef.current = null
                throttledSaveTimeoutRef.current = null
                restoredDraftAutosaveRef.current = null
                setCurrentConflictEntry(todayEntry, true)
                setSaveStatus('unsaved')
                setSaveError('This log changed elsewhere. Review before replacing the newer version.')
              }
              setHistoryEntries(prev => {
                if (!isCurrentLoad()) return prev
                const currentTodayEntry = prev.find((e: Entry) => e.date === todayDate) || null
                const next = currentTodayEntry
                  ? upsertEntryIntoHistory(relevantEntries, currentTodayEntry, historyLimit)
                  : relevantEntries
                writeStudentEntryHistory(historyScope, next, relevantHistoryDates)
                return next
              })
              return
            }
            setHistoryEntries(relevantEntries)
            writeStudentEntryHistory(historyScope, relevantEntries, relevantHistoryDates)
            applyEntryState(todayEntry, true)
          })
      } catch (err) {
        if (!isCurrentLoad()) return
        if (err instanceof ApiError && isDailyLogAccessDenied(err.statusCode)) {
          denyEntriesAccess(err.statusCode, err.message)
          return
        }
        console.error('Error loading today tab:', err)
        setEntriesError('The daily log could not be loaded.')
      } finally {
        if (isCurrentLoad()) setLoading(false)
      }
    }

    load()

    return () => {
      loadRequestIdRef.current += 1
    }
  }, [classroom.id, currentTorontoDate, denyEntriesAccess, entriesRequestVersion, entryDates, hasClassDaysSnapshot, historyScope, historyLimit, lessonPlanRequestVersion, setCurrentConflictEntry, studentId])

  // Read retries must not cancel the mounted draft's debounce or throttled save.
  // An owner change or unmount still ends those scheduled attempts.
  useEffect(() => () => {
    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current)
    if (throttledSaveTimeoutRef.current) clearTimeout(throttledSaveTimeoutRef.current)
    saveTimeoutRef.current = null
    throttledSaveTimeoutRef.current = null
  }, [classroom.id, currentTorontoDate, studentId])

  const retryEntries = useCallback(() => {
    invalidateStudentEntriesForClassroom(classroom.id, studentId, { dates: entryDates })
    setEntriesError(null)
    if (entriesSnapshotClassroomIdRef.current !== classroom.id) {
      setLoading(true)
    }
    setEntriesRequestVersion((version) => version + 1)
  }, [classroom.id, entryDates, studentId])

  const updateHistoryEntries = useCallback((entry: Entry) => {
    const access = classroomAccessRef.current.get(classroom.id)
    setHistoryEntries(prev => {
      if (!mountedRef.current || currentClassroomIdRef.current !== classroom.id) return prev
      if (access?.denied || classroomAccessRef.current.get(classroom.id) !== access) return prev
      const dates = entryDatesRef.current
      if (!dates.includes(entry.date)) return prev
      writeStudentEntryHistory(historyScope, [entry], new Set([entry.date]))
      return upsertEntryIntoHistory(prev.filter(row => dates.includes(row.date)), entry, historyLimit)
    })
  }, [classroom.id, historyScope, historyLimit])

  const saveContent = useCallback(async (
    newContent: TiptapContent,
    entryDate: string,
    options?: { forceFull?: boolean }
  ) => {
    if (!mountedRef.current || !entryDate) return
    const access = classroomAccessRef.current.get(classroom.id)
    const isCurrentAccess = () => mountedRef.current && classroomAccessRef.current.get(classroom.id) === access
    if (access?.denied || (unverifiedDraftRef.current?.classroomId === classroom.id &&
      unverifiedDraftRef.current.date === entryDate)) return
    const actualTorontoDate = getTodayInToronto()
    if (actualTorontoDate !== todayRef.current) {
      setCurrentTorontoDate(actualTorontoDate)
    }
    const isCurrentClassroom = () => mountedRef.current && currentClassroomIdRef.current === classroom.id
    const isActiveEntry = () => isCurrentClassroom() && todayRef.current === entryDate
    const activeAtStart = isActiveEntry()
    const storedDraft = readDailyLogDraft(studentId, classroom.id, entryDate)
    const entryId = activeAtStart ? entryIdRef.current : storedDraft?.entryId ?? null
    const entryVersion = activeAtStart ? entryVersionRef.current : storedDraft?.version ?? 1
    const savedContent = activeAtStart ? lastSavedContentRef.current : ''

    // Don't create a new DB record for empty content (e.g. TipTap mount normalization)
    const newContentStr = JSON.stringify(newContent)
    if (!entryId && isEmpty(newContent)) {
      if (!activeAtStart) {
        try {
          const dates = [entryDate]
          invalidateStudentEntriesForClassroom(classroom.id, studentId, { dates })
          const entries = await fetchStudentEntriesForClassroom(classroom.id, { studentId, dates })
          if (!isCurrentAccess()) return
          const existingOnDate = entries.find(entry => entry.date === entryDate)
          if (existingOnDate) {
            if (storedDraft) writeDailyLogDraft({
              ...storedDraft,
              entryId: existingOnDate.id,
              version: existingOnDate.version ?? 1,
            })
            await saveContent(newContent, entryDate, { forceFull: true })
            return
          }
        } catch (error) {
          if (!isCurrentAccess()) return
          if (error instanceof ApiError && isDailyLogAccessDenied(error.statusCode)) {
            denyEntriesAccess(error.statusCode, error.message)
            return
          }
          if (isCurrentClassroom()) {
            setOlderDraftError(prev => ({ ...prev, [entryDate]: 'Could not check the saved log. Retry when connected.' }))
          }
          return
        }
      }
      if (activeAtStart) lastSavedContentRef.current = newContentStr
      removeDailyLogDraft(studentId, classroom.id, entryDate)
      if (activeAtStart) setSaveStatus('saved')
      return
    }

    if (!options?.forceFull && newContentStr === savedContent) {
      removeDailyLogDraft(studentId, classroom.id, entryDate)
      if (activeAtStart) setSaveStatus('saved')
      return
    }

    if (countCharacters(newContent) > MAX_CHARS) {
      if (activeAtStart) {
        setSaveError(`Entry exceeds ${MAX_CHARS} character limit`)
        setSaveStatus('unsaved')
      }
      else if (isCurrentClassroom()) setOlderDraftError(prev => ({ ...prev, [entryDate]: `Entry exceeds ${MAX_CHARS} character limit` }))
      return
    }

    if (activeAtStart) {
      setSaveStatus('saving')
      setSaveError('')
    }
    else if (isCurrentClassroom()) setOlderDraftSavingDate(entryDate)
    lastSaveAttemptAtRef.current = Date.now()

    const baseContent = parseSavedContent(savedContent)
    // Historical logs could exceed today's wire limit through rich-text attributes.
    // The server cannot safely apply a patch to those bases, so send a full edit.
    const canPatchBase = withinDailyLogWireLimit(baseContent)
    const patch = canPatchBase ? createJsonPatch(baseContent, newContent) : []
    const shouldSendPatch =
      !options?.forceFull &&
      canPatchBase &&
      entryId &&
      patch.length > 0 &&
      !shouldStoreSnapshot(patch, newContent)

    const payload: {
      classroom_id: string
      date: string
      entry_id?: string
      version: number
      rich_content?: TiptapContent
      patch?: JsonPatchOperation[]
    } = {
      classroom_id: classroom.id,
      date: entryDate,
      entry_id: entryId ?? undefined,
      version: entryVersion,
    }

    if (shouldSendPatch) {
      payload.patch = patch
    } else {
      payload.rich_content = newContent
    }

    try {
      const response = await fetch('/api/student/entries', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', [EXPECTED_DAILY_LOG_STUDENT_HEADER]: studentId },
        body: JSON.stringify(payload),
      })

      const data = await response.json().catch(() => null)
      if (!isCurrentAccess()) return
      const errorMessage = typeof data?.error === 'string' ? data.error : undefined

      if (response.status === 404 && errorMessage === 'Entry not found' && shouldSendPatch) {
        await saveContent(newContent, entryDate, { forceFull: true })
        return
      }

      if (isDailyLogAccessDenied(response.status)) {
        denyEntriesAccess(response.status, errorMessage)
        if (response.status === 401 && isCurrentClassroom()) {
          if (errorMessage === DAILY_LOG_ACCOUNT_CHANGED) redirectToLoginForReauth(undefined, SESSION_CHANGED_REASON)
          else redirectToLoginForReauth()
        }
        return
      }

      if (response.status === 409) {
        const serverEntry = data?.entry as Entry | undefined
        const scopedEntry = isStudentEntryInScope(serverEntry, studentId, classroom.id) && serverEntry.date === entryDate
        // The legacy race responses omit ownership and date. They can resolve
        // the current save conflict but cannot supply a history row.
        const partialEntry = serverEntry && typeof serverEntry.id === 'string' &&
          serverEntry.student_id === undefined && serverEntry.classroom_id === undefined && serverEntry.date === undefined
        if (serverEntry && (scopedEntry || partialEntry)) {
          if (isActiveEntry()) setCurrentConflictEntry(serverEntry)
          else if (isCurrentClassroom()) setOlderConflicts(prev => ({ ...prev, [entryDate]: serverEntry }))
        }
        if (scopedEntry && isCurrentClassroom()) updateHistoryEntries(serverEntry)
        else safeSessionRemove(getStudentEntryHistoryCacheKey(historyScope))
        invalidateStudentEntriesForClassroom(classroom.id, studentId)
        if (isActiveEntry()) {
          if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current)
          if (throttledSaveTimeoutRef.current) {
            clearTimeout(throttledSaveTimeoutRef.current)
            throttledSaveTimeoutRef.current = null
          }
          setSaveStatus('unsaved')
          setSaveError(errorMessage || 'Entry updated elsewhere')
        }
        else if (isCurrentClassroom()) setOlderDraftError(prev => ({ ...prev, [entryDate]: 'A saved log already exists for this date. Your draft is still on this device.' }))
        return
      }

      if (!response.ok) {
        throw new Error(errorMessage || 'Failed to save')
      }

      const savedEntry: unknown = data?.entry
      if (!isStudentEntryInScope(savedEntry, studentId, classroom.id) || savedEntry.date !== entryDate) {
        throw new Error('Failed to confirm the saved log')
      }
      notifyImmediatePalDelivery(data.pal_delivery, classroom.id)
      const savedEntryContent = resolveEntryContent(savedEntry)
      const currentConflict = isActiveEntry() ? conflictEntryRef.current : null
      const confirmsOwnReadConflict = Boolean(
        currentConflict && provisionalReadConflictRef.current &&
        currentConflict.id === savedEntry.id &&
        (currentConflict.version ?? 1) === (savedEntry.version ?? 1) &&
        JSON.stringify(resolveEntryContent(currentConflict)) === JSON.stringify(savedEntryContent)
      )
      const hasUnresolvedConflict = Boolean(currentConflict && !confirmsOwnReadConflict)
      const savedContentStillCurrent = isActiveEntry() && !hasUnresolvedConflict &&
        JSON.stringify(currentContentRef.current) === newContentStr
      if (confirmsOwnReadConflict) {
        // The read observed this own save. Keep newer typing and restore its
        // normal autosave after the provisional conflict cancelled the timers.
        resumeAfterOwnAcknowledgementRef.current = !savedContentStillCurrent
        setCurrentConflictEntry(null)
        const charCount = countCharacters(currentContentRef.current)
        setSaveError(charCount > MAX_CHARS ? `Entry exceeds ${MAX_CHARS} character limit` : '')
      }

      if (isActiveEntry()) {
        entryIdRef.current = savedEntry.id
        entryVersionRef.current = savedEntry.version ?? entryVersionRef.current
        confirmedSaveRevisionRef.current += 1
      }

      invalidateStudentEntriesForClassroom(classroom.id, studentId)
      if (isCurrentClassroom()) updateHistoryEntries(savedEntry)
      if (isActiveEntry()) lastSavedContentRef.current = JSON.stringify(savedEntryContent)
      const latestDraft = readDailyLogDraft(studentId, classroom.id, entryDate)
      if (latestDraft && !hasUnresolvedConflict && JSON.stringify(latestDraft.content) === newContentStr) {
        removeDailyLogDraft(studentId, classroom.id, entryDate)
      } else if (latestDraft) {
        writeDailyLogDraft({
          ...latestDraft,
          entryId: savedEntry.id,
          version: savedEntry.version ?? entryVersion,
        })
      }
      if (savedContentStillCurrent) {
        if (rolloverDraftRef.current?.studentId === studentId && rolloverDraftRef.current.classroomId === classroom.id && rolloverDraftRef.current.date === entryDate) {
          rolloverDraftRef.current = null
        }
        pendingContentRef.current = null
        restoredDraftAutosaveRef.current = null
        hasLocalEditSinceLoadRef.current = false
        setSaveStatus('saved')
        setSaveError('')
        setDraftStorageUnavailable(false)
        setCurrentConflictEntry(null)
        notifications?.markTodayComplete()
      } else if (isActiveEntry()) {
        setSaveStatus('unsaved')
      }
      if (isCurrentClassroom()) {
        setOlderDrafts(listDailyLogDrafts(studentId, classroom.id, getTodayInToronto()))
        setOlderDraftError(prev => {
          const next = { ...prev }
          delete next[entryDate]
          return next
        })
        setOlderConflicts(prev => {
          const next = { ...prev }
          delete next[entryDate]
          return next
        })
      }
    } catch (err: any) {
      if (!isCurrentAccess()) return
      console.error('Error saving:', err)
      if (isActiveEntry()) {
        setSaveStatus('unsaved')
        setSaveError(err.message || 'Failed to save')
        if (!entryId) initialSaveRequestedRef.current = false
      }
      else if (isCurrentClassroom()) setOlderDraftError(prev => ({ ...prev, [entryDate]: err.message || 'Failed to save' }))
    } finally {
      if (isCurrentAccess() && isCurrentClassroom()) setOlderDraftSavingDate(current => current === entryDate ? null : current)
    }
  }, [MAX_CHARS, classroom.id, denyEntriesAccess, historyScope, updateHistoryEntries, notifications, setCurrentConflictEntry, studentId])

  const enqueueSave = useCallback((entryDate: string) => {
    const access = classroomAccessRef.current.get(classroom.id)
    if (!mountedRef.current || access?.denied) return
    const saveKey = `${studentId}:${classroom.id}:${entryDate}`
    const isCurrentEditor = () => currentClassroomIdRef.current === classroom.id && entryDate === todayRef.current
    const requestedContent = isCurrentEditor()
      ? pendingContentRef.current
      : readDailyLogDraft(studentId, classroom.id, entryDate)?.content
    if (!requestedContent) return
    const requestedContentStr = JSON.stringify(requestedContent)
    const queued = queuedContentByDateRef.current.get(saveKey)
    if (queued && queued.access === access && queued.content === requestedContentStr) return
    const marker = { content: requestedContentStr, access }
    queuedContentByDateRef.current.set(saveKey, marker)
    const previousSave = saveQueuesByDateRef.current.get(saveKey) ?? Promise.resolve()
    const nextSave = previousSave.catch(() => undefined).then(async () => {
      if (!mountedRef.current || classroomAccessRef.current.get(classroom.id) !== access) return
      const latest = isCurrentEditor()
        ? pendingContentRef.current
        : readDailyLogDraft(studentId, classroom.id, entryDate)?.content
      if (!latest) return
      saveInFlightDatesRef.current.add(saveKey)
      try {
        await saveContent(latest, entryDate)
      } finally {
        saveInFlightDatesRef.current.delete(saveKey)
      }
    }).finally(() => {
      // Every retired attempt releases its own marker, including stale work.
      if (queuedContentByDateRef.current.get(saveKey) === marker) {
        queuedContentByDateRef.current.delete(saveKey)
      }
    })
    saveQueuesByDateRef.current.set(saveKey, nextSave.catch(() => undefined))
  }, [classroom.id, saveContent, studentId])

  useEffect(() => {
    if (loading) return
    for (const draft of olderDrafts) {
      const attempt = `${draft.studentId}:${draft.classroomId}:${draft.date}:${draft.updatedAt}`
      if (olderDraftAttemptsRef.current.has(attempt)) continue
      olderDraftAttemptsRef.current.add(attempt)
      enqueueSave(draft.date)
    }
  }, [enqueueSave, loading, olderDrafts])

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'hidden' || !pendingContentRef.current || !todayRef.current) return
      enqueueSave(todayRef.current)
    }
    const handlePageHide = () => {
      if (!mountedRef.current || currentClassroomIdRef.current !== classroom.id) return
      const latest = pendingContentRef.current
      const date = todayRef.current
      if (classroomAccessRef.current.get(classroom.id)?.denied ||
        (unverifiedDraftRef.current?.classroomId === classroom.id && unverifiedDraftRef.current.date === date)) return
      if (!latest || !date || (!entryIdRef.current && isEmpty(latest))) return
      const body = JSON.stringify({
        classroom_id: classroom.id,
        date,
        entry_id: entryIdRef.current ?? undefined,
        version: entryVersionRef.current,
        rich_content: latest,
      })
      if (new TextEncoder().encode(body).byteLength > 60_000) return
      void fetch('/api/student/entries', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', [EXPECTED_DAILY_LOG_STUDENT_HEADER]: studentId },
        body,
        keepalive: true,
      }).catch(() => undefined)
    }
    document.addEventListener('visibilitychange', handleVisibilityChange)
    window.addEventListener('pagehide', handlePageHide)
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      window.removeEventListener('pagehide', handlePageHide)
    }
  }, [classroom.id, enqueueSave, studentId])

  const scheduleSave = useCallback((
    newContent: TiptapContent,
    options?: { force?: boolean }
  ) => {
    if (conflictEntry) return

    pendingContentRef.current = newContent

    if (throttledSaveTimeoutRef.current) {
      clearTimeout(throttledSaveTimeoutRef.current)
      throttledSaveTimeoutRef.current = null
    }

    const now = Date.now()
    const msSinceLastAttempt = now - lastSaveAttemptAtRef.current

    if (options?.force || msSinceLastAttempt >= AUTOSAVE_MIN_INTERVAL_MS) {
      enqueueSave(todayRef.current)
      return
    }

    const waitMs = AUTOSAVE_MIN_INTERVAL_MS - msSinceLastAttempt
    throttledSaveTimeoutRef.current = setTimeout(() => {
      throttledSaveTimeoutRef.current = null
      const latest = pendingContentRef.current
      if (latest) {
        enqueueSave(todayRef.current)
      }
    }, waitMs)
  }, [AUTOSAVE_MIN_INTERVAL_MS, conflictEntry, enqueueSave])

  useEffect(() => {
    if (loading || conflictEntry || !resumeAfterOwnAcknowledgementRef.current) return
    resumeAfterOwnAcknowledgementRef.current = false
    const latest = pendingContentRef.current
    if (latest) scheduleSave(latest)
  }, [conflictEntry, loading, scheduleSave])

  useEffect(() => {
    if (loading || conflictEntry) return

    const restoredDraft = restoredDraftAutosaveRef.current
    if (!restoredDraft) return

    restoredDraftAutosaveRef.current = null
    scheduleSave(restoredDraft, { force: true })
  }, [conflictEntry, loading, restoredDraftVersion, scheduleSave])

  function handleContentChange(newContent: TiptapContent) {
    if (classroomAccessRef.current.get(classroom.id)?.denied) return
    const actualTorontoDate = getTodayInToronto()
    if (actualTorontoDate !== todayRef.current) {
      const previousText = extractPlainText(currentContentRef.current)
      const nextText = extractPlainText(newContent)
      let prefix = 0
      while (prefix < previousText.length && prefix < nextText.length && previousText[prefix] === nextText[prefix]) prefix += 1
      let suffix = 0
      while (suffix < previousText.length - prefix && suffix < nextText.length - prefix && previousText[previousText.length - 1 - suffix] === nextText[nextText.length - 1 - suffix]) suffix += 1
      const newlyTypedText = nextText.slice(prefix, nextText.length - suffix)
      if (newlyTypedText.trim()) {
        const newDayContent = plainTextToTiptapContent(newlyTypedText)
        const rolloverDraft: DailyLogDraft = {
          studentId,
          classroomId: classroom.id,
          date: actualTorontoDate,
          content: newDayContent,
          entryId: null,
          version: 1,
          updatedAt: new Date().toISOString(),
        }
        rolloverDraftRef.current = rolloverDraft
        setDraftStorageUnavailable(!writeDailyLogDraft(rolloverDraft))
      }
      setCurrentTorontoDate(actualTorontoDate)
      return
    }
    setContent(newContent)
    currentContentRef.current = newContent

    const newContentStr = JSON.stringify(newContent)
    const awaitingDraftBase = unverifiedDraftRef.current?.classroomId === classroom.id &&
      unverifiedDraftRef.current.date === todayRef.current
    const saveKey = `${studentId}:${classroom.id}:${todayRef.current}`
    const hasOutstandingSave = saveInFlightDatesRef.current.has(saveKey) || queuedContentByDateRef.current.has(saveKey)
    if (!awaitingDraftBase && !conflictEntry && !hasOutstandingSave && (
      newContentStr === lastSavedContentRef.current || (!entryIdRef.current && isEmpty(newContent))
    )) {
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current)
        saveTimeoutRef.current = null
      }
      if (throttledSaveTimeoutRef.current) {
        clearTimeout(throttledSaveTimeoutRef.current)
        throttledSaveTimeoutRef.current = null
      }
      lastSavedContentRef.current = newContentStr
      if (todayRef.current) {
        removeDailyLogDraft(studentId, classroom.id, todayRef.current)
      }
      if (rolloverDraftRef.current?.studentId === studentId &&
        rolloverDraftRef.current.classroomId === classroom.id &&
        rolloverDraftRef.current.date === todayRef.current) {
        rolloverDraftRef.current = null
      }
      pendingContentRef.current = null
      hasLocalEditSinceLoadRef.current = false
      setSaveStatus('saved')
      setSaveError('')
      return
    }

    hasLocalEditSinceLoadRef.current = true
    setSaveStatus('unsaved')
    pendingContentRef.current = newContent
    if (todayRef.current) {
      const draft: DailyLogDraft = {
        studentId,
        classroomId: classroom.id,
        date: todayRef.current,
        content: newContent,
        entryId: entryIdRef.current,
        version: entryVersionRef.current,
        updatedAt: new Date().toISOString(),
      }
      const draftStored = writeDailyLogDraft(draft)
      if (awaitingDraftBase) unverifiedDraftRef.current = draft
      if (rolloverDraftRef.current?.studentId === studentId &&
        rolloverDraftRef.current.classroomId === classroom.id &&
        rolloverDraftRef.current.date === todayRef.current) {
        rolloverDraftRef.current = draftStored ? null : draft
      }
      setDraftStorageUnavailable(!draftStored)
    }

    if (!conflictEntry) {
      const nextCharCount = countCharacters(newContent)
      setSaveError(
        nextCharCount > MAX_CHARS
          ? `Entry exceeds ${MAX_CHARS} character limit`
          : ''
      )
    }

    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current)
    }

    if (awaitingDraftBase) return

    if (!initialSaveRequestedRef.current && !isEmpty(newContent)) {
      initialSaveRequestedRef.current = true
      scheduleSave(newContent, { force: true })
      return
    }

    saveTimeoutRef.current = setTimeout(() => {
      scheduleSave(newContent)
    }, AUTOSAVE_DEBOUNCE_MS)
  }

  function flushAutosave() {
    if (conflictEntry) return
    if (saveStatus === 'unsaved' && pendingContentRef.current) {
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current)
        saveTimeoutRef.current = null
      }
      scheduleSave(pendingContentRef.current, { force: true })
    }
  }

  const resolveConflict = useCallback(() => {
    if (!conflictEntry) return
    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current)
    if (throttledSaveTimeoutRef.current) clearTimeout(throttledSaveTimeoutRef.current)
    saveTimeoutRef.current = null
    throttledSaveTimeoutRef.current = null
    pendingContentRef.current = null
    restoredDraftAutosaveRef.current = null
    if (rolloverDraftRef.current?.studentId === studentId &&
      rolloverDraftRef.current.classroomId === classroom.id &&
      rolloverDraftRef.current.date === todayRef.current) {
      rolloverDraftRef.current = null
    }
    const serverContent = resolveEntryContent(conflictEntry)
    setContent(serverContent)
    currentContentRef.current = serverContent
    lastSavedContentRef.current = JSON.stringify(serverContent)
    if (todayRef.current) {
      removeDailyLogDraft(studentId, classroom.id, todayRef.current)
    }
    hasLocalEditSinceLoadRef.current = false
    entryIdRef.current = conflictEntry.id
    entryVersionRef.current = conflictEntry.version ?? entryVersionRef.current
    setSaveStatus('saved')
    setSaveError('')
    setCurrentConflictEntry(null)
  }, [classroom.id, conflictEntry, setCurrentConflictEntry, studentId])

  const retryAfterConflict = useCallback(() => {
    if (!conflictEntry) return
    entryIdRef.current = conflictEntry.id
    entryVersionRef.current = conflictEntry.version ?? entryVersionRef.current
    const draft = readDailyLogDraft(studentId, classroom.id, todayRef.current)
    if (draft) writeDailyLogDraft({ ...draft, entryId: conflictEntry.id, version: conflictEntry.version ?? draft.version })
    setCurrentConflictEntry(null)
    const latest = pendingContentRef.current ?? content
    const date = todayRef.current
    const saveKey = `${studentId}:${classroom.id}:${date}`
    const previousSave = saveQueuesByDateRef.current.get(saveKey) ?? Promise.resolve()
    const access = classroomAccessRef.current.get(classroom.id)
    const retry = previousSave.catch(() => undefined).then(() => {
      if (classroomAccessRef.current.get(classroom.id) === access) return saveContent(latest, date, { forceFull: true })
    })
    saveQueuesByDateRef.current.set(saveKey, retry.catch(() => undefined))
  }, [conflictEntry, content, saveContent, setCurrentConflictEntry, studentId, classroom.id])

  function acceptSavedOlderLog(date: string) {
    removeDailyLogDraft(studentId, classroom.id, date)
    setOlderDrafts(listDailyLogDrafts(studentId, classroom.id, getTodayInToronto()))
    setOlderConflicts(prev => {
      const next = { ...prev }
      delete next[date]
      return next
    })
  }

  function replaceSavedOlderLog(date: string) {
    const draft = readDailyLogDraft(studentId, classroom.id, date)
    const serverEntry = olderConflicts[date]
    if (!draft || !serverEntry) return
    writeDailyLogDraft({ ...draft, entryId: serverEntry.id, version: serverEntry.version ?? draft.version })
    setOlderConflicts(prev => {
      const next = { ...prev }
      delete next[date]
      return next
    })
    enqueueSave(date)
  }

  const isClassDay = today ? isClassDayOnDate(classDays, today) : true
  const hasCurrentEntriesSnapshot = entriesSnapshotClassroomId === classroom.id && today === currentTorontoDate

  const blockingState = classDaysError && !hasClassDaysSnapshot ? (
    <PageState
      kind="error"
      title="Class schedule unavailable"
      description={classDaysError}
      compact
      action={(
        <Button type="button" onClick={() => void refreshClassDays()}>
          Try again
        </Button>
      )}
    />
  ) : entriesError && !hasCurrentEntriesSnapshot ? (
    <PageState
      kind="error"
      title="Daily log unavailable"
      description={entriesError}
      compact
      action={(
        <Button type="button" onClick={retryEntries}>
          Try again
        </Button>
      )}
    />
  ) : loading || (classDaysLoading && !hasClassDaysSnapshot) || !hasCurrentEntriesSnapshot ? (
    <div className="flex justify-center py-12">
      <Spinner size="lg" />
    </div>
  ) : null

  const mobilePlanContent = mobilePlan ? (
    <div className="min-h-0 w-full overflow-hidden rounded-lg bg-surface lg:hidden">
      {mobilePlan}
    </div>
  ) : null

  if (blockingState) {
    if (layout === 'pane') {
      return (
        <div className="h-full min-h-0 overflow-y-auto">
          <PageStack>
            {blockingState}
            {mobilePlanContent}
          </PageStack>
        </div>
      )
    }
    return (
      <PageLayout>
        <PageContent>
          <PageStack>
            {blockingState}
            {mobilePlanContent}
          </PageStack>
        </PageContent>
      </PageLayout>
    )
  }

  const pastHistoryEntries = entryDates.slice(1)
    .map(date => ({
      date,
      entry: historyEntries.find(entry => entry.date === date) ?? null,
    }))

  const todayContent = (
    <PageStack>
      {classDaysError && hasClassDaysSnapshot && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-md border border-danger bg-danger-bg px-4 py-3">
          <p className="text-sm text-danger">The latest class schedule could not be loaded.</p>
          <Button type="button" size="sm" variant="secondary" onClick={() => void refreshClassDays()}>
            Try again
          </Button>
        </div>
      )}
      {entriesError && hasCurrentEntriesSnapshot && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-md border border-danger bg-danger-bg px-4 py-3">
          <p className="text-sm text-danger">The latest daily log could not be loaded.</p>
          <Button type="button" size="sm" variant="secondary" onClick={retryEntries}>
            Try again
          </Button>
        </div>
      )}
      {olderDrafts.map(draft => (
        <div key={draft.date} role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-warning bg-warning-bg px-4 py-3">
          <div>
            <p className="text-sm font-medium text-text-default">
              Unsent Daily Log from {format(parseISO(draft.date), 'EEE MMM d')}
            </p>
            <p className="text-sm text-text-muted">
              {olderDraftError[draft.date] || (olderDraftSavingDate === draft.date
                ? 'Saving it under its original date…'
                : 'It is saved on this device and will be sent under its original date.')}
            </p>
            {olderConflicts[draft.date] && (
              <div className="mt-2 space-y-1 text-sm text-text-default">
                <p><span className="font-medium">Device draft:</span> {extractPlainText(draft.content)}</p>
                <p><span className="font-medium">Saved log:</span> {olderConflicts[draft.date].text || '(empty)'}</p>
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {olderConflicts[draft.date] ? (
              <>
                <Button type="button" size="sm" variant="secondary" onClick={() => acceptSavedOlderLog(draft.date)}>
                  Use saved log
                </Button>
                <Button type="button" size="sm" onClick={() => replaceSavedOlderLog(draft.date)}>
                  Replace saved log
                </Button>
              </>
            ) : (
              <Button type="button" size="sm" variant="secondary" disabled={olderDraftSavingDate === draft.date} onClick={() => enqueueSave(draft.date)}>
                {olderDraftSavingDate === draft.date ? 'Saving…' : 'Retry save'}
              </Button>
            )}
          </div>
        </div>
      ))}
      <div className="bg-surface rounded-lg p-6">
        {!isClassDay ? (
          <div className="bg-page border border-border rounded-lg p-4 text-center">
            <p className="text-text-muted">No class today</p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-start justify-between mb-2">
              <h2 id="student-daily-log-heading" className="text-sm font-medium text-text-default">
                {DAILY_LOG_TITLE}
              </h2>
              <SaveStatus status={saveStatus} className="text-sm" />
            </div>
            <RichTextEditor
              content={content}
              onChange={handleContentChange}
              onBlur={flushAutosave}
              placeholder="What is your plan today?"
              aria-labelledby="student-daily-log-heading"
              editable={true}
              toolbarPreset="brief"
              className="[&_.tiptap.ProseMirror]:!min-h-[100px] [&_.tiptap.ProseMirror]:!p-0 lg:[&_.tiptap.ProseMirror]:!min-h-[200px]"
            />

            {(saveError || conflictEntry) && (
              <div className="space-y-2">
                <p role="alert" className="text-sm text-danger">
                  {saveError || 'This log changed elsewhere. Review before replacing the newer version.'}
                </p>
                {conflictEntry && (
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" size="sm" variant="secondary" onClick={resolveConflict}>
                      Reload latest
                    </Button>
                    <Button type="button" size="sm" onClick={retryAfterConflict}>
                      Retry save
                    </Button>
                  </div>
                )}
                {!conflictEntry && saveStatus === 'unsaved' && (
                  <Button type="button" size="sm" variant="secondary" onClick={() => scheduleSave(currentContentRef.current, { force: true })}>
                    Retry save
                  </Button>
                )}
              </div>
            )}
            {draftStorageUnavailable && saveStatus !== 'saved' && (
              <p role="alert" className="text-sm text-danger">
                This draft could not be kept on this device. Keep this page open until it says Saved.
              </p>
            )}
          </div>
        )}
      </div>

      <StudentPastLogs key={classroom.id} logs={pastHistoryEntries} />

      {mobilePlanContent}
    </PageStack>
  )

  if (layout === 'pane') {
    return (
      <div className="h-full min-h-0 overflow-y-auto">
        {todayContent}
      </div>
    )
  }

  return (
    <PageLayout>
      <PageContent>
        {todayContent}
      </PageContent>
    </PageLayout>
  )
}
