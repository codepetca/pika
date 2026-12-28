import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TeacherWeekLesson } from '@/app/classrooms/TeacherWeekLesson'
import { buildLessonPlanContentFields } from '@/lib/lesson-plan-content'
import type { TeacherWeekDay, TeacherWeekRoom } from '@/lib/teacher-week'

const plan = (text: string) => ({ id: 'plan-1', classroom_id: 'room-1', date: '2026-05-01', updated_at: '2026-05-01T12:00:00Z', ...buildLessonPlanContentFields(text) })
const read = (...plans: unknown[]) => ({ ok: true, json: async () => ({ lesson_plans: plans }) })
const saved = (text: string) => ({ ok: true, json: async () => ({ applied: true, lesson_plan: plan(text) }) })
const day: TeacherWeekDay = { date: '2026-05-01', classDay: true, lesson: null, assignments: [], tests: [] }
const room = { id: 'room-1', title: 'Synthetic class', days: [day] } as TeacherWeekRoom
const open = (lesson: string | null = null, onClose = vi.fn()) => render(<TeacherWeekLesson userId="teacher-1" room={room} day={{ ...day, lesson }} onClose={onClose} />)
afterEach(() => vi.unstubAllGlobals())

describe('Week lesson editor', () => {
  it('creates only after verified empty reads and never saves blank text', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(read()).mockResolvedValueOnce(read()).mockResolvedValueOnce(saved('New lesson'))
    vi.stubGlobal('fetch', fetcher)
    const close = vi.fn(); open(null, close)
    const editor = await screen.findByRole('textbox', { name: 'Lesson' })
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    fireEvent.change(editor, { target: { value: 'New lesson' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(close).toHaveBeenCalledWith(true))
    const body = JSON.parse(fetcher.mock.calls[2][1].body)
    expect(body).toMatchObject({ classroom_id: 'room-1', date: day.date, content_markdown: 'New lesson', mutation: { sequence: expect.any(Number) } })
    expect(body).not.toHaveProperty('expected_id')
    expect(body).not.toHaveProperty('expected_updated_at')
  })
  it('does not recreate a missing previously displayed lesson', async () => {
    const fetcher = vi.fn().mockResolvedValue(read()); vi.stubGlobal('fetch', fetcher)
    open('Original')
    expect(await screen.findByRole('alert')).toHaveTextContent('changed elsewhere')
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    expect(fetcher).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Reload lesson' }))
    expect(await screen.findByRole('textbox', { name: 'Lesson' })).toHaveValue('')
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
  })
  it('opens unexpected existing content and retains draft on conflict until reload', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(read(plan('Fresh'))).mockResolvedValueOnce(read(plan('Fresh'))).mockResolvedValueOnce({ status: 409, ok: false }).mockResolvedValueOnce(read(plan('Other')))
    vi.stubGlobal('fetch', fetcher); open()
    const editor = await screen.findByRole('textbox', { name: 'Lesson' })
    expect(editor).toHaveValue('Fresh')
    fireEvent.change(editor, { target: { value: 'My draft' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('changed elsewhere')
    expect(editor).toHaveValue('My draft')
    expect(JSON.parse(fetcher.mock.calls[2][1].body)).toMatchObject({ expected_id: 'plan-1', expected_updated_at: '2026-05-01T12:00:00Z' })
    fireEvent.click(screen.getByRole('button', { name: 'Reload lesson' }))
    await waitFor(() => expect(editor).toHaveValue('Other'))
  })
  it('preserves the draft when a lesson disappears before save, then permits deliberate reload and a fresh add', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(read(plan('Original'))).mockResolvedValueOnce(read()).mockResolvedValueOnce(read()).mockResolvedValueOnce(read()).mockResolvedValueOnce(saved('Replacement'))
    vi.stubGlobal('fetch', fetcher)
    const close = vi.fn(); open('Original', close)
    const editor = await screen.findByRole('textbox', { name: 'Lesson' })
    fireEvent.change(editor, { target: { value: 'My draft' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('changed elsewhere')
    expect(editor).toHaveValue('My draft')
    expect(fetcher).toHaveBeenCalledTimes(2)
    fireEvent.click(screen.getByRole('button', { name: 'Reload lesson' }))
    await waitFor(() => expect(editor).toHaveValue(''))
    fireEvent.change(editor, { target: { value: 'Replacement' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(close).toHaveBeenCalledWith(true))
    expect(JSON.parse(fetcher.mock.calls[4][1].body)).not.toHaveProperty('expected_id')
  })
  it('rejects mismatched response identity and preserves draft', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(read(plan('Original'))).mockResolvedValueOnce(read(plan('Original'))).mockResolvedValueOnce({ ok: true, json: async () => ({ applied: true, lesson_plan: { ...plan('Draft'), id: 'other' } }) })
    vi.stubGlobal('fetch', fetcher); open('Original')
    const editor = await screen.findByRole('textbox', { name: 'Lesson' })
    fireEvent.change(editor, { target: { value: 'Draft' } }); fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be confirmed')
    expect(editor).toHaveValue('Draft')
  })
})
