import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactElement } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { useState } from 'react'
import { LessonDayCell } from '@/components/LessonDayCell'
import * as markdownPreference from '@/contexts/MarkdownPreferenceContext'
import { TooltipProvider } from '@/ui'
import type { Announcement, Assignment, CalendarTest, ClassworkMaterial, LessonPlan, TiptapContent } from '@/types'

const content: TiptapContent = {
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Lesson text' }] }],
}

const lessonPlan: LessonPlan = {
  id: 'plan-1',
  classroom_id: 'class-1',
  date: '2026-03-13',
  content,
  content_markdown: 'Lesson text',
  created_at: '2026-03-13T00:00:00.000Z',
  updated_at: '2026-03-13T00:00:00.000Z',
}

const longAnnouncement: Announcement = {
  id: 'announcement-1',
  classroom_id: 'class-1',
  content: 'Long announcement text that should remain fully visible in the tooltip instead of being clipped to a single short preview line for the calendar.',
  created_by: 'teacher-1',
  scheduled_for: null,
  created_at: '2026-03-13T00:00:00.000Z',
  updated_at: '2026-03-13T00:00:00.000Z',
}

const multiLineAnnouncement: Announcement = {
  ...longAnnouncement,
  id: 'announcement-2',
  content: `${'This announcement keeps going so the tooltip has enough text to wrap onto multiple lines in a narrower tooltip. '.repeat(3)}Final sentence should still be visible.`,
}

const markdownAnnouncement: Announcement = {
  ...longAnnouncement,
  id: 'announcement-3',
  content: 'Read the [course outline](https://example.com/outline) before class.',
}

const titledAnnouncementTitle = 'Test reminder with a very long title that should truncate in the calendar'

const titledAnnouncement: Announcement = {
  ...longAnnouncement,
  id: 'announcement-4',
  title: titledAnnouncementTitle,
}

const scheduledAnnouncement: Announcement = {
  ...longAnnouncement,
  id: 'announcement-5',
  scheduled_for: '2099-03-14T12:00:00.000Z',
}

function renderWithTooltip(ui: ReactElement) {
  return render(<TooltipProvider>{ui}</TooltipProvider>)
}

describe('LessonDayCell', () => {
  it('keeps a touch edit through transient focus loss and finishes on a real blur', async () => {
    const finish = vi.fn()
    vi.stubGlobal('matchMedia', (media: string) => ({
      matches: media === '(pointer: coarse)', media, addEventListener: vi.fn(), removeEventListener: vi.fn(),
    }))
    try {
      renderWithTooltip(<LessonDayCell date={lessonPlan.date} day={new Date('2026-03-13T12:00:00')}
        lessonPlan={lessonPlan} isWeekend={false} isToday={false} editable onEditEnd={finish} />)
      fireEvent.click(screen.getByText('Lesson text'))
      const editor = await screen.findByRole('textbox')
      editor.focus()
      fireEvent.blur(editor)
      editor.focus()
      await new Promise(resolve => requestAnimationFrame(resolve))
      expect(finish).not.toHaveBeenCalled()
      editor.blur()
      await waitFor(() => expect(finish).toHaveBeenCalledWith(lessonPlan.date, 'Lesson text'))
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('opens without scrolling the whole cell and restores the grid edit action on Escape', async () => {
    const scrollIntoView = vi.fn()
    const { container } = renderWithTooltip(<LessonDayCell date={lessonPlan.date}
      day={new Date('2026-03-13T12:00:00')} lessonPlan={lessonPlan} isWeekend={false} isToday={false} editable />)
    container.firstElementChild!.scrollIntoView = scrollIntoView
    fireEvent.click(screen.getByText('Lesson text'))
    expect(scrollIntoView).not.toHaveBeenCalled()
    const editor = screen.getByRole('textbox')
    editor.focus()
    fireEvent.keyDown(editor, { key: 'Escape' })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit lesson for March 13, 2026' })).toHaveFocus())
  })

  // Complements useLessonCellMotion's late-editor geometry test with the real
  // cell's fallback retirement, editor semantics and Escape focus handoff.
  it('keeps a retired preview available for the editor handoff without duplicate edit targets', async () => {
    const { container } = renderWithTooltip(<LessonDayCell date={lessonPlan.date}
      day={new Date('2026-03-13T12:00:00')} lessonPlan={lessonPlan}
      isWeekend={false} isToday={false} editable />)
    const preview = screen.getByRole('button', { name: 'Edit lesson for March 13, 2026' })
    fireEvent.click(preview)
    const editor = await screen.findByRole('textbox')
    expect(preview).toBeInTheDocument()
    expect(preview).toHaveAttribute('inert')
    expect(preview).toHaveAttribute('aria-hidden', 'true')
    expect(preview).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Edit lesson for March 13, 2026' })).not.toBeInTheDocument()
    editor.focus()
    fireEvent.keyDown(editor, { key: 'Escape' })
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(preview).not.toHaveAttribute('inert')
    expect(preview).not.toHaveAttribute('aria-hidden')
    expect(preview).toBeEnabled()
    expect(preview).toHaveFocus()
    expect(container.querySelector('[data-lesson-exit]')).toBeNull()
  })

  it('retires the editor immediately when editing permission is removed', () => {
    const props = { date: lessonPlan.date, day: new Date('2026-03-13T12:00:00'), lessonPlan,
      isWeekend: false, isToday: false, editable: true }
    const { rerender } = renderWithTooltip(<LessonDayCell {...props} />)
    fireEvent.click(screen.getByText('Lesson text'))
    expect(screen.getByRole('textbox')).toBeInTheDocument()
    rerender(<TooltipProvider><LessonDayCell {...props} editable={false} /></TooltipProvider>)
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    rerender(<TooltipProvider><LessonDayCell {...props} /></TooltipProvider>)
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  })

  it.each([
    { layout: 'agenda' as const, isWeekend: false },
    { layout: 'agenda' as const, isWeekend: true },
    { layout: 'grid' as const, isWeekend: false },
    { layout: 'grid' as const, isWeekend: true },
  ])('opens a named Test link without editing the lesson in $layout, weekend=$isWeekend', ({ layout, isWeekend }) => {
    const test: CalendarTest = { id: 'test-1', title: 'Ecosystems test', status: 'active', test_date: lessonPlan.date }
    const onTestClick = vi.fn()
    const onContentChange = vi.fn()
    renderWithTooltip(<LessonDayCell date={lessonPlan.date} day={new Date(`${lessonPlan.date}T12:00:00`)}
      lessonPlan={lessonPlan} tests={[test]} layout={layout} isWeekend={isWeekend} isToday={false}
      editable onTestClick={onTestClick} onContentChange={onContentChange} />)
    fireEvent.click(screen.getByRole('button', { name: 'Test: Ecosystems test' }))
    expect(onTestClick).toHaveBeenCalledWith(test)
    expect(onContentChange).not.toHaveBeenCalled()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  })

  it.each(['agenda', 'grid'] as const)('opens a scheduled material without editing the lesson in %s', async layout => {
    const user = userEvent.setup()
    const material = { id: 'reading', title: 'Next reading', is_draft: false, released_at: '2099-01-01T12:00:00Z' } as ClassworkMaterial
    const onMaterialClick = vi.fn()
    renderWithTooltip(<LessonDayCell date={lessonPlan.date} day={new Date(`${lessonPlan.date}T12:00:00`)}
      lessonPlan={lessonPlan} materials={[material]} layout={layout} isWeekend={false} isToday={false}
      editable onMaterialClick={onMaterialClick} />)
    const materialChip = screen.getByRole('button', { name: 'Material: Next reading [Scheduled]' })
    expect(materialChip).toHaveTextContent(/^Next reading \[Scheduled\]$/)
    fireEvent.click(materialChip)
    expect(onMaterialClick).toHaveBeenCalledWith(material)
    materialChip.focus()
    await user.keyboard('{Enter}')
    expect(onMaterialClick).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  })

  function Harness() {
    const [plan, setPlan] = useState<LessonPlan | null>(lessonPlan)

    return (
      <LessonDayCell
        date="2026-03-13"
        day={new Date('2026-03-13T12:00:00.000Z')}
        lessonPlan={plan}
        isWeekend={false}
        isToday={false}
        editable={true}
        onContentChange={(date, contentMarkdown) => {
          setPlan((current) => {
            if (!contentMarkdown.trim()) {
              return null
            }

            return {
              ...(current ?? {
                ...lessonPlan,
                id: `local-${date}`,
                date,
              }),
              content_markdown: contentMarkdown,
            }
          })
        }}
      />
    )
  }

  it('enters toolbar-free WYSIWYG edit mode when the preview is clicked', () => {
    const { container } = renderWithTooltip(
      <LessonDayCell
        date="2026-03-13"
        day={new Date('2026-03-13T12:00:00.000Z')}
        lessonPlan={lessonPlan}
        isWeekend={false}
        isToday={false}
        editable={true}
      />
    )

    expect(container.querySelector('.calendar-day-text')).toBeTruthy()
    fireEvent.click(screen.getByRole('button'))
    expect(screen.getByRole('textbox', { name: 'Lesson plan for March 13, 2026' })).toHaveTextContent('Lesson text')
    expect(screen.queryByRole('toolbar')).not.toBeInTheDocument()
  })

  it('does not render default add-lesson-plan prompt text for empty editable cells', () => {
    renderWithTooltip(
      <LessonDayCell
        date="2026-03-14"
        day={new Date('2026-03-14T12:00:00.000Z')}
        lessonPlan={null}
        isWeekend={false}
        isToday={false}
        editable={true}
      />
    )

    expect(screen.queryByText('Add lesson plan...')).not.toBeInTheDocument()

    fireEvent.click(screen.getByText('14'))

    expect(screen.getByRole('textbox')).not.toHaveAttribute('placeholder')
  })

  it('enters inline WYSIWYG edit mode when the date header is clicked', () => {
    const { container } = renderWithTooltip(
      <LessonDayCell
        date="2026-03-13"
        day={new Date('2026-03-13T12:00:00.000Z')}
        lessonPlan={lessonPlan}
        isWeekend={false}
        isToday={false}
        editable={true}
      />
    )

    fireEvent.click(screen.getByText('13'))

    expect(screen.getByRole('textbox', { name: 'Lesson plan for March 13, 2026' })).toHaveTextContent('Lesson text')
    expect(container.querySelector('.ProseMirror')).toBeTruthy()
  })

  it('keeps edited content visible after blur when parent state updates optimistically', async () => {
    const user = userEvent.setup()
    renderWithTooltip(<Harness />)

    fireEvent.click(screen.getByRole('button'))
    const editor = screen.getByRole('textbox', { name: 'Lesson plan for March 13, 2026' })
    editor.focus()
    await user.keyboard('{Control>}a{/Control}Updated lesson text')
    fireEvent.blur(editor)

    expect(screen.getByText('Updated lesson text')).toBeInTheDocument()
  })

  it('keeps edited content visible after pressing escape', async () => {
    const user = userEvent.setup()
    renderWithTooltip(<Harness />)

    fireEvent.click(screen.getByRole('button'))
    const editor = screen.getByRole('textbox', { name: 'Lesson plan for March 13, 2026' })
    editor.focus()
    await user.keyboard('{Control>}a{/Control}Saved via escape')
    fireEvent.keyDown(editor, { key: 'Escape' })

    expect(screen.getByText('Saved via escape')).toBeInTheDocument()
  })

  it('renders markdown preview inside the shared calendar text wrapper', () => {
    renderWithTooltip(
      <LessonDayCell
        date="2026-03-13"
        day={new Date('2026-03-13T12:00:00.000Z')}
        lessonPlan={lessonPlan}
        isWeekend={false}
        isToday={false}
        editable={false}
        plainTextOnly={true}
      />
    )

    expect(screen.getByText('Lesson text').closest('.calendar-day-text')).toBeTruthy()
  })

  it('keeps each grid lesson line and the intervening blank line', () => {
    const content_markdown = 'First observation\n\nLast observation'
    const { container } = renderWithTooltip(
      <LessonDayCell date={lessonPlan.date} day={new Date('2026-03-13T12:00:00')}
        lessonPlan={{ ...lessonPlan, content_markdown }} isWeekend={false}
        isToday={false} editable={false} plainTextOnly />,
    )
    const preview = container.querySelector('.calendar-lesson-preview')
    expect(preview?.textContent).toBe(content_markdown)
    expect(preview?.querySelectorAll('.text-ellipsis')).toHaveLength(3)
  })

  it('labels assignment due dates with the assessment theme', () => {
    renderWithTooltip(
      <LessonDayCell
        date="2026-03-13"
        day={new Date('2026-03-13T12:00:00.000Z')}
        lessonPlan={lessonPlan}
        assignments={[{ id: 'assignment-1', title: 'Essay', is_draft: false } as Assignment]}
        isWeekend={false}
        isToday={false}
        editable={false}
      />
    )

    expect(screen.getByRole('button', { name: 'Due: Essay' })).toHaveClass(
      'bg-calendar-assessment-bg',
      'hover:bg-calendar-assessment-hover',
      'text-calendar-assessment'
    )
  })

  it('shows the full announcement content inside the tooltip', async () => {
    renderWithTooltip(
      <LessonDayCell
        date="2026-03-13"
        day={new Date('2026-03-13T12:00:00.000Z')}
        lessonPlan={null}
        announcements={[longAnnouncement]}
        isWeekend={false}
        isToday={false}
        editable={false}
      />
    )

    fireEvent.focus(screen.getByRole('button', { name: 'Announcement' }))

    const tooltip = await screen.findByRole('tooltip')
    expect(within(tooltip).getByText(longAnnouncement.content)).toBeInTheDocument()
  })

  it('keeps future scheduled announcements labeled and visually distinct', () => {
    renderWithTooltip(
      <LessonDayCell
        date="2099-03-14"
        day={new Date('2099-03-14T12:00:00.000Z')}
        lessonPlan={null}
        announcements={[scheduledAnnouncement]}
        isWeekend={false}
        isToday={false}
        editable={false}
      />
    )

    expect(screen.getByRole('button', { name: 'Scheduled' })).toHaveClass(
      'bg-calendar-announcement-bg',
      'hover:bg-calendar-announcement-hover',
      'ring-calendar-announcement',
    )
  })

  it.each([false, true])('keeps the named announcement icon and tooltip available (weekend=%s)', async (isWeekend) => {
    renderWithTooltip(
      <LessonDayCell
        date="2026-03-13"
        day={new Date('2026-03-13T12:00:00.000Z')}
        lessonPlan={null}
        announcements={[titledAnnouncement]}
        isWeekend={isWeekend}
        isToday={false}
        editable={false}
      />
    )

    const button = screen.getByRole('button', { name: titledAnnouncementTitle })
    expect(button.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    expect(button).toHaveAttribute('title', titledAnnouncementTitle)

    fireEvent.focus(button)

    const tooltip = await screen.findByRole('tooltip')
    expect(within(tooltip).getByText(titledAnnouncementTitle)).toBeInTheDocument()
    expect(within(tooltip).getByText(titledAnnouncement.content)).toBeInTheDocument()
  })

  it('shows long announcement content without truncating it', async () => {
    renderWithTooltip(
      <LessonDayCell
        date="2026-03-13"
        day={new Date('2026-03-13T12:00:00.000Z')}
        lessonPlan={null}
        announcements={[multiLineAnnouncement]}
        isWeekend={false}
        isToday={false}
        editable={false}
      />
    )

    fireEvent.focus(screen.getByRole('button', { name: 'Announcement' }))

    const tooltip = await screen.findByRole('tooltip')
    const tooltipText = tooltip.textContent ?? ''

    expect(tooltipText).toContain('Final sentence should still be visible.')
    expect(tooltipText).not.toContain('...')
  })

  it('renders markdown links in announcement tooltips', async () => {
    renderWithTooltip(
      <LessonDayCell
        date="2026-03-13"
        day={new Date('2026-03-13T12:00:00.000Z')}
        lessonPlan={null}
        announcements={[markdownAnnouncement]}
        isWeekend={false}
        isToday={false}
        editable={false}
      />
    )

    fireEvent.focus(screen.getByRole('button', { name: 'Announcement' }))

    const tooltip = await screen.findByRole('tooltip')
    expect(within(tooltip).getByRole('link', { name: 'course outline' })).toHaveAttribute(
      'href',
      'https://example.com/outline',
    )
  })
})

describe('LessonDayCell agenda', () => {
  const agendaProps = {
    date: '2026-03-13',
    day: new Date('2026-03-13T12:00:00.000Z'),
    lessonPlan,
    isWeekend: false,
    isToday: false,
    editable: true,
    layout: 'agenda' as const,
  }

  it('renders teacher planning Markdown links without opening the editor or day', () => {
    const onPresentDay = vi.fn()
    renderWithTooltip(<LessonDayCell {...agendaProps} teacherPlanning denseAgenda onPresentDay={onPresentDay}
      lessonPlan={{ ...lessonPlan, content_markdown: '**Lesson** [Notes](https://example.com)' }} />)
    const link = screen.getByRole('link', { name: 'Notes' })
    expect(link).toHaveAttribute('href', 'https://example.com/')
    expect(screen.getByText('Lesson').tagName).toBe('STRONG')
    link.addEventListener('click', event => event.preventDefault(), { once: true })
    fireEvent.click(link)
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(onPresentDay).not.toHaveBeenCalled()
  })

  it('respects the plain text preference in teacher planning', () => {
    const preference = vi.spyOn(markdownPreference, 'useMarkdownPreference').mockReturnValue({
      showMarkdown: false, mounted: true, setShowMarkdown: vi.fn(), toggleShowMarkdown: vi.fn(),
    })
    try {
      renderWithTooltip(<LessonDayCell {...agendaProps} teacherPlanning
        lessonPlan={{ ...lessonPlan, content_markdown: '**Lesson** [Notes](https://example.com)' }} />)
      expect(screen.getByText('Lesson [Notes](https://example.com)')).toBeInTheDocument()
      expect(screen.queryByRole('link', { name: 'Notes' })).not.toBeInTheDocument()
    } finally {
      preference.mockRestore()
    }
  })

  function AgendaHarness({ onContentChange }: { onContentChange: ReturnType<typeof vi.fn> }) {
    const [plan, setPlan] = useState(lessonPlan)
    return <LessonDayCell {...agendaProps} lessonPlan={plan} onContentChange={(date, markdown) => {
      onContentChange(date, markdown)
      setPlan((current) => ({ ...current, content_markdown: markdown }))
    }} />
  }

  it('keeps empty non-class weekday lesson and event keyboard actions independent', async () => {
    const user = userEvent.setup()
    const assignment = { id: 'nonclass-assignment', title: 'Independent event', is_draft: false } as Assignment
    const onAssignmentClick = vi.fn()
    const onContentChange = vi.fn()
    renderWithTooltip(<LessonDayCell {...agendaProps} lessonPlan={null} isClassDay={false}
      assignments={[assignment]} onAssignmentClick={onAssignmentClick} onContentChange={onContentChange} />)
    const add = screen.getByRole('button', { name: 'Add lesson for March 13, 2026' })
    add.focus()
    await user.keyboard('{Enter}')
    const editor = screen.getByRole('textbox', { name: 'Lesson plan for March 13, 2026' })
    editor.focus() // Native autofocus is covered by the browser regression.
    editor.focus()
    await user.keyboard('{Escape}')
    expect(screen.getByRole('button', { name: 'Add lesson for March 13, 2026' })).toHaveFocus()
    await user.tab()
    expect(screen.getByRole('button', { name: 'Due: Independent event' })).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(onAssignmentClick).toHaveBeenCalledExactlyOnceWith(assignment)
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(onContentChange).not.toHaveBeenCalled()
  })

  it('starts editing when teacher lesson content is clicked', () => {
    renderWithTooltip(<LessonDayCell {...agendaProps} lessonPlan={{ ...lessonPlan,
      content_markdown: 'Lesson text\n[Read notes](https://example.com/notes)',
    }} />)
    expect(screen.getByRole('link', { name: 'Read notes' }).closest('button')).toBeNull()
    fireEvent.click(screen.getByRole('link', { name: 'Read notes' }))
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    fireEvent.click(screen.getByText('Lesson text'))
    expect(screen.getByRole('textbox', { name: 'Lesson plan for March 13, 2026' })).toHaveTextContent('Lesson text')
    expect(screen.queryByRole('toolbar')).not.toBeInTheDocument()
  })

  it('autosaves teacher changes and returns focus to the content editing target on Escape', async () => {
    const user = userEvent.setup()
    const onContentChange = vi.fn()
    renderWithTooltip(<AgendaHarness onContentChange={onContentChange} />)
    await user.click(screen.getByRole('button', { name: 'Edit lesson for March 13, 2026' }))
    const editor = screen.getByRole('textbox', { name: 'Lesson plan for March 13, 2026' })
    editor.focus()
    await user.keyboard('{Control>}a{/Control}Updated agenda lesson')
    expect(onContentChange).toHaveBeenLastCalledWith('2026-03-13', 'Updated agenda lesson')
    fireEvent.keyDown(editor, { key: 'Escape' })
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.getByText('Updated agenda lesson')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit lesson for March 13, 2026' })).toHaveFocus())
  })

  it.each(['{Enter}', ' '])('opens the teacher content editor with %s', async key => {
    const user = userEvent.setup()
    renderWithTooltip(<LessonDayCell {...agendaProps} />)
    screen.getByRole('button', { name: 'Edit lesson for March 13, 2026' }).focus()
    await user.keyboard(key)
    expect(screen.getByRole('textbox', { name: 'Lesson plan for March 13, 2026' })).toBeInTheDocument()
  })

  it('retains autosaved teacher content when the editor loses focus', async () => {
    const user = userEvent.setup()
    const onContentChange = vi.fn()
    renderWithTooltip(<AgendaHarness onContentChange={onContentChange} />)
    await user.click(screen.getByRole('button', { name: 'Edit lesson for March 13, 2026' }))
    const editor = screen.getByRole('textbox')
    editor.focus()
    await user.keyboard('{Control>}a{/Control}Saved on blur')
    fireEvent.blur(editor)
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.getByText('Saved on blur')).toBeInTheDocument()
    expect(onContentChange).toHaveBeenLastCalledWith('2026-03-13', 'Saved on blur')
  })

  it('renders student rich content and links without an interactive lesson wrapper', () => {
    renderWithTooltip(<LessonDayCell {...agendaProps} editable={false} lessonPlan={{
      ...lessonPlan, content_markdown: '### Read together\nRead the [course outline](https://example.com/outline).',
    }} />)
    const heading = screen.getByRole('heading', { name: 'Read together' })
    expect(heading.closest('button')).toBeNull()
    expect(screen.getByRole('link', { name: 'course outline' })).toHaveAttribute('href', 'https://example.com/outline')
    fireEvent.click(heading)
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /edit lesson|add lesson/i })).not.toBeInTheDocument()
  })

  it.each([true, false])('leaves empty class days blank for editable=%s', (editable) => {
    renderWithTooltip(<LessonDayCell {...agendaProps} editable={editable} lessonPlan={null} isClassDay={true} />)
    expect(screen.queryByText(/No lesson planned|No lesson posted/)).not.toBeInTheDocument()
    if (editable) {
      fireEvent.click(screen.getByRole('button', { name: 'Add lesson for March 13, 2026' }))
      expect(screen.getByRole('textbox')).toHaveTextContent('')
    } else {
      expect(screen.queryByRole('button', { name: 'Add lesson for March 13, 2026' })).not.toBeInTheDocument()
    }
  })

  // The distinct non-class surface must retain this accessible status description.
  it.each([false, true])('omits empty lesson placeholders on non-class days (weekend=%s)', (isWeekend) => {
    renderWithTooltip(<LessonDayCell {...agendaProps} lessonPlan={null} isClassDay={false} isWeekend={isWeekend} />)
    expect(screen.getByRole('article')).toHaveAccessibleDescription('No class')
    expect(screen.getByText('No class')).not.toBeVisible()
    expect(screen.queryByText(/No lesson planned|No lesson posted/)).not.toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    if (isWeekend) {
      expect(screen.queryByRole('button', { name: /edit lesson|add lesson/i })).not.toBeInTheDocument()
    } else {
      fireEvent.click(screen.getByRole('button', { name: 'Add lesson for March 13, 2026' }))
      expect(screen.getByRole('textbox')).toBeInTheDocument()
    }
  })

  it('marks today and presents the focused day without starting an editor', () => {
    const onPresentDay = vi.fn()
    renderWithTooltip(<LessonDayCell {...agendaProps} isToday={true} onPresentDay={onPresentDay} />)
    expect(screen.queryByText('Today')).not.toBeInTheDocument()
    expect(screen.getByText('13')).toHaveAttribute('aria-current', 'date')
    fireEvent.click(screen.getByRole('button', { name: /open friday, march 13, 2026/i }))
    expect(onPresentDay).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  })

  it.each(['agenda', 'grid'] as const)('makes every weekend event independently navigable in %s without editing', layout => {
    const assignments = [
      { id: 'assignment-1', title: 'First weekend assignment with a complete title', is_draft: false } as Assignment,
      { id: 'assignment-2', title: 'Second weekend assignment', is_draft: false } as Assignment,
    ]
    const announcements = [titledAnnouncement, { ...longAnnouncement, id: 'announcement-other', title: 'Weekend reminder' }]
    const onAssignmentClick = vi.fn()
    const onAnnouncementClick = vi.fn()
    renderWithTooltip(<LessonDayCell {...agendaProps} layout={layout} isWeekend={true} isClassDay={false}
      assignments={assignments} announcements={announcements}
      onAssignmentClick={onAssignmentClick} onAnnouncementClick={onAnnouncementClick} />)
    for (const assignment of assignments) {
      fireEvent.click(screen.getByRole('button', { name: `Due: ${assignment.title}` }))
      expect(onAssignmentClick).toHaveBeenLastCalledWith(assignment)
    }
    for (const announcement of announcements) {
      fireEvent.click(screen.getByRole('button', { name: announcement.title! }))
    }
    expect(onAssignmentClick).toHaveBeenCalledTimes(2)
    expect(onAnnouncementClick).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /edit lesson|add lesson/i })).not.toBeInTheDocument()
  })

  it('keeps compact agenda date and editing actions keyboard accessible', async () => {
    const user = userEvent.setup()
    const onPresentDay = vi.fn()
    renderWithTooltip(<LessonDayCell {...agendaProps} denseAgenda isToday onPresentDay={onPresentDay} />)
    const article = screen.getByRole('article', { name: 'Open Friday, March 13, 2026' })
    expect(within(article).getByText('13')).toHaveAttribute('aria-current', 'date')
    expect(article).toHaveClass('items-center')
    await user.tab()
    expect(screen.getByRole('button', { name: 'Open Friday, March 13, 2026' })).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(onPresentDay).toHaveBeenCalledOnce()
    await user.tab()
    const edit = screen.getByRole('button', { name: 'Edit lesson for March 13, 2026' })
    expect(edit).toHaveFocus()
    await user.keyboard('{Enter}')
    const editor = screen.getByRole('textbox', { name: 'Lesson plan for March 13, 2026' })
    expect(article).toHaveClass('items-start')
    expect(article).not.toHaveClass('items-center')
    editor.focus()
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit lesson for March 13, 2026' })).toHaveFocus())
    expect(article).toHaveClass('items-center')
  })


  it.each([true, false])('routes dense lesson content and row actions for editable=%s', editable => {
    const onPresentDay = vi.fn()
    const onAssignmentClick = vi.fn()
    const assignment = { id: 'due', title: 'Due item', is_draft: false } as Assignment
    renderWithTooltip(<LessonDayCell {...agendaProps} denseAgenda editable={editable} onPresentDay={onPresentDay}
      lessonPlan={{ ...lessonPlan, content_markdown: 'Lesson text [Notes](https://example.com)' }}
      assignments={[assignment]} onAssignmentClick={onAssignmentClick} />)
    const row = screen.getByRole('article')
    fireEvent.click(screen.getByRole('button', { name: 'Due: Due item' }))
    fireEvent.click(screen.getByRole('link', { name: 'Notes' }))
    expect(onAssignmentClick).toHaveBeenCalledExactlyOnceWith(assignment)
    expect(onPresentDay).not.toHaveBeenCalled()
    fireEvent.click(row)
    expect(onPresentDay).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByText(/Lesson text/))
    if (editable) {
      expect(screen.getByRole('textbox')).toBeInTheDocument()
      expect(onPresentDay).toHaveBeenCalledOnce()
      fireEvent.click(screen.getByRole('textbox'))
      expect(onPresentDay).toHaveBeenCalledOnce()
    } else {
      expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
      expect(onPresentDay).toHaveBeenCalledTimes(2)
    }
  })

  it('starts editing from blank dense lesson space without opening the day', () => {
    const onPresentDay = vi.fn()
    renderWithTooltip(<LessonDayCell {...agendaProps} denseAgenda lessonPlan={null} onPresentDay={onPresentDay} />)
    const area = screen.getByRole('button', { name: 'Add lesson for March 13, 2026' }).closest('.calendar-day-text')!
    fireEvent.click(area)
    expect(screen.getByRole('textbox')).toBeInTheDocument()
    expect(onPresentDay).not.toHaveBeenCalled()
  })

  it('ignores clicks in an interactive announcement tooltip rendered in a portal', async () => {
    const onPresentDay = vi.fn()
    renderWithTooltip(<LessonDayCell {...agendaProps} denseAgenda announcements={[longAnnouncement]} onPresentDay={onPresentDay} />)
    fireEvent.focus(screen.getByRole('button', { name: 'Announcement' }))
    const tooltip = await screen.findByRole('tooltip')
    fireEvent.click(within(tooltip).getByText(longAnnouncement.content))
    expect(onPresentDay).not.toHaveBeenCalled()
  })

  it('focuses the date action before presenting a day from the row', () => {
    const onPresentDay = vi.fn(() => {
      expect(screen.getByRole('button', { name: 'Open Friday, March 13, 2026' })).toHaveFocus()
    })
    renderWithTooltip(<LessonDayCell {...agendaProps} denseAgenda onPresentDay={onPresentDay} />)
    fireEvent.click(screen.getByRole('article'))
    expect(onPresentDay).toHaveBeenCalledOnce()
  })

  it.each([false, true])('keeps dense lesson space bounded with events (has content=%s)', hasContent => {
    const onAssignmentClick = vi.fn()
    const assignment = { id: 'due', title: 'Due item', is_draft: false } as Assignment
    const plan = hasContent ? { ...lessonPlan, content_markdown: 'LongWord'.repeat(80) } : null
    renderWithTooltip(<LessonDayCell {...agendaProps} denseAgenda lessonPlan={plan} assignments={[assignment]} onAssignmentClick={onAssignmentClick} />)
    const edit = screen.getByRole('button', { name: `${hasContent ? 'Edit' : 'Add'} lesson for March 13, 2026` })
    const lessonArea = edit.closest('.calendar-day-text')!
    expect(lessonArea).toHaveClass('max-w-full', 'min-w-control', 'flex-1')
    expect(lessonArea).toHaveClass('break-words', hasContent ? 'basis-48' : 'basis-0')
    const due = screen.getByRole('button', { name: 'Due: Due item' })
    expect(lessonArea).not.toContainElement(due)
    fireEvent.click(due)
    expect(onAssignmentClick).toHaveBeenCalledWith(assignment)
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  })

})
