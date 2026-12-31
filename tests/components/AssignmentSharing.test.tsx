import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AssignmentModal } from '@/components/AssignmentModal'
import type { ShareTarget } from '@/lib/assignment-sharing'
import { toTorontoEndOfDayIso } from '@/lib/timezone'
import type { Assignment } from '@/types'
import { TooltipProvider } from '@/ui'

vi.mock('@/components/ClassroomBlueprintDraftSource', () => ({ ClassroomBlueprintDraftSource: () => null }))

const before = 'Trace three guesses from one game.\nKeep the hints.'
const after = 'Trace five guesses from one game.\nKeep the hints.'
const source: Assignment = {
  id: 'source-assignment', source_artifact_id: 'artifact', source_blueprint_version_id: 'version', classroom_id: 'classroom-3', title: 'Loop challenges',
  description: before, instructions_markdown: before, due_at: toTorontoEndOfDayIso('2027-04-08'),
  position: 0, released_at: null, track_authenticity: true, created_by: 'teacher', is_draft: false,
  created_at: '2026-09-08T13:00:00Z', updated_at: '2026-09-08T13:00:00Z',
}
const target: ShareTarget = {
  id: 'target-assignment', classroom_id: 'classroom-5', section: 'P5 ICS3U',
  title: source.title, instructions_markdown: before, due_at: toTorontoEndOfDayIso('2027-04-09'),
  revision: 'target-revision', is_draft: false, submission_requirements: [],
  submitted: 0, total: 26, locked: false, hasDraft: false,
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status })
}

type Write = { url: string; method: string; body: Record<string, unknown> }

function mount(destinations = [target], intercept?: (request: Write) => Promise<Response> | Response | undefined) {
  const calls: Write[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, options: RequestInit = {}) => {
    const request = { url, method: options.method ?? 'GET', body: options.body ? JSON.parse(String(options.body)) : {} }
    calls.push(request)
    const custom = intercept?.(request)
    if (custom) return custom
    if (request.body.action === 'preview') return json({ section: 'P3 ICS3U', targets: destinations })
    if (request.body.action === 'follow_up') return json({ id: 'follow-up' })
    if (request.method === 'GET') return json({ item: source, sourceRevision: 'source-revision', draft: null })
    if (request.method === 'PUT') return json({ draft: { revision: 'edit-revision' } })
    if (request.method === 'POST') return json({ item: { ...source, instructions_markdown: after } })
    throw new Error('Unexpected request')
  }))
  const onClose = vi.fn()
  const onSuccess = vi.fn()
  const props = { classworkAuthoring: true, classroomId: source.classroom_id, isOpen: true, assignment: source,
    onClose, onSuccess, instructionsMode: 'markdown' as const }
  const view = render(<AssignmentModal {...props} />, { wrapper: TooltipProvider })
  return { calls, onClose, onSuccess, switchOwner: (assignment: Assignment) => view.rerender(<AssignmentModal {...props} assignment={assignment} />) }
}

async function loaded() {
  return screen.findByRole('button', { name: 'Apply to P3' })
}

function editInstructions(value = after) {
  fireEvent.change(screen.getByRole('textbox', { name: 'Instructions Markdown' }), { target: { value } })
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('sharing posted assignment edits', () => {
  it('waits for the saved assignment before focusing an untouched title', async () => {
    vi.useFakeTimers()
    let finish!: (response: Response) => void
    mount([target], ({ method }) => {
      if (method === 'GET') return new Promise(resolve => { finish = resolve })
    })
    await act(async () => { await vi.advanceTimersByTimeAsync(300) })
    expect(screen.getByRole('textbox', { name: 'Title' })).toBeDisabled()
    await act(async () => finish(json({ item: source, sourceRevision: 'source-revision', draft: null })))
    await act(async () => { await vi.advanceTimersByTimeAsync(150) })
    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveFocus()
  })

  it('preserves the active editor and cursor through a late section preview', async () => {
    vi.useFakeTimers()
    let finish!: (response: Response) => void
    await act(async () => {
      mount([target], ({ body }) => {
        if (body.action === 'preview') return new Promise(resolve => { finish = resolve })
      })
    })
    editInstructions()
    const field = screen.getByRole('textbox', { name: 'Instructions Markdown' }) as HTMLTextAreaElement
    field.focus()
    field.setSelectionRange(4, 9)
    await act(async () => finish(json({ section: 'P3 ICS3U', targets: [target] })))
    // Exercise the delayed title autofocus even on a fast machine.
    await act(async () => { await vi.advanceTimersByTimeAsync(150) })
    expect(screen.getByRole('button', { name: 'Apply to P3' })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Instructions Markdown' })).toBe(field)
    expect(field).toHaveFocus()
    expect([field.selectionStart, field.selectionEnd]).toEqual([4, 9])
  })

  it('keeps due-only changes local and leaves matching sections unchecked by default', async () => {
    const { calls, onClose } = mount()
    const apply = await loaded()
    expect(screen.queryByRole('checkbox', { name: 'Also update P5 ICS3U' })).toBeNull()
    fireEvent.change(screen.getByLabelText('Due date'), { target: { value: '2027-04-19' } })
    expect(screen.queryByRole('checkbox', { name: 'Also update P5 ICS3U' })).toBeNull()
    editInstructions()
    expect(screen.getByRole('checkbox', { name: 'Also update P5 ICS3U' })).not.toBeChecked()
    fireEvent.click(apply)
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    expect(calls.find(call => call.method === 'PUT')?.body.content).toMatchObject({ instructions_markdown: after, due_at: toTorontoEndOfDayIso('2027-04-19') })
    expect(calls.at(-1)?.body).toEqual({ revision: 'edit-revision' })
  })

  it.each([true, false])('reconciles a lost response against every destination (committed: %s)', async committed => {
    let lost = false
    const { calls, onClose } = mount([target], ({ body, method, url }) => {
      if (body.action === 'apply') {
        lost = true
        return Promise.reject(new TypeError('Network offline'))
      }
      if (lost && method === 'GET') {
        const p5 = url.endsWith(target.id)
        const item = { ...source, ...(p5 ? target : {}), instructions_markdown: p5 && !committed ? before : after }
        return json({ item, draft: null, sourceRevision: 'changed-revision' })
      }
    })
    await loaded()
    editInstructions()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Also update P5 ICS3U' }))
    fireEvent.click(screen.getByRole('button', { name: 'Apply to both' }))
    if (committed) await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    else {
      await screen.findByText(/Could not confirm the save/)
      expect(onClose).not.toHaveBeenCalled()
    }
    expect(calls.filter(call => call.body.action === 'apply')).toHaveLength(1)
  })

  it('flushes privately before applying matching content to the opted-in section', async () => {
    const { calls, onClose } = mount([{ ...target, is_draft: true }])
    await loaded()
    editInstructions()
    const checkbox = screen.getByRole('checkbox', { name: 'Also update P5 ICS3U' })
    expect(screen.getByText('Draft ·', { exact: false })).toBeInTheDocument()
    fireEvent.click(checkbox)
    fireEvent.change(screen.getByLabelText('Due date'), { target: { value: '2027-04-10' } })
    expect(checkbox).toBeChecked()
    fireEvent.click(screen.getByRole('button', { name: 'Apply to both' }))
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    expect(calls.slice(-2).map(({ method }) => method)).toEqual(['PUT', 'POST'])
    expect(calls.at(-1)?.body).toEqual({ action: 'apply', sourceId: source.id, sourceRevision: 'source-revision', revision: 'edit-revision', targets: [{
      id: target.id, classroom_id: target.classroom_id, revision: target.revision,
      content: { title: source.title, instructions_markdown: after, submission_requirements: [] },
    }] })
  })

  it('keeps local instructions in the editable proposal and clears approval when the source edit changes', async () => {
    mount([{ ...target, instructions_markdown: `Work in pairs. ${before}\nKeep a paper copy.` }])
    await loaded()
    editInstructions()
    const compare = screen.getByRole('button', { name: 'Compare changes for P5 ICS3U' })
    compare.focus()
    fireEvent.click(compare)
    const panel = screen.getByRole('dialog', { name: 'Update P5 ICS3U?' })
    const proposal = within(panel).getByLabelText('Proposed P5 ICS3U instructions')
    expect(proposal).toHaveValue(`Work in pairs. ${after}\nKeep a paper copy.`)
    fireEvent.change(proposal, { target: { value: `Work in pairs. ${after}\nBring your paper copy Friday.` } })
    fireEvent.click(within(panel).getByRole('button', { name: 'Include P5 ICS3U' }))
    expect(compare).toHaveFocus()
    expect(screen.getByRole('button', { name: 'Apply to both' })).toBeEnabled()
    editInstructions('Trace six guesses from one game.\nKeep the hints.')
    expect(screen.getByRole('button', { name: 'Apply to P3' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Compare changes for P5 ICS3U' })).toBeEnabled()
  })

  it('keeps protected assignments intact and retries an uncertain follow-up with the same private draft request', async () => {
    let attempt = 0
    const { calls, onClose, onSuccess } = mount([{ ...target, submitted: 12, locked: true }], request => {
      if (request.body.action === 'follow_up' && ++attempt === 1) return json({ error: 'Unavailable' }, 503)
    })
    await loaded()
    editInstructions()
    expect(screen.getByText('12 of 26 submitted')).toBeInTheDocument()
    const draft = screen.getByRole('button', { name: 'Draft follow-up for P5 ICS3U' })
    fireEvent.click(draft)
    const panel = screen.getByRole('dialog', { name: 'P5 ICS3U follow-up' })
    const followInstructions = within(panel).getByRole('textbox', { name: 'Instructions' })
    fireEvent.change(followInstructions, { target: { value: 'Add a guesses-left column.' } })
    fireEvent.click(within(panel).getByRole('button', { name: 'Save draft' }))
    const retry = await within(panel).findByRole('button', { name: 'Retry draft save' })
    expect(followInstructions).toBeDisabled()
    fireEvent.click(retry)
    expect(await screen.findByText('Follow-up draft saved')).toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()
    expect(onSuccess).not.toHaveBeenCalled()
    const followUpCalls = calls.filter(call => call.body.action === 'follow_up')
    expect(followUpCalls).toHaveLength(2)
    expect(followUpCalls[0].body).toEqual(followUpCalls[1].body)
    expect(followUpCalls[0].body).toMatchObject({ target: { id: target.id, classroom_id: target.classroom_id, revision: target.revision },
      content: { instructions_markdown: 'Add a guesses-left column.' } })
    expect(calls.some(call => call.body.action === 'apply' || call.url.includes('classwork-authoring') && call.method === 'POST')).toBe(false)
  })

  it('retires a preview when its assignment editor owner changes before the response', async () => {
    let finish!: (value: Response) => void
    const next = { ...source, id: 'other-assignment', title: 'Another assignment' }
    const owner = mount([], ({ url, body }) => {
      if (body.action === 'preview' && body.sourceId === source.id) return new Promise(resolve => { finish = resolve })
      if (url.endsWith(next.id)) return json({ item: next, sourceRevision: 'next-revision', draft: null })
    })
    await waitFor(() => expect(finish).toBeTypeOf('function'))
    owner.switchOwner(next)
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue(next.title))
    await act(async () => finish(json({ section: 'P3 ICS3U', targets: [target] })))
    editInstructions()
    expect(screen.queryByRole('checkbox', { name: 'Also update P5 ICS3U' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Apply changes' })).toBeEnabled()
  })
})
