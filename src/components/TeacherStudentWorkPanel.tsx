'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { FolderGit2, Image as ImageIcon, Link2 } from 'lucide-react'
import { Button, ContentDialog, FormField, PageState, Select } from '@/ui'
import { RichTextViewer } from '@/components/editor'
import { AssignmentRepositoryReport } from '@/components/assignment-workspace/AssignmentRepositoryReport'
import { useAssignmentRepoLight } from '@/components/assignment-workspace/useAssignmentRepoLight'
import { TeacherWorkInspector } from '@/components/assignment-workspace/TeacherWorkInspector'
import { useTeacherStudentWorkController } from '@/components/assignment-workspace/useTeacherStudentWorkController'
import { TeacherWorkspaceSplit } from '@/components/teacher-work-surface/TeacherWorkspaceSplit'
import {
  DEFAULT_REQUIREMENT_LABELS,
  getSubmissionRequirementCompletion,
  submissionArtifactsToAssignmentArtifacts,
} from '@/lib/assignment-submission-requirements'
import { summarizeArtifactUrl, type AssignmentArtifact } from '@/lib/assignment-artifacts'
import {
  ASSIGNMENT_GRADING_LAYOUT,
  clampAssignmentWorkspacePaneLayout,
  type AssignmentSplitPaneView,
  type AssignmentWorkspaceMode,
  type AssignmentWorkspacePaneLayout,
} from '@/lib/assignment-grading-layout'
import { countCharacters, hasRenderableContent, isEmpty } from '@/lib/tiptap-content'
import { formatRelativeDateTimeInToronto } from '@/lib/timezone'
import type { InspectorSectionId } from '@/components/assignment-workspace/types'
import type { AssignmentSubmissionArtifact, AssignmentSubmissionRequirement } from '@/types'

function repositoryNotice(notice: string) {
  const labels: Record<string,string> = {
    repolight_requirement_required:'Choose a submitted repository.',
    repolight_requirement_unavailable:'The selected repository is unavailable.',
    repolight_repository_required:'A submitted GitHub repository is required.',
    repolight_source_read_only:'This submission is read-only.',
    repolight_source_unavailable:'The submitted repository is unavailable.',
    repolight_period_invalid:'Review the assignment dates before analyzing.',
  }
  return labels[notice] || 'Repository source is unavailable. Refresh its status.'
}

interface TeacherStudentWorkPanelProps {
  classroomId: string
  assignmentId: string
  studentId: string
  refreshKey?: number
  mode?: AssignmentWorkspaceMode | 'workspace'
  classPane?: ReactNode
  /** Classwork owns the stable table split; this panel supplies its selected inspector. */
  workspaceInspectorOnly?: boolean
  splitPaneView?: AssignmentSplitPaneView
  studentHeader?: ReactNode
  inspectorCollapsed?: boolean
  inspectorWidth?: number
  totalWidth?: number
  onLayoutChange?: (
    next:
      | AssignmentWorkspacePaneLayout
      | ((current: AssignmentWorkspacePaneLayout) => AssignmentWorkspacePaneLayout),
  ) => void
  onLoadingStateChange?: (loading: boolean) => void
  onWorkReadStateChange?: (state: TeacherAssignmentWorkReadState) => void
  inspectorEditMode?: boolean
  onDetailsMetaChange?: (meta: { studentName: string; characterCount: number } | null) => void
  onGradeTemplateChange?: (template: TeacherAssignmentGradeTemplate | null) => void
  mutationsDisabled?: boolean
  onGradePersistenceStateChange?: (state: TeacherAssignmentGradePersistenceState) => void
  highlightedInspectorSections?: readonly InspectorSectionId[]
}

export interface TeacherAssignmentWorkReadState {
  classroomId: string
  assignmentId: string
  studentId: string
  writesPaused: boolean
}

export interface TeacherAssignmentGradePersistenceState {
  hasPendingChanges: boolean
  isSaving: boolean
}

export interface TeacherAssignmentGradeTemplate {
  assignmentId: string
  studentId: string
  scoreCompletion: string
  scoreThinking: string
  scoreWorkflow: string
  feedbackDraft: string
  gradeMode: 'draft' | 'graded'
  expectedDocUpdatedAt: string | null
}

function RequiredSubmissionsList({
  artifacts,
  rawArtifacts,
  requirements,
}: {
  artifacts: AssignmentArtifact[]
  rawArtifacts: AssignmentSubmissionArtifact[]
  requirements: AssignmentSubmissionRequirement[]
}) {
  function getArtifactFallbackLabel(artifact: AssignmentArtifact) {
    if (artifact.type === 'repo') return 'Repo link'
    if (artifact.type === 'image') return 'Image'
    return 'Link'
  }

  function getArtifactKindLabel(artifact: AssignmentArtifact) {
    if (artifact.type === 'repo') return 'Repo'
    if (artifact.type === 'image') return 'Image'
    return 'Link'
  }

  function getArtifactTitle(artifact: AssignmentArtifact) {
    return artifact.title?.trim() || getArtifactFallbackLabel(artifact)
  }

  function getRequirementTitle(requirement: AssignmentSubmissionRequirement) {
    return requirement.label?.trim() || DEFAULT_REQUIREMENT_LABELS[requirement.type]
  }

  function isRequiredSubmissionArtifact(artifact: AssignmentArtifact) {
    return artifact.is_required_submission === true
  }

  function SubmittedArtifactIcon({ artifact }: { artifact: AssignmentArtifact }) {
    const className = [
      'h-4 w-4',
      isRequiredSubmissionArtifact(artifact) ? 'text-primary' : 'text-text-muted',
    ].join(' ')
    if (artifact.type === 'repo') return <FolderGit2 className={className} aria-hidden="true" />
    if (artifact.type === 'image') return <ImageIcon className={className} aria-hidden="true" />
    return <Link2 className={className} aria-hidden="true" />
  }

  function RequirementIcon({ requirement }: { requirement: AssignmentSubmissionRequirement }) {
    const className = 'h-4 w-4 text-text-muted'
    if (requirement.type === 'repo_link') return <FolderGit2 className={className} aria-hidden="true" />
    if (requirement.type === 'image') return <ImageIcon className={className} aria-hidden="true" />
    return <Link2 className={className} aria-hidden="true" />
  }

  const completion = getSubmissionRequirementCompletion(requirements, rawArtifacts)
  const artifactByRequirementId = new Map(
    artifacts
      .filter((artifact) => artifact.requirement_id)
      .map((artifact) => [artifact.requirement_id, artifact] as const),
  )
  const renderedRequirementIds = new Set<string>()
  const cards: ReactNode[] = completion.items.flatMap((item) => {
    const artifact = artifactByRequirementId.get(item.requirement.id)
    if (artifact) {
      renderedRequirementIds.add(item.requirement.id)
      return [renderSubmittedArtifactCard(artifact, item.requirement.id)]
    }
    renderedRequirementIds.add(item.requirement.id)
    return [
      <div
        key={`missing:${item.requirement.id}`}
        className="overflow-hidden rounded-md border border-dashed border-border-strong bg-surface"
      >
        <div className="flex min-w-0 items-start gap-2 px-3 py-2">
          <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-dashed border-border-strong bg-surface-2">
            <RequirementIcon requirement={item.requirement} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="truncate text-xs font-medium text-text-default">
              {getRequirementTitle(item.requirement)}
            </div>
            <div className="truncate text-xs text-text-muted">
              Missing
            </div>
          </div>
        </div>
      </div>,
    ]
  })

  for (const artifact of artifacts) {
    if (artifact.requirement_id && renderedRequirementIds.has(artifact.requirement_id)) continue
    cards.push(renderSubmittedArtifactCard(artifact, `${artifact.url}:${cards.length}`))
  }

  if (cards.length === 0) return null

  function renderSubmittedArtifactCard(artifact: AssignmentArtifact, key: string) {
    const isRequiredSubmission = isRequiredSubmissionArtifact(artifact)

    return (
      <a
        key={key}
        href={artifact.url}
        target="_blank"
        rel="noopener noreferrer"
        className={[
          'group overflow-hidden rounded-md border hover:bg-surface-hover',
          isRequiredSubmission ? 'border-transparent bg-info-bg' : 'border-border bg-surface-2',
        ].join(' ')}
      >
        {artifact.type === 'image' ? (
          <div
            className="h-28 border-b border-border bg-surface bg-contain bg-center bg-no-repeat"
            style={{ backgroundImage: `url("${encodeURI(artifact.url)}")` }}
          />
        ) : null}
        <div className="flex min-w-0 items-start gap-2 px-3 py-2">
          <span className={[
            'mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border',
            isRequiredSubmission
              ? 'border-transparent bg-surface'
              : 'border-border bg-surface',
          ].join(' ')}>
            <SubmittedArtifactIcon artifact={artifact} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="truncate text-xs font-medium text-text-default">
              {getArtifactTitle(artifact)}
            </div>
            <div className="truncate text-xs text-text-muted group-hover:text-text-default">
              {getArtifactKindLabel(artifact)} . {summarizeArtifactUrl(artifact.url)}
            </div>
          </div>
        </div>
      </a>
    )
  }

  return (
    <div className="shrink-0 border-t border-border bg-surface px-4 py-3">
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-text-muted">
        Attachments
      </h3>
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {cards}
      </div>
    </div>
  )
}

function AssignmentWorkspacePaneFrame({
  header,
  children,
}: {
  header?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      {header ? (
        <div className="shrink-0 border-b border-border bg-surface px-3 py-2">
          {header}
        </div>
      ) : null}
      <div className="min-h-0 flex-1 overflow-hidden">
        {children}
      </div>
    </div>
  )
}

export function TeacherStudentWorkPanel({
  classroomId,
  assignmentId,
  studentId,
  refreshKey = 0,
  mode = 'details',
  classPane,
  workspaceInspectorOnly = false,
  splitPaneView = 'students-grading',
  studentHeader,
  inspectorCollapsed = false,
  inspectorWidth = ASSIGNMENT_GRADING_LAYOUT.defaultInspectorWidth,
  totalWidth = 0,
  onLayoutChange,
  onLoadingStateChange,
  onWorkReadStateChange,
  inspectorEditMode = false,
  onDetailsMetaChange,
  onGradeTemplateChange,
  mutationsDisabled = false,
  onGradePersistenceStateChange,
  highlightedInspectorSections = [],
}: TeacherStudentWorkPanelProps) {
  const {
    data,
    error,
    loading,
    readState,
    hasMatchingOwner,
    writesPaused,
    retryStudentWork,
    showInitialSpinner,
    historyEntries,
    historyLoading,
    historyError,
    previewEntry,
    previewContent,
    previewChange,
    isPreviewLocked,
    scoreCompletion,
    scoreThinking,
    scoreWorkflow,
    feedbackDraft,
    hasFreshAIDraft,
    gradeMode,
    gradeSaving,
    showDraftAutosavedNotice,
    gradeError,
    feedbackReturning,
    repositoryImporting,
    canImportRepositoryFeedback,
    beginRepositoryFeedbackImport,
    feedbackEntries,
    totalScore,
    totalPercent,
    expandedSections,
    visibleSections,
    setScoreCompletion,
    setScoreThinking,
    setScoreWorkflow,
    setFeedbackDraft,
    handlePreviewHover,
    handlePreviewLock,
    handleExitPreview,
    handleHistoryMouseLeave,
    handleAIDraftAcknowledge,
    toggleSection,
    collapseAllSections,
    toggleSectionVisibility,
    handleReturnFeedback,
    handleSetGradeMode,
  } = useTeacherStudentWorkController({
    classroomId,
    assignmentId,
    studentId,
    refreshKey,
    onLoadingStateChange,
    mutationsDisabled,
    onGradePersistenceStateChange,
  })
  useEffect(() => {
    onWorkReadStateChange?.({ classroomId, assignmentId, studentId, writesPaused })
  }, [classroomId, assignmentId, studentId, writesPaused, onWorkReadStateChange])
  const repositoryOwner = JSON.stringify([classroomId,assignmentId,studentId])
  const [reportDialogOwner,setReportDialogOwner] = useState<string | null>(null)
  const [repositoryChoice,setRepositoryChoice] = useState<{owner:string;requirementId:string} | null>(null)
  const selectedRequirementId = repositoryChoice?.owner === repositoryOwner ? repositoryChoice.requirementId : undefined
  const repositoryCandidate = Boolean(hasMatchingOwner && data && (
    data.submission_artifacts?.some(artifact => artifact.type === 'repo_link' && /^https:\/\/github\.com\//i.test(artifact.url || '')) ||
    /^https:\/\/github\.com\//i.test(data.doc?.repo_url || data.repo_target?.submittedRepoUrl || '')
  ))
  const assignmentTitle = hasMatchingOwner ? data?.assignment.title : undefined
  const repository = useAssignmentRepoLight({classroomId,assignmentId,assignmentTitle,studentId,active:expandedSections.includes('repository') && Boolean(hasMatchingOwner && data),discover:Boolean(hasMatchingOwner && data && !repositoryCandidate),paused:mutationsDisabled || writesPaused || repositoryImporting,selectedRequirementId,beginImport:beginRepositoryFeedbackImport,
    canDraft:canImportRepositoryFeedback,draftAvailable:Boolean(data?.doc && !data.doc.returned_at && !data.doc.feedback_returned_at)})
  const repositoryReview = (repositoryCandidate || repository.run || repository.error) ? <div className="space-y-3">
    {!repository.context ? (!repository.error && <p role="status" className="text-xs text-text-muted">Loading repository review…</p>) : repository.context.state !== 'ready' ? <p className="text-xs text-text-muted">{repository.context?.state === 'disabled' ? 'Repository analysis is disabled.' : repository.context?.state === 'not_configured' ? 'Repository analysis is not configured.' : repository.context?.state === 'access_required' ? 'Repository analysis requires an eligible plan or trial.' : 'Repository review is unavailable.'}</p> : <>
      {repository.context.source.repositoryChoices.length > 1 && repository.context.source.notice === 'repolight_requirement_required' && <FormField label="Repository source" hint="Choose the submitted repository to analyze."><Select value={selectedRequirementId || ''} disabled={repository.busy || repository.drafting || repositoryImporting || writesPaused} onChange={event => {setReportDialogOwner(null);setRepositoryChoice({owner:repositoryOwner,requirementId:event.target.value})}} options={[{value:'',label:'Choose a repository',disabled:true},...repository.context.source.repositoryChoices.map(choice => ({value:choice.requirementId,label:`${choice.label} · ${choice.repositoryUrl}`}))]} /></FormField>}
      {repository.context.source.repositoryUrl && <p className="break-all text-xs text-text-muted">{repository.context.source.repositoryUrl}</p>}
      {repository.context.source.notice && <p className="text-xs text-text-muted">{repositoryNotice(repository.context.source.notice)}</p>}
      {repository.context.source.periodDefaulted && <p className="text-xs text-text-muted">The analysis period defaults to the last 60 local dates.</p>}
      <p className="text-xs text-text-muted">{repository.context.source.githubUsername ? `Requested username: ${repository.context.source.githubUsername}` : 'No username supplied; repository overview.'}</p>
      <div className="flex flex-wrap gap-2"><Button size="sm" variant="secondary" disabled={repository.busy || repository.drafting || repository.checking || mutationsDisabled || writesPaused || !(repository.context.source.available || (repository.context.source.notice === 'repolight_requirement_required' && repository.context.source.repositoryChoices.some(choice => choice.requirementId === selectedRequirementId)))} onClick={() => {void repository.analyze()}}>Analyze repository</Button>
        <span className="self-center text-xs text-text-muted">Adds a matching summary to the private comment draft.</span>
      </div>
    </>}
    {repository.run && <p role="status" className="text-xs text-text-muted">Analysis {repository.run.status}{repository.run.errorCode ? ` · ${repository.run.errorCode.replaceAll('_',' ')}` : ''}{repository.run.nextRetryAt ? ` · retry after ${repository.run.nextRetryAt}` : ''}</p>}
    {repository.draftNotice && <p role="status" className="text-xs text-text-muted">{repository.draftNotice}</p>}
    {repository.drafting && repository.run?.status === 'completed' && <p role="status" className="text-xs text-text-muted">Adding summary when the comment draft is ready…</p>}
    {repository.run?.reportAvailable && <Button size="sm" variant="secondary" disabled={repository.busy || !hasMatchingOwner} onClick={() => {setReportDialogOwner(repositoryOwner);void repository.openReport()}}>View report</Button>}
    {repository.error && <p role="alert" className="text-xs text-danger">{repository.error}</p>}
    {repository.error && <Button size="sm" variant="ghost" disabled={repository.busy || !hasMatchingOwner} onClick={repository.refreshStatus}>Refresh repository status</Button>}
    <ContentDialog isOpen={reportDialogOwner === repositoryOwner} onClose={() => setReportDialogOwner(null)} title="Repository report">
      {repository.report ? <AssignmentRepositoryReport bundle={repository.report.bundle} assignmentTitle={assignmentTitle} assignmentDates={repository.report.assignmentDates} assignmentSummary={repository.report.assignmentSummary} canImport={Boolean(repository.run?.canImport && repository.run.sourceCurrent && repository.reportCanImport && canImportRepositoryFeedback && !repository.drafting && !repository.busy && !repository.checking && !repository.error)} importChecking={repository.checking || repository.busy || repository.drafting} onImportFeedback={repository.importFeedback} isFeedbackImported={repository.isFeedbackImported} importing={repositoryImporting} importError={repository.error || (repository.run && !repository.run.sourceCurrent ? 'This report belongs to an older submission. Analyze the current source before importing.' : !canImportRepositoryFeedback && !repositoryImporting ? 'Wait for your draft to save before adding feedback. Returned or changed work must be reviewed first.' : undefined)} /> : repository.reportError ? <PageState compact kind="error" title="Could not load repository report" description={repository.reportError} action={<Button size="sm" onClick={() => {void repository.openReport()}}>Try again</Button>} /> : <PageState compact kind="loading" title="Loading repository report" />}
    </ContentDialog>
  </div> : undefined
  const workRegionRef = useRef<HTMLDivElement>(null)
  const previousInspectorEditModeRef = useRef(inspectorEditMode)
  const layoutMode: AssignmentWorkspaceMode =
    mode === 'workspace'
      ? splitPaneView === 'content-grading'
        ? 'details'
        : 'overview'
      : mode
  const layout = useMemo(
    () =>
      clampAssignmentWorkspacePaneLayout(
        {
          inspectorCollapsed,
          inspectorWidth,
        },
        layoutMode,
        { totalWidth },
      ),
    [inspectorCollapsed, inspectorWidth, layoutMode, totalWidth],
  )

  const updateLayout = useCallback(
    (
      next:
        | AssignmentWorkspacePaneLayout
        | ((current: AssignmentWorkspacePaneLayout) => AssignmentWorkspacePaneLayout),
    ) => {
      onLayoutChange?.(next)
    },
    [onLayoutChange],
  )

  useEffect(() => {
    if (!previousInspectorEditModeRef.current && inspectorEditMode) {
      collapseAllSections()
    }
    previousInspectorEditModeRef.current = inspectorEditMode
  }, [collapseAllSections, inspectorEditMode])

  useEffect(() => {
    const hasStudentContentPane = mode !== 'overview' && (
      mode !== 'workspace' || splitPaneView !== 'students-grading'
    )
    if (!hasStudentContentPane || showInitialSpinner || readState === 'unavailable' || !hasMatchingOwner || !data) {
      onDetailsMetaChange?.(null)
      return
    }

    const nextDisplayContent = previewContent || data.doc?.content
    const nextCharacterCount =
      nextDisplayContent && !isEmpty(nextDisplayContent)
        ? countCharacters(nextDisplayContent)
        : 0
    const nextStudentDisplayName = data.student.name?.trim() || data.student.email

    onDetailsMetaChange?.({
      studentName: nextStudentDisplayName,
      characterCount: nextCharacterCount,
    })
  }, [data, hasMatchingOwner, readState, mode, onDetailsMetaChange, previewContent, showInitialSpinner, splitPaneView])

  useEffect(() => {
    return () => onGradeTemplateChange?.(null)
  }, [onGradeTemplateChange])

  useEffect(() => {
    const shouldReportGradeTemplate = (mode === 'overview' || mode === 'workspace')
    if (!shouldReportGradeTemplate || showInitialSpinner || writesPaused || !data || data.student.id !== studentId || data.assignment.id !== assignmentId) {
      onGradeTemplateChange?.(null)
      return
    }

    onGradeTemplateChange?.({
      assignmentId,
      studentId,
      scoreCompletion,
      scoreThinking,
      scoreWorkflow,
      feedbackDraft,
      gradeMode,
      expectedDocUpdatedAt: data.doc?.updated_at ?? null,
    })
  }, [
    assignmentId,
    data,
    writesPaused,
    feedbackDraft,
    gradeMode,
    mode,
    onGradeTemplateChange,
    scoreCompletion,
    scoreThinking,
    scoreWorkflow,
    showInitialSpinner,
    studentId,
  ])

  const renderWorkRegion = (content: ReactNode) => (
    <div ref={workRegionRef} role="region" aria-label="Student work" tabIndex={-1}
      className="flex h-full min-h-0 flex-1 flex-col focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset motion-reduce:[&_svg]:animate-none">
      {content}
    </div>
  )
  const retryAction = <Button onClick={() => {
    workRegionRef.current?.focus({ preventScroll: true })
    void retryStudentWork()
  }}>Try again</Button>
  const canRetainWork = !!data && readState !== 'unavailable'
    && (hasMatchingOwner || (loading && !error))

  if (!canRetainWork) {
    if (readState === 'unavailable') {
      return renderWorkRegion(<PageState kind="forbidden" title="Student work unavailable" description="This work cannot be opened right now." compact />)
    }
    if (readState === 'transient') {
      return renderWorkRegion(<PageState kind="error" title="Could not load student work" description="Try again to load this student's work." action={retryAction} compact />)
    }
    return renderWorkRegion(<PageState kind="loading" title="Loading student work" compact />)
  }

  const refreshNotice = !hasMatchingOwner || readState !== 'ready' ? (
    <div
      role={readState === 'pending' ? 'status' : 'alert'}
      aria-label="Student work refresh"
      className="flex shrink-0 flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm text-text-muted"
    >
      <span>{!hasMatchingOwner
        ? 'Loading selected student work. Previous student work is shown until loading finishes.'
        : readState === 'pending'
        ? 'Refreshing student work. Saving is paused.'
        : readState === 'conflict'
          ? 'Student work changed. Your draft is kept here. Saving is paused.'
          : 'Could not refresh student work. Your draft is kept here. Saving is paused.'}</span>
      {readState === 'transient' ? retryAction : null}
    </div>
  ) : null

  const displayContent = previewContent || data.doc?.content
  const submissionRequirements = data.assignment.submission_requirements || []
  const rawSubmissionArtifacts = data.submission_artifacts || []
  const submittedArtifacts = submissionArtifactsToAssignmentArtifacts(
    rawSubmissionArtifacts,
    submissionRequirements,
  )
  const hasRequiredSubmissionCards = submissionRequirements.length > 0 || submittedArtifacts.length > 0
  const inspector = (
    <div className="flex h-full min-h-0 flex-col">
      {refreshNotice}
      <TeacherWorkInspector
        data={data}
        historyEntries={historyEntries}
        historyLoading={historyLoading}
        historyError={historyError}
        previewEntry={previewEntry}
        onEntryClick={handlePreviewLock}
        onEntryHover={handlePreviewHover}
        onHistoryMouseLeave={handleHistoryMouseLeave}
        isPreviewLocked={isPreviewLocked}
        onExitPreview={handleExitPreview}
        scoreCompletion={scoreCompletion}
        setScoreCompletion={setScoreCompletion}
        scoreThinking={scoreThinking}
        setScoreThinking={setScoreThinking}
        scoreWorkflow={scoreWorkflow}
        setScoreWorkflow={setScoreWorkflow}
        totalPercent={totalPercent}
        totalScore={totalScore}
        feedbackEntries={feedbackEntries}
        feedbackDraft={feedbackDraft}
        hasFreshAIDraft={hasFreshAIDraft}
        setFeedbackDraft={setFeedbackDraft}
        onAIDraftAcknowledge={handleAIDraftAcknowledge}
        gradeMode={gradeMode}
        gradeError={gradeError}
        feedbackReturning={feedbackReturning}
        gradeSaving={gradeSaving}
        mutationsDisabled={mutationsDisabled || !hasMatchingOwner}
        writeActionsDisabled={writesPaused}
        repositoryImporting={repositoryImporting}
        repositoryReview={repositoryReview}
        showDraftAutosavedNotice={showDraftAutosavedNotice}
        highlightedSections={highlightedInspectorSections}
        expandedSections={expandedSections}
        visibleSections={visibleSections}
        editMode={inspectorEditMode}
        onToggleSection={toggleSection}
        onToggleSectionVisibility={toggleSectionVisibility}
        handleReturnFeedback={handleReturnFeedback}
        handleSetGradeMode={handleSetGradeMode}
      />
    </div>
  )

  const workPane = (
    <div className="flex h-full min-h-0 flex-col">
      {previewEntry && (
        <div
          data-testid="individual-content-header"
          className="border-b border-border bg-surface px-4 py-2 text-sm"
        >
          <div className="text-xs font-medium text-primary">
            Previewing save from{' '}
            {formatRelativeDateTimeInToronto(previewEntry.created_at)}
          </div>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-auto scrollbar-hover">
        {displayContent && hasRenderableContent(displayContent) ? (
          <RichTextViewer
            content={displayContent}
            fillHeight
            chrome="flush"
            historyPreviewMode={previewEntry ? (isPreviewLocked ? 'locked' : 'focused') : 'current'}
            historyPreviewChange={previewChange}
          />
        ) : !hasRequiredSubmissionCards ? (
          <div className="flex h-32 items-center justify-center text-text-muted">
            No work submitted yet
          </div>
        ) : null}
        <RequiredSubmissionsList
          artifacts={submittedArtifacts}
          rawArtifacts={rawSubmissionArtifacts}
          requirements={submissionRequirements}
        />
      </div>
    </div>
  )

  if (mode === 'overview') {
    return renderWorkRegion(inspector)
  }

  if (mode === 'workspace') {
    const primaryPane = splitPaneView === 'content-grading'
      ? workPane
      : classPane ?? workPane
    const inspectorPane = inspector
    const primaryHeader = splitPaneView === 'content-grading' ? studentHeader : undefined
    const primaryMinPx = splitPaneView === 'content-grading'
      ? ASSIGNMENT_GRADING_LAYOUT.detailsPrimaryMinPx
      : ASSIGNMENT_GRADING_LAYOUT.overviewPrimaryMinPx
    const dividerLabel = splitPaneView === 'students-grading'
      ? 'Resize students and grading panes'
      : 'Resize content and grading panes'

    return renderWorkRegion(
      <TeacherWorkspaceSplit
        className="h-full flex-1"
        splitVariant="gapped"
        animateInspector
        primaryCollapsed={workspaceInspectorOnly}
        primaryClassName="min-h-0 rounded-lg bg-surface"
        inspectorClassName="min-h-0 rounded-lg bg-surface"
        inspectorCollapsed={layout.inspectorCollapsed}
        inspectorWidth={layout.inspectorWidth}
        minInspectorPx={ASSIGNMENT_GRADING_LAYOUT.inspectorMinPx}
        minPrimaryPx={primaryMinPx}
        onInspectorCollapsedChange={(collapsed) => {
          updateLayout((current) => ({
            ...current,
            inspectorCollapsed: collapsed,
          }))
        }}
        onInspectorWidthChange={(nextInspectorWidth) => {
          updateLayout((current) => ({
            ...current,
            inspectorCollapsed: false,
            inspectorWidth: nextInspectorWidth,
          }))
        }}
        dividerLabel={dividerLabel}
        primary={workspaceInspectorOnly ? null : (
          <AssignmentWorkspacePaneFrame header={primaryHeader}>
            {primaryPane}
          </AssignmentWorkspacePaneFrame>
        )}
        inspector={
          <AssignmentWorkspacePaneFrame>
            {inspectorPane}
          </AssignmentWorkspacePaneFrame>
        }
      />
    )
  }

  return renderWorkRegion(
    <TeacherWorkspaceSplit
      className="flex-1"
      splitVariant="gapped"
      primaryClassName={`flex min-h-0 flex-col rounded-lg bg-surface ${
        previewEntry ? 'outline outline-2 outline-primary outline-offset-[-2px]' : ''
      }`}
      inspectorClassName="flex min-h-0 flex-col rounded-lg bg-surface"
      inspectorCollapsed={layout.inspectorCollapsed}
      inspectorWidth={layout.inspectorWidth}
      minInspectorPx={ASSIGNMENT_GRADING_LAYOUT.inspectorMinPx}
      minPrimaryPx={ASSIGNMENT_GRADING_LAYOUT.detailsPrimaryMinPx}
      onInspectorCollapsedChange={(collapsed) => {
        updateLayout((current) => ({
          ...current,
          inspectorCollapsed: collapsed,
        }))
      }}
      onInspectorWidthChange={(nextInspectorWidth) => {
        updateLayout((current) => ({
          ...current,
          inspectorCollapsed: false,
          inspectorWidth: nextInspectorWidth,
        }))
      }}
      dividerLabel="Resize content and grading panes"
      primary={workPane}
      inspector={inspector}
    />
  )
}
