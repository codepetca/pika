import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { UiGallery } from '@/app/__ui/UiGallery'
import { CalendarIdentityPattern } from '@/app/__ui/CalendarIdentityPattern'
import { AssignmentCreationPattern } from '@/app/__ui/AssignmentCreationPattern'
import { AssignmentEditSplitPattern } from '@/app/__ui/AssignmentEditSplitPattern'
import { SurveyEditSplitPattern } from '@/app/__ui/SurveyEditSplitPattern'
import { TestEditSplitPattern } from '@/app/__ui/TestEditSplitPattern'
import { MarkdownAuthoringPattern } from '@/app/__ui/MarkdownAuthoringPattern'
import { ClassworkTypeIcon } from '@/components/ClassworkTypeIcon'
import { CalendarMockup } from '@/app/__ui/PageMockups'
import { StudentPageMockup } from '@/app/__ui/StudentPageMockups'
import { ThemeProvider } from '@/contexts/ThemeContext'
import { TooltipProvider } from '@/ui'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
}))

vi.mock('@/components/HistoryGraph', () => ({
  HistoryGraph: () => <div data-testid="history-graph" />,
}))

vi.mock('@/components/editor', () => ({
  MarkdownAuthoringEditor: () => <div />,
  MarkdownContentEditor: () => <div />,
  RichTextEditor: () => <div />,
  RichTextViewer: () => <div />,
}))

function renderGallery(role: 'teacher' | 'student' = 'teacher', assignmentControllerFixture = false, testControllerFixture = false, createClassroomControllerFixture = false) {
  return render(
    <ThemeProvider>
      <TooltipProvider>
        <UiGallery role={role} assignmentControllerFixture={assignmentControllerFixture} testControllerFixture={testControllerFixture} createClassroomControllerFixture={createClassroomControllerFixture} />
      </TooltipProvider>
    </ThemeProvider>,
  )
}

describe('UiGallery accessibility contracts', () => {
  it('shows accessible Markdown images in the student reading reference without authoring controls', () => {
    render(<TooltipProvider><MarkdownAuthoringPattern role="student" /></TooltipProvider>)
    expect(screen.getByRole('img', { name: 'Pika example image' })).toHaveAttribute('src', '/pika.png')
    expect(screen.queryByRole('group', { name: 'Course guide editing mode' })).not.toBeInTheDocument()
  })
  it.each([
    [AssignmentCreationPattern, 'Open assignment example'],
    [AssignmentEditSplitPattern, 'Open assignment edit prototype'],
    [SurveyEditSplitPattern, 'Open survey edit prototype'],
    [TestEditSplitPattern, 'Open test edit prototype'],
  ] as const)('keeps the %s title accessible and shows its empty placeholder without a label row', (Pattern, opener) => {
    render(<TooltipProvider><Pattern /></TooltipProvider>)
    fireEvent.click(screen.getByRole('button', { name: opener }))
    const title = screen.getByRole('textbox', { name: 'Title' })
    const classroom = screen.getByTitle(`${Pattern === TestEditSplitPattern ? 'Test' : Pattern === SurveyEditSplitPattern ? 'Survey' : 'Assignment'} · Health for Life · Period 2 · Community, wellbeing and lifelong learning`)
    expect(classroom).toHaveTextContent('Health for Life · Period 2 · Community, wellbeing and lifelong learning')
    expect(classroom.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(document.getElementById(title.getAttribute('aria-labelledby')!)).toHaveClass('sr-only')
    fireEvent.change(title, { target: { value: '' } })
    expect(title).toHaveValue('')
    expect(title).toHaveAttribute('placeholder', 'Title')
  })
  it.each(['2026-08-31T16:00:00Z', '2026-10-21T16:00:00Z'])('keeps the calendar identity fixture unscheduled at %s', (now) => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(now))
    try {
      render(<ThemeProvider><TooltipProvider><CalendarIdentityPattern /></TooltipProvider></ThemeProvider>)
      expect(screen.getByRole('button', { name: 'Material: Ecosystem reading', exact: true })).toHaveTextContent(/^Ecosystem reading$/)
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps type icons decorative and calendar examples keyboard operable', async () => {
    const user = userEvent.setup()
    render(<ThemeProvider><TooltipProvider><CalendarIdentityPattern />
      <button type="button"><ClassworkTypeIcon type="material" />Material</button>
    </TooltipProvider></ThemeProvider>)
    expect(screen.getByRole('button', { name: 'Material', exact: true }).querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    const survey = screen.getByRole('button', { name: 'Survey: Field trip check-in' })
    expect(survey).toHaveTextContent(/^Field trip check-in$/)
    survey.focus()
    await user.keyboard('{Enter}')
    expect(screen.getByRole('status')).toHaveTextContent('Open survey')
    const grid = screen.getByRole('button', { name: 'Grid', exact: true })
    grid.focus()
    await user.keyboard('{Enter}')
    expect(grid).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText(/Share one question/)).toBeVisible()
    expect(screen.queryByRole('button', { name: /Edit lesson/ })).not.toBeInTheDocument()
  })

  it.each(['teacher', 'student'] as const)('offers the shared calendar identity example for %s', (role) => {
    renderGallery(role)
    expect(screen.getByRole('main')).toHaveAttribute('data-pattern-lab-ready', 'true')
    const picker = within(screen.getByRole('combobox', { name: 'Find a pattern' }))
    expect(picker.getByRole('option', { name: 'Dialogs — Close controls' })).toBeInTheDocument()
    expect(picker.getByRole('option', { name: 'Typography — Horizontal text fade' })).toBeInTheDocument()
    const fade = within(screen.getByTestId('pattern-section-horizontal-text-fade'))
    expect(fade.getByRole('heading', { name: 'Horizontal text fade' })).toBeInTheDocument()
    expect(fade.getByRole('button', { name: 'Due: Field observations worksheet' })).toBeInTheDocument()
    expect(screen.getByTestId('modal-close-pattern')).toBeInTheDocument()
    const example = within(screen.getByTestId('calendar-identity-pattern'))
    expect(example.getByRole('group', { name: 'Identity calendar layout' })).toBeVisible()
    fireEvent.click(example.getByRole('button', { name: 'Survey: Field trip check-in' }))
    expect(example.getByRole('status')).toHaveTextContent('Open survey')
    fireEvent.click(example.getByRole('button', { name: 'Grid', exact: true }))
    expect(example.getByRole('button', { name: 'Material: Ecosystem reading' })).toBeVisible()
    expect(example.getByRole('button', { name: 'Material: Ecosystem reading' })).toHaveTextContent(/^Ecosystem reading$/)
    expect(example.getByRole('button', { name: 'Survey: Field trip check-in' })).toHaveTextContent(/^Field trip check-in$/)
    const announcement = example.getByRole('button', { name: 'Bring headphones', exact: true })
    expect(announcement.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    fireEvent.click(announcement)
    expect(example.getByRole('status')).toHaveTextContent('Open announcement')
    expect(example.getByRole('button', { name: 'Material: Ecosystem reading' }).querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    fireEvent.click(example.getByRole('button', { name: 'Material: Ecosystem reading' }))
    expect(example.getByRole('status')).toHaveTextContent('Open material')
  })

  it.each(['teacher', 'student'] as const)('preserves the full classroom header name for %s', (role) => {
    renderGallery(role)
    const references = within(screen.getByRole('region', { name: 'Application header references' }))
    const name = 'ICS4U — Introduction to Computer Science: Algorithms, Data Structures, and Software Design'
    expect(references.getByTitle(name)).toHaveTextContent(name)
    expect(references.queryByRole('button', { name })).not.toBeInTheDocument()
  })

  it('PageMockups Calendar routes its dated Test through the example action', () => {
    const onAction = vi.fn()
    render(<ThemeProvider><TooltipProvider><CalendarMockup onPrototypeAction={onAction} /></TooltipProvider></ThemeProvider>)
    const agenda = screen.getByRole('region', { name: 'Term agenda' })
    fireEvent.click(within(agenda).getByRole('button', { name: 'Test: Ecosystems test' }))
    expect(onAction).toHaveBeenCalledWith('Open Ecosystems test')
    expect(within(agenda).getAllByRole('button', { name: /^Test:/ })).toHaveLength(1)
  })

  it('StudentPageMockups Calendar includes the same accessible Test date reference', () => {
    render(<ThemeProvider><TooltipProvider><StudentPageMockup page="calendar" onPrototypeAction={vi.fn()} /></TooltipProvider></ThemeProvider>)
    expect(within(screen.getByRole('region', { name: 'Term agenda' })).getByRole('button', { name: 'Test: Ecosystems test' })).toBeVisible()
  })

  it('StudentPageMockups Calendar keeps agenda lessons read-only and day presentation available', () => {
    const { container } = render(<ThemeProvider><TooltipProvider>
      <StudentPageMockup page="calendar" onPrototypeAction={vi.fn()} />
    </TooltipProvider></ThemeProvider>)
    const calendar = within(container)
    const agenda = calendar.getByRole('region', { name: 'Term agenda' })
    expect(within(agenda).getAllByRole('article').length).toBeGreaterThan(7)
    expect(calendar.queryByRole('button', { name: /Edit lesson|Add lesson/ })).not.toBeInTheDocument()
    const lessonRow = within(agenda).getByRole('article', { name: 'Open Monday, September 14, 2026' })
    fireEvent.click(within(lessonRow).getByText('Compare two habitats and record one observation from each.'))
    expect(screen.getByRole('dialog', { name: 'Mon Sep 14, 2026' })).toBeInTheDocument()
  })

  it('PageMockups Calendar demonstrates teacher agenda actions and preserves the Grid view', () => {
    const { container } = render(<ThemeProvider><TooltipProvider>
      <CalendarMockup onPrototypeAction={vi.fn()} />
    </TooltipProvider></ThemeProvider>)
    const mockups = within(container)
    const agenda = mockups.getByRole('region', { name: 'Term agenda' })
    expect(mockups.queryByRole('button', { name: 'Previous month' })).not.toBeInTheDocument()
    expect(mockups.queryByRole('button', { name: 'Next month' })).not.toBeInTheDocument()
    expect(within(agenda).getAllByRole('article').length).toBeGreaterThan(7)
    expect(within(agenda).getAllByRole('button', { name: /^Edit lesson for / }).length).toBeGreaterThan(0)
    expect(mockups.queryByText('Edit lesson', { exact: true })).not.toBeInTheDocument()
    const lessonRow = within(agenda).getByRole('article', { name: 'Open Monday, September 14, 2026' })
    fireEvent.click(lessonRow)
    const dialog = screen.getByRole('dialog', { name: 'Mon Sep 14, 2026' })
    expect(dialog).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }))
    fireEvent.click(within(lessonRow).getByText('Review models of ecological succession.'))
    expect(within(lessonRow).queryByText('Review models of ecological succession.')).not.toBeInTheDocument()
    fireEvent.click(mockups.getByRole('button', { name: 'Grid', exact: true }))
    expect(mockups.queryByRole('region', { name: 'Term agenda' })).not.toBeInTheDocument()
    expect(mockups.queryByRole('button', { name: /^Edit lesson for / })).not.toBeInTheDocument()
  })

  it.each(['teacher', 'student'] as const)('keeps AssignmentControllerPattern absent from ordinary %s references', role => {
    renderGallery(role)
    expect(screen.queryByTestId('assignment-controller-fixture')).not.toBeInTheDocument()
    expect(screen.queryByTestId('test-controller-fixture')).not.toBeInTheDocument()
    expect(screen.queryByTestId('survey-controller-fixture')).not.toBeInTheDocument()
    expect(screen.queryByTestId('create-classroom-controller-fixture')).not.toBeInTheDocument()
  })

  it('renders the explicitly enabled teacher fixture closed', () => {
    renderGallery('teacher', true)
    const fixture = within(screen.getByTestId('assignment-controller-fixture'))
    expect(fixture.getByRole('button', { name: 'Open controlled assignment' })).toBeVisible()
    // AssignmentModal portals outside the fixture section; keep this global assertion.
    expect(screen.queryByRole('dialog', { name: 'Edit Draft' })).not.toBeInTheDocument()
  })

  it('keeps the enabled AssignmentControllerPattern absent for students', () => {
    renderGallery('student', true)
    expect(screen.queryByTestId('assignment-controller-fixture')).not.toBeInTheDocument()
  })

  it('renders the explicitly enabled teacher TestControllerPattern closed', () => {
    renderGallery('teacher', false, true)
    const fixture = within(screen.getByTestId('test-controller-fixture'))
    expect(fixture.getByRole('button', { name: 'Open controlled test' })).toBeVisible()
    // The real teacher shell portals outside the fixture; keep this global.
    expect(screen.queryByRole('dialog', { name: 'Edit test' })).not.toBeInTheDocument()
    // SurveyControllerPattern shares this explicit, teacher-only fixture gate.
    expect(within(screen.getByTestId('survey-controller-fixture')).getByRole('button', { name: 'Open controlled survey' })).toBeVisible()
    expect(screen.queryByRole('dialog', { name: 'Edit survey' })).not.toBeInTheDocument()
  })

  it('keeps the enabled TestControllerPattern absent for students', () => {
    renderGallery('student', false, true)
    expect(screen.queryByTestId('test-controller-fixture')).not.toBeInTheDocument()
    expect(screen.queryByTestId('survey-controller-fixture')).not.toBeInTheDocument()
  })

  it('renders the explicitly enabled teacher CreateClassroomControllerPattern closed', () => {
    renderGallery('teacher', false, false, true)
    const fixture = within(screen.getByTestId('create-classroom-controller-fixture'))
    expect(fixture.getByRole('button', { name: 'Open controlled classroom' })).toBeVisible()
    // The real wizard portals outside its fixture section.
    expect(screen.queryByRole('dialog', { name: 'Create Classroom' })).not.toBeInTheDocument()
  })

  it('keeps the enabled CreateClassroomControllerPattern absent for students', () => {
    renderGallery('student', false, false, true)
    expect(screen.queryByTestId('create-classroom-controller-fixture')).not.toBeInTheDocument()
  })

  it.each(['teacher', 'student'] as const)('UiConsistencyPattern retires the plain split menu before its %s visual exit', role => {
    renderGallery(role)
    const section = document.getElementById('ui-consistency')!
    const example = within(section)
    const trigger = example.getByRole('button', { name: 'Example actions' })
    fireEvent.click(trigger)
    const menu = example.getByRole('menu')
    menu.style.setProperty('--motion-duration-fast', '150ms')
    const command = within(menu).getByRole('menuitem', { name: 'First action' })
    expect(command).toHaveFocus()
    expect(within(menu).getByRole('menuitem', { name: 'Unavailable action' })).toBeDisabled()
    fireEvent.keyDown(command, { key: 'Escape' })
    expect(trigger).toHaveFocus()
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    expect(example.queryByRole('menu')).not.toBeInTheDocument()
    const closing = section.querySelector<HTMLElement>('[data-menu-closing]')
    expect(closing).toBeInTheDocument()
    expect(closing).toHaveAttribute('aria-hidden', 'true')
    expect(closing?.inert).toBe(true)
    expect(closing).not.toContainElement(command)
    fireEvent.click(command)
    expect(example.getByRole('status')).toHaveTextContent('No action selected')
    fireEvent.click(trigger)
    fireEvent.keyDown(example.getByRole('menuitem', { name: 'First action' }), { key: 'End' })
    expect(example.getByRole('menuitem', { name: 'Last action' })).toHaveFocus()
    fireEvent.click(example.getByRole('menuitem', { name: 'Last action' }))
    expect(example.getByRole('status')).toHaveTextContent('Last selected')
    expect(section.querySelector<HTMLElement>('[data-menu-closing]')).not.toBeInTheDocument()
  })

  it.each(['teacher', 'student'] as const)('keeps actual tooltip adopters outside stable catalog snapshots for %s', role => {
    renderGallery(role)
    const region = screen.getByRole('region', { name: 'Tooltip adopter consistency' })
    expect(screen.getByTestId('pattern-lab-contracts')).not.toContainElement(region)
    const example = within(region)
    expect(within(example.getByRole('region', { name: 'Collapsed classroom navigation' })).getByRole('link', { name: 'Calendar' })).toHaveAttribute('aria-current', 'page')
    fireEvent.click(example.getByRole('button', { name: 'Formatted calendar reminder' }))
    expect(example.getByRole('status')).toHaveTextContent('Announcement opened')
    fireEvent.click(within(example.getByRole('region', { name: 'Collapsed classroom navigation' })).getByRole('link', { name: 'Announcements' }))
    expect(example.getByRole('status')).toHaveTextContent('Navigation: announcements')
  })

  it.each(['teacher', 'student'] as const)('TooltipMotionPattern retires tooltip descriptions when availability changes for %s', role => {
    renderGallery(role)
    const region = screen.getByRole('region', { name: 'Tooltip motion recovery' })
    expect(screen.getByTestId('pattern-lab-contracts')).not.toContainElement(region)
    const example = within(region)
    const trigger = example.getByRole('button', { name: 'Tooltip motion example' })
    fireEvent.click(trigger)
    expect(trigger).toHaveAccessibleDescription('Stationary tooltip example')
    fireEvent.click(example.getByRole('button', { name: 'Disable tooltip example' }))
    expect(example.getByRole('button', { name: 'Enable tooltip example' })).toHaveAttribute('aria-pressed', 'true')
    expect(trigger).not.toHaveAttribute('aria-describedby')
    fireEvent.click(trigger)
    expect(trigger).not.toHaveAttribute('aria-describedby')
    fireEvent.click(example.getByRole('button', { name: 'Enable tooltip example' }))
    expect(example.getByRole('button', { name: 'Tooltip motion example' })).toBe(trigger)
    fireEvent.click(trigger)
    expect(trigger).toHaveAccessibleDescription('Stationary tooltip example')
  })

  it.each(['teacher', 'student'] as const)('previews shared menu retirement and dialog focus handoff for %s', role => {
    renderGallery(role)
    const example = within(screen.getByTestId('page-action-icons-example'))
    const trigger = example.getByRole('button', { name: 'More actions' })
    fireEvent.click(trigger)
    const menu = example.getByRole('menu')
    menu.style.setProperty('--motion-duration-fast', '150ms')
    const command = within(menu).getByRole('menuitem', { name: 'Export assignments' })
    expect(within(menu).getByRole('menuitem', { name: 'Archive selected' })).toBeDisabled()
    fireEvent.keyDown(command, { key: 'Escape' })
    expect(trigger).toHaveFocus()
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    expect(menu).toHaveAttribute('aria-hidden', 'true')
    expect(menu.inert).toBe(true)
    fireEvent.click(command)
    expect(screen.queryByRole('alertdialog', { name: 'Pattern confirmed' })).not.toBeInTheDocument()
    fireEvent.click(trigger)
    fireEvent.click(example.getByRole('menuitem', { name: 'Export assignments' }))
    const dialog = screen.getByRole('alertdialog', { name: 'Pattern confirmed' })
    expect(dialog).toContainElement(document.activeElement as HTMLElement)
    expect(menu).not.toBeInTheDocument()
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' })
    expect(trigger).toHaveFocus()
  })

  it.each(['teacher', 'student'] as const)('shows default and opt-in FormField semantics independently for %s', role => {
    renderGallery(role)
    const controls = within(screen.getByTestId('pattern-section-controls'))
    const empty = controls.getByRole('textbox', { name: 'Reserved error space' })
    expect(empty).not.toHaveAttribute('aria-invalid')
    expect(empty).not.toHaveAttribute('aria-errormessage')
    const failed = controls.getByRole('textbox', { name: 'Reserved error with hint' })
    expect(failed).toHaveAttribute('aria-invalid', 'true')
    expect(failed).toHaveAccessibleDescription('The hint remains visible during recovery. Request failed. Please try again.')
    expect(controls.getByText('Request failed. Please try again.')).toHaveAttribute('role', 'alert')
    const defaultField = controls.getByRole('textbox', { name: 'Class name' })
    expect(defaultField).toHaveAccessibleDescription('Use the name students already recognize.')
    expect(defaultField).not.toHaveAttribute('aria-invalid')
  })

  it.each(['teacher', 'student'] as const)('keeps loading names and busy semantics with decorative circular progress for %s', (role) => {
    renderGallery(role)
    const example = screen.getByTestId('circular-progress-example')
    const status = within(example).getByRole('status')
    expect(status).toHaveTextContent('Loading classroom')
    expect(status).toHaveAttribute('aria-busy', 'true')
    for (const name of ['Creating class', 'Creating classroom']) {
      const button = within(example).getByRole('button', { name, exact: true })
      expect(button).toBeDisabled()
      expect(button).toHaveAttribute('aria-busy', 'true')
    }
    for (const icon of example.querySelectorAll('svg')) {
      expect(icon).toHaveAttribute('aria-hidden', 'true')
    }
    fireEvent.click(within(screen.getByTestId('pattern-section-app-message')).getByRole('button', { name: 'Show header message' }))
    expect(screen.getByTestId('app-message-overlay')).toHaveTextContent('AI grading in progress')
  }, 10000)

  it.each(['teacher', 'student'] as const)('returns focus and confirms only the explicit local action for %s', async (role) => {
    const user = userEvent.setup()
    renderGallery(role)
    const controls = within(screen.getByTestId('pattern-section-controls'))
    const opener = controls.getByRole('button', { name: 'Open confirmation dialog' })
    const activeConfirmation = () => {
      const layer = document.querySelector<HTMLElement>('[data-modal-state="open"]')
      if (!layer) throw new Error('Expected an active confirmation layer')
      return within(layer).getByRole('dialog', { name: 'Confirm local example' })
    }
    await user.click(opener)
    const firstDialog = activeConfirmation()
    expect(firstDialog).toHaveAccessibleDescription('Confirm this example to update the local feedback.')
    await user.keyboard('{Escape}')
    expect(opener).toHaveFocus()
    expect(controls.queryByText('Local example confirmed.')).not.toBeInTheDocument()
    await user.click(opener)
    const dialog = activeConfirmation()
    await user.click(within(dialog).getByRole('button', { name: 'Confirm example' }))
    expect(screen.queryByRole('dialog', { name: 'Confirm local example' })).not.toBeInTheDocument()
    expect(opener).toHaveFocus()
    expect(controls.getByText('Local example confirmed.')).toHaveAttribute('role', 'status')
  })

  it.each(['teacher', 'student'] as const)('keeps survey summaries accessible alongside retained interaction previews for %s', (role) => {
    renderGallery(role)
    const survey = within(screen.getByTestId('pattern-section-survey-results'))
    expect(survey.getByRole('group', { name: 'Group discussion: 7 responses, 35%', exact: true })).toBeInTheDocument()
    expect(survey.getByRole('group', { name: 'Other: 0 responses, 0%', exact: true })).toBeInTheDocument()
    const dialogPreview = screen.getByTestId('dialog-entry-pattern')
    expect(within(dialogPreview).getByRole('button', { name: 'Open quiet dialog entry' })).toBeInTheDocument()
    expect(screen.getByTestId('pattern-lab-contracts')).not.toContainElement(dialogPreview)
    expect(screen.getByTestId('mobile-drawer-controls')).toBeInTheDocument()
    const retainedTabs = within(screen.getByTestId('tab-entry-extension'))
    expect(retainedTabs.getByRole('tab', { name: 'Draft', selected: true })).toBeInTheDocument()
    expect(retainedTabs.getByRole('tabpanel')).toBeInTheDocument()
  })

  it.each(['teacher', 'student'] as const)('exercises ClassroomsReadRecoveryPattern first-read and retained-list recovery for %s', async (role) => {
    const user = userEvent.setup()
    renderGallery(role)
    const example = within(screen.getByTestId('pattern-section-classrooms-read-recovery'))
    expect(example.getByText(/Controlled.*fixture of the production error composition/)).toBeVisible()
    expect(example.getByRole('alert')).toHaveTextContent('Could not load classrooms')
    expect(example.getByRole('heading', { level: 1, name: 'Could not load classrooms' })).toBeVisible()
    expect(example.queryByRole('list', { name: 'Controlled retained classroom list' })).not.toBeInTheDocument()

    const retry = example.getByRole('button', { name: 'Try loading classrooms again' })
    retry.focus()
    await user.keyboard('{Enter}')
    expect(retry).toBeDisabled()
    expect(retry).toHaveAttribute('aria-busy', 'true')
    await user.click(example.getByRole('button', { name: 'Complete controlled recovery' }))
    expect(example.queryByRole('alert')).not.toBeInTheDocument()
    expect(example.getByRole('status')).toHaveTextContent('Classrooms loaded')
    expect(example.getByRole('region', { name: 'Classroom recovery example' })).toHaveFocus()

    const retainedToggle = example.getByRole('button', { name: 'Show retained-list recovery' })
    await user.click(retainedToggle)
    expect(retainedToggle).toHaveAttribute('aria-pressed', 'true')
    expect(example.getByRole('heading', { level: 2, name: 'Could not load classrooms' })).toBeVisible()
    expect(example.getByRole('alert')).toHaveClass('min-h-40')
    const retained = example.getByRole('list', { name: 'Controlled retained classroom list' })
    expect(retained).toHaveTextContent('Retained classroom — controlled fixture')
    await user.click(example.getByRole('button', { name: 'Try loading classrooms again' }))
    expect(example.getByRole('button', { name: 'Try loading classrooms again' })).toBeDisabled()
    expect(retained).toBeVisible()
    await user.click(example.getByRole('button', { name: 'Complete controlled recovery' }))
    expect(example.queryByRole('list', { name: 'Controlled retained classroom list' })).not.toBeInTheDocument()
    expect(example.queryByRole('alert')).not.toBeInTheDocument()
    await user.click(example.getByRole('button', { name: 'Show read failure' }))
    expect(retainedToggle).toHaveAttribute('aria-pressed', 'false')
    expect(example.queryByRole('list', { name: 'Controlled retained classroom list' })).not.toBeInTheDocument()
  })

  it.each(['teacher', 'student'] as const)('keeps the experimental dialog comparison outside the canonical capture for %s', (role) => {
    renderGallery(role)
    const fixture = screen.getByTestId('dialog-entry-pattern')
    expect(screen.getByTestId('pattern-lab-contracts')).not.toContainElement(fixture)
    expect(within(fixture).getByRole('button', { name: 'Open immediate dialog entry' })).toBeInTheDocument()
    expect(within(fixture).getByRole('button', { name: 'Open quiet dialog entry' })).toBeInTheDocument()
  })

  it.each(['teacher', 'student'] as const)('demonstrates normal and exam header navigation for %s', (role) => {
    renderGallery(role)
    const drawers = within(screen.getByTestId('mobile-drawer-controls'))
    expect(drawers.getByRole('heading', { name: 'Shared mobile drawer controls' })).toBeInTheDocument()
    expect(drawers.getByRole('textbox', { name: 'Drawer example draft' })).toHaveValue('Retained drawer example draft')
    if (role === 'student') expect(screen.queryByRole('button', { name: 'Open survey edit prototype' })).not.toBeInTheDocument()
    const references = within(screen.getByRole('region', { name: 'Application header references' }))
    const headers = references.getAllByRole('banner')
    expect(within(headers[0]).getByRole('heading', { name: 'Classrooms' })).toBeInTheDocument()
    expect(within(headers[0]).getByRole('button', { name: 'Enter fullscreen' })).toBeInTheDocument()
    expect(within(headers[2]).queryByText('Exam header reference')).not.toBeInTheDocument()
    expect(within(headers[2]).getByLabelText('Exits 0')).toBeInTheDocument()
    expect(within(headers[2]).queryByRole('button', { name: 'Enter fullscreen' })).not.toBeInTheDocument()
    for (const header of headers) {
      expect(within(header).getByRole('link', { name: 'Home' })).toBeInTheDocument()
    }
  })

  beforeEach(() => { vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} }) })
  afterEach(() => {
    window.history.replaceState(null, '', location.pathname)
    vi.unstubAllGlobals()
  })
  it('demonstrates explicitly activated formatted help', async () => {
    renderGallery()
    const controls = within(screen.getByTestId('pattern-section-controls'))
    const help = controls.getByRole('button', { name: 'Formatting help' })
    fireEvent.click(help)
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Use plain text.')
    expect(help).toHaveAccessibleDescription(/Use plain text/)
    fireEvent.click(help)
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
  })

  it.each(['teacher', 'student'] as const)('locates the separate Owned / Joined home for %s reviewers', async (role) => {
    const user = userEvent.setup()
    const scrollIntoView = vi.fn()
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scrollIntoView })
    renderGallery(role)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Find a pattern' }), 'owned-joined-home')
    expect(window.location.hash).toBe('#owned-joined-home')
    expect(scrollIntoView).toHaveBeenCalled()
    const home = within(screen.getByTestId('pattern-section-owned-joined-home'))
    expect(home.getByRole('heading', { name: 'Owned / Joined home' })).toBeVisible()
    expect(home.getByRole('heading', { name: 'Active classrooms' })).toHaveAttribute('tabindex', '-1')
    expect(home.getByText(/current top-right classroom actions from PR 1179/)).toBeVisible()
    expect(home.queryByRole('group', { name: 'Classroom relationship' })).not.toBeInTheDocument()
    expect(home.getByRole('region', { name: 'Joined classrooms' })).toBeVisible()
    if (role === 'teacher') expect(home.getByRole('region', { name: 'Teaching classrooms' })).toBeVisible()
    else expect(home.queryByRole('region', { name: 'Teaching classrooms' })).not.toBeInTheDocument()
    expect(home.getByRole('combobox', { name: 'Creation access' })).toBeVisible()
  })

  it.each(['teacher', 'student'] as const)('includes the student Grades visibility action for %s reviewers', (role) => {
    renderGallery(role)

    const example = within(screen.getByTestId('student-grades-pattern'))
    expect(example.getByRole('switch', { name: 'Reveal Grades for the whole class' })).toHaveAttribute(
      'aria-checked',
      'false',
    )
    expect(example.getByTestId('student-grades-hidden-preview')).toBeVisible()
  })

  // Exercise StudentTestListItem through its real gallery composition, including disabled-card tab order.
  it.each(['teacher', 'student'] as const)('demonstrates student Test access and keyboard selection for %s reviewers', async (role) => {
    const user = userEvent.setup()
    renderGallery(role)
    const examples = within(screen.getByTestId('pattern-section-student-tests'))
    const available = examples.getByRole('button', { name: /Functions and Graphs/ })
    const closed = examples.getByRole('button', { name: /Polynomial Expressions/ })
    const submitted = examples.getByRole('button', { name: /Linear Equations/ })
    expect(closed).toBeDisabled()
    expect(examples.getByRole('button', { name: /Linear Systems Not open/ })).toBeDisabled()
    expect(examples.getByRole('button', { name: /Quadratic Relations/ })).toHaveTextContent('Access closed')
    expect(examples.getByRole('button', { name: /Rates of Change/ })).toHaveTextContent('Returned')
    available.focus()
    await user.keyboard('{Enter}')
    expect(available).toHaveAttribute('aria-current', 'true')
    expect(examples.getByRole('status')).toHaveTextContent('Selected example: Functions and Graphs')
    await user.tab()
    expect(submitted).toHaveFocus()
    await user.keyboard(' ')
    expect(submitted).toHaveAttribute('aria-current', 'true')
    expect(available).not.toHaveAttribute('aria-current')
  })

  it('keeps section navigation and composite controls explicitly named', () => {
    renderGallery('student')

    expect(screen.getByRole('navigation', { name: 'Pattern Lab sections' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Find a pattern' })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Pattern Lab role' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Student' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('tablist', { name: 'Pattern example panels' })).toBeInTheDocument()
    const detailsTab = screen.getByRole('tab', { name: 'Details' })
    const historyTab = screen.getByRole('tab', { name: 'History' })
    expect(detailsTab).toHaveAttribute(
      'aria-controls',
      'pattern-details-panel',
    )
    expect(historyTab).toHaveAttribute('aria-controls', 'pattern-history-panel')
    expect(screen.getByRole('tabpanel', { name: 'Details' })).toHaveAttribute(
      'aria-labelledby',
      'pattern-details-tab',
    )
    expect(within(screen.getByTestId('pattern-section-controls')).getAllByRole('tabpanel', { hidden: true })).toHaveLength(2)
    for (const tab of [detailsTab, historyTab]) {
      expect(document.getElementById(tab.getAttribute('aria-controls')!)).toBeInTheDocument()
    }
    expect(screen.getByRole('group', { name: 'Content density' })).toBeInTheDocument()
    expect(screen.getByText('student reference')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Classroom navigation' })).toBeInTheDocument()
    expect(screen.getAllByText('ClipboardCheck', { exact: true })).toHaveLength(2)
    expect(screen.getByText('SquarePen', { exact: true })).toBeInTheDocument()
    expect(screen.getByText('Compass', { exact: true })).toBeInTheDocument()
    const icons = within(screen.getByTestId('pattern-section-icons'))
    expect(icons.getByRole('heading', { name: 'Eye' })).toBeInTheDocument()
    expect(icons.getByText('Preview content')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Student history' })).toHaveAttribute(
      'href',
      '/student/history',
    )
    expect(screen.queryByRole('link', { name: 'Snapshot gallery' })).not.toBeInTheDocument()
    expect(screen.queryByTestId('teacher-pattern-examples')).not.toBeInTheDocument()
  })

  it('jumps directly to specific patterns from the persistent navigator', async () => {
    const user = userEvent.setup()
    const scrollIntoView = vi.fn()
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: scrollIntoView,
    })
    renderGallery('teacher')
    const sectionNavigation = screen.getByRole('navigation', { name: 'Pattern Lab sections' })
    const navigator = within(sectionNavigation).getByRole('combobox', { name: 'Find a pattern' })

    await user.selectOptions(
      navigator,
      'page-mockups',
    )

    expect(window.location.hash).toBe('#page-mockups')
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' })
    expect(within(sectionNavigation).getByRole('link', { name: 'Experiments' })).toHaveAttribute(
      'href',
      '#page-mockups',
    )

    await user.selectOptions(
      navigator,
      'status-colors',
    )
    expect(window.location.hash).toBe('#status-colors')
    expect(scrollIntoView).toHaveBeenCalledTimes(2)

    const requestAnimationFrame = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      callback(0)
      return 1
    })
    await user.selectOptions(
      navigator,
      'mockup-settings-panel',
    )
    expect(window.location.hash).toBe('#mockup-settings-panel')
    expect(within(screen.getByTestId('page-mockups')).getByRole('tab', { name: 'Settings' })).toHaveAttribute('aria-selected', 'true')
    expect(within(screen.getByTestId('page-mockups')).getByRole('tabpanel', { name: 'Settings' })).toBeVisible()
    expect(scrollIntoView).toHaveBeenCalledTimes(3)
    requestAnimationFrame.mockRestore()

    fireEvent.change(navigator, { target: { value: 'survey-edit-split' } })
    expect(window.location.hash).toBe('#survey-edit-split')
    const surveyPattern = document.getElementById('survey-edit-split')!
    expect(surveyPattern).toBeInTheDocument()
    expect(within(surveyPattern).getByRole('button', { name: 'Open survey edit prototype' })).toBeVisible()
    expect(within(screen.getByRole('navigation', { name: 'Experiments' })).getByRole('link', { name: 'Survey edit' })).toHaveAttribute('href', '#survey-edit-split')
  })

  it('opens shared screen and mockup links and keeps browser history aligned with the active tab', async () => {
    window.history.replaceState(null, '', '#mockup-workspaces-panel')
    const user = userEvent.setup()
    renderGallery('teacher')
    const pages = within(screen.getByTestId('page-mockups'))
    expect(pages.getByRole('tab', { name: 'Workspaces' })).toHaveAttribute('aria-selected', 'true')
    await user.click(pages.getByRole('tab', { name: 'Gradebook' }))
    expect(location.hash).toBe('#mockup-gradebook-panel')
    window.history.replaceState(null, '', '#mockup-roster-panel')
    fireEvent(window, new PopStateEvent('popstate'))
    expect(pages.getByRole('tab', { name: 'Roster' })).toHaveAttribute('aria-selected', 'true')
    const picker = screen.getByRole('combobox', { name: 'Find a pattern' })
    for (const id of ['screen-blueprint', 'screen-resources', 'gradebook-compact']) {
      expect(Array.from((picker as HTMLSelectElement).options).some(option => option.value === id)).toBe(true)
    }
    await user.selectOptions(picker, 'screen-gradebook')
    expect(location.hash).toBe('#screen-gradebook')
    expect(screen.getByRole('link', { name: 'Gradebook source' })).toBeVisible()
    await user.selectOptions(picker, 'gradebook-compact')
    const screens = within(screen.getByRole('navigation', { name: 'Pattern Lab sections' })).getByRole('link', { name: 'Screens' })
    expect(screens).toHaveAttribute('href', '#screen-gradebook')
    window.history.replaceState(null, '', screens.getAttribute('href')!)
    fireEvent(window, new HashChangeEvent('hashchange'))
    expect(screen.getByRole('link', { name: 'Gradebook source' })).toBeVisible()
    await user.selectOptions(picker, 'screen-assignments-individual')
    await user.selectOptions(picker, 'mockup-workspaces-panel')
    expect(screens).toHaveAttribute('href', '#screen-assignments-individual')
    expect(screen.getByRole('img', { name: 'Enlarge Classwork individual screen' })).toBeInTheDocument()
    window.history.replaceState(null, '', location.pathname)
  })

  it('exposes teacher page mockups and named Gradebook owners', async () => {
    const user = userEvent.setup()
    renderGallery('teacher')
    expect(within(screen.getByRole('navigation', { name: 'Pattern Lab sections' })).getByRole('link', { name: 'Experiments' })).toHaveAttribute('href', '#page-mockups')
    const mockups = within(screen.getByTestId('page-mockups'))
    expect(mockups.getByRole('tablist', { name: 'Teacher classroom page mockups' })).toBeInTheDocument()
    await user.click(mockups.getByRole('tab', { name: 'Gradebook' }))
    expect(mockups.queryByText('Semester 1 · 4 students')).not.toBeInTheDocument()
    expect(mockups.queryByRole('columnheader', { name: 'Preview' })).not.toBeInTheDocument()
    expect(mockups.queryByRole('button', { name: "Preview Maya's grades" })).not.toBeInTheDocument()
    expect(mockups.getByRole('button', { name: 'Student actions' })).toBeDisabled()
    expect(mockups.getByRole('button', { name: 'More actions' })).toHaveAttribute('aria-haspopup', 'menu')
    const gradebookTable = mockups.getByRole('table')
    expect(gradebookTable).toBeInTheDocument()
    expect(gradebookTable.querySelectorAll('col')).toHaveLength(16)
    expect(gradebookTable.querySelectorAll('col')[3]).toHaveStyle({ width: '88px' })
    for (const assessment of ['Ecosystems', 'Cells', 'Genetics', 'Reactions', 'Motion', 'Climate', 'Circuits', 'Space', 'Energy', 'Waves', 'Matter', 'Sustainability']) {
      expect(mockups.getByRole('columnheader', { name: assessment })).toBeInTheDocument()
    }
    for (const name of ['Daily', 'Classrooms', 'Gradebook', 'Calendar', 'Announcements', 'Roster', 'Settings', 'Workspaces']) {
      const tab = mockups.getByRole('tab', { name })
      expect(document.getElementById(tab.getAttribute('aria-controls')!)).toBeInTheDocument()
    }
  }, 30_000)

  it('updates Gradebook mockup display preferences and score format', async () => {
    const user = userEvent.setup()
    renderGallery('teacher')
    const mockups = within(screen.getByTestId('page-mockups'))
    await user.click(mockups.getByRole('tab', { name: 'Gradebook' }))
    await user.click(mockups.getByRole('button', { name: 'More actions' }))
    expect(mockups.getByRole('menuitem', { name: 'Edit categories' })).toBeInTheDocument()
    expect(mockups.getByRole('menuitem', { name: 'Show last name in column 1' })).toBeInTheDocument()
    expect(mockups.queryByRole('menuitemradio')).not.toBeInTheDocument()
    expect(mockups.getByRole('menuitemcheckbox', { name: 'Show student IDs' })).toHaveAttribute('aria-checked', 'false')
    expect(mockups.getByRole('menuitemcheckbox', { name: 'Keep key columns visible' })).toHaveAttribute('aria-checked', 'true')
    await user.click(mockups.getByRole('menuitemcheckbox', { name: 'Show student IDs' }))
    expect(mockups.getByRole('columnheader', { name: 'ID' })).toBeInTheDocument()
    expect(mockups.getByRole('cell', { name: '1004832' })).toBeInTheDocument()
    const scoreDisplay = within(mockups.getByRole('group', { name: 'Score display' }))
    const percentToggle = scoreDisplay.getByRole('button', { name: 'Show %' })
    expect(percentToggle).toHaveAttribute('aria-pressed', 'true')
    expect(percentToggle).toHaveTextContent('%')
    await user.click(percentToggle)
    const mayaRow = mockups.getByRole('row', { name: /Maya Chen/ })
    expect(within(mayaRow).getByRole('cell', { name: '18/20' })).toBeInTheDocument()
    expect(within(mayaRow).getByRole('cell', { name: '42/50' })).toBeInTheDocument()
    expect(percentToggle).toHaveAttribute('aria-pressed', 'false')
    expect(percentToggle).toHaveTextContent('%')
    await user.click(percentToggle)
    expect(percentToggle).toHaveAttribute('aria-pressed', 'true')
  }, 30_000)

  it('recovers Gradebook mockups and exposes selected-student actions', async () => {
    const user = userEvent.setup()
    renderGallery('teacher')
    const mockups = within(screen.getByTestId('page-mockups'))
    await user.click(mockups.getByRole('tab', { name: 'Gradebook' }))
    await user.selectOptions(mockups.getByRole('combobox', { name: 'Example state' }), 'error')
    await user.click(mockups.getByRole('button', { name: 'Try loading gradebook again' }))
    expect(mockups.getByRole('table')).toBeInTheDocument()
    await user.click(mockups.getByRole('checkbox', { name: 'Select Maya Chen' }))
    await user.click(mockups.getByRole('button', { name: '1 selected' }))
    expect(mockups.getByRole('menuitem', { name: 'Copy guardian email' })).toBeInTheDocument()
    await user.click(mockups.getByRole('menuitem', { name: 'Copy emails' }))
    expect(mockups.getByRole('status')).toHaveTextContent('Copy emails selected. Example only')
  }, 30_000)

  it('exposes the announcement action in teacher page mockups', async () => {
    const user = userEvent.setup()
    renderGallery('teacher')
    const mockups = within(screen.getByTestId('page-mockups'))
    await user.click(mockups.getByRole('tab', { name: 'Announcements' }))
    expect(mockups.getByRole('tabpanel', { name: 'Announcements' })).toBeVisible()
    await user.click(mockups.getByRole('button', { name: 'Create announcement' }))
    expect(mockups.getByRole('status')).toHaveTextContent('Create announcement selected. Example only')
  }, 30_000)

  it('keeps the student guide in classroom order and remembers its screen across experiments', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '#screen-grades')
    renderGallery('student')
    const guide = within(screen.getByRole('region', { name: 'Student screens' }))
    const nav = guide.getByRole('navigation', { name: 'Student screen guide' })
    expect(within(nav).getAllByRole('link').map(link => link.textContent)).toEqual([
      'Classrooms', 'Daily', 'Classwork', 'Tests', 'Grades', 'Calendar', 'Course Guide', 'Announcements', 'Achievements',
    ])
    expect(guide.getByRole('link', { name: 'Grades source' })).toHaveAttribute('href', expect.stringContaining('StudentGradesTab.tsx'))
    expect(guide.getByRole('link', { name: 'Try Grades experiment' })).toHaveAttribute('href', '#mockup-student-grades-panel')
    const picker = screen.getByRole('combobox', { name: 'Find a pattern' })
    await user.selectOptions(picker, 'screen-today')
    await user.selectOptions(picker, 'mockup-student-today-panel')
    expect(guide.getByRole('heading', { name: 'Daily' })).toBeVisible()
    expect(screen.getByRole('link', { name: 'Screens' })).toHaveAttribute('href', '#screen-today')
    expect(guide.queryByText('Grading')).not.toBeInTheDocument()
    window.history.replaceState(null, '', location.pathname)
  }, 30_000)

  it('exposes student page mockups with Daily selected', () => {
    renderGallery('student')
    const studentMockups = within(screen.getByTestId('page-mockups'))
    expect(studentMockups.getByRole('tablist', { name: 'Student classroom page mockups' })).toBeInTheDocument()
    expect(studentMockups.getByRole('tab', { name: 'Daily' })).toHaveAttribute('aria-selected', 'true')
    expect(studentMockups.getByTestId('student-today-mockup')).toBeVisible()
  })

  it('moves tab focus and selection with arrow keys', () => {
    renderGallery()

    const detailsTab = screen.getByRole('tab', { name: 'Details' })
    fireEvent.keyDown(detailsTab, { key: 'ArrowRight' })

    expect(screen.getByRole('tab', { name: 'History' })).toHaveFocus()
    expect(screen.getByRole('tab', { name: 'History' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tabpanel', { name: 'History' })).toHaveTextContent(
      'History is another panel',
    )
    expect(within(screen.getByTestId('pattern-section-controls')).getAllByRole('tabpanel', { hidden: true })).toHaveLength(2)
    expect(document.getElementById('pattern-details-panel')).toBeInTheDocument()
  })

  it.each(['teacher', 'student'] as const)('keeps the example draft mounted while switching %s panels', (role) => {
    renderGallery(role)
    const draft = screen.getByRole('textbox', { name: 'Example draft' })
    fireEvent.change(draft, { target: { value: 'Unsaved example' } })
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Draft' }), { key: 'ArrowRight' })
    expect(screen.queryByRole('textbox', { name: 'Example draft' })).not.toBeInTheDocument()
    expect(document.getElementById('fluid-draft-panel')?.parentElement).toHaveAttribute('inert')
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Activity' }), { key: 'ArrowLeft' })
    expect(screen.getByRole('textbox', { name: 'Example draft' })).toBe(draft)
    expect(draft).toHaveValue('Unsaved example')
    expect(document.getElementById('fluid-draft-panel')?.parentElement).not.toHaveAttribute('inert')
  })

  it('opens and dismisses the canonical alert dialog', () => {
    renderGallery()

    fireEvent.click(within(screen.getByTestId('pattern-section-controls')).getByRole('button', { name: 'Open alert dialog' }))
    const dialog = screen.getByRole('alertdialog', { name: 'Pattern confirmed' })
    expect(dialog).toHaveAccessibleDescription('This dialog is rendered by the canonical shared owner.')
    expect(within(dialog).getByRole('button', { name: 'Close example' })).toBeInTheDocument()

    fireEvent.click(within(dialog).getByRole('button', { name: 'Close example' }))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })
})
