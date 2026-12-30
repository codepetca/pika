import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { LessonSharing } from '@/components/LessonSharing'
import { TooltipProvider } from '@/ui'
import * as client from '@/lib/lesson-sharing-client'

vi.mock('@/lib/lesson-sharing-client', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/lesson-sharing-client')>()), previewLessonSharing: vi.fn(), writeLessonSharing: vi.fn() }))
const source = { classroom_id: '11111111-1111-4111-8111-111111111111', id: '22222222-2222-4222-8222-222222222222', date: '2026-12-29', updated_at: '2026-12-29T12:00:00Z', source_artifact_id: '33333333-3333-4333-8333-333333333333', source_blueprint_version_id: '44444444-4444-4444-8444-444444444444' }
const target = { classroom_id: '55555555-5555-4555-8555-555555555555', id: '66666666-6666-4666-8666-666666666666', date: '2026-12-30', updated_at: '2026-12-29T12:00:00Z', title: 'P5 ICS3U', markdown: 'Before' }
const offer = { source, before: 'Before', after: 'After' }
const teacher = '77777777-7777-4777-8777-777777777777'
const show = (value = offer) => render(<TooltipProvider><LessonSharing teacherId={teacher} offer={value} onChange={vi.fn()} /></TooltipProvider>)

beforeEach(() => vi.resetAllMocks())

describe('lesson sharing', () => {
  it('names each destination and date on the write controls', async () => {
    vi.mocked(client.previewLessonSharing).mockResolvedValue([target, { ...target, classroom_id: 'six', id: 'sixth', title: 'P6 ICS3U' }])
    show()
    expect(await screen.findByRole('button', { name: /^Apply — P5 ICS3U, .*Dec.*30/ })).toBeEnabled()
    expect(screen.getByRole('button', { name: /^Apply — P6 ICS3U, .*Dec.*30/ })).toBeEnabled()
  })

  it('dismisses without a write', async () => {
    vi.mocked(client.previewLessonSharing).mockResolvedValue([target])
    show()
    await screen.findByText('Also update P5 ICS3U?')
    fireEvent.click(screen.getByRole('button', { name: /^Dismiss P5 ICS3U, .*Dec.*30$/ }))
    expect(screen.queryByText('Also update P5 ICS3U?')).not.toBeInTheDocument()
    expect(client.writeLessonSharing).not.toHaveBeenCalled()
  })

  it('updates and undoes using the returned revision', async () => {
    const updated = { ...target, markdown: 'After', updated_at: '2026-12-29T12:01:00Z' }
    vi.mocked(client.previewLessonSharing).mockResolvedValue([target])
    vi.mocked(client.writeLessonSharing).mockResolvedValue(updated)
    show()
    fireEvent.click(await screen.findByRole('button', { name: /^Apply — / }))
    fireEvent.click(await screen.findByRole('button', { name: /^Undo — / }))
    await waitFor(() => expect(client.writeLessonSharing).toHaveBeenLastCalledWith(teacher, source, updated, 'Before'))
  })

  it('requires comparison when target has edits', async () => {
    vi.mocked(client.previewLessonSharing).mockResolvedValue([{ ...target, markdown: 'Before\nExit ticket' }])
    show()
    fireEvent.click(await screen.findByRole('button', { name: /^Compare changes — / }))
    expect(screen.getByRole('textbox', { name: /proposed/i })).toHaveValue('Before\nExit ticket')
    expect(screen.getByRole('button', { name: 'Update lesson' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: /^Apply — / })).not.toBeInTheDocument()
  })

  it('ignores a preview from a prior offer', async () => {
    let resolve!: (targets: typeof target[]) => void
    vi.mocked(client.previewLessonSharing).mockReturnValueOnce(new Promise(done => { resolve = done })).mockResolvedValueOnce([])
    const view = show()
    view.rerender(<TooltipProvider><LessonSharing teacherId={teacher} offer={{ ...offer, after: 'Newer' }} onChange={vi.fn()} /></TooltipProvider>)
    await act(async () => { resolve([target]) })
    expect(screen.queryByText('Also update P5 ICS3U?')).not.toBeInTheDocument()
  })

  it('prevents a second write while a target is pending', async () => {
    vi.mocked(client.previewLessonSharing).mockResolvedValue([target])
    vi.mocked(client.writeLessonSharing).mockReturnValue(new Promise(() => {}))
    show()
    const apply = await screen.findByRole('button', { name: /^Apply — / })
    fireEvent.click(apply)
    fireEvent.click(apply)
    expect(client.writeLessonSharing).toHaveBeenCalledTimes(1)
    expect(apply).toBeDisabled()
  })

  it('blocks blind retries after an unconfirmed write and preserves the draft', async () => {
    vi.mocked(client.previewLessonSharing).mockResolvedValue([{ ...target, markdown: 'Local notes' }])
    vi.mocked(client.writeLessonSharing).mockRejectedValue(new Error('Update could not be confirmed. Re-open the lesson to continue.'))
    show()
    fireEvent.click(await screen.findByRole('button', { name: /^Compare changes — / }))
    const draft = screen.getByRole('textbox')
    fireEvent.change(draft, { target: { value: 'Revised notes' } })
    const update = screen.getByRole('button', { name: 'Update lesson' })
    fireEvent.click(update)
    expect(await screen.findByRole('alert')).toHaveTextContent('Re-open')
    expect(draft).toHaveValue('Revised notes')
    expect(update).toBeDisabled()
    fireEvent.click(update)
    expect(client.writeLessonSharing).toHaveBeenCalledTimes(1)
  })

  it('preserves the comparison draft when an update fails', async () => {
    vi.mocked(client.previewLessonSharing).mockResolvedValue([{ ...target, markdown: 'Before\nExit ticket' }])
    vi.mocked(client.writeLessonSharing).mockRejectedValue(new Error('Could not update the lesson. Your draft is preserved.'))
    show()
    fireEvent.click(await screen.findByRole('button', { name: /^Compare changes — / }))
    const input = screen.getByRole('textbox', { name: /proposed/i })
    fireEvent.change(input, { target: { value: 'After\nExit ticket' } })
    fireEvent.click(screen.getByRole('button', { name: 'Update lesson' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('draft is preserved')
    expect(input).toHaveValue('After\nExit ticket')
    expect(client.writeLessonSharing).toHaveBeenCalledTimes(1)
  })
})
