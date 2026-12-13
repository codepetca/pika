import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useAssignmentRepoLight } from '@/components/assignment-workspace/useAssignmentRepoLight'
import { repoLightCommentFormat } from '@/lib/repolight-comment-summary'
import wireFixture from '../unit/repolight/fixture.json'

const reportPath = '/report?importReceipt=1'
const runId = '11111111-1111-4111-8111-111111111111'
const source = {available:true,repositoryUrl:'https://github.com/sample-student/sky-hop',githubUsername:null,usernameProvenance:'none',requirementId:null,period:null,periodDefaulted:true,notice:null}
const run = {id:runId,status:'completed',sourceCurrent:true,canAdvance:false,canImport:true,reportAvailable:true,errorCode:null,nextRetryAt:null}
const reply = (payload: unknown,ok = true) => ({ok,json:async()=>payload})
const contributorId = 'github-sample-student'
const summary = {scopeKey:`contributor:${contributorId}`,text:'Record a small checkpoint earlier.',rulesVersion:'1.0.0'}
const matchedBundle = {...wireFixture.bundle,selection:{status:'matched',requestedGithubLogin:'sample-student',contributorId,notice:null}}
const summaryReport = (alreadyImported?: true) => reply({run,report:{reportDigest:'a'.repeat(64),bundle:matchedBundle,assignmentSummary:summary,alreadyImported}})
const importReceipt = () => reply({imported:true,replayed:false,doc:{id:'22222222-2222-4222-8222-222222222222',assignment_id:'33333333-3333-4333-8333-333333333333',student_id:'44444444-4444-4444-8444-444444444444',updated_at:'2026-10-24T11:00:00Z',teacher_feedback_draft:`Teacher note.\n\n${summary.text}`,teacher_feedback_draft_updated_at:'2026-10-24T11:00:00Z'}})
function Harness({studentId = 'student-1',submittedAt,active = true,discover = false,paused = false,selectedRequirementId,savedDraft = '',accept = vi.fn(),finish = vi.fn()}: {studentId?:string;submittedAt?:string;active?:boolean;discover?:boolean;paused?:boolean;selectedRequirementId?:string;savedDraft?:string;accept?:ReturnType<typeof vi.fn>;finish?:ReturnType<typeof vi.fn>}) {
  const state = useAssignmentRepoLight({classroomId:'classroom-1',assignmentId:'assignment-1',studentId,submittedAt,active,discover,paused,selectedRequirementId,beginImport:()=>({expectedDocUpdatedAt:'2026-10-24T10:00:00Z',savedDraft,hasUnstoredDraftText:false,accept,finish})})
  return <div><span>{state.context?.state || 'unread'}</span><span>{state.run?.status}</span><span role="status">{state.error}</span><span>{state.draftNotice}</span><button disabled={!state.canAnalyze} onClick={()=>{void state.analyze()}}>Analyze</button></div>
}
afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks();vi.useRealTimers()})

describe('useAssignmentRepoLight',()=>{
  it('reads only after disclosure, restores persisted runs and keeps admission IDs stable on uncertain retry',async()=>{
    let attempts = 0
    const fetchMock = vi.fn(async (url:string,options?:RequestInit)=>{
      if (options?.method === 'POST') {attempts += 1;return reply(attempts === 1 ? {error:'connection_uncertain'} : {run},attempts !== 1)}
      return reply({state:'ready',source,run:null})
    })
    vi.stubGlobal('fetch',fetchMock)
    const {rerender} = render(<Harness active={false} />)
    expect(fetchMock).not.toHaveBeenCalled()
    rerender(<Harness />)
    await screen.findByText('ready')
    fireEvent.click(screen.getByText('Analyze'))
    await screen.findByText('connection uncertain')
    fireEvent.click(screen.getByText('Analyze'))
    await waitFor(()=>expect(attempts).toBe(2))
    const posts = fetchMock.mock.calls.filter(([,options])=>options?.method === 'POST').map(([,options])=>JSON.parse(String(options?.body)))
    expect(posts[0].requestId).toBe(posts[1].requestId)
    expect(posts[0]).not.toHaveProperty('githubUsername')
  })

  it('discovers a saved run without advancing it until the section is open',async()=>{
    vi.useFakeTimers({toFake:['setTimeout','clearTimeout']})
    const running = {...run,status:'running',canAdvance:true,reportAvailable:false,canImport:false}
    const fetchMock = vi.fn(async(url:string)=>reply(url.endsWith('/runs') ? {state:'disabled',source,run:running} : {run:running}))
    vi.stubGlobal('fetch',fetchMock)
    await act(async()=>{render(<Harness active={false} discover />)})
    expect(screen.getByText('running')).toBeInTheDocument()
    await act(async()=>{await vi.advanceTimersByTimeAsync(30000)})
    expect(fetchMock.mock.calls).toHaveLength(1)
  })

  it('keeps advancing the requested run after Repository closes and leaves a stale report out of Comments',async()=>{
    vi.useFakeTimers({toFake:['setTimeout','clearTimeout']})
    const running = {...run,status:'running',canImport:false,reportAvailable:false}
    const stale = {...run,status:'stale',sourceCurrent:false,canImport:false}
    const accept = vi.fn()
    let admit!: (value:ReturnType<typeof reply>) => void
    const admission = new Promise<ReturnType<typeof reply>>(resolve=>{admit=resolve})
    let fetchedActive = 0
    const fetchMock = vi.fn(async(url:string,options?:RequestInit)=>{
      if (url.endsWith('/runs')) return options?.method === 'POST' ? admission : reply({state:'ready',source,run:null})
      return reply({run:fetchedActive++ > 0 ? stale : running})
    })
    vi.stubGlobal('fetch',fetchMock)
    let rerender!: ReturnType<typeof render>['rerender']
    await act(async()=>{rerender=render(<Harness accept={accept} />).rerender})
    await act(async()=>{fireEvent.click(screen.getByText('Analyze'))})
    await act(async()=>{rerender(<Harness active={false} accept={accept} />)})
    await act(async()=>{admit(reply({run:running}))})
    await act(async()=>{await vi.advanceTimersByTimeAsync(5000)})
    expect(screen.getByText('Summary could not be added to this comment draft.')).toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([url])=>url.endsWith('/import'))).toBe(false)
    expect(accept).not.toHaveBeenCalled()
  })

  it('reconciles an in-flight append even while that write pauses the inspector',async()=>{
    let finishImport!: (result:ReturnType<typeof reply>) => void
    let started = false
    const accept = vi.fn()
    const fetchMock = vi.fn(async(url:string,options?:RequestInit)=>{
      if (url.endsWith('/runs')) {
        if (options?.method === 'POST') {started=true;return reply({run})}
        return reply({state:'ready',source,run:started ? run : null})
      }
      if (url.endsWith(reportPath)) return summaryReport()
      return new Promise<ReturnType<typeof reply>>(resolve=>{finishImport=resolve})
    })
    vi.stubGlobal('fetch',fetchMock)
    const {rerender} = render(<Harness accept={accept} />)
    await screen.findByText('ready')
    fireEvent.click(screen.getByText('Analyze'))
    await waitFor(()=>expect(finishImport).toBeTypeOf('function'))
    rerender(<Harness accept={accept} paused />)
    await act(async()=>{finishImport(importReceipt())})
    await screen.findByText('Summary added to the private comment draft.')
    expect(accept).toHaveBeenCalledTimes(1)
  })

  it('does not append again after a lost acknowledgement and a reload of the saved draft',async()=>{
    const contributorId = 'github-sample-student'
    const bundle = {...wireFixture.bundle,selection:{status:'matched',requestedGithubLogin:'sample-student',contributorId,notice:null}}
    const summary = {scopeKey:`contributor:${contributorId}`,text:'Sky Hop Jam\n\n• 1 commit across 1 day\n\nOct 5 · release\nOct 5  █  1\nOct 5 · due',rulesVersion:'1.0.0'}
    let reopened = false
    let analyses = 0
    let draft = 'Teacher note.'
    const fetchMock = vi.fn(async(url:string,options?:RequestInit)=>{
      if (url.endsWith('/runs')) {
        if (options?.method === 'POST') {
          analyses += 1
          return reply({run})
        }
        return reply({state:'ready',source,run:analyses ? run : null})
      }
      if (url.endsWith(reportPath)) {
        const assignmentSummary = !reopened ? summary : {
          ...summary, text:'Sky Hop Jam\n\n• 1 commit across 1 day\n\nOct 5  █  1  . Start  . Due', legacyText:summary.text,
        }
        return reply({run,report:{reportDigest:'a'.repeat(64),bundle,assignmentSummary}})
      }
      draft += `\n\n${summary.text}`
      throw new TypeError('Lost response')
    })
    vi.stubGlobal('fetch',fetchMock)
    const original = render(<Harness savedDraft={draft} />)
    await screen.findByText('ready')
    fireEvent.click(screen.getByText('Analyze'))
    await screen.findByText('Analysis complete. Could not confirm the summary was saved. Select Analyze repository to retry.')
    original.unmount()
    reopened = true
    render(<Harness savedDraft={draft} />)
    await waitFor(()=>expect(screen.getByText('Analyze')).toBeEnabled())
    fireEvent.click(screen.getByText('Analyze'))
    await screen.findByText('Summary already in the private comment draft.')
    expect(draft).toBe(`Teacher note.\n\n${summary.text}`)
    const headers = fetchMock.mock.calls.filter(([url])=>url.endsWith(reportPath)).map(([,options])=>new Headers(options?.headers).get(repoLightCommentFormat.header))
    expect(analyses).toBe(1)
    expect(headers.length).toBeGreaterThanOrEqual(2)
    expect(new Set(headers)).toEqual(new Set([repoLightCommentFormat.inline]))
    expect(fetchMock.mock.calls.filter(([url])=>url.endsWith('/import'))).toHaveLength(1)
  })

  it('retries the summary for the same run with the same import ID after a lost acknowledgement',async()=>{
    const accept = vi.fn(),finish = vi.fn()
    let imports = 0
    let started = false
    const fetchMock = vi.fn(async (url:string,_options?:RequestInit)=>{
      if (url.endsWith('/import')) {
        if (++imports === 1) throw new TypeError('Lost response')
        return importReceipt()
      }
      if (url.endsWith(reportPath)) return summaryReport()
      if (_options?.method === 'POST') { started = true; return reply({run}) }
      return reply({state:'ready',source,run:started ? run : null})
    })
    vi.stubGlobal('fetch',fetchMock)
    render(<Harness accept={accept} finish={finish} />)
    await screen.findByText('ready')
    fireEvent.click(screen.getByText('Analyze'))
    await screen.findByText('Analysis complete. Could not confirm the summary was saved. Select Analyze repository to retry.')
    fireEvent.click(screen.getByText('Analyze'))
    await screen.findByText('Summary added to the private comment draft.')
    const posts = fetchMock.mock.calls.filter(([url])=>url.endsWith('/import')).map(([,options])=>JSON.parse(String(options?.body)))
    expect(posts).toHaveLength(2)
    expect(posts[0]).toMatchObject({scopeKey:summary.scopeKey,expectedDocUpdatedAt:'2026-10-24T10:00:00Z',expectedReportDigest:'a'.repeat(64),feedbackText:summary.text})
    expect(posts[0].requestId).toBe(posts[1].requestId)
    expect(fetchMock.mock.calls.filter(([url, options])=>url.endsWith('/runs') && options?.method === 'POST')).toHaveLength(1)
    expect(accept).toHaveBeenCalledTimes(1)
    expect(finish).toHaveBeenCalledTimes(2)
  })

  it('adds a saved summary on request after returning to a completed run without starting another analysis',async()=>{
    const request = vi.fn(async (url:string,_options?:RequestInit)=>{
      if (url.endsWith('/import')) return importReceipt()
      if (url.endsWith(reportPath)) return summaryReport()
      return reply({state:'ready',source,run})
    })
    vi.stubGlobal('fetch',request)
    const accept = vi.fn()
    render(<Harness savedDraft="Teacher note." accept={accept} />)
    await waitFor(()=>expect(screen.getByText('Analyze')).toBeEnabled())
    expect(request.mock.calls.every(([url,options])=>
      (url.endsWith('/runs') || url.endsWith(reportPath)) && options?.method !== 'POST')).toBe(true)
    fireEvent.click(screen.getByText('Analyze'))
    await screen.findByText('Summary added to the private comment draft.')
    expect(accept).toHaveBeenCalledOnce()
    expect(request.mock.calls.filter(([,options])=>options?.method === 'POST').map(([url])=>url.split('/').at(-1))).toEqual(['import'])
  })

  it('ignores an old owner response and permits safe refreshes during write suspension',async()=>{
    let release: ((value:unknown)=>void) | undefined
    const fetchMock = vi.fn(async (url:string)=>url.includes('student-1') ? new Promise(resolve=>{release = resolve}) : reply({state:'not_configured',source,run:null}))
    vi.stubGlobal('fetch',fetchMock)
    const {rerender,unmount} = render(<Harness />)
    await waitFor(()=>expect(release).toBeTypeOf('function'))
    rerender(<Harness studentId="student-2" />)
    await screen.findByText('not_configured')
    await act(async()=>{release!(reply({state:'ready',source,run}))})
    expect(screen.queryByText('completed')).not.toBeInTheDocument()
    vi.useFakeTimers({toFake:['setTimeout','clearTimeout']})
    rerender(<Harness studentId="student-2" paused />)
    await act(async()=>{await vi.advanceTimersByTimeAsync(60000)})
    expect(screen.getByText('not_configured')).toBeInTheDocument()
    unmount()
  })

  it('advances at most once per poll cycle and backs off until unmount',async()=>{
    vi.useFakeTimers({toFake:['setTimeout','clearTimeout']})
    let advances = 0
    const running = {...run,status:'running',canAdvance:true,reportAvailable:false,canImport:false}
    const fetchMock = vi.fn(async (url:string)=>{
      if (url.endsWith('/advance')) {advances += 1;return reply({run:{...running,canAdvance:false}})}
      return reply(url.endsWith('/runs') ? {state:'ready',source,run:running} : {run:running})
    })
    vi.stubGlobal('fetch',fetchMock)
    let mounted: ReturnType<typeof render>
    await act(async()=>{mounted = render(<Harness />)})
    expect(advances).toBe(0)
    await act(async()=>{await vi.advanceTimersByTimeAsync(2000)})
    expect(advances).toBe(1)
    await act(async()=>{await vi.advanceTimersByTimeAsync(1999)})
    expect(advances).toBe(1)
    mounted!.unmount()
    const count = fetchMock.mock.calls.length
    await act(async()=>{await vi.advanceTimersByTimeAsync(60000)})
    expect(fetchMock).toHaveBeenCalledTimes(count)
  })
  it('requires an explicit artifact choice and binds uncertain admission retries to that choice',async()=>{
    const choice = '55555555-5555-4555-8555-555555555555'
    const choices = [{requirementId:'66666666-6666-4666-8666-666666666666',repositoryUrl:'https://github.com/fixture/first',label:'First repo'},{requirementId:choice,repositoryUrl:'https://github.com/fixture/second',label:'Second repo'}]
    let attempts = 0
    const fetchMock = vi.fn(async(_url:string,options?:RequestInit)=>{
      if (options?.method === 'POST') {attempts += 1;return reply(attempts === 1 ? {error:'connection_uncertain'} : {run},attempts !== 1)}
      return reply({state:'ready',source:{...source,available:false,notice:'repolight_requirement_required',repositoryChoices:choices},run:null})
    })
    vi.stubGlobal('fetch',fetchMock)
    const {rerender} = render(<Harness />)
    await screen.findByText('ready')
    fireEvent.click(screen.getByText('Analyze'))
    expect(attempts).toBe(0)
    rerender(<Harness selectedRequirementId={choice} />)
    await screen.findByText('ready')
    fireEvent.click(screen.getByText('Analyze'))
    await screen.findByText('connection uncertain')
    fireEvent.click(screen.getByText('Analyze'))
    await waitFor(()=>expect(attempts).toBe(2))
    const posts = fetchMock.mock.calls.filter(([,options])=>options?.method === 'POST').map(([,options])=>JSON.parse(String(options?.body)))
    expect(posts[0].requirementId).toBe(choice)
    expect(posts[0].requestId).toBe(posts[1].requestId)
  })

  it('drops a summary response from the formerly selected repository',async()=>{
    let release: ((value:unknown)=>void) | undefined
    let started = false
    const fetchMock = vi.fn(async(url:string,options?:RequestInit)=>{
      if (url.endsWith(reportPath)) return new Promise(resolve=>{release = resolve})
      if (options?.method === 'POST') {started = true; return reply({run})}
      return reply({state:'ready',source,run:started ? run : null})
    })
    vi.stubGlobal('fetch',fetchMock)
    const {rerender} = render(<Harness />)
    await waitFor(()=>expect(screen.getByText('Analyze')).toBeEnabled())
    fireEvent.click(screen.getByText('Analyze'))
    await waitFor(()=>expect(release).toBeTypeOf('function'))
    rerender(<Harness selectedRequirementId="55555555-5555-4555-8555-555555555555" />)
    await act(async()=>{release!(summaryReport())})
    expect(fetchMock.mock.calls.some(([url])=>url.endsWith('/import'))).toBe(false)
    expect(screen.queryByText('completed')).not.toBeInTheDocument()
  })

  it('starts a new analysis when a saved report was already imported and the draft was edited', async()=>{
    const replacement = {...run,id:'11111111-1111-4111-8111-111111111112',status:'failed',reportAvailable:false,canImport:false}
    let release!: (value:ReturnType<typeof reply>) => void
    const pendingReport = new Promise<ReturnType<typeof reply>>(resolve => { release = resolve })
    const request = vi.fn(async(url:string,options?:RequestInit) => {
      if (url.endsWith(reportPath)) return pendingReport
      return options?.method === 'POST' ? reply({run:replacement}) : reply({state:'ready',source,run})
    })
    vi.stubGlobal('fetch',request)
    render(<Harness savedDraft="Teacher edited the summary." />)
    await screen.findByText('completed')
    const analyze = screen.getByText('Analyze')
    expect(analyze).toBeDisabled()
    fireEvent.click(analyze)
    expect(request.mock.calls.some(([,options])=>options?.method === 'POST')).toBe(false)
    await act(async()=>release(summaryReport(true)))
    expect(analyze).toBeEnabled()
    fireEvent.click(analyze)
    await screen.findByText('failed')
    expect(request.mock.calls.filter(([,options])=>options?.method === 'POST').map(([url])=>url.split('/').at(-1))).toEqual(['runs'])
  })

  it('keeps a saved-summary retry tied to the chosen repository when another analysis becomes latest',async()=>{
    const choice = '55555555-5555-4555-8555-555555555555'
    const scopedSource = {...source,available:false,notice:'repolight_requirement_required',
      repositoryChoices:[{requirementId:choice,repositoryUrl:source.repositoryUrl,label:'Selected repo'}]}
    let latestRun = run
    let summaryReads = 0
    const request = vi.fn(async(url:string,options?:RequestInit)=>{
      if (url.endsWith('/runs')) return options?.method === 'POST'
        ? reply({run}) : reply({state:'ready',source:scopedSource,run:latestRun})
      if (url.endsWith(reportPath)) return ++summaryReads === 1
        ? reply({error:'Unavailable'},false) : summaryReport()
      if (url.endsWith('/import')) return importReceipt()
      return reply({run})
    })
    vi.stubGlobal('fetch',request)
    const accept = vi.fn()
    const {rerender} = render(<Harness selectedRequirementId={choice} accept={accept} />)
    await screen.findByText('ready')
    fireEvent.click(screen.getByText('Analyze'))
    await screen.findByText('Analysis complete. Could not load the summary. Select Analyze repository to retry.')
    latestRun = {...run,id:'11111111-1111-4111-8111-111111111112'}
    rerender(<Harness selectedRequirementId={choice} accept={accept} active={false} />)
    rerender(<Harness selectedRequirementId={choice} accept={accept} />)
    await waitFor(()=>expect(request.mock.calls.some(([url])=>url.endsWith(`/runs/${runId}`))).toBe(true))
    fireEvent.click(screen.getByText('Analyze'))
    await screen.findByText('Summary added to the private comment draft.')
    expect(new Set(request.mock.calls.filter(([url])=>url.endsWith(reportPath)).map(([url])=>url.split('/').at(-2)))).toEqual(new Set([runId]))
    expect(accept).toHaveBeenCalledOnce()
  })

  it('shows an unresolved multi-repository run without advancing it',async()=>{
    vi.useFakeTimers({toFake:['setTimeout','clearTimeout']})
    const running = {...run,status:'running',canAdvance:true,reportAvailable:false,canImport:false}
    const request = vi.fn(async()=>reply({state:'ready',source:{...source,available:false,notice:'repolight_requirement_required'},run:running}))
    vi.stubGlobal('fetch',request)
    await act(async()=>{render(<Harness />)})
    expect(screen.getByText('running')).toBeInTheDocument()
    await act(async()=>{await vi.advanceTimersByTimeAsync(5000)})
    expect(request).toHaveBeenCalledOnce()
  })

  it('appends a resumed in-progress analysis after the teacher opens Repository',async()=>{
    vi.useFakeTimers({toFake:['setTimeout','clearTimeout']})
    const running = {...run,status:'running',canAdvance:true,reportAvailable:false,canImport:false}
    let completed = false
    const fetchMock = vi.fn(async(url:string)=>{
      if (url.endsWith('/runs')) return reply({state:'ready',source,run:completed ? run : running})
      if (url.endsWith('/advance')) {
        completed = true
        return reply({run})
      }
      if (url.endsWith(reportPath)) return summaryReport()
      if (url.endsWith('/import')) return importReceipt()
      return reply({run:running})
    })
    vi.stubGlobal('fetch',fetchMock)
    const accept = vi.fn()
    let rerender!: ReturnType<typeof render>['rerender']
    await act(async()=>{rerender=render(<Harness active={false} discover accept={accept} />).rerender})
    expect(fetchMock.mock.calls.some(([url])=>url.endsWith(reportPath))).toBe(false)
    await act(async()=>{rerender(<Harness active discover accept={accept} />)})
    await act(async()=>{await vi.advanceTimersByTimeAsync(5000)})
    vi.useRealTimers()
    await screen.findByText('Summary added to the private comment draft.')
    expect(accept).toHaveBeenCalledOnce()
  })

  it.each(['access_required', 'disabled', 'not_configured', 'unavailable'].flatMap(state => [true, false].map(canAdvance => [state, canAdvance] as const)))('honors server continuation permission with %s (canAdvance=%s)',async (state, canAdvance)=>{
    vi.useFakeTimers({toFake:['setTimeout','clearTimeout']})
    const activeRun = {...run,status:'running',canAdvance,reportAvailable:false,canImport:false}
    const fetchMock = vi.fn(async(url:string,_options?:RequestInit)=>reply(url.endsWith('/runs') ? {state,source,run:activeRun} : {run:activeRun}))
    vi.stubGlobal('fetch',fetchMock)
    await act(async()=>{render(<Harness />)})
    expect(screen.getByText(state)).toBeInTheDocument()
    await act(async()=>{fireEvent.click(screen.getByText('Analyze'));await vi.advanceTimersByTimeAsync(2000)})
    expect(fetchMock.mock.calls.filter(([url])=>url.endsWith('/advance'))).toHaveLength(canAdvance ? 1 : 0)
    expect(fetchMock.mock.calls.filter(([url,options])=>url.endsWith('/runs') && options?.method === 'POST')).toHaveLength(0)
  })

  it('allows cached GETs while mutations are paused and never advances or imports',async()=>{
    vi.useFakeTimers({toFake:['setTimeout','clearTimeout']})
    const activeRun = {...run,status:'running',canAdvance:true}
    const fetchMock = vi.fn(async(url:string,_options?:RequestInit)=>reply(url.endsWith(reportPath) ? {run:activeRun,report:{reportDigest:'a'.repeat(64),bundle:wireFixture.bundle}} : url.endsWith('/runs') ? {state:'ready',source,run:activeRun} : {run:activeRun}))
    vi.stubGlobal('fetch',fetchMock)
    await act(async()=>{render(<Harness paused />)})
    expect(screen.getByText('ready')).toBeInTheDocument()
    expect(screen.getByText('running')).toBeInTheDocument()
    await act(async()=>{fireEvent.click(screen.getByText('Analyze'));await vi.advanceTimersByTimeAsync(8000)})
    expect(fetchMock.mock.calls.some(([,options])=>(options as RequestInit | undefined)?.method === 'POST')).toBe(false)
    expect(fetchMock.mock.calls.some(([url])=>url.endsWith(reportPath))).toBe(false)
  })

})
