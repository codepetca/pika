import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useState } from 'react'
import { TooltipProvider } from '@/ui'
import { TeacherTodayLesson } from '@/app/classrooms/TeacherTodayLesson'

const refresh = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))
const plan = (content_markdown: string) => ({ id: 'plan-1', classroom_id: 'room-1', date: '2026-05-01', content_markdown, content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: content_markdown }] }] } })
const read = (text: string) => ({ ok: true, json: async () => ({ lesson_plans: [plan(text)] }) })
const saved = (text: string) => ({ ok: true, json: async () => ({ applied: true, lesson_plan: plan(text) }) })
function Example() {
  const [editing, setEditing] = useState(false)
  return <TooltipProvider><TeacherTodayLesson roomId="room-1" title="Synthetic class" date="2026-05-01" editing={editing} disabled={false} onEditingChange={setEditing}><a href="#lesson">Short label</a></TeacherTodayLesson></TooltipProvider>
}
async function open() {
  fireEvent.click(screen.getByRole('button', { name: 'Edit lesson for Synthetic class' }))
  return screen.findByRole('textbox', { name: 'Lesson for Synthetic class' })
}

describe('Teacher Today lesson', () => {
  beforeEach(() => { refresh.mockReset(); vi.setSystemTime(new Date('2026-05-01T16:00:00Z')) })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })
  it('loads the full source and saves it with the ordered mutation', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(read('Full\nlesson source')).mockResolvedValueOnce(read('Full\nlesson source')).mockResolvedValueOnce(saved('Full\nlesson source plus'))
    vi.stubGlobal('fetch', fetcher)
    render(<Example />)
    const editor = await open()
    expect(editor).toHaveValue('Full\nlesson source')
    fireEvent.change(editor, { target: { value: 'Full\nlesson source plus' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce())
    expect(JSON.parse(fetcher.mock.calls[2][1].body)).toMatchObject({ content_markdown: 'Full\nlesson source plus', mutation: { sequence: expect.any(Number) } })
    expect(screen.getByText('Short label')).toBeInTheDocument()
  })
  it('keeps the draft on conflict until explicit reload', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(read('Original')).mockResolvedValueOnce(read('Changed elsewhere')).mockResolvedValueOnce(read('Changed elsewhere')))
    render(<Example />)
    const editor = await open()
    fireEvent.change(editor, { target: { value: 'My draft' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('changed elsewhere')
    expect(editor).toHaveValue('My draft')
    fireEvent.click(screen.getByRole('button', { name: 'Reload lesson' }))
    await waitFor(() => expect(editor).toHaveValue('Changed elsewhere'))
  })
  it('preserves a failed save and retries after another fresh read', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(read('Original')).mockResolvedValueOnce(read('Original')).mockResolvedValueOnce({ ok: false }).mockResolvedValueOnce(read('Original')).mockResolvedValueOnce(saved('My draft'))
    vi.stubGlobal('fetch', fetcher)
    render(<Example />)
    const editor = await open()
    fireEvent.change(editor, { target: { value: 'My draft' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not save')
    expect(editor).toHaveValue('My draft')
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce())
    expect(fetcher).toHaveBeenCalledTimes(5)
  })
  it('does not write when the Toronto day changes during the fresh read', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(read('Original')).mockImplementationOnce(async () => {
      vi.setSystemTime(new Date('2026-05-02T04:00:00Z'))
      return read('Original')
    })
    vi.stubGlobal('fetch', fetcher)
    render(<Example />)
    const editor = await open()
    fireEvent.change(editor, { target: { value: 'My draft' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('day has changed')
    expect(fetcher).toHaveBeenCalledTimes(2)
    expect(editor).toHaveValue('My draft')
  })
  it('refuses a normalized legacy lesson with unsupported rich content', async () => {
    const unsafe = { ...plan('Normalized'), content: { type: 'doc', content: [{ type: 'unsupportedWidget' }] } }
    const fetcher = vi.fn().mockResolvedValueOnce({ ok: true, json: async () => ({ lesson_plans: [unsafe] }) })
    vi.stubGlobal('fetch', fetcher)
    render(<Example />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit lesson for Synthetic class' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Open Calendar to edit this lesson safely')
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument()
    expect(fetcher).toHaveBeenCalledTimes(1)
  })
  it('does not open an archived lesson or send a PUT', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce({ ok: true, json: async () => ({ lesson_plans: [{ ...plan('Original'), blueprint_archived_at: '2026-04-30T12:00:00Z' }] }) })
    vi.stubGlobal('fetch', fetcher)
    render(<Example />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit lesson for Synthetic class' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('lesson is archived')
    expect(screen.queryByRole('textbox', { name: 'Lesson for Synthetic class' })).not.toBeInTheDocument()
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(fetcher.mock.calls.some(([, options]) => options?.method === 'PUT')).toBe(false)
  })
  it('keeps the draft and does not send a PUT if the lesson is archived while editing', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(read('Original')).mockResolvedValueOnce({ ok: true, json: async () => ({ lesson_plans: [{ ...plan('Original'), blueprint_archived_at: '2026-04-30T12:00:00Z' }] }) })
    vi.stubGlobal('fetch', fetcher)
    render(<Example />)
    const editor = await open()
    fireEvent.change(editor, { target: { value: 'My draft' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('lesson is archived')
    expect(editor).toHaveValue('My draft')
    expect(fetcher).toHaveBeenCalledTimes(2)
    expect(fetcher.mock.calls.some(([, options]) => options?.method === 'PUT')).toBe(false)
  })
  it('refuses an empty or malformed lesson', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(read('')).mockResolvedValueOnce({ ok: true, json: async () => ({ lesson_plans: [{ ...plan('Text'), content: 'invalid' }] }) })
    vi.stubGlobal('fetch', fetcher)
    render(<Example />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit lesson for Synthetic class' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Open Calendar')
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2))
    expect(await screen.findByRole('alert')).toHaveTextContent('Open Calendar')
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument()
  })

  it('does not overwrite a lesson that becomes lossy after editing starts', async () => {
    const unsafe = { ...plan('Original'), content: { type: 'doc', content: [{ type: 'unsupportedWidget' }] } }
    const fetcher = vi.fn().mockResolvedValueOnce(read('Original')).mockResolvedValueOnce({ ok: true, json: async () => ({ lesson_plans: [unsafe] }) })
    vi.stubGlobal('fetch', fetcher)
    render(<Example />)
    const editor = await open()
    fireEvent.change(editor, { target: { value: 'My draft' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Open Calendar')
    expect(fetcher).toHaveBeenCalledTimes(2)
    expect(editor).toHaveValue('My draft')
  })
  it('does not start a fresh read on a stale day', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(read('Original'))
    vi.stubGlobal('fetch', fetcher)
    render(<Example />)
    await open()
    vi.setSystemTime(new Date('2026-05-02T04:00:00Z'))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('day has changed')
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

})
