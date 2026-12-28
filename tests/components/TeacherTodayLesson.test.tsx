import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useState } from 'react'
import { TooltipProvider } from '@/ui'
import { TeacherTodayLesson } from '@/app/classrooms/TeacherTodayLesson'

const refresh = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))
const plan = (content_markdown: string) => ({ id: 'plan-1', classroom_id: 'room-1', date: '2026-05-01', content_markdown })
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
  beforeEach(() => { refresh.mockReset() })
  afterEach(() => { vi.unstubAllGlobals() })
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
})
