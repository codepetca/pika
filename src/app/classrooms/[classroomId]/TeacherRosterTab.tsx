'use client'

import { useStudentTableGridlines } from '@/hooks/useStudentTableGridlines'

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Button,
  ConfirmDialog,
  ContentDialog,
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableHead,
  DataTableRow,
  EmptyStateRow,
  FormField,
  KeyboardNavigableTable,
  Input,
  IconButton,
  PageState,
  SortableHeaderCell,
  TableCard,
  TableSelectionCell,
  TableSelectionHeaderCell,
  useAppMessage,
} from '@/ui'
import { StudentRepositoryReportCleanupDialog } from '@/components/StudentRepositoryReportCleanupDialog'
import { repoLightCleanupTargetsReplySchema,type LiveCleanupTarget } from '@/lib/validations/live-student-cleanup'
import { UploadRosterModal } from '@/components/UploadRosterModal'
import { AddStudentsModal } from '@/components/AddStudentsModal'
import { TeacherWorkSurfaceContextBar } from '@/components/teacher-work-surface/TeacherWorkSurfaceContextBar'
import {
  TeacherWorkSurfaceActionCluster,
  TeacherWorkSurfaceIconMenuButton,
  TeacherWorkSurfaceMenuButton,
  type TeacherWorkSurfaceActionItem,
} from '@/components/teacher-work-surface/TeacherWorkSurfaceActionCluster'
import { TeacherWorkSurfaceShell } from '@/components/teacher-work-surface/TeacherWorkSurfaceShell'
import type { Classroom, RosterJoinSource } from '@/types'
import { Check, ChevronDown, Copy, MoreVertical, Pencil, Plus, Upload, X } from 'lucide-react'
import { CountBadge, StudentCountBadge } from '@/components/StudentCountBadge'
import { applyDirection, compareByNameFields, compareNullableStrings, toggleSort } from '@/lib/table-sort'
import { useTableSelection } from '@/hooks/useTableSelection'
import { useTableColumnWidths } from '@/hooks/useTableColumnWidths'
import { useScrollPositionMemory } from '@/hooks/useScrollPositionMemory'
import { fetchJSONWithCache, invalidateCachedJSON } from '@/lib/request-cache'
import { formatShortDateInToronto } from '@/lib/timezone'
import { fetchTeacherRoster } from '@/lib/teacher-roster-read'

type RosterSortColumn = 'first_name' | 'last_name' | 'email' | 'counselor_email' | 'joined'
type RosterResizableColumn = 'first' | 'last' | 'email' | 'counselor'

const ROSTER_COLUMN_LIMITS = {
  first: { defaultWidth: 96, min: 64, max: 200 },
  last: { defaultWidth: 96, min: 64, max: 200 },
  email: { defaultWidth: 240, min: 160, max: 360 },
  counselor: { defaultWidth: 180, min: 140, max: 300 },
} satisfies Record<RosterResizableColumn, { defaultWidth: number; min: number; max: number }>

const getRosterStudentRowId = (rosterId: string) => `roster-student-row-${rosterId}`
const getCounselorEditButtonId = (rosterId: string) => `roster-counselor-edit-${rosterId}`

interface RosterRow {
  id: string
  email: string
  first_name: string | null
  last_name: string | null
  student_number: string | null
  counselor_email: string | null
  join_source: RosterJoinSource
  created_at: string
  updated_at: string
  joined: boolean
  student_id: string | null
  joined_at: string | null
}

interface RemovalTarget {
  rosterId: string
  email: string
  firstName: string | null
  lastName: string | null
}

interface Props {
  classroom: Classroom
}

function normalizeRosterRows(raw: any[]): RosterRow[] {
  return (raw || []).map((row) => {
    return {
      id: row.id,
      email: row.email,
      first_name: row.first_name ?? null,
      last_name: row.last_name ?? null,
      student_number: row.student_number ?? null,
      counselor_email: row.counselor_email ?? null,
      join_source: row.join_source === 'open_join' || row.join_source === 'csv' ? row.join_source : 'manual',
      created_at: row.created_at,
      updated_at: row.updated_at,
      joined: !!row.joined,
      student_id: row.student_id ?? null,
      joined_at: row.joined_at ?? null,
    } satisfies RosterRow
  })
}

function JoinSourceBadge({ source }: { source: RosterJoinSource }) {
  if (source !== 'open_join') return null

  return (
    <span className="inline-flex shrink-0 rounded-badge border border-border bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-text-muted">
      Open join
    </span>
  )
}

export function TeacherRosterTab({ classroom }: Props) {
  const isReadOnly = !!classroom.archived_at
  const { showGridlines, gridlinesAction } = useStudentTableGridlines()
  const [loading, setLoading] = useState(true)
  const [isRetryingRoster, setIsRetryingRoster] = useState(false)
  const [roster, setRoster] = useState<RosterRow[]>([])
  const [loadError, setLoadError] = useState<string>('')
  const [isUploadModalOpen, setUploadModalOpen] = useState(false)
  const [isAddModalOpen, setAddModalOpen] = useState(false)
  const [reportCleanup,setReportCleanup]=useState<{classroomId:string;targets:LiveCleanupTarget[]}>({classroomId:'',targets:[]})
  const [reportCleanupDialogOwner,setReportCleanupDialogOwner]=useState<string|null>(null)
  const [reportCleanupRefresh,setReportCleanupRefresh]=useState(0)
  const reportCleanupTargets=reportCleanup.classroomId===classroom.id ? reportCleanup.targets : []
  useEffect(()=>{
    let live=true
    const controller=new AbortController()
    async function load(){
      try{
        const targets:LiveCleanupTarget[]=[]
        const seen=new Set<string>()
        let cursor:string|null=null
        for(let page=0;page<100;page+=1){
          const url:string=`/api/teacher/classrooms/${classroom.id}/repolight-cleanup${cursor?`?afterStudentId=${encodeURIComponent(cursor)}`:''}`
          const result:ReturnType<typeof repoLightCleanupTargetsReplySchema.parse>=await fetchJSONWithCache(`repolight-cleanup:${url}`,async()=>{
            const response=await fetch(url,{cache:'no-store',signal:controller.signal})
            if(!response.ok)throw new Error('Repository report cleanup is unavailable')
            return repoLightCleanupTargetsReplySchema.parse(await response.json())
          },0)
          if(!live)return
          for(const target of result.targets){const identity=`${target.student_id}:${target.generation_id}`;if(seen.has(identity))throw new Error('Cleanup target repeated');seen.add(identity);targets.push(target)}
          if(result.nextStudentId===null){setReportCleanup({classroomId:classroom.id,targets});return}
          const next:string=result.nextStudentId.toLowerCase()
          if(cursor&&next<=cursor)throw new Error('Cleanup cursor did not advance')
          cursor=next
        }
        throw new Error('Cleanup discovery exceeded its safe page limit')
      }catch{if(live)setReportCleanup({classroomId:classroom.id,targets:[]})}
    }
    void load()
    return()=>{live=false;controller.abort()}
  },[classroom.id,reportCleanupRefresh])

  const [{ column: sortColumn, direction: sortDirection }, setSortState] = useState<{
    column: RosterSortColumn
    direction: 'asc' | 'desc'
  }>({ column: 'last_name', direction: 'asc' })
  const [pendingRemoval, setPendingRemoval] = useState<{
    rows: RemovalTarget[]
  } | null>(null)
  const [isRemoving, setIsRemoving] = useState(false)
  const [removalError, setRemovalError] = useState('')
  const [selectedRosterId, setSelectedRosterId] = useState<string | null>(null)
  const [loadedClassroomId, setLoadedClassroomId] = useState<string | null>(null)
  const loadRequestIdRef = useRef(0)
  const rosterMutationVersionRef = useRef(0)
  const classroomEpochRef = useRef(0)
  const currentClassroomIdRef = useRef<string | null>(null)

  useLayoutEffect(() => {
    const committedClassroomId = classroom.id
    currentClassroomIdRef.current = committedClassroomId
    return () => {
      if (currentClassroomIdRef.current === committedClassroomId) {
        currentClassroomIdRef.current = null
      }
    }
  }, [classroom.id])

  // Selection state
  const { showMessage } = useAppMessage()

  // Counselor email editing state
  const [contactDetails, setContactDetails] = useState<{ classroomId: string; rosterId: string } | null>(null)
  const [editingCounselorId, setEditingCounselorId] = useState<string | null>(null)
  const [editingCounselorValue, setEditingCounselorValue] = useState('')
  const [savingCounselor, setSavingCounselor] = useState<{
    rosterId: string
    editEpoch: number
  } | null>(null)
  const [counselorError, setCounselorError] = useState<{
    rosterId: string
    message: string
  } | null>(null)
  const counselorEditEpochRef = useRef(0)
  const pendingCounselorRosterIdsRef = useRef<Set<string>>(new Set())
  const [pendingCounselorRosterIds, setPendingCounselorRosterIds] = useState<Set<string>>(new Set())
  const rosterRegionRef = useRef<HTMLDivElement>(null)
  const retryFocusIntentRef = useRef(false)

  const hasCurrentRoster = loadedClassroomId === classroom.id
  const currentRoster = useMemo(
    () => (hasCurrentRoster ? roster : []),
    [hasCurrentRoster, roster],
  )

  const sortedRoster = useMemo(() => {
    const rows = [...currentRoster]
    rows.sort((a, b) => {
      if (sortColumn === 'first_name' || sortColumn === 'last_name') {
        return compareByNameFields(
        { firstName: a.first_name, lastName: a.last_name, id: a.email },
        { firstName: b.first_name, lastName: b.last_name, id: b.email },
        sortColumn,
        sortDirection
        )
      }
      if (sortColumn === 'email') {
        return applyDirection(a.email.localeCompare(b.email), sortDirection)
      }
      if (sortColumn === 'counselor_email') {
        return applyDirection(
          compareNullableStrings(a.counselor_email, b.counselor_email),
          sortDirection,
        )
      }
      const joinedComparison = Number(a.joined) - Number(b.joined)
      if (joinedComparison !== 0) return applyDirection(joinedComparison, sortDirection)

      return compareByNameFields(
        { firstName: a.first_name, lastName: a.last_name, id: a.id },
        { firstName: b.first_name, lastName: b.last_name, id: b.id },
        'last_name',
        'asc',
      )
    })
    return rows
  }, [currentRoster, sortColumn, sortDirection])

  const rosterIds = useMemo(() => sortedRoster.map((r) => r.id), [sortedRoster])
  const joinedCount = useMemo(() => sortedRoster.filter((r) => r.joined).length, [sortedRoster])
  const {
    selectedIds,
    toggleSelect,
    toggleSelectAll,
    allSelected,
    someSelected: selectionIndeterminate,
    clearSelection,
  } = useTableSelection(rosterIds)
  const { columnWidths, setColumnWidth } = useTableColumnWidths({
    storageKey: 'teacher-roster:v1',
    columns: ROSTER_COLUMN_LIMITS,
  })
  const isRosterLoading = loading || !hasCurrentRoster
  const isRosterUnavailable = !hasCurrentRoster

  function onSort(column: RosterSortColumn) {
    setSortState((prev) => toggleSort(prev, column))
  }

  async function loadRoster({
    preserveRoster = false,
    preserveSelection = false,
    isRetry = false,
    propagateFailure = false,
  }: {
    preserveRoster?: boolean
    preserveSelection?: boolean
    isRetry?: boolean
    propagateFailure?: boolean
  } = {}) {
    const classroomId = classroom.id
    const requestId = loadRequestIdRef.current + 1
    const mutationVersion = rosterMutationVersionRef.current
    loadRequestIdRef.current = requestId
    setLoading(true)
    setIsRetryingRoster(isRetry)
    if (!isRetry) setLoadError('')
    try {
      const data = await fetchJSONWithCache(
        `teacher-roster:${classroomId}`,
        () => fetchTeacherRoster(classroomId),
        20_000,
      )
      if (
        loadRequestIdRef.current !== requestId
        || currentClassroomIdRef.current !== classroomId
        || rosterMutationVersionRef.current !== mutationVersion
      ) return
      setRoster(normalizeRosterRows(data.roster || []))
      setLoadedClassroomId(classroomId)
      setLoadError('')
      if (!preserveSelection) clearSelection()
    } catch (err: any) {
      if (
        loadRequestIdRef.current !== requestId
        || currentClassroomIdRef.current !== classroomId
        || rosterMutationVersionRef.current !== mutationVersion
      ) return
      if (!preserveRoster) {
        setRoster([])
        setLoadedClassroomId(null)
      }
      setLoadError(err.message || 'Failed to load roster')
      if (propagateFailure) throw err
    } finally {
      if (loadRequestIdRef.current === requestId && currentClassroomIdRef.current === classroomId) {
        setLoading(false)
        setIsRetryingRoster(false)
      }
    }
  }

  useEffect(() => {
    classroomEpochRef.current += 1
    rosterMutationVersionRef.current += 1
    counselorEditEpochRef.current += 1
    loadRequestIdRef.current += 1
    setRoster([])
    setLoadedClassroomId(null)
    setLoadError('')
    setIsRetryingRoster(false)
    setPendingRemoval(null)
    setRemovalError('')
    setSelectedRosterId(null)
    setUploadModalOpen(false)
    setAddModalOpen(false)
    setIsRemoving(false)
    setContactDetails(null)
    setEditingCounselorId(null)
    setEditingCounselorValue('')
    setSavingCounselor(null)
    pendingCounselorRosterIdsRef.current = new Set()
    setPendingCounselorRosterIds(new Set())
    setCounselorError(null)
    retryFocusIntentRef.current = false
    loadRoster()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classroom.id])

  async function confirmRemoveStudent() {
    if (!pendingRemoval || pendingRemoval.rows.length === 0) return
    if (isReadOnly) return
    const classroomId = classroom.id
    const classroomEpoch = classroomEpochRef.current
    const removalRosterIds = pendingRemoval.rows.map((row) => row.rosterId)
    setIsRemoving(true)
    setRemovalError('')
    const fallbackError = pendingRemoval.rows.length > 1 ? 'Failed to remove students' : 'Failed to remove student'

    try {
      const res = await fetch(`/api/teacher/classrooms/${classroomId}/roster/remove`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roster_ids: removalRosterIds }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        if (data.code === 'joined_students_require_comprehensive_removal') {
          invalidateCachedJSON(`teacher-roster:${classroomId}`)
          if (
            currentClassroomIdRef.current === classroomId
            && classroomEpochRef.current === classroomEpoch
          ) {
            rosterMutationVersionRef.current += 1
            setPendingRemoval(null)
            setRemovalError('')
            showMessage({
              text: 'This student just joined the class. Review the updated roster and remove them again.',
              tone: 'warning',
            })
            await loadRoster({ preserveRoster: true })
          }
          return
        }
        throw new Error(data.error || fallbackError)
      }
      invalidateCachedJSON(`teacher-roster:${classroomId}`)
      if (
        currentClassroomIdRef.current !== classroomId
        || classroomEpochRef.current !== classroomEpoch
      ) return
      rosterMutationVersionRef.current += 1
      setPendingRemoval(null)
      setRemovalError('')
      setRoster((current) => current.filter((row) => !removalRosterIds.includes(row.id)))
      if (selectedRosterId && removalRosterIds.includes(selectedRosterId)) {
        setSelectedRosterId(null)
      }
      clearSelection()
      showMessage({ text: removalRosterIds.length === 1 ? 'Student removed from class' : 'Students removed from class', tone: 'success' })
      await loadRoster({ preserveRoster: true })
    } catch (err: any) {
      if (
        currentClassroomIdRef.current !== classroomId
        || classroomEpochRef.current !== classroomEpoch
      ) return
      setRemovalError(err.message || fallbackError)
    } finally {
      if (
        currentClassroomIdRef.current === classroomId
        && classroomEpochRef.current === classroomEpoch
      ) {
        setIsRemoving(false)
      }
    }
  }

  // Get emails for selected students
  const selectedRows = sortedRoster.filter((r) => selectedIds.has(r.id))
  const selectedRosterRow = sortedRoster.find((row) => row.id === selectedRosterId) ?? null
  const counselorErrorRow = counselorError
    ? sortedRoster.find((row) => row.id === counselorError.rosterId) ?? null
    : null
  const removalTargetRows = selectedRows.length > 0 ? selectedRows : selectedRosterRow ? [selectedRosterRow] : []
  const contactRow = contactDetails?.classroomId === classroom.id
    ? currentRoster.find(row => row.id === contactDetails.rosterId)
    : undefined
  const isContactSaving = !!contactRow && pendingCounselorRosterIds.has(contactRow.id)
  useEffect(() => {
    if (contactDetails?.classroomId !== classroom.id || !hasCurrentRoster || contactRow) return
    setContactDetails(null)
    rosterRegionRef.current?.focus()
  }, [classroom.id, contactDetails, contactRow, hasCurrentRoster])
  const hasStudentActionRows = removalTargetRows.length > 0
  const selectedStudentEmails = removalTargetRows.map((r) => r.email)
  const selectedCounselorEmails = removalTargetRows.map((r) => r.counselor_email).filter(Boolean) as string[]
  const {
    scrollRef: rosterTableScrollRef,
    preserveScrollPosition: preserveRosterTableScrollPosition,
  } = useScrollPositionMemory<HTMLDivElement>({
    key: `${classroom.id}:roster`,
    enabled: !isRosterLoading,
    restoreToken: [
      selectedRosterId ?? 'none',
      sortedRoster.length,
      isRosterLoading ? 'loading' : 'ready',
    ].join(':'),
  })
  const selectRosterId = useCallback((nextRosterId: string | null) => {
    preserveRosterTableScrollPosition()
    setSelectedRosterId(nextRosterId)
  }, [preserveRosterTableScrollPosition])

  useEffect(() => {
    if (selectedRosterId && !currentRoster.some((row) => row.id === selectedRosterId)) {
      setSelectedRosterId(null)
    }
  }, [currentRoster, selectedRosterId])

  async function copyToClipboard(emails: string[], label: string) {
    const text = emails.join(', ')
    try {
      await navigator.clipboard.writeText(text)
      showMessage({ text: `${label} copied`, tone: 'success' })
    } catch {
      // Fallback for older browsers
      const textarea = document.createElement('textarea')
      textarea.value = text
      document.body.appendChild(textarea)
      textarea.select()
      document.execCommand('copy')
      document.body.removeChild(textarea)
      showMessage({ text: `${label} copied`, tone: 'success' })
    }
  }

  // Counselor email editing
  function startEditingCounselor(row: RosterRow) {
    if (isReadOnly || pendingCounselorRosterIdsRef.current.has(row.id)) return
    counselorEditEpochRef.current += 1
    setEditingCounselorId(row.id)
    setEditingCounselorValue(row.counselor_email || '')
    setCounselorError(null)
  }

  function focusCounselorEditButton(rosterId: string) {
    window.setTimeout(() => {
      const buttonId = getCounselorEditButtonId(rosterId)
      const target = document.getElementById(`${buttonId}-details`) ?? document.getElementById(buttonId)
      target?.focus()
    }, 0)
  }

  function cancelEditingCounselor(rosterId: string, restoreFocus = true) {
    counselorEditEpochRef.current += 1
    setEditingCounselorId(null)
    setEditingCounselorValue('')
    setCounselorError(null)
    if (restoreFocus) focusCounselorEditButton(rosterId)
  }

  async function saveCounselorEmail(rosterId: string) {
    if (isReadOnly) return
    const rosterRow = currentRoster.find((row) => row.id === rosterId)
    if (!rosterRow) return
    const classroomId = classroom.id
    const classroomEpoch = classroomEpochRef.current
    const editEpoch = counselorEditEpochRef.current
    const counselorEmail = editingCounselorValue.trim() || null
    pendingCounselorRosterIdsRef.current = new Set(pendingCounselorRosterIdsRef.current).add(rosterId)
    setPendingCounselorRosterIds(new Set(pendingCounselorRosterIdsRef.current))
    setSavingCounselor({ rosterId, editEpoch })
    setCounselorError(null)

    try {
      const res = await fetch(`/api/teacher/classrooms/${classroomId}/roster/${rosterId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          counselor_email: counselorEmail,
          expected_updated_at: rosterRow.updated_at,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        if (
          res.status === 409
          && currentClassroomIdRef.current === classroomId
          && classroomEpochRef.current === classroomEpoch
          && counselorEditEpochRef.current === editEpoch
        ) {
          invalidateCachedJSON(`teacher-roster:${classroomId}`)
          await loadRoster({ preserveRoster: true, preserveSelection: true })
        }
        throw new Error(data.error || 'Failed to update guardian email')
      }
      invalidateCachedJSON(`teacher-roster:${classroomId}`)
      if (
        currentClassroomIdRef.current !== classroomId
        || classroomEpochRef.current !== classroomEpoch
      ) return
      rosterMutationVersionRef.current += 1
      setRoster((prev) =>
        prev.map((r) =>
          r.id === rosterId
            ? {
                ...r,
                counselor_email: counselorEmail,
                updated_at: data.roster?.updated_at ?? r.updated_at,
              }
            : r
        )
      )
      if (counselorEditEpochRef.current === editEpoch) {
        setEditingCounselorId(null)
        setEditingCounselorValue('')
        setCounselorError(null)
        focusCounselorEditButton(rosterId)
      }
    } catch (err: any) {
      if (
        currentClassroomIdRef.current !== classroomId
        || classroomEpochRef.current !== classroomEpoch
        || counselorEditEpochRef.current !== editEpoch
      ) return
      setCounselorError({
        rosterId,
        message: err.message || 'Failed to update guardian email',
      })
    } finally {
      if (
        currentClassroomIdRef.current === classroomId
        && classroomEpochRef.current === classroomEpoch
      ) {
        const nextPendingIds = new Set(pendingCounselorRosterIdsRef.current)
        nextPendingIds.delete(rosterId)
        pendingCounselorRosterIdsRef.current = nextPendingIds
        setPendingCounselorRosterIds(nextPendingIds)
      }
      setSavingCounselor((current) => (
        current?.rosterId === rosterId && current.editEpoch === editEpoch ? null : current
      ))
    }
  }

  function toRemovalTarget(row: RosterRow): RemovalTarget {
    return {
      rosterId: row.id,
      email: row.email,
      firstName: row.first_name,
      lastName: row.last_name,
    }
  }

  function openRemoveStudentDialog(rows: RosterRow[]) {
    if (rows.length === 0 || isReadOnly) return
    setRemovalError('')
    setPendingRemoval({ rows: rows.map(toRemovalTarget) })
  }

  function refreshRosterAfterMutation(mutatedClassroomId: string, propagateFailure = false) {
    invalidateCachedJSON(`teacher-roster:${mutatedClassroomId}`)
    if (currentClassroomIdRef.current !== mutatedClassroomId) return
    rosterMutationVersionRef.current += 1
    return loadRoster({ preserveRoster: hasCurrentRoster, propagateFailure })
  }

  function retryRosterLoad() {
    if (loading) return
    retryFocusIntentRef.current = isRosterUnavailable
    invalidateCachedJSON(`teacher-roster:${classroom.id}`)
    void loadRoster({ preserveRoster: hasCurrentRoster, isRetry: true })
  }

  useEffect(() => {
    if (!loading && hasCurrentRoster && retryFocusIntentRef.current) {
      retryFocusIntentRef.current = false
      rosterRegionRef.current?.focus()
    }
  }, [hasCurrentRoster, loading])

  function getRemovalMenuLabel(rowCount: number) {
    return rowCount > 1 ? 'Remove students' : 'Remove student'
  }

  function formatRemovalTargetName(row: RemovalTarget) {
    return [row.firstName, row.lastName].filter(Boolean).join(' ') || 'Unnamed student'
  }

  function formatRosterRowName(row: RosterRow) {
    return [row.first_name, row.last_name].filter(Boolean).join(' ') || row.email
  }

  function getRemovalDescription(rows: RemovalTarget[]) {
    if (rows.length === 0) return undefined

    if (rows.length === 1) {
      const row = rows[0]
      return `${formatRemovalTargetName(row)}\n${row.email}\n\nThey will lose access to this class and leave the roster. This cannot be undone. The system handles any required live-data cleanup separately. They cannot be re-added until cleanup is verified. Their account and other classes are unaffected.`
    }

    const previewRows = rows.slice(0, 5)
    const preview = previewRows.map((row) => `${formatRemovalTargetName(row)} - ${row.email}`).join('\n')
    const remaining = rows.length > previewRows.length ? `\n+ ${rows.length - previewRows.length} more` : ''

    return `${preview}${remaining}\n\nThey will lose access to this class and leave the roster. This cannot be undone. The system handles any required live-data cleanup separately. They cannot be re-added until cleanup is verified. Their accounts and other classes are unaffected.`
  }

  const rosterActionOptions: TeacherWorkSurfaceActionItem[] = [
    gridlinesAction,
    {
      id: 'upload-csv',
      label: 'Add from CSV',
      icon: <Upload className="h-4 w-4" aria-hidden="true" />,
      onSelect: () => setUploadModalOpen(true),
      disabled: isReadOnly || isRosterLoading,
    },
  ]

  if(reportCleanupTargets.length>0)rosterActionOptions.push({id:'remove-repository-reports',label:'Remove repository reports',onSelect:()=>setReportCleanupDialogOwner(classroom.id),disabled:isRosterLoading,destructive:true})

  const studentActionOptions: TeacherWorkSurfaceActionItem[] = [
    {
      id: 'copy-student-emails',
      label: 'Copy emails (primary)',
      icon: <Copy className="h-4 w-4" aria-hidden="true" />,
      onSelect: () => copyToClipboard(selectedStudentEmails, 'Primary emails'),
      disabled: selectedStudentEmails.length === 0,
    },
    {
      id: 'copy-counselor-emails',
      label: 'Copy guardian emails',
      icon: <Copy className="h-4 w-4" aria-hidden="true" />,
      onSelect: () => copyToClipboard(selectedCounselorEmails, 'Guardian emails'),
      disabled: selectedCounselorEmails.length === 0,
    },
  ]

  if (hasStudentActionRows) {
    studentActionOptions.push({
      id: 'remove-student',
      label: <span className="text-danger">{getRemovalMenuLabel(removalTargetRows.length)}</span>,
      onSelect: () => openRemoveStudentDialog(removalTargetRows),
      disabled: isRosterLoading
        || isRemoving
        || removalTargetRows.length === 0
        || isReadOnly,
      destructive: true,
    })
  }

  const actionBar = (
    <TeacherWorkSurfaceContextBar
      ariaLabel="Roster controls"
      primary={
        <TeacherWorkSurfaceActionCluster>
          <IconButton
            icon={Plus}
            label="Add students"
            variant="primary"
            onClick={() => {
              if (isReadOnly || isRosterLoading) return
              setAddModalOpen(true)
            }}
            disabled={isReadOnly || isRosterLoading}
          />
          <TeacherWorkSurfaceMenuButton
            menuAlign="center"
            buttonProps={{ 'aria-label': hasStudentActionRows ? `${removalTargetRows.length} selected` : 'Student Actions' }}
            label={<span className="inline-flex items-center gap-2 whitespace-nowrap">
              <span>{hasStudentActionRows ? `${removalTargetRows.length} selected` : 'Student Actions'}</span>
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            </span>}
            items={studentActionOptions}
            disabled={isRosterLoading || !hasStudentActionRows}
            variant={hasStudentActionRows ? 'primary' : 'secondary'}
            className="w-36"
            menuAriaLabel="Student actions"
          />
          {removalTargetRows.length === 1 && (
            <Button
              type="button"
              variant="secondary"
              className="md:hidden"
              aria-label="View student contact details"
              onClick={() => setContactDetails({ classroomId: classroom.id, rosterId: removalTargetRows[0].id })}
              disabled={isRosterLoading}
            >
              Details
            </Button>
          )}
        </TeacherWorkSurfaceActionCluster>
      }
      actions={
        <TeacherWorkSurfaceIconMenuButton
          ariaLabel="More actions"
          menuAriaLabel="Roster actions"
          tooltip="More actions"
          variant="ghost"
          icon={<MoreVertical className="h-4 w-4" aria-hidden="true" />}
          items={rosterActionOptions}
          disabled={isRosterLoading || rosterActionOptions.every((option) => option.disabled)}
          menuPlacement="down"
          menuAlign="end"
          menuClassName="w-64"
        />
      }
    />
  )

  const rosterRetryAction = loadError || isRetryingRoster ? (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      aria-label={isRetryingRoster ? 'Retrying roster' : 'Retry loading roster'}
      aria-disabled={isRetryingRoster || undefined}
      className={isRetryingRoster ? 'cursor-not-allowed opacity-50' : undefined}
      onClick={isRetryingRoster ? undefined : retryRosterLoad}
    >
      {isRetryingRoster ? 'Retrying...' : 'Retry'}
    </Button>
  ) : null

  const workspace = isRosterUnavailable ? (
    <PageState
      kind={loading ? 'loading' : 'error'}
      title={loading ? 'Loading roster' : 'Roster unavailable'}
      description={loading ? 'Loading the classroom roster.' : loadError}
      action={rosterRetryAction}
      compact
    />
  ) : (
    <div
      ref={rosterTableScrollRef}
      className="relative min-h-[200px] flex-1 overflow-auto overscroll-y-contain rounded-lg bg-surface"
      data-testid="roster-student-scroll-pane"
      onScroll={preserveRosterTableScrollPosition}
    >
      <TableCard chrome="flush" overflowX>
        {loadError && (
          <div className="p-3">
            <div
              role="alert"
              className="flex items-center justify-between gap-3 rounded-md border border-danger bg-danger-bg px-3 py-2 text-sm text-danger"
            >
              <span>{loadError}</span>
              {rosterRetryAction}
            </div>
          </div>
        )}
        {counselorError && counselorErrorRow && counselorErrorRow.id !== contactRow?.id ? (
          <div className="p-3">
            <div
              id={`roster-counselor-error-${counselorError.rosterId}`}
              role="alert"
              className="rounded-md border border-danger bg-danger-bg px-3 py-2 text-sm text-danger"
            >
              Could not save guardian email for {formatRosterRowName(counselorErrorRow)}: {counselorError.message}
            </div>
          </div>
        ) : null}

        <KeyboardNavigableTable
          ref={rosterRegionRef}
          ariaLabel="Classroom roster"
          rowKeys={rosterIds}
          selectedKey={selectedRosterId}
          onSelectKey={selectRosterId}
          onDeselect={() => selectRosterId(null)}
          getRowId={getRosterStudentRowId}
        >
          <DataTable density="tight" className="table-fixed">
            <colgroup>
              <col style={{ width: '40px' }} />
              <col style={{ width: `${columnWidths.first}px` }} />
              <col style={{ width: `${columnWidths.last}px` }} />
              <col className="hidden md:table-column" style={{ width: `${columnWidths.email}px` }} />
              <col className="hidden md:table-column" style={{ width: `${columnWidths.counselor}px` }} />
              <col className="w-28" />
            </colgroup>
            <DataTableHead dividers={showGridlines}>
              <DataTableRow>
                <TableSelectionHeaderCell
                  checked={allSelected}
                  indeterminate={selectionIndeterminate}
                  onChange={toggleSelectAll}
                  ariaLabel="Select all students"
                />
                <SortableHeaderCell
                  label="First"
                  isActive={sortColumn === 'first_name'}
                  direction={sortDirection}
                  onClick={() => onSort('first_name')}
                  trailing={sortedRoster.length > 0 ? <StudentCountBadge count={sortedRoster.length} variant="neutral" /> : undefined}
                  buttonClassName="!pr-5"
                  resize={{
                    value: columnWidths.first,
                    min: ROSTER_COLUMN_LIMITS.first.min,
                    max: ROSTER_COLUMN_LIMITS.first.max,
                    onChange: (width) => setColumnWidth('first', width),
                  }}
                />
                <SortableHeaderCell
                  label="Last"
                  isActive={sortColumn === 'last_name'}
                  direction={sortDirection}
                  onClick={() => onSort('last_name')}
                  buttonClassName="!pr-5"
                  resize={{
                    value: columnWidths.last,
                    min: ROSTER_COLUMN_LIMITS.last.min,
                    max: ROSTER_COLUMN_LIMITS.last.max,
                    onChange: (width) => setColumnWidth('last', width),
                  }}
                />
                <SortableHeaderCell
                  label="Email (main)"
                  isActive={sortColumn === 'email'}
                  direction={sortDirection}
                  onClick={() => onSort('email')}
                  className="hidden md:table-cell"
                  buttonClassName="!pr-5"
                  resize={{
                    value: columnWidths.email,
                    min: ROSTER_COLUMN_LIMITS.email.min,
                    max: ROSTER_COLUMN_LIMITS.email.max,
                    onChange: (width) => setColumnWidth('email', width),
                  }}
                />
                <SortableHeaderCell
                  label="Guardian email"
                  isActive={sortColumn === 'counselor_email'}
                  direction={sortDirection}
                  onClick={() => onSort('counselor_email')}
                  className="hidden md:table-cell"
                  buttonClassName="!pr-5"
                  resize={{
                    value: columnWidths.counselor,
                    min: ROSTER_COLUMN_LIMITS.counselor.min,
                    max: ROSTER_COLUMN_LIMITS.counselor.max,
                    onChange: (width) => setColumnWidth('counselor', width),
                  }}
                />
                <SortableHeaderCell
                  label="Joined"
                  isActive={sortColumn === 'joined'}
                  direction={sortDirection}
                  onClick={() => onSort('joined')}
                  align="center"
                  trailing={<CountBadge count={joinedCount} tooltip={`${joinedCount} ${joinedCount === 1 ? 'student' : 'students'} joined`} variant="success" />}
                  trailingPlacement="after-label"
                />
              </DataTableRow>
            </DataTableHead>
            <DataTableBody dividers={showGridlines}>
              {sortedRoster.map((row) => {
                const joinedDate = formatShortDateInToronto(row.joined_at)
                const isSelected = row.id === selectedRosterId
                const rowName = formatRosterRowName(row)
                const counselorErrorId = `roster-counselor-error-${row.id}`
                const currentEditEpoch = counselorEditEpochRef.current
                const isSavingCurrentCounselor = savingCounselor?.rosterId === row.id
                  && savingCounselor.editEpoch === currentEditEpoch
                const currentCounselorError = counselorError?.rosterId === row.id
                  ? counselorError.message
                  : null
                const isCounselorSavePending = pendingCounselorRosterIds.has(row.id)
                return (
                  <DataTableRow
                    key={row.id}
                    id={getRosterStudentRowId(row.id)}
                    aria-selected={isSelected}
                    tabIndex={-1}
                    className={[
                      'cursor-pointer transition-colors',
                      isSelected ? 'bg-info-bg hover:bg-info-bg-hover' : 'hover:bg-surface-hover',
                    ].join(' ')}
                    onClick={(event) => {
                      if ((event.target as HTMLElement).closest('button,input,a')) return
                      selectRosterId(isSelected ? null : row.id)
                    }}
                  >
                    <TableSelectionCell
                      checked={selectedIds.has(row.id)}
                      onChange={() => toggleSelect(row.id)}
                      ariaLabel={`Select ${row.first_name ?? ''} ${row.last_name ?? ''}`}
                    />
                    <DataTableCell title={row.first_name ?? undefined}><span className="block truncate">{row.first_name ?? '—'}</span></DataTableCell>
                    <DataTableCell title={row.last_name ?? undefined}><span className="block truncate">{row.last_name ?? '—'}</span></DataTableCell>
                    <DataTableCell className="hidden text-text-muted md:table-cell">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="truncate" title={row.email}>{row.email}</span>
                        <JoinSourceBadge source={row.join_source} />
                      </div>
                    </DataTableCell>
                    <DataTableCell className="hidden text-text-muted md:table-cell">
                      {editingCounselorId === row.id ? (
                        <div className="flex items-center gap-1">
                          <FormField
                            label={`Guardian email for ${rowName}`}
                            hideLabel
                            className="w-32 [&>div:first-child]:sr-only"
                          >
                            <Input
                              type="email"
                              value={editingCounselorValue}
                              onChange={(event) => {
                                if (!isSavingCurrentCounselor) {
                                  setEditingCounselorValue(event.target.value)
                                  setCounselorError(null)
                                }
                              }}
                              onKeyDown={(event) => {
                                if (event.key === 'Enter' && !isSavingCurrentCounselor) {
                                  void saveCounselorEmail(row.id)
                                }
                                if (event.key === 'Escape' && !isSavingCurrentCounselor) {
                                  cancelEditingCounselor(row.id)
                                }
                              }}
                              className="px-2 py-1 text-sm"
                              placeholder="guardian@example.com"
                              aria-describedby={currentCounselorError ? counselorErrorId : undefined}
                              aria-invalid={!!currentCounselorError}
                              readOnly={isSavingCurrentCounselor}
                              autoFocus
                            />
                          </FormField>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={isSavingCurrentCounselor ? undefined : () => saveCounselorEmail(row.id)}
                              aria-label={`Save guardian email for ${rowName}`}
                              aria-disabled={isSavingCurrentCounselor || undefined}
                              className={`h-8 w-8 p-0 text-success ${
                                isSavingCurrentCounselor ? 'cursor-not-allowed opacity-50' : ''
                              }`}
                            >
                              <Check className="h-4 w-4" aria-hidden="true" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={isSavingCurrentCounselor ? undefined : () => cancelEditingCounselor(row.id)}
                              aria-label={`Cancel guardian email for ${rowName}`}
                              aria-disabled={isSavingCurrentCounselor || undefined}
                              className={`h-8 w-8 p-0 text-text-muted ${
                                isSavingCurrentCounselor ? 'cursor-not-allowed opacity-50' : ''
                              }`}
                            >
                              <X className="h-4 w-4" aria-hidden="true" />
                            </Button>
                        </div>
                      ) : (
                        <Button
                          id={getCounselorEditButtonId(row.id)}
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => startEditingCounselor(row)}
                          disabled={isReadOnly || isCounselorSavePending}
                          aria-label={`Edit guardian email for ${rowName}`}
                          className={`h-auto min-h-8 max-w-full justify-start gap-1 px-1 py-1 text-left ${
                            isReadOnly || isCounselorSavePending
                              ? 'cursor-not-allowed opacity-50'
                              : 'hover:text-text-default'
                          }`}
                        >
                          {row.counselor_email ? (
                            <span className="truncate max-w-[120px]" title={row.counselor_email}>
                              {row.counselor_email}
                            </span>
                          ) : (
                            <span className="text-text-muted italic">Add</span>
                          )}
                          {!isReadOnly && <Pencil className="h-3 w-3 flex-shrink-0" aria-hidden="true" />}
                        </Button>
                      )}
                    </DataTableCell>
                    <DataTableCell align="center">
                      {row.joined && (
                        <span className="whitespace-nowrap">
                          {joinedDate ? (
                            <>
                              <span className="sr-only">Joined </span>
                              <time dateTime={row.joined_at!}>{joinedDate}</time>
                            </>
                          ) : (
                            <>
                              <Check className="mx-auto h-5 w-5 text-success" aria-hidden="true" />
                              <span className="sr-only">Joined</span>
                            </>
                          )}
                        </span>
                      )}
                    </DataTableCell>
                  </DataTableRow>
                )
              })}
              {sortedRoster.length === 0 && (
                <EmptyStateRow colSpan={6} message="No students on the roster" />
              )}
            </DataTableBody>
          </DataTable>
        </KeyboardNavigableTable>
      </TableCard>
    </div>
  )

  return (
    <>
      <TeacherWorkSurfaceShell
        state="workspace"
        workspaceFrame="standalone"
        primary={actionBar}
        summary={null}
        workspace={workspace}
        workspaceFrameClassName="min-h-[360px] border-0 bg-page"
      />

      <StudentRepositoryReportCleanupDialog classroomId={classroom.id} classroomTitle={classroom.title} targets={reportCleanupTargets} isOpen={reportCleanupDialogOwner===classroom.id} onClose={()=>setReportCleanupDialogOwner(null)} onReportsRemoved={()=>setReportCleanupRefresh(current=>current+1)} />

      <AddStudentsModal
        isOpen={isAddModalOpen}
        onClose={() => setAddModalOpen(false)}
        classroomId={classroom.id}
        onSuccess={(classroomId) => refreshRosterAfterMutation(classroomId, true)}
      />

      <UploadRosterModal
        isOpen={isUploadModalOpen}
        onClose={() => setUploadModalOpen(false)}
        classroomId={classroom.id}
        onSuccess={refreshRosterAfterMutation}
      />

      <ContentDialog
        isOpen={!!contactRow}
        title="Student contact details"
        subtitle={contactRow ? formatRosterRowName(contactRow) : undefined}
        closeDisabled={isContactSaving}
        onClose={() => {
          if (contactRow && editingCounselorId === contactRow.id) cancelEditingCounselor(contactRow.id, false)
          setContactDetails(null)
        }}
      >
        {contactRow && (
          <div className="space-y-4">
            <dl className="space-y-3 text-sm">
              <div>
                <dt className="font-medium">Student email</dt>
                <dd className="break-all text-text-muted">{contactRow.email}</dd>
              </div>
              {editingCounselorId !== contactRow.id && (
                <div>
                  <dt className="font-medium">Guardian email</dt>
                  <dd className="break-all text-text-muted">{contactRow.counselor_email || 'No guardian email'}</dd>
                </div>
              )}
            </dl>
            {editingCounselorId === contactRow.id ? (
              <form className="space-y-3" onSubmit={(event) => {
                event.preventDefault()
                if (!isContactSaving) void saveCounselorEmail(contactRow.id)
              }}>
                <FormField
                  label="Guardian email"
                  error={counselorError?.rosterId === contactRow.id ? counselorError.message : undefined}
                >
                  <Input type="email" value={editingCounselorValue} readOnly={isContactSaving} autoFocus onChange={(event) => {
                    setEditingCounselorValue(event.target.value)
                    setCounselorError(null)
                  }} />
                </FormField>
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" disabled={isContactSaving}>{isContactSaving ? 'Saving…' : 'Save'}</Button>
                  <Button type="button" variant="secondary" disabled={isContactSaving} onClick={() => cancelEditingCounselor(contactRow.id)}>
                    Cancel
                  </Button>
                </div>
              </form>
            ) : !isReadOnly && (
              <Button
                id={`${getCounselorEditButtonId(contactRow.id)}-details`}
                type="button"
                variant="secondary"
                disabled={isContactSaving}
                onClick={() => startEditingCounselor(contactRow)}
              >
                Edit guardian email
              </Button>
            )}
          </div>
        )}
      </ContentDialog>

      <ConfirmDialog
        isOpen={!!pendingRemoval}
        title={pendingRemoval && pendingRemoval.rows.length > 1 ? 'Remove students from class?' : 'Remove student from class?'}
        description={pendingRemoval ? getRemovalDescription(pendingRemoval.rows) : undefined}
        confirmLabel={isRemoving ? 'Removing...' : 'Remove from class'}
        cancelLabel="Cancel"
        confirmVariant="danger"
        errorMessage={removalError || undefined}
        isCancelDisabled={isRemoving}
        isConfirmDisabled={isRemoving}
        onCancel={() => {
          if (isRemoving) return
          setPendingRemoval(null)
          setRemovalError('')
        }}
        onConfirm={confirmRemoveStudent}
      />

    </>
  )
}
