import React from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { RemovedStudentsDialog } from '@/app/classrooms/[classroomId]/RemovedStudentsDialog'

const student = { roster_id: 'r1', generation_id: 'g1', first_name: 'Ada', last_name: 'Lovelace', removed_at: '2026-01-02T12:00:00Z', expires_at: '2026-02-01T12:00:00Z' }
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
it('confirms the specific generation and refreshes the list after restoration', async () => {
  const fetchMock = vi.fn().mockResolvedValueOnce({ ok: true, json: async () => ({ students: [student] }) }).mockResolvedValueOnce({ ok: true, json: async () => ({ success: true }) }).mockResolvedValueOnce({ ok: true, json: async () => ({ students: [] }) })
  vi.stubGlobal('fetch', fetchMock)
  const restored = vi.fn()
  render(<RemovedStudentsDialog classroomId="c1" onClose={() => {}} onRestored={restored} />)
  fireEvent.click(await screen.findByRole('button', { name: /Restore Ada Lovelace, removed/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Restore student' }))
  await waitFor(() => expect(restored).toHaveBeenCalledOnce())
  expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ roster_id: 'r1', generation_id: 'g1' })
  expect(await screen.findByText('No students are currently eligible for recovery.')).toBeTruthy()
})
it('blocks indistinguishable entries', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ students: [student, { ...student, roster_id: 'r2', generation_id: 'g2', first_name: ' ADA ', removed_at: '2026-01-03T12:00:00Z' }] }) }))
  render(<RemovedStudentsDialog classroomId="c1" onClose={() => {}} onRestored={() => {}} />)
  const buttons = await screen.findAllByRole('button', { name: /Restore Ada Lovelace, removed/ })
  expect(buttons.every(button => (button as HTMLButtonElement).disabled)).toBe(true)
})

it('rejects invalid responses without showing server details', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ students: [{ ...student, expires_at: 'invalid' }] }) }))
  render(<RemovedStudentsDialog classroomId="c1" onClose={() => {}} onRestored={() => {}} />)
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not load removed students')
})
it('does not restore unnamed entries', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ students: [{ ...student, first_name: null, last_name: ' ' }] }) }))
  render(<RemovedStudentsDialog classroomId="c1" onClose={() => {}} onRestored={() => {}} />)
  expect(await screen.findByRole('button', { name: /Restore unnamed student/ })).toBeDisabled()
})
it('ignores a completed restore after unmount', async () => {
  let resolvePost!: (value: unknown) => void
  const post = new Promise(resolve => { resolvePost = resolve })
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce({ ok: true, json: async () => ({ students: [student] }) }).mockReturnValueOnce(post))
  const restored = vi.fn()
  const view = render(<RemovedStudentsDialog classroomId="c1" onClose={() => {}} onRestored={restored} />)
  fireEvent.click(await screen.findByRole('button', { name: /Restore Ada Lovelace, removed/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Restore student' }))
  view.unmount()
  resolvePost({ ok: true, json: async () => ({ success: true }) })
  await waitFor(() => expect(restored).not.toHaveBeenCalled())
})

it('requires a fresh list after an uncertain result and never retries the write', async () => {
  const fetchMock = vi.fn()
    .mockResolvedValueOnce({ ok: true, json: async () => ({ students: [student] }) })
    .mockRejectedValueOnce(new Error('network disconnected'))
    .mockResolvedValueOnce({ ok: true, json: async () => ({ students: [] }) })
  vi.stubGlobal('fetch', fetchMock)
  const restored = vi.fn()
  render(<RemovedStudentsDialog classroomId="c1" onClose={() => {}} onRestored={restored} />)
  fireEvent.click(await screen.findByRole('button', { name: /Restore Ada Lovelace, removed/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Restore student' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not confirm restoration')
  expect(restored).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Refresh list' }))
  expect(await screen.findByText('No students are currently eligible for recovery.')).toBeTruthy()
  expect(fetchMock.mock.calls.filter(([, options]) => options.method === 'POST')).toHaveLength(1)
})
