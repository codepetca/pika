'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { hasRepoLightCommentBlock, repoLightCommentFormat, repoLightCommentSummary } from '@/lib/repolight-comment-summary'
import { fetchJSON, fetchJSONWithCache } from '@/lib/request-cache'
import { repoLightContextReplySchema, repoLightImportResultSchema, repoLightReportReplySchema, repoLightRunReplySchema, type RepoLightContextReply, type RepoLightReportReply, type RepoLightRunView } from '@/lib/validations/repolight'
import type { RepositoryFeedbackImportSession } from './useTeacherStudentWorkController'

type RecordState = {owner: string; targetOwner: string; context: RepoLightContextReply | null; busy: boolean; checking: boolean; error: string; draftNotice?: string; draftOutcome?: {runId:string; retry:boolean}}
type DraftRequest = {owner: string; runId: string}
type ReportRead = {key: string; reply?: RepoLightReportReply; error?: string}
type Admission = {owner: string; sourceKey: string; requestId: string; submitting: boolean}
const inProgress = (run: RepoLightRunView) => ['queued','submitting','running'].includes(run.status)
const message = (caught: unknown) => caught instanceof Error && !caught.message.startsWith('[') ? caught.message.replaceAll('_',' ') : 'Repository review is unavailable. Try refreshing its status.'
const post = (body: unknown): RequestInit => ({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})

export function useAssignmentRepoLight({classroomId,assignmentId,assignmentTitle,studentId,submittedAt,active,discover = false,paused,selectedRequirementId,beginImport,canDraft = true,draftAvailable = true}: {
  classroomId: string; assignmentId: string; studentId: string; active: boolean; discover?: boolean; paused: boolean; selectedRequirementId?: string
  assignmentTitle?: string; submittedAt?: string | null
  beginImport: () => RepositoryFeedbackImportSession
  canDraft?: boolean; draftAvailable?: boolean
}) {
  const targetOwner = JSON.stringify([classroomId,assignmentId,studentId,submittedAt ?? null])
  const owner = JSON.stringify([targetOwner,selectedRequirementId || null])
  const ownerRef = useRef(owner)
  const admission = useRef<Admission | null>(null)
  const appending = useRef<DraftRequest | null>(null)
  if (ownerRef.current !== owner) {
    ownerRef.current = owner
    admission.current = null
    appending.current = null
  }
  const beginImportRef = useRef(beginImport)
  beginImportRef.current = beginImport
  const generation = useRef(0)
  const alive = useRef(true)
  const access = useRef({active,paused})
  access.current = {active,paused}
  const boundSelection = useRef<DraftRequest | null>(null)
  const imports = useRef<{key:string;requestId:string} | null>(null)
  const [draftRequest,setDraftRequest] = useState<DraftRequest | null>(null)
  const pendingDraft = draftRequest?.owner === owner ? draftRequest : null
  useEffect(() => {setDraftRequest(previous => previous?.owner === owner ? previous : null)},[owner])
  const [refresh,setRefresh] = useState(0)
  const [reportRetry,setReportRetry] = useState(0)
  const [reportRead,setReportRead] = useState<ReportRead | null>(null)
  const [record,setRecord] = useState<RecordState>({owner,targetOwner,context:null,busy:false,checking:false,error:''})
  const current = record.owner === owner ? record : record.targetOwner === targetOwner ? {...record,owner,context:record.context ? {...record.context,run:null} : null,busy:false,checking:false,error:'',draftNotice:undefined,draftOutcome:undefined} : {owner,targetOwner,context:null,busy:false,checking:false,error:''}
  const run = current.context?.run ?? null
  const outcome = current.draftOutcome?.runId === run?.id ? current.draftOutcome : undefined
  const selectionRequired = current.context?.source.notice === 'repolight_requirement_required' && !selectedRequirementId
  const reportRunId = !selectionRequired && run?.status === 'completed' && run.sourceCurrent && run.reportAvailable ? run.id : null
  const reportKey = reportRunId ? JSON.stringify([owner,reportRunId,refresh,reportRetry]) : null
  const savedReport = reportRead?.key === reportKey ? reportRead : null
  const report = savedReport?.reply?.report
  const generated = useMemo(() => report ? repoLightCommentSummary(report, assignmentTitle) : null, [report,assignmentTitle])
  const chosen = current.context?.source.repositoryChoices.some(choice => choice.requirementId === selectedRequirementId)
  const resolved = current.context?.source.available || (current.context?.source.notice === 'repolight_requirement_required' && chosen)
  const canResumeSummary = Boolean(run?.canImport && reportRunId && draftAvailable && (!outcome || outcome.retry))
  const recoveryOnly = current.context?.state === 'access_required'
  const retryAction = recoveryOnly ? 'Add saved summary' : 'Analyze repository'
  const canRecoverSummary = Boolean(recoveryOnly && active && !paused && canDraft && !current.busy &&
    !current.checking && !current.error && !pendingDraft && canResumeSummary && !report?.alreadyImported &&
    (savedReport?.error || (savedReport?.reply?.run.canImport && generated?.summary)))
  const checkingSavedSummary = canResumeSummary && !savedReport && !pendingDraft && !current.error && !admission.current
  const canAnalyze = Boolean(active && !paused && !current.busy && !current.checking && current.context?.state === 'ready' &&
    resolved && !checkingSavedSummary && (!pendingDraft || current.error))
  const base = `/api/teacher/assignments/${assignmentId}/students/${studentId}/repolight/runs`
  const update = useCallback((value: Partial<RecordState>) => {
    setRecord(previous => ({...(previous.owner === owner ? previous : {owner,targetOwner,context:null,busy:false,checking:false,error:''}),...value,owner,targetOwner}))
  },[owner,targetOwner])

  useEffect(() => {alive.current = true;return () => {alive.current = false;generation.current += 1}},[])
  useEffect(() => {
    if (!active && !discover && !pendingDraft) return
    const cycle = ++generation.current
    let live = true
    let timer: ReturnType<typeof setTimeout> | undefined
    let delay = 2000
    const controller = new AbortController()
    const valid = () => live && alive.current && generation.current === cycle && ownerRef.current === owner
    const set = (value: Partial<RecordState>) => {if (valid()) setRecord(previous => ({...(previous.owner === owner ? previous : previous.targetOwner === targetOwner ? {...previous,context:previous.context ? {...previous.context,run:null} : null,busy:false,checking:false,error:'',draftNotice:undefined,draftOutcome:undefined} : {owner,targetOwner,context:null,busy:false,checking:false,error:''}),...value,owner,targetOwner}))}
    async function read(url: string) {
      return fetchJSONWithCache(`repolight:${owner}:${cycle}:${url}`,() => fetchJSON<unknown>(url,{init:{signal:controller.signal,cache:'no-store'},errorMessage:'Could not refresh repository review.'}),0)
    }
    async function poll(run: RepoLightRunView) {
      if (!valid()) return
      try {
        let next = repoLightRunReplySchema.parse(await read(`${base}/${run.id}`)).run
        if (next.id !== run.id) throw new Error('Repository analysis changed. Refresh its status.')
        if (!valid()) return
        if (next.canAdvance && (access.current.active || pendingDraft?.runId === next.id) && !access.current.paused) {
          next = repoLightRunReplySchema.parse(await fetchJSON(`${base}/${run.id}/advance`,{init:{...post({}),signal:controller.signal},errorMessage:'Could not advance repository analysis.'})).run
          if (next.id !== run.id) throw new Error('Repository analysis changed. Refresh its status.')
        }
        if (!valid()) return
        setRecord(previous => previous.owner === owner && previous.context ? {...previous,context:{...previous.context,run:next},error:''} : previous)
        if (inProgress(next)) {timer = setTimeout(() => {void poll(next)},delay);delay = Math.min(15000,Math.round(delay * 1.5))}
      } catch (caught) {set({error:message(caught)})}
    }
    async function load() {
      set({checking:true})
      try {
        const loadedContext = repoLightContextReplySchema.parse(await read(base))
        const selectedRunId = boundSelection.current?.owner === owner ? boundSelection.current.runId : undefined
        const trackedRunId = pendingDraft?.runId ?? (selectedRequirementId ? selectedRunId : undefined)
        let run = selectedRequirementId && !trackedRunId ? null : loadedContext.run
        if (trackedRunId && run?.id !== trackedRunId && valid()) {
          run = repoLightRunReplySchema.parse(await read(`${base}/${trackedRunId}`)).run
          if (run.id !== trackedRunId) throw new Error('Repository analysis changed. Refresh its status.')
        }
        set({context:{...loadedContext,run},error:'',busy:admission.current?.submitting ?? false})
        const selectionResolved = loadedContext.source.notice !== 'repolight_requirement_required' || Boolean(selectedRequirementId)
        if (active && selectionResolved && !paused && !pendingDraft && !admission.current?.submitting && valid() && run && inProgress(run)) {
          setDraftRequest({owner,runId:run.id})
          return
        }
        if ((active && selectionResolved || pendingDraft) && valid() && run && inProgress(run)) {
          const trackedRun = run
          timer = setTimeout(() => {void poll(trackedRun)},delay)
        }
      } catch (caught) {set({context:null,error:message(caught),busy:false})}
      finally {set({checking:false})}
    }
    void load()
    return () => {live = false;generation.current += 1;controller.abort();if (timer) clearTimeout(timer)}
  },[active,discover,paused,owner,targetOwner,base,refresh,selectedRequirementId,pendingDraft])

  // Recovery has no path to admission, even when the saved report needs a retry.
  function requestSummary(runId: string) {
    if (savedReport?.error) setReportRetry(value => value + 1)
    update({draftNotice:undefined,draftOutcome:undefined})
    setDraftRequest({owner,runId})
  }

  function recoverSummary() {
    if (ownerRef.current !== owner || !access.current.active || access.current.paused || !canRecoverSummary || !run) return
    requestSummary(run.id)
  }

  async function analyze() {
    if (ownerRef.current !== owner || !access.current.active || access.current.paused || !canAnalyze || admission.current?.submitting || !current.context) return
    if (pendingDraft) {
      setRefresh(value => value + 1)
      return
    }
    if (!admission.current && !current.error && run && canResumeSummary && !report?.alreadyImported &&
        (savedReport?.error || generated?.summary)) {
      requestSummary(run.id)
      return
    }
    const context = current.context
    const sourceKey = JSON.stringify(context.source)
    if (admission.current?.owner !== owner || admission.current.sourceKey !== sourceKey) {
      admission.current = {owner,sourceKey,requestId:crypto.randomUUID(),submitting:false}
    }
    const request = admission.current
    const valid = () => alive.current && ownerRef.current === owner && admission.current === request
    request.submitting = true
    generation.current += 1
    update({busy:true,error:'',draftNotice:undefined,draftOutcome:undefined})
    try {
      const requirementId = chosen ? selectedRequirementId : context.source.requirementId
      const payload = {requestId:request.requestId,...(requirementId ? {requirementId} : {})}
      const run = repoLightRunReplySchema.parse(await fetchJSON(base,{init:post(payload),errorMessage:'Could not start repository analysis. Try Analyze again to resume this request.'})).run
      if (!valid()) return
      admission.current = null
      boundSelection.current = {owner,runId:run.id}
      setDraftRequest({owner,runId:run.id})
      update({context:{...context,run},busy:false})
      setRefresh(value => value + 1)
    } catch (caught) {
      if (valid()) update({busy:false,error:message(caught)})
    } finally {
      request.submitting = false
    }
  }

  useEffect(() => {
    if (paused || (!active && !pendingDraft) || !reportRunId || !reportKey || current.busy || current.checking || current.error) return
    if (reportRead?.key === reportKey) return

    const controller = new AbortController()
    const key = reportKey
    async function loadSummary() {
      try {
        const reply = repoLightReportReplySchema.parse(await fetchJSON(`${base}/${reportRunId}/report?importReceipt=1`, {
          init: {signal:controller.signal,cache:'no-store',headers:{[repoLightCommentFormat.header]:repoLightCommentFormat.inline}},
          errorMessage: 'Could not load the repository summary.',
        }))
        if (controller.signal.aborted || ownerRef.current !== owner) return
        if (reply.run.id !== reportRunId || !reply.run.sourceCurrent) {
          setReportRead({key,error:'This report belongs to an earlier submission. Analyze the current repository.'})
          return
        }
        setReportRead({key,reply})
      } catch (caught) {
        if (!controller.signal.aborted && ownerRef.current === owner) setReportRead({key,error:message(caught)})
      }
    }

    void loadSummary()
    return () => controller.abort()
  },[active,paused,pendingDraft,reportRunId,reportKey,current.busy,current.checking,current.error,reportRead?.key,base,owner])

  const saveFeedback = useCallback(async (run: RepoLightRunView, report: RepoLightReportReply['report'], summary: NonNullable<ReturnType<typeof repoLightCommentSummary>['summary']>) => {
    const session = beginImportRef.current()
    const {scopeKey,text} = summary
    try {
      // Legacy feedback or a fresh grading suggestion can be visible before it
      // becomes part of the stored draft that the import endpoint appends to.
      if (session.hasUnstoredDraftText) return 'draft-not-saved'
      if (hasRepoLightCommentBlock(session.savedDraft, summary)) return 'present'
      const key = JSON.stringify([owner,run.id,report.reportDigest,scopeKey,text,session.expectedDocUpdatedAt])
      if (imports.current?.key !== key) imports.current = {key,requestId:crypto.randomUUID()}
      const reply = repoLightImportResultSchema.parse(await fetchJSON(`${base}/${run.id}/import`,{init:post({requestId:imports.current.requestId,scopeKey,expectedDocUpdatedAt:session.expectedDocUpdatedAt,expectedReportDigest:report.reportDigest,feedbackText:text}),errorMessage:'Could not add the repository summary.'}))
      if (!alive.current || ownerRef.current !== owner) throw new Error('The selected student or repository changed. Reopen their work before reconciling feedback.')
      session.accept(reply.doc)
      imports.current = null
      return 'added'
    } finally {session.finish()}
  },[base,owner])

  useEffect(() => {
    if (!pendingDraft || !run || run.id !== pendingDraft.runId || inProgress(run) || appending.current === pendingDraft) return
    const settle = (notice?: string, retry = false) => {
      if (!alive.current || ownerRef.current !== owner) return
      setDraftRequest(previous => previous === pendingDraft ? null : previous)
      update({draftNotice:notice,draftOutcome:{runId:pendingDraft.runId,retry}})
    }
    if (!run.reportAvailable) { settle(); return }
    if (!run.sourceCurrent || !run.canImport || !draftAvailable) {
      settle('Summary could not be added to this comment draft.')
      return
    }
    if (current.checking || current.error || !savedReport) return
    if (savedReport.error) {
      settle(`Analysis complete. Could not load the summary. Select ${retryAction} to retry.`, true)
      return
    }
    const reply = savedReport.reply
    if (!reply?.run.canImport) {
      settle('Summary could not be added to this comment draft.')
      return
    }
    if (reply.report.alreadyImported) {
      settle('Summary already added to Comments.')
      return
    }
    if (!generated?.summary) {
      settle(generated?.reason ?? undefined)
      return
    }

    if (paused || !canDraft) return
    appending.current = pendingDraft
    void saveFeedback(reply.run,reply.report,generated.summary).then(outcome => {
      if (appending.current !== pendingDraft) return
      if (outcome === 'draft-not-saved') settle(`Save the current comment text, then select ${retryAction} again.`, true)
      else settle(outcome === 'present' ? 'Summary already in the private comment draft.' : 'Summary added to the private comment draft.')
    }).catch(() => {
      if (appending.current === pendingDraft) settle(`Analysis complete. Could not confirm the summary was saved. Select ${retryAction} to retry.`, true)
    }).finally(() => {
      if (appending.current === pendingDraft) appending.current = null
    })
  },[pendingDraft,run,owner,paused,canDraft,draftAvailable,current.checking,current.error,savedReport,generated,saveFeedback,update,retryAction])

  return {...current,run,drafting:Boolean(pendingDraft),canAnalyze,analyze,canRecoverSummary,recoverSummary,refreshStatus:() => setRefresh(value => value + 1)}
}
