'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { hasRepoLightCommentBlock, repoLightCommentSummary } from '@/lib/repolight-comment-summary'
import { fetchJSON, fetchJSONWithCache } from '@/lib/request-cache'
import { repoLightContextReplySchema, repoLightImportResultSchema, repoLightReportReplySchema, repoLightRunReplySchema, type RepoLightContextReply, type RepoLightReportReply, type RepoLightRunView } from '@/lib/validations/repolight'
import type { RepositoryFeedbackImportSession } from './useTeacherStudentWorkController'

type RecordState = {owner: string; targetOwner: string; context: RepoLightContextReply | null; busy: boolean; checking: boolean; error: string; draftNotice?: string}
type DraftRequest = {owner: string; runId: string}
type ReportView = DraftRequest & {report: RepoLightReportReply['report'] | null; loading: boolean; canImport?: boolean; error: string}
type Admission = {owner: string; sourceKey: string; requestId: string; submitting: boolean}
const previewKey = (owner: string, report: RepoLightReportReply['report'] | null, scopeKey: string) =>
  JSON.stringify([owner,report?.bundle.bundleRef,report?.reportDigest,scopeKey])
const inProgress = (run: RepoLightRunView) => ['queued','submitting','running'].includes(run.status)
const message = (caught: unknown) => caught instanceof Error && !caught.message.startsWith('[') ? caught.message.replaceAll('_',' ') : 'Repository review is unavailable. Try refreshing its status.'
const post = (body: unknown): RequestInit => ({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})

export function useAssignmentRepoLight({classroomId,assignmentId,assignmentTitle,studentId,active,discover = false,paused,selectedRequirementId,beginImport,canDraft = true,draftAvailable = true}: {
  classroomId: string; assignmentId: string; studentId: string; active: boolean; discover?: boolean; paused: boolean; selectedRequirementId?: string
  assignmentTitle?: string
  beginImport: () => RepositoryFeedbackImportSession
  canDraft?: boolean; draftAvailable?: boolean
}) {
  const targetOwner = JSON.stringify([classroomId,assignmentId,studentId])
  const owner = JSON.stringify([classroomId,assignmentId,studentId,selectedRequirementId || null])
  const ownerRef = useRef(owner)
  const admission = useRef<Admission | null>(null)
  const appending = useRef<DraftRequest | null>(null)
  const reportRead = useRef<symbol | null>(null)
  if (ownerRef.current !== owner) {
    ownerRef.current = owner
    admission.current = null
    appending.current = null
    reportRead.current = null
  }
  const beginImportRef = useRef(beginImport)
  beginImportRef.current = beginImport
  const generation = useRef(0)
  const alive = useRef(true)
  const access = useRef({active,paused})
  access.current = {active,paused}
  const boundSelection = useRef<string | null>(null)
  const imports = useRef<{key:string;requestId:string} | null>(null)
  const [importedPreviews,setImportedPreviews] = useState<Record<string,string[]>>({})
  const [draftRequest,setDraftRequest] = useState<DraftRequest | null>(null)
  const pendingDraft = draftRequest?.owner === owner ? draftRequest : null
  useEffect(() => {setDraftRequest(previous => previous?.owner === owner ? previous : null)},[owner])
  const [reportView,setReportView] = useState<ReportView | null>(null)
  const [refresh,setRefresh] = useState(0)
  const [record,setRecord] = useState<RecordState>({owner,targetOwner,context:null,busy:false,checking:false,error:''})
  const current = record.owner === owner ? record : record.targetOwner === targetOwner ? {...record,owner,context:record.context ? {...record.context,run:null} : null,busy:false,checking:false,error:'',draftNotice:undefined} : {owner,targetOwner,context:null,busy:false,checking:false,error:''}
  const run = current.context?.run ?? null
  const viewer = reportView?.owner === owner ? reportView : null
  const reportChanged = Boolean(viewer && run && viewer.runId !== run.id)
  const report = reportChanged ? null : viewer?.report ?? null
  const reportCanImport = Boolean(report && viewer?.canImport)
  const reportError = reportChanged ? 'Repository report changed. Open the current report.' : viewer?.error ?? ''
  const busy = current.busy || Boolean(viewer?.loading && !reportChanged)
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
    const set = (value: Partial<RecordState>) => {if (valid()) setRecord(previous => ({...(previous.owner === owner ? previous : previous.targetOwner === targetOwner ? {...previous,context:previous.context ? {...previous.context,run:null} : null,busy:false,checking:false,error:'',draftNotice:undefined} : {owner,targetOwner,context:null,busy:false,checking:false,error:''}),...value,owner,targetOwner}))}
    async function read(url: string) {
      return fetchJSONWithCache(`repolight:${owner}:${cycle}:${url}`,() => fetchJSON<unknown>(url,{init:{signal:controller.signal,cache:'no-store'},errorMessage:'Could not refresh repository review.'}),0)
    }
    async function poll(run: RepoLightRunView) {
      if (!valid()) return
      try {
        let next = repoLightRunReplySchema.parse(await read(`${base}/${run.id}`)).run
        if (next.id !== run.id) throw new Error('Repository run changed. Reopen its review.')
        if (!valid()) return
        if (next.canAdvance && (access.current.active || pendingDraft?.runId === next.id) && !access.current.paused) {
          next = repoLightRunReplySchema.parse(await fetchJSON(`${base}/${run.id}/advance`,{init:{...post({}),signal:controller.signal},errorMessage:'Could not advance repository analysis.'})).run
          if (next.id !== run.id) throw new Error('Repository run changed. Reopen its review.')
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
        let run = selectedRequirementId && boundSelection.current !== owner ? null : loadedContext.run
        if (pendingDraft && run?.id !== pendingDraft.runId && valid()) {
          run = repoLightRunReplySchema.parse(await read(`${base}/${pendingDraft.runId}`)).run
          if (run.id !== pendingDraft.runId) throw new Error('Repository run changed. Reopen its review.')
        }
        set({context:{...loadedContext,run},error:'',busy:admission.current?.submitting ?? false})
        if ((active || pendingDraft) && valid() && run && inProgress(run)) {
          const trackedRun = run
          timer = setTimeout(() => {void poll(trackedRun)},delay)
        }
      } catch (caught) {set({context:null,error:message(caught),busy:false})}
      finally {set({checking:false})}
    }
    void load()
    return () => {live = false;generation.current += 1;controller.abort();if (timer) clearTimeout(timer)}
  },[active,discover,paused,owner,targetOwner,base,refresh,selectedRequirementId,pendingDraft])

  async function analyze() {
    const chosen = current.context?.source.repositoryChoices.some(choice => choice.requirementId === selectedRequirementId)
    const resolved = current.context?.source.available || (current.context?.source.notice === 'repolight_requirement_required' && chosen)
    if (ownerRef.current !== owner || !access.current.active || access.current.paused || pendingDraft || admission.current?.submitting || busy || current.checking || current.context?.state !== 'ready' || !resolved) return
    const sourceKey = JSON.stringify(current.context.source)
    if (admission.current?.owner !== owner || admission.current.sourceKey !== sourceKey) {
      admission.current = {owner,sourceKey,requestId:crypto.randomUUID(),submitting:false}
    }
    const request = admission.current
    const valid = () => alive.current && ownerRef.current === owner && admission.current === request
    request.submitting = true
    generation.current += 1
    setReportView(null)
    update({busy:true,error:'',draftNotice:undefined})
    try {
      const requirementId = chosen ? selectedRequirementId : current.context.source.requirementId
      const payload = {requestId:request.requestId,...(requirementId ? {requirementId} : {})}
      const run = repoLightRunReplySchema.parse(await fetchJSON(base,{init:post(payload),errorMessage:'Could not start repository analysis. Try Analyze again to resume this request.'})).run
      if (!valid()) return
      admission.current = null
      boundSelection.current = owner
      setDraftRequest({owner,runId:run.id})
      update({context:{...current.context,run},busy:false})
      setRefresh(value => value + 1)
    } catch (caught) {
      if (valid()) update({busy:false,error:message(caught)})
    } finally {
      request.submitting = false
    }
  }

  async function openReport() {
    if (ownerRef.current !== owner || !run?.reportAvailable || !access.current.active ||
        current.busy || reportRead.current && !reportChanged) return
    const request = Symbol()
    reportRead.current = request
    const valid = () => alive.current && ownerRef.current === owner && reportRead.current === request
    const attempt = {owner,runId:run.id,report:null,loading:true,error:''}
    setReportView(attempt)
    try {
      const reply = repoLightReportReplySchema.parse(await fetchJSONWithCache(`repolight:${owner}:report:${run.id}`,() => fetchJSON(`${base}/${run.id}/report`,{init:{cache:'no-store'},errorMessage:'Could not load repository report.'}),0))
      if (!valid()) return
      if (reply.run.id !== run.id) throw new Error('Repository report changed. Open the current report.')
      setReportView({...attempt,loading:false,report:reply.report,canImport:reply.run.canImport && reply.run.sourceCurrent})
    } catch (caught) {
      if (valid()) setReportView({...attempt,loading:false,error:message(caught)})
    } finally {
      if (reportRead.current === request) reportRead.current = null
    }
  }

  const isFeedbackImported = (scopeKey: string,text: string) =>
    importedPreviews[previewKey(owner,report,scopeKey)]?.includes(text) ?? false

  const saveFeedback = useCallback(async (run: RepoLightRunView, report: RepoLightReportReply['report'], scopeKey: string, text: string, automatic = false) => {
    const acceptedPreviewKey = previewKey(owner,report,scopeKey)
    if (importedPreviews[acceptedPreviewKey]?.includes(text)) return 'present'
    const remember = () => setImportedPreviews(previous => ({...previous,[acceptedPreviewKey]:[...(previous[acceptedPreviewKey] || []),text]}))
    const session = beginImportRef.current()
    try {
      // Legacy feedback or a fresh grading suggestion can be visible before it
      // becomes part of the stored draft that the import endpoint appends to.
      if (session.hasUnstoredDraftText) return 'draft-not-saved'
      if (automatic && hasRepoLightCommentBlock(session.savedDraft, text)) {
        remember()
        return 'present'
      }
      const key = JSON.stringify([owner,run.id,report.reportDigest,scopeKey,text,session.expectedDocUpdatedAt])
      if (imports.current?.key !== key) imports.current = {key,requestId:crypto.randomUUID()}
      const reply = repoLightImportResultSchema.parse(await fetchJSON(`${base}/${run.id}/import`,{init:post({requestId:imports.current.requestId,scopeKey,expectedDocUpdatedAt:session.expectedDocUpdatedAt,expectedReportDigest:report.reportDigest,feedbackText:text}),errorMessage:'Could not add repository feedback. Your reviewed text is kept; retry to reconcile.'}))
      if (!alive.current || ownerRef.current !== owner) throw new Error('The selected student or repository changed. Reopen their work before reconciling feedback.')
      session.accept(reply.doc)
      remember()
      imports.current = null
      return 'added'
    } finally {session.finish()}
  },[base,importedPreviews,owner])

  async function importFeedback(scopeKey: string,text: string) {
    if (ownerRef.current !== owner || !access.current.active || access.current.paused || pendingDraft || current.checking || current.error || !run?.canImport || !run.sourceCurrent || !report || !reportCanImport) throw new Error('This report is stale or unavailable for feedback import.')
    if (await saveFeedback(run,report,scopeKey,text) === 'draft-not-saved') throw new Error('Save the current comment text before adding repository feedback.')
  }

  useEffect(() => {
    if (!pendingDraft || !run || run.id !== pendingDraft.runId || inProgress(run) || appending.current === pendingDraft) return
    const controller = new AbortController()
    const settle = (notice?: string) => {
      if (!alive.current || ownerRef.current !== owner) return
      setDraftRequest(previous => previous === pendingDraft ? null : previous)
      update({draftNotice:notice})
    }
    if (!run.reportAvailable) { settle(); return }
    if (!run.sourceCurrent || !run.canImport || !draftAvailable) {
      settle('Summary could not be added to this comment draft.')
      return
    }
    if (paused || !canDraft || current.checking || current.error) return

    const requestedRunId = pendingDraft.runId
    async function addSummary() {
      try {
        const reply = repoLightReportReplySchema.parse(await fetchJSON(`${base}/${requestedRunId}/report`,{
          init:{signal:controller.signal,cache:'no-store'},errorMessage:'Could not load the repository summary.',
        }))
        if (controller.signal.aborted || ownerRef.current !== owner || access.current.paused || appending.current === pendingDraft) return
        if (reply.run.id !== requestedRunId || !reply.run.sourceCurrent || !reply.run.canImport) {
          settle('Summary could not be added to this comment draft.')
          return
        }
        const {summary,reason} = repoLightCommentSummary(reply.report, assignmentTitle)
        if (!summary) { settle(`${reason} View the report for details.`); return }
        appending.current = pendingDraft
        const outcome = await saveFeedback(reply.run,reply.report,summary.scopeKey,summary.text,true)
        if (appending.current !== pendingDraft) return
        if (outcome === 'draft-not-saved') settle('Save the current comment text before adding the repository summary.')
        else settle(outcome === 'present' ? 'Summary already in the private comment draft.' : 'Summary added to the private comment draft.')
      } catch {
        if (!controller.signal.aborted || appending.current === pendingDraft) {
          settle('Could not confirm the comment draft update. Review the report before retrying.')
        }
      } finally {
        if (appending.current === pendingDraft) appending.current = null
      }
    }
    void addSummary()
    return () => controller.abort()
  },[pendingDraft,run,owner,base,paused,canDraft,draftAvailable,current.checking,current.error,saveFeedback,update,assignmentTitle])

  return {...current,run,busy,report,reportCanImport,reportError,drafting:Boolean(pendingDraft),analyze,openReport,importFeedback,isFeedbackImported,refreshStatus:() => setRefresh(value => value + 1)}
}
