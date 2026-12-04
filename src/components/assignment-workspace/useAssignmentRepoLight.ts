'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { hasRepoLightCommentBlock, repoLightCommentFormat, repoLightCommentSummary } from '@/lib/repolight-comment-summary'
import { fetchJSON, fetchJSONWithCache } from '@/lib/request-cache'
import { repoLightContextReplySchema, repoLightImportResultSchema, repoLightReportReplySchema, repoLightRunReplySchema, type RepoLightContextReply, type RepoLightReportReply, type RepoLightRunView } from '@/lib/validations/repolight'
import type { RepositoryFeedbackImportSession } from './useTeacherStudentWorkController'

type RecordState = {owner: string; targetOwner: string; context: RepoLightContextReply | null; busy: boolean; checking: boolean; error: string; draftNotice?: string; draftOutcome?: {runId:string; retry:boolean}}
type DraftRequest = {owner: string; runId: string}
type Admission = {owner: string; sourceKey: string; requestId: string; submitting: boolean}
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
  const [record,setRecord] = useState<RecordState>({owner,targetOwner,context:null,busy:false,checking:false,error:''})
  const current = record.owner === owner ? record : record.targetOwner === targetOwner ? {...record,owner,context:record.context ? {...record.context,run:null} : null,busy:false,checking:false,error:'',draftNotice:undefined,draftOutcome:undefined} : {owner,targetOwner,context:null,busy:false,checking:false,error:''}
  const run = current.context?.run ?? null
  const outcome = current.draftOutcome?.runId === run?.id ? current.draftOutcome : undefined
  const selectionRequired = current.context?.source.notice === 'repolight_requirement_required' && !selectedRequirementId
  const canAddSummary = Boolean(run?.status === 'completed' && run.reportAvailable && run.sourceCurrent && run.canImport &&
    draftAvailable && !selectionRequired && !pendingDraft && (!outcome || outcome.retry))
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

  async function analyze() {
    const chosen = current.context?.source.repositoryChoices.some(choice => choice.requirementId === selectedRequirementId)
    const resolved = current.context?.source.available || (current.context?.source.notice === 'repolight_requirement_required' && chosen)
    if (ownerRef.current !== owner || !access.current.active || access.current.paused || pendingDraft || admission.current?.submitting || current.busy || current.checking || current.context?.state !== 'ready' || !resolved) return
    const sourceKey = JSON.stringify(current.context.source)
    if (admission.current?.owner !== owner || admission.current.sourceKey !== sourceKey) {
      admission.current = {owner,sourceKey,requestId:crypto.randomUUID(),submitting:false}
    }
    const request = admission.current
    const valid = () => alive.current && ownerRef.current === owner && admission.current === request
    request.submitting = true
    generation.current += 1
    update({busy:true,error:'',draftNotice:undefined,draftOutcome:undefined})
    try {
      const requirementId = chosen ? selectedRequirementId : current.context.source.requirementId
      const payload = {requestId:request.requestId,...(requirementId ? {requirementId} : {})}
      const run = repoLightRunReplySchema.parse(await fetchJSON(base,{init:post(payload),errorMessage:'Could not start repository analysis. Try Analyze again to resume this request.'})).run
      if (!valid()) return
      admission.current = null
      boundSelection.current = {owner,runId:run.id}
      setDraftRequest({owner,runId:run.id})
      update({context:{...current.context,run},busy:false})
      setRefresh(value => value + 1)
    } catch (caught) {
      if (valid()) update({busy:false,error:message(caught)})
    } finally {
      request.submitting = false
    }
  }

  function addSavedSummary() {
    if (ownerRef.current !== owner || !run || !canAddSummary || !access.current.active ||
        access.current.paused || pendingDraft || current.busy || current.checking || current.error || !canDraft) return
    update({draftNotice:undefined,draftOutcome:undefined})
    setDraftRequest({owner,runId:run.id})
  }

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
    const controller = new AbortController()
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
    if (paused || !canDraft || current.checking || current.error) return

    const requestedRunId = pendingDraft.runId
    async function addSummary() {
      try {
        const reply = repoLightReportReplySchema.parse(await fetchJSON(`${base}/${requestedRunId}/report`,{
          init:{signal:controller.signal,cache:'no-store',headers:{[repoLightCommentFormat.header]:repoLightCommentFormat.inline}},errorMessage:'Could not load the repository summary.',
        }))
        if (controller.signal.aborted || ownerRef.current !== owner || access.current.paused || appending.current === pendingDraft) return
        if (reply.run.id !== requestedRunId || !reply.run.sourceCurrent || !reply.run.canImport) {
          settle('Summary could not be added to this comment draft.')
          return
        }
        const {summary,reason} = repoLightCommentSummary(reply.report, assignmentTitle)
        if (!summary) { settle(reason ?? undefined); return }
        appending.current = pendingDraft
        const outcome = await saveFeedback(reply.run,reply.report,summary)
        if (appending.current !== pendingDraft) return
        if (outcome === 'draft-not-saved') settle('Save the current comment text before adding the repository summary.', true)
        else settle(outcome === 'present' ? 'Summary already in the private comment draft.' : 'Summary added to the private comment draft.')
      } catch {
        if (!controller.signal.aborted || appending.current === pendingDraft) {
          settle('Could not confirm the comment draft update. Check Comments and retry.', true)
        }
      } finally {
        if (appending.current === pendingDraft) appending.current = null
      }
    }
    void addSummary()
    return () => controller.abort()
  },[pendingDraft,run,owner,base,paused,canDraft,draftAvailable,current.checking,current.error,saveFeedback,update,assignmentTitle])

  return {...current,run,drafting:Boolean(pendingDraft),canAddSummary,shouldRetrySummary:outcome?.retry === true,
    analyze,addSavedSummary,refreshStatus:() => setRefresh(value => value + 1)}
}
