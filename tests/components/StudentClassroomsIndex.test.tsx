import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi, beforeEach } from 'vitest'
import { StudentClassroomsIndex } from '@/app/classrooms/StudentClassroomsIndex'
import { invalidateStudentAttendanceStatus } from '@/lib/student-attendance-client'
import { TooltipProvider } from '@/ui'
import { createMockClassroom } from '../helpers/mocks'

const push = vi.hoisted(() => vi.fn())
const refresh = vi.hoisted(() => vi.fn())

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, refresh }),
}))

describe('StudentClassroomsIndex', () => {
  beforeEach(() => {
    push.mockReset()
    refresh.mockReset()
  })

  afterEach(() => {
    invalidateStudentAttendanceStatus()
    vi.unstubAllGlobals()
  })

  it('distinguishes first-read failure from empty and recovers after retry', () => {
    const { rerender } = render(<TooltipProvider><StudentClassroomsIndex initialClassrooms={[]} initialReadError /></TooltipProvider>)
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load classrooms')
    expect(screen.queryByText('No classrooms yet')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Join classroom' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Try loading classrooms again' }))
    expect(refresh).toHaveBeenCalledOnce()
    rerender(<TooltipProvider><StudentClassroomsIndex initialClassrooms={[createMockClassroom({ title: 'Recovered' })]} /></TooltipProvider>)
    expect(screen.getByText('Recovered')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Classrooms' })).toHaveFocus()
  })

  it('suppresses the empty invitation during repeated failed reads after a successful empty result', () => {
    const view = (initialReadError: boolean) => <TooltipProvider><StudentClassroomsIndex initialClassrooms={[]} initialReadError={initialReadError} /></TooltipProvider>
    const { rerender } = render(view(false))
    expect(screen.getByText('No classrooms yet')).toBeInTheDocument()
    for (let attempt = 0; attempt < 2; attempt++) {
      rerender(view(true))
      expect(screen.getByRole('alert')).toHaveTextContent('Could not load classrooms')
      expect(screen.queryByText('No classrooms yet')).not.toBeInTheDocument()
      expect(screen.queryByRole('textbox', { name: 'Join code' })).not.toBeInTheDocument()
      expect(screen.getAllByRole('button', { name: 'Join classroom' })).toHaveLength(1)
    }
    rerender(view(false))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByText('No classrooms yet')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Join code' })).toBeVisible()
  })

  it('retains warm data and local opening state on failure, accepts a successful empty recovery', () => {
    const initialClassrooms = [createMockClassroom({ title: 'Retained' })]
    const { rerender } = render(<TooltipProvider><StudentClassroomsIndex initialClassrooms={initialClassrooms} /></TooltipProvider>)
    fireEvent.click(screen.getByRole('button', { name: /^Retained/ }))
    rerender(<TooltipProvider><StudentClassroomsIndex initialClassrooms={[]} initialReadError /></TooltipProvider>)
    expect(screen.getByText('Retained')).toBeInTheDocument()
    expect(screen.getByText('Opening classroom...')).toBeInTheDocument()
    expect(screen.queryByText('No classrooms yet')).not.toBeInTheDocument()
    rerender(<TooltipProvider><StudentClassroomsIndex initialClassrooms={[]} /></TooltipProvider>)
    expect(screen.getByText('No classrooms yet')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('keeps Join classroom and long course names usable in a wrapping layout', () => {
    const title = 'Biology 11 — Environmental Science and Field Studies'
    const classroom = createMockClassroom({ id: 'c1', title })
    render(<StudentClassroomsIndex initialClassrooms={[classroom]} />)

    const join = screen.getByRole('button', { name: 'Join classroom' })
    expect(join.parentElement).toHaveClass('flex-wrap')
    fireEvent.click(join)
    expect(push).toHaveBeenCalledWith('/join')

    const card = screen.getByRole('button', { name: /^Biology 11/ })
    expect(within(card).getByText(title)).toHaveClass('min-w-0', 'break-words')
    expect(within(card).getByText(title)).not.toHaveClass('truncate')
    fireEvent.click(card)
    expect(push).toHaveBeenCalledWith('/classrooms/c1?tab=today')
  })

  it('shows immediate feedback while opening a classroom', () => {
    const classrooms = [createMockClassroom({ id: 'c1', title: 'Math 101' })]
    render(<StudentClassroomsIndex initialClassrooms={classrooms} />)

    const openButton = screen.getByRole('button', { name: /^Math 101/ })
    fireEvent.click(openButton)

    expect(push).toHaveBeenCalledWith('/classrooms/c1?tab=today')
    expect(openButton).toBeDisabled()
    expect(screen.getByText('Opening classroom...')).toBeInTheDocument()
  })

  it('themes the classroom card background without an accent border', () => {
    const classrooms = [createMockClassroom({ id: 'c1', title: 'Math 101', theme_color: 'rose' })]
    render(<StudentClassroomsIndex initialClassrooms={classrooms} />)

    const openButton = screen.getByRole('button', { name: /^Math 101/ })

    expect(openButton).toHaveAttribute('data-classroom-theme-color', 'rose')
    expect(openButton).toHaveClass('classroom-theme-card')
    expect(openButton).toHaveClass('classroom-theme-card-interactive')
    expect(openButton).toHaveClass('border-0')
    expect(openButton).not.toHaveClass('border-l-4')
  })

  it('shows the semester date range instead of the join code', () => {
    const classrooms = [createMockClassroom({
      id: 'c1',
      title: 'Math 101',
      class_code: 'MATH01',
      start_date: '2025-09-02',
      end_date: '2026-01-30',
    })]
    render(<StudentClassroomsIndex initialClassrooms={classrooms} />)

    expect(screen.getByText('Sept 2025 - Jan 2026')).toBeInTheDocument()
    expect(screen.queryByText(/MATH01/)).not.toBeInTheDocument()
  })

  it('announces an open check-in only on its matching classroom card', async () => {
    const mathId = '20000000-0000-4000-8000-000000000001'
    const scienceId = '20000000-0000-4000-8000-000000000002'
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      studentId: '30000000-0000-4000-8000-000000000001',
      classrooms: [{
        classroomId: mathId,
        state: 'open',
        opensAt: '2099-08-23T13:00:00.000Z',
        closesAt: '2099-08-23T14:00:00.000Z',
      }],
      nextRefreshAt: null,
      serverNow: '2026-08-23T13:30:00.000Z',
    }), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'X-Pika-Student-Id': '30000000-0000-4000-8000-000000000001',
      },
    })))

    render(<StudentClassroomsIndex
      initialClassrooms={[
        createMockClassroom({ id: mathId, title: 'Math 101' }),
        createMockClassroom({ id: scienceId, title: 'Science 101' }),
      ]}
      studentId="30000000-0000-4000-8000-000000000001"
    />)

    const status = await screen.findByRole('status', { name: 'Attendance check-in is open' })
    expect(status).toHaveTextContent('')
    expect(status).toHaveAttribute('aria-live', 'polite')
    expect(status).toHaveAttribute('aria-busy', 'false')
    expect(status).toHaveClass('shadow-sm', 'ring-1', 'ring-primary/30')
    expect(status).not.toHaveClass('motion-safe:animate-pulse')
    expect(within(screen.getByRole('button', { name: /^Math 101/ })).getByRole('status'))
      .toBe(status)
    expect(within(screen.getByRole('button', { name: /^Science 101/ })).queryByRole('status'))
      .not.toBeInTheDocument()
  })

  it('offers one code entry on an empty home and submits the trimmed code directly', () => {
    render(<StudentClassroomsIndex initialClassrooms={[]} />)
    expect(screen.getByRole('heading', { level: 1, name: 'Classrooms' })).toBeInTheDocument()
    const join = screen.getByRole('button', { name: 'Join classroom' })
    const code = screen.getByRole('textbox', { name: 'Join code' })
    fireEvent.change(code, { target: { value: '   ' } })
    expect(join).toBeDisabled()
    fireEvent.change(code, { target: { value: ' abc123 ' } })
    expect(code).toHaveValue(' ABC123 ')
    fireEvent.click(join)
    expect(push).toHaveBeenCalledExactlyOnceWith('/join/ABC123')
    expect(screen.queryByRole('button', { name: 'More actions' })).not.toBeInTheDocument()
  })
})
