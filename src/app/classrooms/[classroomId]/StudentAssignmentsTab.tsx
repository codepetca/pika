'use client'

import { ClassworkTypeIcon } from '@/components/ClassworkTypeIcon'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button, Card, ContentDialog, EmptyState, PageState, RefreshingIndicator } from '@/ui'
import { PageActionBar, PageContent, PageLayout, PageStack } from '@/components/PageLayout'
import {
  formatAssignmentTiming,
  formatDueDate,
  getAssignmentStatusLabel,
  getAssignmentStatusBadgeClass,
} from '@/lib/assignments'
import type {
  AssignmentWithStatus,
  Classroom,
  ClassworkMaterial,
  StudentSurveyView,
  TiptapContent,
} from '@/types'
import { StudentAssignmentEditor, type StudentAssignmentEditorHandle } from '@/components/StudentAssignmentEditor'
import { RichTextViewer } from '@/components/editor'
import { LimitedMarkdown } from '@/components/LimitedMarkdown'
import { StudentSurveyPanel } from '@/components/surveys/StudentSurveyPanel'
import { StudentReturnedMarks } from '@/components/gradebook/StudentReturnedMarks'
import { fetchCachedJSON, invalidateCachedJSON } from '@/lib/request-cache'
import type { OnClassroomTabContentSettled } from '@/lib/classroom-ux-metrics'
import { buildStudentClassworkItems } from '@/lib/classwork-order'
import { getStudentSurveyStatus, getSurveyStatusBadgeClass, getSurveyStatusLabel } from '@/lib/surveys'

interface Props {
  classroom: Classroom
  selectedAssignmentId?: string | null
  selectedMaterialId?: string | null
  selectedSurveyId?: string | null
  isActive?: boolean
  onContentSettled?: OnClassroomTabContentSettled
  updateSearchParams?: (updater: (params: URLSearchParams) => void, options?: { replace?: boolean }) => void
}

type StudentAssignmentsView = 'summary' | 'edit' | 'material' | 'survey'
type StudentAssignmentsResponse = { assignments?: AssignmentWithStatus[] }
type StudentMaterialsResponse = { materials?: ClassworkMaterial[] }
type StudentSurveysResponse = { surveys?: StudentSurveyView[] }

export function StudentAssignmentsTab({
  classroom,
  selectedAssignmentId = null,
  selectedMaterialId = null,
  selectedSurveyId = null,
  isActive = true,
  onContentSettled,
  updateSearchParams = () => {},
}: Props) {
  const [assignments, setAssignments] = useState<AssignmentWithStatus[]>([])
  const [materials, setMaterials] = useState<ClassworkMaterial[]>([])
  const [surveys, setSurveys] = useState<StudentSurveyView[]>([])
  const [loadedClassroomId, setLoadedClassroomId] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [hasLoaded, setHasLoaded] = useState(false)
  const [hasClassworkSnapshot, setHasClassworkSnapshot] = useState(false)
  const [classworkLoadError, setClassworkLoadError] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [showInstructions, setShowInstructions] = useState(false)
  const [editorState, setEditorState] = useState({
    isSubmitted: false,
    canSubmit: false,
    canUnsubmit: false,
    submitting: false,
  })
  const editorRef = useRef<StudentAssignmentEditorHandle>(null)
  const classworkRegionRef = useRef<HTMLDivElement>(null)
  const wasActiveRef = useRef(isActive)
  const isReactivating = isActive && !wasActiveRef.current
  const loadRequestIdRef = useRef(0)
  const currentClassroomIdRef = useRef(classroom.id)
  currentClassroomIdRef.current = classroom.id
  const hasCurrentClassroomData = loadedClassroomId === classroom.id
  const hasCurrentClassroomSnapshot = hasClassworkSnapshot && hasCurrentClassroomData
  const currentAssignments = useMemo(
    () => (hasCurrentClassroomData ? assignments : []),
    [assignments, hasCurrentClassroomData],
  )
  const currentMaterials = useMemo(
    () => (hasCurrentClassroomData ? materials : []),
    [hasCurrentClassroomData, materials],
  )
  const currentSurveys = useMemo(
    () => (hasCurrentClassroomData ? surveys : []),
    [hasCurrentClassroomData, surveys],
  )
  const loadAssignments = useCallback(
    async (options?: { preserveContent?: boolean }) => {
      const requestId = loadRequestIdRef.current + 1
      loadRequestIdRef.current = requestId
      const preserveContent = options?.preserveContent ?? false
      if (preserveContent) {
        setRefreshing(true)
      } else {
        setLoading(true)
      }
      setClassworkLoadError(false)
      try {
        const [assignmentsData, materialsData, surveysData] = await Promise.all([
          fetchCachedJSON<StudentAssignmentsResponse>(
            `student-assignments:${classroom.id}`,
            `/api/student/assignments?classroom_id=${classroom.id}`,
            { ttlMs: 20_000, errorMessage: 'Failed to load assignments' },
          ),
          fetchCachedJSON<StudentMaterialsResponse>(
            `student-materials:${classroom.id}`,
            `/api/student/classrooms/${classroom.id}/materials`,
            { ttlMs: 20_000, errorMessage: 'Failed to load materials' },
          ),
          fetchCachedJSON<StudentSurveysResponse>(
            `student-surveys:${classroom.id}`,
            `/api/student/surveys?classroom_id=${classroom.id}`,
            { ttlMs: 20_000, errorMessage: 'Failed to load surveys' },
          ),
        ])
        if (loadRequestIdRef.current !== requestId || currentClassroomIdRef.current !== classroom.id) return
        setAssignments(assignmentsData.assignments || [])
        setMaterials(materialsData.materials || [])
        setSurveys(surveysData.surveys || [])
        setLoadedClassroomId(classroom.id)
        setHasLoaded(true)
        setHasClassworkSnapshot(true)
        setClassworkLoadError(false)
      } catch (err) {
        if (loadRequestIdRef.current !== requestId || currentClassroomIdRef.current !== classroom.id) return
        if (!hasCurrentClassroomSnapshot) {
          setAssignments([])
          setMaterials([])
          setSurveys([])
        }
        setLoadedClassroomId(classroom.id)
        setHasLoaded(true)
        setClassworkLoadError(true)
        console.error('Error loading assignments:', err)
      } finally {
        if (loadRequestIdRef.current === requestId && currentClassroomIdRef.current === classroom.id) {
          setLoading(false)
          setRefreshing(false)
        }
      }
    },
    [classroom.id, hasCurrentClassroomSnapshot]
  )

  useEffect(() => {
    loadRequestIdRef.current += 1
    setAssignments([])
    setMaterials([])
    setSurveys([])
    setLoadedClassroomId(null)
    setHasLoaded(false)
    setHasClassworkSnapshot(false)
    setClassworkLoadError(false)
    setRefreshing(false)
  }, [classroom.id])

  useEffect(() => {
    if (isActive && !hasLoaded) {
      wasActiveRef.current = true
      loadAssignments()
      return
    }
    if (isActive && !wasActiveRef.current && hasLoaded) {
      loadAssignments({ preserveContent: hasCurrentClassroomSnapshot })
    }
    wasActiveRef.current = isActive
  }, [hasCurrentClassroomSnapshot, hasLoaded, isActive, loadAssignments])

  const retryLoadAssignments = useCallback(() => {
    classworkRegionRef.current?.focus({ preventScroll: true })
    invalidateCachedJSON(`student-assignments:${classroom.id}`)
    invalidateCachedJSON(`student-materials:${classroom.id}`)
    invalidateCachedJSON(`student-surveys:${classroom.id}`)
    void loadAssignments({ preserveContent: hasCurrentClassroomSnapshot })
  }, [classroom.id, hasCurrentClassroomSnapshot, loadAssignments])

  const selectedAssignment = useMemo(() => {
    if (!selectedAssignmentId) return null
    return currentAssignments.find((a) => a.id === selectedAssignmentId) ?? null
  }, [currentAssignments, selectedAssignmentId])

  const selectedMaterial = useMemo(() => {
    if (!selectedMaterialId) return null
    return currentMaterials.find((material) => material.id === selectedMaterialId) ?? null
  }, [currentMaterials, selectedMaterialId])

  const selectedSurvey = useMemo(() => {
    if (!selectedSurveyId) return null
    return currentSurveys.find((survey) => survey.id === selectedSurveyId) ?? null
  }, [currentSurveys, selectedSurveyId])

  const classworkItems = useMemo(
    () => buildStudentClassworkItems(currentAssignments, currentMaterials, currentSurveys),
    [currentAssignments, currentMaterials, currentSurveys],
  )

  const view: StudentAssignmentsView = useMemo(() => {
    if (selectedMaterialId && selectedMaterial) return 'material'
    if (selectedSurveyId && selectedSurvey) return 'survey'
    if (!selectedAssignmentId) return 'summary'
    if (!selectedAssignment) return 'summary'
    return 'edit'
  }, [selectedAssignment, selectedAssignmentId, selectedMaterial, selectedMaterialId, selectedSurvey, selectedSurveyId])

  useEffect(() => {
    if (!isActive || isReactivating || loading || refreshing || !hasLoaded || !hasCurrentClassroomData || view !== 'summary') return
    onContentSettled?.(classworkLoadError ? 'error' : classworkItems.length > 0 ? 'data' : 'empty')
  }, [classworkItems.length, classworkLoadError, hasCurrentClassroomData, hasLoaded, isActive, isReactivating, loading, onContentSettled, refreshing, view])

  const navigate = useCallback(
    (next: { assignmentId?: string | null; materialId?: string | null; surveyId?: string | null }) => {
      updateSearchParams((params) => {
        params.set('tab', 'assignments')
        params.delete('view')
        if (next.assignmentId) {
          params.set('assignmentId', next.assignmentId)
        } else {
          params.delete('assignmentId')
        }
        if (next.materialId) {
          params.set('materialId', next.materialId)
        } else {
          params.delete('materialId')
        }
        if (next.surveyId) {
          params.set('surveyId', next.surveyId)
        } else {
          params.delete('surveyId')
        }
      })
    },
    [updateSearchParams],
  )

  const handleSubmit = useCallback(async () => {
    await editorRef.current?.submit()
  }, [])

  const handleUnsubmit = useCallback(async () => {
    await editorRef.current?.unsubmit()
  }, [])

  // Determine if this is a first-time view (needs auto-show)
  const isFirstTimeView = selectedAssignment && (!selectedAssignment.doc || selectedAssignment.doc.viewed_at === null)

  // Auto-show instructions modal for unviewed assignments
  useEffect(() => {
    if (isFirstTimeView) {
      setShowInstructions(true)
    } else {
      setShowInstructions(false)
    }
  }, [isFirstTimeView])

  // Mark assignment as viewed locally when closing first-time instructions
  const markAsViewed = useCallback(() => {
    if (selectedAssignmentId) {
      const now = new Date().toISOString()
      setAssignments((prev) =>
        prev.map((a) => {
          if (a.id !== selectedAssignmentId) return a
          const updatedDoc = a.doc
            ? { ...a.doc, viewed_at: now }
            : {
                id: '',
                assignment_id: a.id,
                student_id: '',
                content: { type: 'doc', content: [] } as TiptapContent,
                repo_url: null,
                github_username: null,
                is_submitted: false,
                submitted_at: null,
                viewed_at: now,
                score_completion: null,
                score_thinking: null,
                score_workflow: null,
                feedback: null,
                teacher_feedback_draft: null,
                teacher_feedback_draft_updated_at: null,
                feedback_returned_at: null,
                ai_feedback_suggestion: null,
                ai_feedback_suggested_at: null,
                ai_feedback_model: null,
                teacher_cleared_at: null,
                graded_at: null,
                graded_by: null,
                returned_at: null,
                authenticity_score: null,
                authenticity_flags: null,
                created_at: now,
                updated_at: now,
              }
          return { ...a, doc: updatedDoc }
        })
      )
    }
  }, [selectedAssignmentId])

  const handleCloseInstructions = useCallback(() => {
    setShowInstructions(false)
    if (isFirstTimeView) {
      markAsViewed()
    }
  }, [isFirstTimeView, markAsViewed])

  return (
    <PageLayout className="h-full flex flex-col">
      {selectedAssignment ? (
        <PageActionBar
          primary={
            <div className="flex items-center gap-2">
              <Button size="sm" variant="secondary" onClick={() => setShowInstructions(true)}>
                Instructions
              </Button>
            </div>
          }
          trailing={
            !editorState.isSubmitted || editorState.canUnsubmit ? (
              <Button
                size="sm"
                variant={editorState.isSubmitted ? 'secondary' : 'primary'}
                onClick={editorState.isSubmitted ? handleUnsubmit : handleSubmit}
                disabled={editorState.submitting || (!editorState.isSubmitted && !editorState.canSubmit)}
              >
                {editorState.submitting
                  ? (editorState.isSubmitted ? 'Unsubmitting...' : 'Submitting...')
                  : (editorState.isSubmitted ? 'Unsubmit' : 'Submit')}
              </Button>
            ) : null
          }
        />
      ) : selectedMaterial ? (
        <PageActionBar
          primary={
            <Button size="sm" variant="secondary" onClick={() => navigate({ materialId: null })}>
              Back
            </Button>
          }
        />
      ) : null}
      <PageContent className="flex-1 min-h-0">
        <div
          ref={classworkRegionRef}
          role="region"
          aria-label="Classwork"
          tabIndex={-1}
          className={`min-w-0 h-full flex flex-col outline-none focus-visible:ring-foundation focus-visible:ring-focus focus-visible:ring-offset-foundation focus-visible:ring-offset-surface${view !== 'summary' ? ' workspace-entry' : ''}`}
        >
          {refreshing && (
            <RefreshingIndicator className="mb-2 px-0 py-0" />
          )}
          {classworkLoadError && hasCurrentClassroomSnapshot ? (
            <div
              role="alert"
              className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-md border border-danger bg-danger-bg px-3 py-2 text-sm text-danger"
            >
              <span>Classwork could not be refreshed. Showing the last loaded classwork.</span>
              <Button type="button" variant="secondary" size="sm" onClick={retryLoadAssignments}>
                Retry
              </Button>
            </div>
          ) : null}
          {!hasLoaded || loading || !hasCurrentClassroomData ? (
            <PageState kind="loading" title="Loading classwork" />
          ) : classworkLoadError && !hasCurrentClassroomSnapshot ? (
            <PageState
              kind="error"
              title="Classwork couldn't load"
              description="Pika couldn't load this classroom's classwork. Nothing was changed."
              action={<Button onClick={retryLoadAssignments}>Retry</Button>}
            />
          ) : view === 'summary' ? (
            <PageStack>
              {currentAssignments.length === 0 && currentMaterials.length === 0 && currentSurveys.length === 0 ? (
                <PageState
                  kind="empty"
                  title="No classwork yet"
                  description="When your teacher posts assignments, materials, or surveys, they will show up here."
                />
              ) : (
                <PageStack>
                  {classworkItems.map((item) => {
                    if (item.type === 'material') {
                      const material = item.material
                      return (
                        <button
                          key={material.id}
                          type="button"
                          data-testid="material-card"
                          onClick={() => navigate({ materialId: material.id })}
                          className="block w-full rounded-card border-0 bg-info-bg px-5 py-4 text-left transition-[background-color,box-shadow,transform] hover:-translate-y-px motion-reduce:transition-none motion-reduce:hover:translate-y-0 hover:bg-info-bg-hover hover:shadow-panel"
                        >
                          <div className="flex items-start justify-between gap-4">
                            <div className="min-w-0">
                              <h3 className="flex items-center gap-2 text-base font-semibold text-text-default">
                                <ClassworkTypeIcon type="material" /><span className="truncate">{material.title}</span>
                              </h3>
                              <p className="mt-1 text-sm text-primary">
                                Material
                              </p>
                            </div>
                            <span className="rounded-badge bg-info-bg px-2.5 py-1 text-xs font-semibold text-primary">
                              Posted
                            </span>
                          </div>
                        </button>
                      )
                    }

                    if (item.type === 'survey') {
                      const survey = item.survey
                      return (
                        <button
                          key={survey.id}
                          type="button"
                          data-testid="survey-card"
                          onClick={() => navigate({ surveyId: survey.id })}
                          className="block w-full rounded-card border-0 bg-surface-panel px-5 py-4 text-left transition-[background-color,box-shadow,transform] hover:-translate-y-px motion-reduce:transition-none motion-reduce:hover:translate-y-0 hover:bg-surface-accent hover:shadow-panel"
                        >
                          <div className="flex items-start justify-between gap-4">
                            <div className="min-w-0">
                              <h3 className="flex items-center gap-2 text-base font-semibold text-text-default">
                                <ClassworkTypeIcon type="survey" /><span className="truncate">{survey.title}</span>
                              </h3>
                              <p className="mt-1 text-sm text-primary">
                                Survey
                              </p>
                            </div>
                            <span className={`rounded-badge px-2.5 py-1 text-xs font-semibold ${getSurveyStatusBadgeClass(survey.status)}`}>
                              {survey.student_status === 'not_started'
                                ? getSurveyStatusLabel(survey.status)
                                : survey.student_status === 'can_update'
                                  ? 'Update'
                                  : survey.student_status === 'can_view_results'
                                    ? 'Results'
                                    : 'Done'}
                            </span>
                          </div>
                        </button>
                      )
                    }

                    const assignment = item.assignment
                    return (
                      <button
                        key={assignment.id}
                        type="button"
                        data-testid="assignment-card"
                        onClick={() => navigate({ assignmentId: assignment.id })}
                        className="block w-full rounded-card border-0 bg-surface-panel px-5 py-4 text-left transition-[background-color,box-shadow,transform] hover:-translate-y-px motion-reduce:transition-none motion-reduce:hover:translate-y-0 hover:bg-surface-accent hover:shadow-panel"
                      >
                        <div className="flex items-start justify-between gap-4">
                          <div className="min-w-0">
                            <h3 className="flex items-center gap-2 text-base font-semibold text-text-default">
                              <ClassworkTypeIcon type="assignment" /><span className="truncate">{assignment.title}</span>
                            </h3>
                            <p className="mt-1 text-sm text-text-muted">
                              {formatDueDate(assignment.due_at)}
                            </p>
                            <p className="mt-1 text-xs uppercase tracking-[0.16em] text-text-muted">
                              {formatAssignmentTiming(assignment.due_at, assignment.doc)}
                            </p>
                          </div>
                          <span className={getAssignmentStatusBadgeClass(assignment.status)}>
                            {getAssignmentStatusLabel(assignment.status)}
                          </span>
                        </div>
                      </button>
                    )
                  })}
                </PageStack>
              )}
              <StudentReturnedMarks classroomId={classroom.id} isActive={isActive} />
            </PageStack>
            ) : view === 'material' && selectedMaterial ? (
              <Card tone="panel" padding="lg">
                <div className="mb-4">
                  <p className="text-sm font-medium text-text-muted">Material</p>
                  <h2 className="mt-1 text-2xl font-semibold text-text-default">{selectedMaterial.title}</h2>
                </div>
                <RichTextViewer content={selectedMaterial.content} />
              </Card>
            ) : view === 'survey' && selectedSurvey ? (
              <StudentSurveyPanel
                surveyId={selectedSurvey.id}
                onCompleted={() => {
                  setSurveys((current) =>
                    current.map((survey) =>
                      survey.id === selectedSurvey.id
                        ? {
                            ...survey,
                            student_status: getStudentSurveyStatus(survey, true),
                          }
                        : survey
                    )
                  )
                }}
              />
            ) : !selectedAssignment ? (
              <EmptyState
                title="Assignment unavailable"
                description="That assignment is no longer available."
                tone="muted"
              />
            ) : (
              <StudentAssignmentEditor
                key={selectedAssignment.id}
                ref={editorRef}
                classroomId={classroom.id}
                assignmentId={selectedAssignment.id}
                variant="embedded"
                onExit={() => navigate({ assignmentId: null })}
                onStateChange={setEditorState}
              />
            )}
        </div>
      </PageContent>
      <ContentDialog
        isOpen={showInstructions && !!selectedAssignment}
        onClose={handleCloseInstructions}
        title="Instructions"
        subtitle={selectedAssignment?.title}
        maxWidth="max-w-4xl"
        showFooterClose={false}
      >
        {selectedAssignment?.instructions_markdown ? (
          <LimitedMarkdown content={selectedAssignment.instructions_markdown} />
        ) : selectedAssignment?.rich_instructions ? (
          <RichTextViewer content={selectedAssignment.rich_instructions} />
        ) : selectedAssignment?.description ? (
          <div className="text-sm text-text-muted whitespace-pre-wrap">
            {selectedAssignment.description}
          </div>
        ) : (
          <div className="text-sm text-text-muted">
            No assignment details provided.
          </div>
        )}
      </ContentDialog>
    </PageLayout>
  )
}
