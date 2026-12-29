import userEvent from '@testing-library/user-event'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { LessonCalendar } from '@/components/LessonCalendar'
import { MarkdownPreferenceProvider } from '@/contexts/MarkdownPreferenceContext'
import { TooltipProvider } from '@/ui'
import type { Announcement, Assignment, ClassworkMaterial, Classroom, LessonPlan, TestAssessment, TiptapContent } from '@/types'
import type { ReactNode } from 'react'

// Mock the keyboard shortcut hook
vi.mock('@/hooks/use-keyboard-shortcut-hint', () => ({
  useKeyboardShortcutHint: () => ({ rightPanel: '⌘]' }),
}))

const mockClassroom: Classroom = {
  id: 'cls-123',
  teacher_id: 't1',
  title: 'Test Classroom',
  class_code: 'ABC123',
  theme_color: 'blue',
  term_label: null,
  allow_enrollment: true,
  start_date: '2026-01-01',
  end_date: '2026-06-01',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
}

const mondayAssignment: Assignment = {
  id: 'assignment-1',
  classroom_id: 'cls-123',
  title: 'Week 11 test',
  description: 'Test instructions',
  instructions_markdown: 'Test instructions',
  rich_instructions: null,
  due_at: '2026-03-16T16:00:00.000Z',
  position: 0,
  is_draft: false,
  released_at: '2026-03-10T00:00:00.000Z',
  track_authenticity: false,
  created_by: 't1',
  created_at: '2026-03-01T00:00:00.000Z',
  updated_at: '2026-03-01T00:00:00.000Z',
}

const lessonPlanContent: TiptapContent = {
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'All mode lesson' }] }],
}

const allModeLessonPlan: LessonPlan = {
  id: 'lesson-plan-1',
  classroom_id: 'cls-123',
  date: '2026-03-16',
  content: lessonPlanContent,
  content_markdown: 'All mode lesson',
  created_at: '2026-03-01T00:00:00.000Z',
  updated_at: '2026-03-01T00:00:00.000Z',
}

const markdownAnnouncement: Announcement = {
  id: 'announcement-1',
  classroom_id: 'cls-123',
  content: 'Read the [course outline](https://example.com/outline) before class.',
  created_by: 't1',
  scheduled_for: null,
  created_at: '2026-03-16T14:00:00.000Z',
  updated_at: '2026-03-16T14:00:00.000Z',
}

function Wrapper({ children }: { children: ReactNode }) {
  return <TooltipProvider>{children}</TooltipProvider>
}

function MarkdownPreferenceWrapper({ children }: { children: ReactNode }) {
  return (
    <MarkdownPreferenceProvider>
      <TooltipProvider>{children}</TooltipProvider>
    </MarkdownPreferenceProvider>
  )
}

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  window.localStorage.clear()
})

describe('LessonCalendar', () => {
  const neighboringPlan = { ...allModeLessonPlan, id: 'neighbor-plan', date: '2026-03-17',
    content_markdown: 'Neighboring long preview\n\nA second paragraph that should keep its compact density.' }

  it.each([false, true])('alternates whole months across split weeks and New Year (teacher planning: %s)', teacherPlanning => {
    const classroom = { ...mockClassroom, start_date: '2026-11-29', end_date: '2027-01-03' }
    const { container } = render(<LessonCalendar classroom={classroom} lessonPlans={[]}
      viewMode="grid" currentDate={new Date(2026, 11, 1)} editable={teacherPlanning} teacherPlanning={teacherPlanning}
      showEmptyWeekends onDateChange={vi.fn()} onViewModeChange={vi.fn()} />, { wrapper: Wrapper })
    const cells = container.querySelectorAll('[data-calendar-date]')
    expect(cells).toHaveLength(36)
    for (const cell of cells) {
      const december = cell.getAttribute('data-calendar-date')!.startsWith('2026-12')
      expect(cell).toHaveClass(december ? 'calendar-month-tint' : 'bg-surface')
      expect(cell.className).not.toContain('border-strong')
      expect(cell.firstElementChild?.className).not.toContain('bg-surface')
    }
  })

  it.each(['list', 'grid'] as const)('uses one workspace scroller for the full %s term', viewMode => {
    const { container } = render(<LessonCalendar classroom={mockClassroom} lessonPlans={[]}
      viewMode={viewMode} currentDate={new Date('2026-03-15T12:00:00')} editable={false}
      showHeader={false} constrainToWorkspace onDateChange={vi.fn()} onViewModeChange={vi.fn()} />, { wrapper: Wrapper })
    const firstDay = container.querySelector('[data-calendar-date="2026-01-01"]')!
    const lastDay = container.querySelector('[data-calendar-date="2026-06-01"]')!
    const scrollOwner = firstDay.closest('.overflow-auto')
    expect(scrollOwner).toHaveClass('min-h-40', 'flex-1', 'isolate')
    expect(scrollOwner).toHaveAttribute('tabindex', '0')
    expect(scrollOwner).toHaveAccessibleName('Calendar dates')
    expect(lastDay.closest('.overflow-auto')).toBe(scrollOwner)
    expect(container.querySelectorAll('.overflow-auto')).toHaveLength(1)
  })

  it('keeps the neighboring preview in place when editing a lesson', () => {
    render(<LessonCalendar classroom={mockClassroom} lessonPlans={[allModeLessonPlan, neighboringPlan]}
      viewMode="grid" currentDate={new Date('2026-03-15T12:00:00')} editable
      onDateChange={vi.fn()} onViewModeChange={vi.fn()} />, { wrapper: Wrapper })
    const neighborPreview = screen.getByRole('button', { name: 'Edit lesson for March 17, 2026' })
    fireEvent.click(screen.getByText('All mode lesson'))
    expect(screen.getByRole('button', { name: 'Edit lesson for March 17, 2026' })).toBe(neighborPreview)
  })

  it('keeps the next editor open when a same-week editor closes', () => {
    render(<LessonCalendar classroom={mockClassroom} lessonPlans={[allModeLessonPlan, neighboringPlan]}
      viewMode="grid" currentDate={new Date('2026-03-15T12:00:00')} editable
      onDateChange={vi.fn()} onViewModeChange={vi.fn()} />, { wrapper: Wrapper })
    fireEvent.click(screen.getByText('All mode lesson'))
    const oldEditor = screen.getByRole('textbox', { name: 'Lesson plan for March 16, 2026' })
    fireEvent.click(screen.getByText(/Neighboring long preview/))
    fireEvent.blur(oldEditor)
    expect(screen.getByRole('textbox', { name: 'Lesson plan for March 17, 2026' })).toBeInTheDocument()
  })

  it('keeps the grid editor mounted when placing the caret again', () => {
    const onContentChange = vi.fn()
    render(<LessonCalendar classroom={mockClassroom} lessonPlans={[allModeLessonPlan]}
      viewMode="grid" currentDate={new Date('2026-03-15T12:00:00')} editable
      onContentChange={onContentChange} onDateChange={vi.fn()} onViewModeChange={vi.fn()} />, { wrapper: Wrapper })
    fireEvent.click(screen.getByText('All mode lesson'))
    const editor = screen.getByRole('textbox', { name: 'Lesson plan for March 16, 2026' })
    fireEvent.click(editor)
    fireEvent.click(editor)
    expect(screen.getByRole('textbox')).toBe(editor)
    expect(onContentChange).not.toHaveBeenCalled()
  })

  it.each(['Escape', 'blur'])('closes the grid editor on %s', command => {
    const onContentChange = vi.fn()
    render(<LessonCalendar classroom={mockClassroom} lessonPlans={[allModeLessonPlan]}
      viewMode="grid" currentDate={new Date('2026-03-15T12:00:00')} editable
      onContentChange={onContentChange} onDateChange={vi.fn()} onViewModeChange={vi.fn()} />, { wrapper: Wrapper })
    fireEvent.click(screen.getByText('All mode lesson'))
    const editor = screen.getByRole('textbox')
    editor.focus()
    if (command === 'Escape') fireEvent.keyDown(editor, { key: 'Escape' })
    else fireEvent.blur(editor)
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(onContentChange).not.toHaveBeenCalled()
    if (command === 'Escape') expect(screen.getByRole('button', { name: 'Edit lesson for March 16, 2026' })).toHaveFocus()
  })

  describe('All view row heights', () => {
    it('renders rows with auto height in all view for content-based sizing', () => {
      const { container } = render(
        <LessonCalendar
          classroom={mockClassroom}
          lessonPlans={[]}
          viewMode="grid"
          currentDate={new Date('2026-03-15')}
          editable={false}
          onDateChange={vi.fn()}
          onViewModeChange={vi.fn()}
        />,
        { wrapper: Wrapper }
      )

      // Find the grid element by looking for the one with grid-template-rows style
      const grids = container.querySelectorAll('[class*="grid"]')
      const calendarGrid = Array.from(grids).find(g => g.getAttribute('style')?.includes('grid-template-rows'))
      expect(calendarGrid).toBeTruthy()

      const style = calendarGrid?.getAttribute('style')
      // All view uses auto rows so content determines height
      expect(style).toContain('grid-template-rows: auto')
    })

    it('renders the complete term in chronological order in the named agenda', () => {
      render(<LessonCalendar classroom={mockClassroom} lessonPlans={[]} viewMode="list"
        currentDate={new Date('2026-03-16T12:00:00')} editable={false}
        onDateChange={vi.fn()} onViewModeChange={vi.fn()} />, { wrapper: Wrapper })
      const days = within(screen.getByRole('region', { name: 'Term agenda' })).getAllByRole('article')
      expect(days).toHaveLength(152)
      expect(within(days[0]).getByRole('button', { name: 'Open Thursday, January 1, 2026' })).toBeInTheDocument()
      expect(within(days.at(-1)!).getByRole('button', { name: 'Open Monday, June 1, 2026' })).toBeInTheDocument()
    })
  })

  it('routes Term agenda events through existing callbacks without opening a lesson editor', () => {
    const onAssignmentClick = vi.fn()
    const onAnnouncementClick = vi.fn()
    render(<LessonCalendar classroom={mockClassroom} lessonPlans={[allModeLessonPlan]}
      assignments={[mondayAssignment]} announcements={[{ ...markdownAnnouncement, title: 'Course outline reminder' }]}
      viewMode="list" currentDate={new Date('2026-03-16T12:00:00')} editable={true}
      onDateChange={vi.fn()} onViewModeChange={vi.fn()}
      onAssignmentClick={onAssignmentClick} onAnnouncementClick={onAnnouncementClick} />,
      { wrapper: Wrapper })
    const agenda = screen.getByRole('region', { name: 'Term agenda' })
    fireEvent.click(within(agenda).getByRole('button', { name: 'Due: Week 11 test' }))
    expect(onAssignmentClick).toHaveBeenCalledExactlyOnceWith(mondayAssignment)
    fireEvent.click(within(agenda).getByRole('button', { name: 'Course outline reminder' }))
    expect(onAnnouncementClick).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('offers a named Today control', () => {
    render(<LessonCalendar classroom={mockClassroom} lessonPlans={[]} viewMode="list"
      currentDate={new Date('2026-03-15')} editable={false}
      onDateChange={vi.fn()} onViewModeChange={vi.fn()} />, { wrapper: Wrapper })
    expect(screen.getByRole('button', { name: 'Today' })).toBeEnabled()
  })

  it.each([
    { state: 'previous week fits', previousTop: 200, keyboardScroll: false, expectedScroll: 288 },
    { state: 'previous week is tall', previousTop: 60, keyboardScroll: false, expectedScroll: 368 },
    { state: 'keyboard user has scrolled', previousTop: 200, keyboardScroll: true, expectedScroll: 120 },
  ])('positions the loaded Grid when $state', ({ previousTop, keyboardScroll, expectedScroll }) => {
    vi.useFakeTimers()
    const today = new Date('2026-03-16T16:00:00Z')
    vi.setSystemTime(today)
    const classroom = { ...mockClassroom, start_date: '2026-03-01', end_date: '2026-04-01' }
    const calendar = (loading: boolean) => <LessonCalendar classroom={classroom} lessonPlans={[]} viewMode="grid"
      currentDate={today} editable={false} initialSourcesLoading={loading}
      onDateChange={vi.fn()} onViewModeChange={vi.fn()} />
    const { rerender } = render(calendar(true), { wrapper: Wrapper })
    const scroller = screen.getByRole('region', { name: 'Calendar dates' })
    scroller.style.scrollPaddingTop = '32px'
    scroller.scrollTop = 120
    Object.defineProperty(scroller, 'clientHeight', { value: 300 })
    vi.spyOn(scroller.querySelector('[data-calendar-date="2026-03-16"]')!, 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(0, 280))
    vi.spyOn(scroller.querySelector('[data-calendar-date="2026-03-09"]')!, 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(0, previousTop))
    if (keyboardScroll) fireEvent.keyDown(scroller, { key: 'PageDown' })
    rerender(calendar(false))
    expect(scroller.scrollTop).toBe(expectedScroll)
  })

  it('opens a focused day dialog from the week header', () => {
    render(
      <LessonCalendar
        classroom={mockClassroom}
        lessonPlans={[]}
        assignments={[mondayAssignment]}
        viewMode="list"
        currentDate={new Date('2026-03-16T12:00:00')}
        editable={false}
        onDateChange={vi.fn()}
        onViewModeChange={vi.fn()}
      />,
      { wrapper: Wrapper }
    )

    fireEvent.click(screen.getByRole('button', { name: /open monday, march 16, 2026/i }))

    const dialog = screen.getByRole('dialog', { name: 'Mon Mar 16, 2026' })

    expect(dialog).toBeInTheDocument()
    expect(within(dialog).getByText('Week 11 test')).toBeInTheDocument()
  })

  it('includes the named reading region in the dialog tab order', async () => {
    const user = userEvent.setup()
    render(<LessonCalendar classroom={mockClassroom} lessonPlans={[allModeLessonPlan]}
      viewMode="list" currentDate={new Date('2026-03-16T12:00:00')}
      editable={false} onDateChange={vi.fn()} onViewModeChange={vi.fn()} />, { wrapper: Wrapper })
    await user.click(screen.getByRole('button', { name: /open monday, march 16, 2026/i }))
    await user.tab()
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close', exact: true })).toHaveFocus()
    await user.tab()
    expect(screen.getByRole('button', { name: 'Previous day' })).toHaveFocus()
    await user.tab()
    expect(screen.getByRole('button', { name: 'Next day' })).toHaveFocus()
    await user.tab()
    const reading = screen.getByRole('region', { name: 'Day lesson and events' })
    expect(reading).toHaveFocus()
    for (const key of ['PageDown', ' ', 'ArrowDown']) fireEvent.keyDown(reading, { key })
    expect(screen.getByRole('dialog', { name: 'Mon Mar 16, 2026' })).toBeInTheDocument()
    fireEvent.keyDown(reading, { key: 'ArrowRight' })
    expect(screen.getByRole('dialog', { name: 'Tue Mar 17, 2026' })).toBeInTheDocument()
    await user.tab({ shift: true })
    expect(screen.getByRole('button', { name: 'Next day' })).toHaveFocus()
  })

  it.each([false, true])('closes logically and retires navigation with reduced motion=%s', (reduced) => {
    vi.useFakeTimers()
    const addListenerSpy = vi.spyOn(window, 'addEventListener')
    const removeListenerSpy = vi.spyOn(window, 'removeEventListener')
    const styleSpy = vi.spyOn(window, 'getComputedStyle').mockImplementation(() => ({
      getPropertyValue: () => '200ms',
    } as unknown as CSSStyleDeclaration))
    const mediaSpy = vi.spyOn(window, 'matchMedia').mockImplementation((media) => ({
      matches: reduced, media, onchange: null, addListener: vi.fn(), removeListener: vi.fn(),
      addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn(),
    }))
    try {
      render(<LessonCalendar classroom={mockClassroom} lessonPlans={[allModeLessonPlan]}
        viewMode="list" currentDate={new Date('2026-03-16T12:00:00')}
        editable={false} onDateChange={vi.fn()} onViewModeChange={vi.fn()} />, { wrapper: Wrapper })
      const opener = screen.getByRole('button', { name: /open monday, march 16, 2026/i })
      opener.focus()
      fireEvent.click(opener)
      const dialog = screen.getByRole('dialog')
      const layer = dialog.closest('[data-modal-state]')!
      const dayListener = addListenerSpy.mock.calls.filter(([event]) => event === 'keydown').at(-1)![1]
      fireEvent.keyDown(document, { key: 'Escape' })
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      expect(opener).toHaveFocus()
      expect(removeListenerSpy).toHaveBeenCalledWith('keydown', dayListener)
      fireEvent.keyDown(window, { key: 'ArrowRight' })
      if (reduced) expect(layer).not.toBeInTheDocument()
      else {
        expect(layer).toBeInTheDocument()
        expect(layer).toHaveAttribute('data-modal-state', 'closing')
        expect(layer).toHaveAttribute('aria-hidden', 'true')
        expect((layer as HTMLElement).inert).toBe(true)
        expect(dialog).toHaveTextContent('Mon Mar 16, 2026')
        expect(dialog).toHaveTextContent('All mode lesson')
      }
      fireEvent.click(opener)
      act(() => vi.advanceTimersByTime(250))
      expect(screen.getByRole('dialog', { name: 'Mon Mar 16, 2026' })).toBeInTheDocument()
      fireEvent.keyDown(window, { key: 'ArrowRight' })
      expect(screen.getByRole('dialog', { name: 'Tue Mar 17, 2026' })).toBeInTheDocument()
      fireEvent.keyDown(document, { key: 'Escape' })
      act(() => vi.advanceTimersByTime(250))
      expect(layer).not.toBeInTheDocument()
    } finally {
      styleSpy.mockRestore(); mediaSpy.mockRestore()
      addListenerSpy.mockRestore(); removeListenerSpy.mockRestore()
    }
  })

  it.each([true, false])('moves a backdated announcement to its saved publication day (editable=%s)', editable => {
    const properties = { classroom: mockClassroom, lessonPlans: [], viewMode: 'list' as const,
      currentDate: new Date('2026-03-16T12:00:00'), editable,
      onDateChange: vi.fn(), onViewModeChange: vi.fn() }
    const post = { ...markdownAnnouncement, is_draft: false, published_at: '2026-03-17T04:00:00Z' }
    const view = render(<LessonCalendar {...properties} announcements={[post]} />, { wrapper: Wrapper })
    fireEvent.click(screen.getByRole('button', { name: /open tuesday, march 17, 2026/i }))
    expect(within(screen.getByRole('dialog')).getByRole('link', { name: 'course outline' })).toBeInTheDocument()
    view.rerender(<LessonCalendar {...properties} announcements={[{ ...post, published_at: '2026-03-16T04:00:00Z' }]} />)
    expect(within(screen.getByRole('dialog')).queryByRole('link', { name: 'course outline' })).not.toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'ArrowLeft' })
    expect(within(screen.getByRole('dialog', { name: 'Mon Mar 16, 2026' })).getByRole('link', { name: 'course outline' })).toBeInTheDocument()
  })

  it('renders announcement markdown in the focused day dialog', () => {
    render(
      <LessonCalendar
        classroom={mockClassroom}
        lessonPlans={[]}
        announcements={[markdownAnnouncement]}
        viewMode="list"
        currentDate={new Date('2026-03-16T12:00:00')}
        editable={false}
        onDateChange={vi.fn()}
        onViewModeChange={vi.fn()}
      />,
      { wrapper: Wrapper }
    )

    fireEvent.click(screen.getByRole('button', { name: /open monday, march 16, 2026/i }))

    const dialog = screen.getByRole('dialog', { name: 'Mon Mar 16, 2026' })
    expect(within(dialog).getByRole('link', { name: 'course outline' })).toHaveAttribute(
      'href',
      'https://example.com/outline',
    )
  })

  it('keeps a scheduled announcement on its publication date after the publication boundary', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-03-17T13:59:59.900Z'))
    const scheduledAnnouncement: Announcement = {
      ...markdownAnnouncement,
      id: 'scheduled-announcement',
      content: 'Publication boundary announcement',
      created_at: '2026-03-16T14:00:00.000Z',
      scheduled_for: '2026-03-17T14:00:00.000Z',
    }
    const announcements = [scheduledAnnouncement]

    render(
      <LessonCalendar
        classroom={mockClassroom}
        lessonPlans={[]}
        announcements={announcements}
        viewMode="list"
        currentDate={new Date('2026-03-16T12:00:00')}
        editable={false}
        onDateChange={vi.fn()}
        onViewModeChange={vi.fn()}
      />,
      { wrapper: Wrapper },
    )

    fireEvent.click(screen.getByRole('button', { name: /open tuesday, march 17, 2026/i }))
    expect(within(screen.getByRole('dialog')).getByText('Publication boundary announcement')).toBeInTheDocument()

    act(() => vi.advanceTimersByTime(200))
    expect(within(screen.getByRole('dialog')).getByText('Publication boundary announcement')).toBeInTheDocument()

    fireEvent.keyDown(document, { key: 'Escape' })
    fireEvent.click(screen.getByRole('button', { name: /open monday, march 16, 2026/i }))
    expect(within(screen.getByRole('dialog')).queryByText('Publication boundary announcement')).not.toBeInTheDocument()
  })

  it('keeps a long-range scheduled announcement on its publication date', () => {
    vi.useFakeTimers()
    const start = new Date('2026-03-01T14:00:00.000Z')
    const publication = new Date('2026-04-15T14:00:00.000Z')
    vi.setSystemTime(start)
    const scheduledAnnouncement: Announcement = {
      ...markdownAnnouncement,
      id: 'long-range-announcement',
      content: 'Long-range publication announcement',
      created_at: start.toISOString(),
      scheduled_for: publication.toISOString(),
    }
    const announcements = [scheduledAnnouncement]
    const props = {
      classroom: mockClassroom,
      lessonPlans: [],
      announcements,
      viewMode: 'list' as const,
      editable: false,
      onDateChange: vi.fn(),
      onViewModeChange: vi.fn(),
    }

    const view = render(
      <LessonCalendar {...props} currentDate={new Date('2026-04-15T12:00:00')} />,
      { wrapper: Wrapper },
    )
    fireEvent.click(screen.getByRole('button', { name: /open wednesday, april 15, 2026/i }))
    expect(within(screen.getByRole('dialog')).getByText('Long-range publication announcement')).toBeInTheDocument()

    act(() => vi.setSystemTime(new Date(publication.getTime() + 100)))
    expect(within(screen.getByRole('dialog')).getByText('Long-range publication announcement')).toBeInTheDocument()

    fireEvent.keyDown(document, { key: 'Escape' })
    view.rerender(<LessonCalendar {...props} currentDate={new Date('2026-03-01T12:00:00')} />)
    fireEvent.click(screen.getByRole('button', { name: /open sunday, march 1, 2026/i }))
    expect(within(screen.getByRole('dialog')).queryByText('Long-range publication announcement')).not.toBeInTheDocument()
  })

  it('allows inline editing in all view', () => {
    render(
      <LessonCalendar
        classroom={mockClassroom}
        lessonPlans={[allModeLessonPlan]}
        viewMode="grid"
        currentDate={new Date('2026-03-16T12:00:00')}
        editable={true}
        onDateChange={vi.fn()}
        onViewModeChange={vi.fn()}
        onContentChange={vi.fn()}
      />,
      { wrapper: Wrapper }
    )

    fireEvent.click(screen.getByText('All mode lesson'))

    expect(
      screen.getByRole('textbox', { name: 'Lesson plan for March 16, 2026' })
    ).toHaveTextContent('All mode lesson')
  })

  it('renders lesson markdown as plain text when the user preference is off', async () => {
    window.localStorage.setItem('pika_show_markdown', 'false')
    const markdownLessonPlan: LessonPlan = {
      ...allModeLessonPlan,
      content_markdown: '### Lesson title\n- **Read** `notes`',
    }

    const { container } = render(
      <LessonCalendar
        classroom={mockClassroom}
        lessonPlans={[markdownLessonPlan]}
        viewMode="list"
        currentDate={new Date('2026-03-16T12:00:00')}
        editable={false}
        onDateChange={vi.fn()}
        onViewModeChange={vi.fn()}
      />,
      { wrapper: MarkdownPreferenceWrapper }
    )

    await waitFor(() => {
      expect(container.querySelector('h3')).toBeNull()
    })
    expect(screen.getAllByText((_, node) => node?.textContent === 'Lesson title\nRead notes').length).toBeGreaterThan(0)
  })
})


describe('test calendar reminders', () => {
  const datedTest = { id: 'calendar-test', title: 'Reminder test', status: 'draft', test_date: '2026-03-21' } as TestAssessment
  const undatedTest = { ...datedTest, id: 'undated-test', title: 'Undated test', test_date: null }
  it.each(['list', 'grid'] as const)('renders a weekend test and navigates in %s view, omitting undated tests', (viewMode) => {
    const onTestClick = vi.fn()
    render(<LessonCalendar classroom={mockClassroom} lessonPlans={[]} tests={[datedTest, undatedTest]}
      viewMode={viewMode} currentDate={new Date(2026, 2, 18)} editable={false}
      onDateChange={vi.fn()} onViewModeChange={vi.fn()} onTestClick={onTestClick} />, { wrapper: Wrapper })
    const link = screen.getByRole('button', { name: 'Test: Reminder test [Draft]' })
    expect(screen.queryByText('Test: Undated test')).not.toBeInTheDocument()
    fireEvent.click(link)
    expect(onTestClick).toHaveBeenCalledWith(datedTest)
  })
  it.each(['grid'] as const)('reserves touch-sized grid columns and bounded scrolling in %s view', (viewMode) => {
    const { container } = render(<LessonCalendar classroom={mockClassroom} lessonPlans={[]} tests={[datedTest]}
      viewMode={viewMode} currentDate={new Date(2026, 2, 18)} editable={false}
      onDateChange={vi.fn()} onViewModeChange={vi.fn()} />, { wrapper: Wrapper })
    const grid = Array.from(container.querySelectorAll('div')).find(element => element.style.gridTemplateRows)
    expect(grid?.style.gridTemplateColumns.match(/minmax\(var\(--size-control-min\),/g)).toHaveLength(7)
    expect(grid?.closest('.overflow-auto')).toBeInTheDocument()
    const testButton = screen.getByRole('button', { name: 'Test: Reminder test [Draft]' })
    expect(testButton).toHaveClass('min-w-control', 'min-h-control')
    expect(testButton).not.toHaveClass('min-w-0')
  })
  it('shows the reminder in the day presentation and closes it on test navigation', async () => {
    const onTestClick = vi.fn()
    render(<LessonCalendar classroom={mockClassroom} lessonPlans={[]} tests={[datedTest]}
      viewMode="list" currentDate={new Date(2026, 2, 18)} editable={false}
      onDateChange={vi.fn()} onViewModeChange={vi.fn()} onTestClick={onTestClick} />, { wrapper: Wrapper })
    fireEvent.click(screen.getByRole('button', { name: 'Open Saturday, March 21, 2026' }))
    const dialog = screen.getByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Test: Reminder test [Draft]' }))
    expect(onTestClick).toHaveBeenCalledWith(datedTest)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })
})


describe('material calendar chips', () => {
  const material = { id: 'material-1', classroom_id: 'cls-123', title: 'Course reading', is_draft: false,
    released_at: '2026-03-21T14:00:00Z', created_at: '2026-03-01T12:00:00Z' } as ClassworkMaterial
  it.each([true, false])('moves a backdated material to its saved calendar day for editable=%s', editable => {
    const props = { classroom: mockClassroom, lessonPlans: [], materials: [material], viewMode: 'list' as const,
      currentDate: new Date('2026-03-16T12:00:00'), editable, onDateChange: vi.fn(), onViewModeChange: vi.fn() }
    const view = render(<LessonCalendar {...props} />, { wrapper: Wrapper })
    const day = (label: string) => screen.getByRole('button', { name: label }).closest('article')!
    // The day owns its date even when its child material is independently actionable.
    expect(day('Open Saturday, March 21, 2026')).toContainElement(screen.getByRole('button', { name: 'Material: Course reading' }))
    view.rerender(<LessonCalendar {...props} materials={[{ ...material, released_at: '2026-03-20T04:00:00Z' }]} />)
    expect(day('Open Friday, March 20, 2026')).toContainElement(screen.getByRole('button', { name: 'Material: Course reading' }))
    expect(day('Open Saturday, March 21, 2026')).not.toContainElement(screen.getByRole('button', { name: 'Material: Course reading' }))
  })
  it.each(['list', 'grid'] as const)('opens the exact weekend material in %s view and excludes drafts', viewMode => {
    const onMaterialClick = vi.fn()
    render(<LessonCalendar classroom={mockClassroom} lessonPlans={[]} materials={[material, { ...material, id: 'draft', title: 'Hidden draft', is_draft: true }]}
      viewMode={viewMode} currentDate={new Date('2026-03-16T12:00:00')} editable
      onDateChange={vi.fn()} onViewModeChange={vi.fn()} onMaterialClick={onMaterialClick} />, { wrapper: Wrapper })
    fireEvent.click(screen.getByRole('button', { name: 'Material: Course reading' }))
    expect(onMaterialClick).toHaveBeenCalledWith(material)
    expect(screen.queryByText(/Hidden draft/)).not.toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  })
  it('offers material navigation from the focused day dialog', () => {
    const onMaterialClick = vi.fn()
    render(<LessonCalendar classroom={mockClassroom} lessonPlans={[]} materials={[material]}
      viewMode="list" currentDate={new Date('2026-03-16T12:00:00')} editable={false}
      onDateChange={vi.fn()} onViewModeChange={vi.fn()} onMaterialClick={onMaterialClick} />, { wrapper: Wrapper })
    fireEvent.click(screen.getByRole('button', { name: 'Open Saturday, March 21, 2026' }))
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Material: Course reading' }).querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Material: Course reading' })).toHaveTextContent(/^Course reading$/)
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Material: Course reading' }))
    expect(onMaterialClick).toHaveBeenCalledWith(material)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

describe('teacher planning presentation', () => {
  it.each(['list', 'grid'] as const)('offers one next empty class in %s', viewMode => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-03-16T16:00:00Z'))
    render(<LessonCalendar classroom={mockClassroom} lessonPlans={[allModeLessonPlan]}
      viewMode={viewMode} currentDate={new Date('2026-03-16T12:00:00')} editable teacherPlanning showHeader={false}
      onDateChange={vi.fn()} onViewModeChange={vi.fn()} />, { wrapper: Wrapper })
    const add = screen.getByRole('button', { name: 'Add lesson for March 17, 2026' })
    expect(add).toHaveTextContent('Add lesson')
    expect(screen.getAllByText('Add lesson')).toHaveLength(1)
    expect(screen.getByText('Today')).toBeInTheDocument()
  })

  it('hides only empty weekends in the teacher list and preserves weekend activity for navigation', () => {
    const onAssignmentClick = vi.fn()
    const weekendAssignment = { ...mondayAssignment, due_at: '2026-03-21T16:00:00Z' }
    const { container } = render(<LessonCalendar classroom={mockClassroom} lessonPlans={[]}
      assignments={[weekendAssignment]} viewMode="list" currentDate={new Date('2026-03-16T12:00:00')}
      editable={false} teacherPlanning onDateChange={vi.fn()} onViewModeChange={vi.fn()}
      onAssignmentClick={onAssignmentClick} />, { wrapper: Wrapper })
    expect(container.querySelector('[data-calendar-date="2026-03-22"]')).toBeNull()
    expect(container.querySelector('[data-calendar-date="2026-03-21"]')).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Due: Week 11 test' }))
    expect(onAssignmentClick).toHaveBeenCalledWith(weekendAssignment)
  })
})

describe('teacher calendar responsive context', () => {
  it('anchors Grid to the last visible date when a past term ends on a hidden Sunday', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-05-04T16:00:00Z'))
    const classroom = { ...mockClassroom, start_date: '2026-01-01', end_date: '2026-04-26' }
    const calendar = (loading: boolean) => <LessonCalendar classroom={classroom} lessonPlans={[]} teacherPlanning
      viewMode="grid" currentDate={new Date('2026-05-04T12:00:00')} editable={false} initialSourcesLoading={loading}
      onDateChange={vi.fn()} onViewModeChange={vi.fn()} />
    const { rerender } = render(calendar(true), { wrapper: Wrapper })
    const scroller = screen.getByRole('region', { name: 'Calendar dates' })
    expect(scroller.querySelector('[data-calendar-date="2026-04-26"]')).toBeNull()
    const friday = scroller.querySelector('[data-calendar-date="2026-04-24"]')!
    expect(friday).not.toBeNull()
    scroller.style.scrollPaddingTop = '32px'
    scroller.scrollTop = 120
    vi.spyOn(scroller, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100))
    vi.spyOn(friday, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 380))
    rerender(calendar(false))
    expect(scroller.scrollTop).toBe(368)
  })

  it('shows empty weekend dates on request and keeps weekend class days visible when hidden', () => {
    const classDays = [{ id: 'day', classroom_id: mockClassroom.id, date: '2026-03-22', prompt_text: null, is_class_day: true }]
    const props = { classroom: mockClassroom, lessonPlans: [], classDays, viewMode: 'list' as const,
      currentDate: new Date('2026-03-16'), editable: false, teacherPlanning: true, onDateChange: vi.fn(), onViewModeChange: vi.fn() }
    const { container, rerender } = render(<LessonCalendar {...props} />, { wrapper: Wrapper })
    expect(container.querySelector('[data-calendar-date="2026-03-22"]')).not.toBeNull()
    expect(container.querySelector('[data-calendar-date="2026-03-28"]')).toBeNull()
    rerender(<LessonCalendar {...props} showEmptyWeekends />)
    expect(container.querySelector('[data-calendar-date="2026-03-28"]')).not.toBeNull()
    expect(screen.getByText('Mar 23 – Mar 29')).toBeInTheDocument()
  })

  it('scrolls to a requested month in the continuous teacher term', () => {
    const props = { classroom: mockClassroom, lessonPlans: [], viewMode: 'list' as const,
      currentDate: new Date('2026-03-16'), editable: false, teacherPlanning: true, onDateChange: vi.fn(), onViewModeChange: vi.fn() }
    const { rerender } = render(<LessonCalendar {...props} />, { wrapper: Wrapper })
    const scroller = screen.getByRole('region', { name: 'Calendar dates' })
    const april = scroller.querySelector('[data-calendar-date="2026-04-01"]')!
    vi.spyOn(scroller, 'getBoundingClientRect').mockReturnValue({ top: 100 } as DOMRect)
    vi.spyOn(april, 'getBoundingClientRect').mockReturnValue({ top: 350 } as DOMRect)
    Object.defineProperty(april.closest('[data-calendar-month]')!.firstElementChild, 'offsetHeight', { value: 30 })
    scroller.scrollTop = 0
    rerender(<LessonCalendar {...props} monthRequest={{ date: new Date(2026, 3, 1), id: 1 }} />)
    expect(scroller.scrollTop).toBe(220)
    rerender(<LessonCalendar {...props} monthRequest={{ date: new Date(2026, 3, 1), id: 1 }} />)
    expect(scroller.scrollTop).toBe(220)
  })

  it('keeps the requested month at its landing position and tracks later scrolling', () => {
    const onDateChange = vi.fn()
    const props = { classroom: mockClassroom, lessonPlans: [], viewMode: 'list' as const,
      currentDate: new Date('2026-04-01T12:00:00'), editable: false, teacherPlanning: true,
      onDateChange, onViewModeChange: vi.fn() }
    const { rerender } = render(<LessonCalendar {...props} />, { wrapper: Wrapper })
    const scroller = screen.getByRole('region', { name: 'Calendar dates' })
    const april = scroller.querySelector<HTMLElement>('[data-calendar-date="2026-04-01"]')!
    const march = scroller.querySelector<HTMLElement>('[data-calendar-date="2026-03-30"]')!
    vi.spyOn(scroller, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100))
    vi.spyOn(april, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 350, 100, 50))
    vi.spyOn(march, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 100, 50))
    Object.defineProperty(april.closest('[data-calendar-month]')!.firstElementChild, 'offsetHeight', { value: 30 })
    rerender(<LessonCalendar {...props} monthRequest={{ date: new Date(2026, 3, 1), id: 1 }} />)
    fireEvent.scroll(scroller)
    expect(onDateChange).not.toHaveBeenCalled()
    scroller.scrollTop += 40
    fireEvent.scroll(scroller)
    expect(onDateChange).toHaveBeenCalledWith(new Date('2026-03-30T00:00:00'))
  })

  it.each([false, true])('preserves month navigation when sources settle in the same render: %s', sameRender => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-03-16T16:00:00Z'))
    const onDateChange = vi.fn()
    const props = { classroom: mockClassroom, lessonPlans: [], viewMode: 'list' as const,
      currentDate: new Date('2026-03-16'), editable: false, teacherPlanning: true,
      onDateChange, onViewModeChange: vi.fn() }
    const { rerender } = render(<LessonCalendar {...props} initialSourcesLoading />, { wrapper: Wrapper })
    const scroller = screen.getByRole('region', { name: 'Calendar dates' })
    const april = scroller.querySelector<HTMLElement>('[data-calendar-date="2026-04-01"]')!
    const today = scroller.querySelector<HTMLElement>('[data-calendar-date="2026-03-16"]')!
    vi.spyOn(scroller, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100))
    vi.spyOn(april, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 350, 100, 50))
    vi.spyOn(today.closest<HTMLElement>('[data-calendar-month]')!, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 280))
    Object.defineProperty(april.closest('[data-calendar-month]')!.firstElementChild, 'offsetHeight', { value: 30 })
    scroller.scrollTop = 0
    const request = { date: new Date(2026, 3, 1), id: 1 }
    rerender(<LessonCalendar {...props} initialSourcesLoading={!sameRender} monthRequest={request} />)
    if (!sameRender) rerender(<LessonCalendar {...props} initialSourcesLoading={false} monthRequest={request} />)
    expect(scroller.scrollTop).toBe(220)
    fireEvent.scroll(scroller)
    expect(onDateChange).not.toHaveBeenCalled()
  })

  it('uses touch-sized equal teacher grid columns on narrow screens and honors weekend visibility', () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(query => ({
      matches: false, media: query, onchange: null, addListener: vi.fn(), removeListener: vi.fn(),
      addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn(),
    }))
    const calendar = (showEmptyWeekends: boolean) => <LessonCalendar classroom={mockClassroom}
      lessonPlans={[]} viewMode="grid" currentDate={new Date('2026-03-16')} editable={false}
      teacherPlanning showEmptyWeekends={showEmptyWeekends} onDateChange={vi.fn()} onViewModeChange={vi.fn()} />
    const { container, rerender } = render(calendar(true), { wrapper: Wrapper })
    const columns = () => container.querySelector<HTMLElement>('.grid[style*="grid-template-rows"]')!.style.gridTemplateColumns
    expect(columns()).toBe(Array(7).fill('minmax(var(--size-control-min), 1fr)').join(' '))
    rerender(calendar(false))
    expect(columns()).toBe(Array(5).fill('minmax(var(--size-control-min), 1fr)').join(' '))
  })

  it('widens only populated weekend columns on desktop and leaves student columns unchanged', () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(query => ({
      matches: query === '(min-width: 768px)', media: query, onchange: null,
      addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(),
      removeEventListener: vi.fn(), dispatchEvent: vi.fn(),
    }))
    const saturday = { ...mondayAssignment, due_at: '2026-03-21T16:00:00Z' }
    const calendar = (teacher: boolean, assignments: Assignment[]) => <LessonCalendar classroom={mockClassroom}
      lessonPlans={[]} assignments={assignments} viewMode="grid" currentDate={new Date('2026-03-16')}
      editable={false} teacherPlanning={teacher} showEmptyWeekends onDateChange={vi.fn()} onViewModeChange={vi.fn()} />
    const { container, rerender } = render(calendar(true, [saturday]), { wrapper: Wrapper })
    const grid = () => container.querySelector<HTMLElement>('.grid[style*="grid-template-rows"]')!
    expect(grid().style.gridTemplateColumns).toContain('clamp(118px, 10vw, 150px)')
    expect(screen.getByText('Sat')).toBeInTheDocument()
    expect(screen.getByText('Sun')).toBeInTheDocument()
    rerender(calendar(false, [saturday]))
    expect(grid().style.gridTemplateColumns).not.toContain('clamp')
    rerender(calendar(true, []))
    expect(grid().style.gridTemplateColumns).not.toContain('clamp')
  })

  it.each([false, true])('anchors the current week after loading, preserving user scrolling: %s', interacted => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-03-16T16:00:00Z'))
    const date = new Date('2026-03-16')
    const calendar = (loading: boolean) => <LessonCalendar classroom={mockClassroom} lessonPlans={[]} teacherPlanning
      viewMode="list" currentDate={date} editable={false} initialSourcesLoading={loading}
      onDateChange={vi.fn()} onViewModeChange={vi.fn()} />
    const { rerender } = render(calendar(true), { wrapper: Wrapper })
    const scroller = screen.getByRole('region', { name: 'Calendar dates' })
    scroller.scrollTop = 120
    vi.spyOn(scroller, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100))
    const today = scroller.querySelector<HTMLElement>('[data-calendar-date="2026-03-16"]')!
    const week = today.closest<HTMLElement>('[data-calendar-month]')!
    vi.spyOn(week, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 280))
    if (interacted) fireEvent.wheel(scroller)
    rerender(calendar(false))
    expect(scroller.scrollTop).toBe(interacted ? 120 : 300)
  })
})
