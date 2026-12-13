import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useAssignmentRepoLight } from '@/components/assignment-workspace/useAssignmentRepoLight'
import fixture from '../unit/repolight/fixture.json'

const requests = vi.hoisted(() => ({ read: vi.fn() }))
vi.mock('@/lib/request-cache', () => ({
  fetchJSON: requests.read,
  fetchJSONWithCache: (_key: string, fetcher: () => Promise<unknown>) => fetcher(),
}))

const run = {id:'40000000-0000-4000-8000-000000000001',status:'completed',sourceCurrent:true,canAdvance:false,canImport:true,reportAvailable:true,errorCode:null,nextRetryAt:null}
const source = {available:true,repositoryUrl:'https://github.com/sample-student/sky-hop',githubUsername:'sample-student',usernameProvenance:'legacy',requirementId:null,period:null,periodDefaulted:true,notice:null}
const context = {state:'ready',source,run}
const args = {classroomId:'classroom',assignmentId:'assignment',studentId:'student',active:true,paused:false,beginImport:vi.fn()}
beforeEach(() => {
  requests.read.mockReset()
  args.beginImport.mockReset()
})

describe('repository summary availability', () => {
  it('drops a late saved-summary response when a refresh makes that run stale', async () => {
    let release!: (value:unknown) => void
    const pending = new Promise(resolve => { release = resolve })
    const newer = {...run,id:'40000000-0000-4000-8000-000000000002'}
    const stale = {...run,status:'stale',sourceCurrent:false,canImport:false}
    const contributorId = 'github-sample-student'
    const bundle = {...fixture.bundle,selection:{status:'matched',requestedGithubLogin:'sample-student',contributorId,notice:null}}
    const report = {reportDigest:'a'.repeat(64),bundle,assignmentSummary:{
      scopeKey:`contributor:${contributorId}`,text:'Repository summary.',rulesVersion:'1.1.0',
    }}
    let refreshed = false
    let started = false
    requests.read.mockImplementation(async (url:string, init?: {init?: RequestInit}) => {
      if (url.endsWith('/report?importReceipt=1')) return pending
      if (url.endsWith(`/${run.id}`)) return {run:stale}
      if (init?.init?.method === 'POST') { started = true; return {run} }
      return {...context,run:refreshed ? newer : started ? run : null}
    })
    const {result} = renderHook(() => useAssignmentRepoLight(args))
    await waitFor(() => expect(result.current.canAnalyze).toBe(true))
    act(() => void result.current.analyze())
    await waitFor(() => expect(requests.read.mock.calls.some(([url]) => url.endsWith(`/${run.id}/report?importReceipt=1`))).toBe(true))
    refreshed = true
    act(() => result.current.refreshStatus())
    await waitFor(() => expect(result.current.draftNotice).toBe('Summary could not be added to this comment draft.'))
    await act(async () => release({run,report}))
    await waitFor(() => expect(result.current.run?.id).toBe(newer.id))
    expect(args.beginImport).not.toHaveBeenCalled()
    expect(requests.read.mock.calls.filter(([,options]) => options?.init?.method === 'POST').map(([url])=>url.split('/').at(-1))).toEqual(['runs'])
  })

  it.each(['no run','failed'] as const)('finishes a refresh with %s without using the superseded saved summary', async outcome => {
    let finish!: (value:unknown) => void
    let fail!: (reason:Error) => void
    const pending = new Promise((resolve,reject) => { finish = resolve; fail = reject })
    let contextReads = 0
    requests.read.mockImplementation((url:string) => {
      if (url.endsWith('/runs')) return ++contextReads === 1 ? Promise.resolve(context) : pending
      // This completed run has a readable report with no matching summary.
      return Promise.resolve({run,report:{reportDigest:'a'.repeat(64),bundle:fixture.bundle}})
    })
    const {result} = renderHook(() => useAssignmentRepoLight(args))
    await waitFor(() => expect(result.current.canAnalyze).toBe(true))
    act(() => result.current.refreshStatus())
    await waitFor(() => expect(result.current.checking).toBe(true))
    await act(async () => {
      await result.current.analyze()
    })
    expect(contextReads).toBe(2)
    expect(requests.read.mock.calls.some(([,options]) => options?.init?.method === 'POST')).toBe(false)

    await act(async () => outcome === 'no run' ? finish({...context,run:null}) : fail(new Error('Refresh failed')))
    await waitFor(() => expect(result.current.checking).toBe(false))
    expect(result.current.run).toBeNull()
    if (outcome === 'failed') expect(result.current.error).toBe('Refresh failed')
    expect(args.beginImport).not.toHaveBeenCalled()
    expect(contextReads).toBe(2)
    expect(requests.read.mock.calls.some(([,options]) => options?.init?.method === 'POST')).toBe(false)
  })
})
