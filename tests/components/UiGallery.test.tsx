import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AssignmentEditSplitPattern } from '@/app/__ui/AssignmentEditSplitPattern'
import { TestEditSplitPattern } from '@/app/__ui/TestEditSplitPattern'
import { UiGallery } from '@/app/__ui/UiGallery'
import { AssignmentCreationPattern } from '@/app/__ui/AssignmentCreationPattern'
import { MaterialCreationPattern } from '@/app/__ui/MaterialCreationPattern'
import { StudentAssignmentAttachmentsPattern } from '@/app/__ui/StudentAssignmentAttachmentsPattern'
import { TeacherPatterns } from '@/app/__ui/TeacherPatterns'
import { ThemeProvider } from '@/contexts/ThemeContext'
import { TooltipProvider } from '@/ui'

function renderGallery(role: 'teacher' | 'student') {
  return render(<ThemeProvider><TooltipProvider><UiGallery role={role} /></TooltipProvider></ThemeProvider>)
}

vi.mock('@/components/HistoryGraph', () => ({
  HistoryGraph: ({ entries, hoverEnabled = true, onEntryClick, onEntryHover, showHeading }: any) => {
    if (entries.length === 0) return <div data-testid="empty-history" />

    return (
      <div>
        {[entries[entries.length - 1], entries[0]].map((historyEntry, index) => (
          <button
            key={historyEntry.id}
            type="button"
            aria-label="History point"
            data-history-position={index === 0 ? 'earliest' : 'latest'}
            data-entry-count={entries.length}
            data-hover-enabled={hoverEnabled ? 'yes' : 'no'}
            data-show-heading={showHeading === false ? 'no' : 'yes'}
            onMouseEnter={() => hoverEnabled && onEntryHover?.(historyEntry)}
            onClick={() => onEntryClick(historyEntry)}
          >
            Saved point
          </button>
        ))}
      </div>
    )
  },
}))

vi.mock('@/components/editor', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/editor')>()),
  RichTextEditor: ({ content, historyPreviewMode, historyPreviewChange, enableImageUpload }: any) => (
    <div
      data-testid={historyPreviewMode ? 'student-preview-mode' : 'student-image-upload-fixture'}
      data-content-blocks={content.content.length}
      data-changed-blocks={historyPreviewChange?.changedBlocks.length ?? 0}
      data-image-upload={enableImageUpload ? 'enabled' : 'disabled'}
    >
      {historyPreviewMode}
    </div>
  ),
  RichTextViewer: ({ content, historyPreviewMode, historyPreviewChange }: any) => (
    <div
      data-testid="teacher-preview-mode"
      data-content-blocks={content.content.length}
      data-changed-blocks={historyPreviewChange?.changedBlocks.length ?? 0}
    >
      {historyPreviewMode}
    </div>
  ),
}))

describe('UiGallery history preview fixture', () => {
  it.each(['teacher', 'student'] as const)('keeps the %s settings-switch reference separate from the catalog and paired grade visibility', (role) => {
    renderGallery(role)
    const catalog = screen.getByTestId('pattern-lab-contracts')
    const reference = screen.getByRole('region', { name: 'Settings switch motion' })
    const controls = within(reference)
    const paired = within(screen.getByTestId('student-grades-pattern'))
      .getByRole('switch', { name: 'Reveal Grades for the whole class' })
    const visibility = controls.getByRole('switch', { name: 'Reveal Grades for the whole class' })

    expect(catalog).not.toContainElement(reference)
    fireEvent.click(visibility)
    expect(visibility).toHaveAttribute('aria-checked', 'true')
    expect(paired).toHaveAttribute('aria-checked', 'false')
    fireEvent.click(controls.getByRole('button', { name: 'Simulate saving' }))
    expect(visibility).toBeDisabled()
    expect(controls.getByRole('button', { name: 'Make switches available' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('pattern-lab-contracts')).toBe(catalog)
  })

  it('demonstrates Course Guide wrapping through the shared heading owner', () => {
    renderGallery('teacher')
    const example = within(screen.getByTestId('wrapping-course-heading-example'))
    expect(example.getByRole('heading', { level: 2 })).toHaveTextContent('distinctive course identity')
    expect(example.getByRole('heading', { level: 2 })).toHaveClass('whitespace-normal')
    expect(example.getByRole('heading', { level: 2 })).not.toHaveClass('truncate')
    const actions = within(screen.getByTestId('page-action-icons-example'))
    expect(actions.getByRole('heading', { name: 'Assignments' })).toHaveClass('truncate')
  })
  it('demonstrates full-size QR rendering through the shared accessible dialog', async () => {
    renderGallery('teacher')
    expect(AssignmentEditSplitPattern).toBeTypeOf('function')
    expect(TestEditSplitPattern).toBeTypeOf('function')
    const navigation = screen.getByRole('navigation', { name: 'Experiments' })
    expect(within(navigation).getByRole('link', { name: 'Assignment edit' })).toBeInTheDocument()
    expect(within(navigation).getByRole('link', { name: 'Test edit' })).toBeInTheDocument()
    const user = userEvent.setup()
    const controls = within(screen.getByTestId('pattern-section-controls'))
    const opener = controls.getByRole('button', { name: 'Open QR example' })
    await user.click(opener)
    const dialog = screen.getByRole('dialog', { name: 'QR sizing example' })
    expect(within(dialog).getByLabelText('Nonfunctional example QR')).toBeVisible()
    await user.keyboard('{Escape}')
    await waitFor(() => expect(opener).toHaveFocus())
  })
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({ classrooms: [] }),
    })))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it.each([
    { Component: AssignmentCreationPattern, opener: 'Open assignment example', title: 'New Assignment', action: 'Publish', preview: 'Field observations' },
    { Component: AssignmentEditSplitPattern, opener: 'Open assignment edit prototype', title: 'Edit Assignment', action: 'Choose assignment action', preview: 'Instructions' },
  ])('$opener retires its chooser before fading and hands focus to Preview', ({ Component, opener, title, action, preview }) => {
    render(<ThemeProvider><TooltipProvider><Component /></TooltipProvider></ThemeProvider>)
    fireEvent.click(screen.getByRole('button', { name: opener }))
    const dialog = screen.getByRole('dialog', { name: title })
    const trigger = within(dialog).getByRole('button', { name: action })
    fireEvent.click(trigger)
    const menu = within(dialog).getByRole('menu')
    menu.style.setProperty('--motion-duration-fast', '150ms')
    fireEvent.keyDown(within(menu).getAllByRole('menuitem')[0], { key: 'Escape' })
    expect(trigger).toHaveFocus()
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    expect(within(dialog).queryByRole('menu')).not.toBeInTheDocument()
    const closing = dialog.querySelector<HTMLElement>('[data-menu-closing]')
    expect(closing).toBeInTheDocument()
    expect(closing).toHaveAttribute('aria-hidden', 'true')
    expect(closing?.inert).toBe(true)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Preview' }))
    expect(dialog.querySelector('[data-menu-closing]')).not.toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: preview })).toContainElement(document.activeElement as HTMLElement)
  })

  it.each([
    { kind: 'Assignment', Component: AssignmentCreationPattern, title: 'Field observations', closeLabel: 'Close assignment example' },
    { kind: 'Material', Component: MaterialCreationPattern, title: 'Field guide', closeLabel: 'Close material modal' },
  ])('demonstrates the tall $kind dialog and returns focus when dismissed', async ({ kind, Component, title, closeLabel }) => {
    const user = userEvent.setup()
    render(<ThemeProvider><TooltipProvider><Component /></TooltipProvider></ThemeProvider>)
    const opener = screen.getByRole('button', { name: `Open ${kind.toLowerCase()} example` })
    await user.click(opener)
    const dialog = screen.getByRole('dialog', { name: `New ${kind}` })
    expect(dialog).toHaveClass('h-[90dvh]')
    expect(within(dialog).getByTitle(`${kind} · Health for Life · Period 2 · Community, wellbeing and lifelong learning`)).toHaveTextContent('Health for Life · Period 2 · Community, wellbeing and lifelong learning')
    expect(within(dialog).getByRole('textbox', { name: /^Title(?: \*)?$/ })).toHaveValue(title)
    expect(within(dialog).getByRole('button', { name: 'Preview' })).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: closeLabel }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await waitFor(() => expect(opener).toHaveFocus())
  })

  it('demonstrates the Assignment submission requirement menu without closing its dialog', async () => {
    const user = userEvent.setup()
    render(<ThemeProvider><TooltipProvider><AssignmentCreationPattern /></TooltipProvider></ThemeProvider>)
    await user.click(screen.getByRole('button', { name: 'Open assignment example' }))

    const dialog = screen.getByRole('dialog', { name: 'New Assignment' })
    await user.click(within(dialog).getByRole('button', { name: 'Requirements, 3' }))
    const requirements = within(dialog).getByRole('group', { name: 'Submission Requirement' })
    const addRequirement = within(requirements).getByRole('button', { name: 'Add submission requirement' })

    await user.click(addRequirement)
    expect(screen.getByRole('menuitem', { name: 'Link' })).toHaveFocus()
    expect(screen.getByRole('menuitem', { name: 'Repo' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'Image' })).toBeInTheDocument()

    await user.keyboard('{Escape}')
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(dialog).toBeInTheDocument()
    expect(addRequirement).toHaveFocus()
  })

  it('moves directly from Preview to Publish in the test editor', async () => {
    const user = userEvent.setup()
    render(<ThemeProvider><TooltipProvider><TestEditSplitPattern /></TooltipProvider></ThemeProvider>)
    await user.click(screen.getByRole('button', { name: 'Open test edit prototype' }))
    const dialog = screen.getByRole('dialog', { name: 'Edit Test' })
    expect(within(dialog).queryByRole('button', { name: /settings/i })).not.toBeInTheDocument()
    within(dialog).getByRole('button', { name: 'Preview' }).focus()
    await user.tab()
    expect(within(dialog).getByRole('button', { name: 'Publish' })).toHaveFocus()
  })

  it('uses the test reference card actions for local Pattern Lab fixtures', async () => {
    const user = userEvent.setup()
    render(<ThemeProvider><TooltipProvider><TestEditSplitPattern /></TooltipProvider></ThemeProvider>)
    await user.click(screen.getByRole('button', { name: 'Open test edit prototype' }))

    await user.click(screen.getByRole('button', { name: 'References, 1' }))
    const references = within(screen.getByRole('dialog', { name: 'References' })).getByRole('group', { name: 'Reference Docs' })
    await user.click(screen.getByRole('button', { name: 'Add reference' }))
    await user.click(screen.getByRole('menuitem', { name: 'Link' }))
    expect(within(references).getByText('Link and PDF rows are placeholders in Pattern Lab; they appear in Preview only after attachment in Pika.')).toBeVisible()
    expect(within(references).getByRole('button', { name: 'Refresh Link reference 2' })).toBeDisabled()
    expect(within(references).getByRole('button', { name: 'Open Link reference 2' })).toBeDisabled()
    await user.click(within(references).getByRole('button', { name: 'Edit Link reference 2' }))
    const edit = screen.getByRole('dialog', { name: 'Edit document' })
    await user.clear(within(edit).getByRole('textbox', { name: /Document title/ }))
    await user.type(within(edit).getByRole('textbox', { name: /Document title/ }), 'Updated link')
    await user.click(within(edit).getByRole('button', { name: 'Save changes' }))
    expect(within(references).getByText('Updated link')).toBeVisible()
    await user.click(within(references).getByRole('button', { name: 'Remove Updated link' }))
    expect(within(references).queryByText('Updated link')).not.toBeInTheDocument()
  })

  it('centers the Daily date when relative context is hidden', async () => {
    const user = userEvent.setup()
    render(<ThemeProvider><TooltipProvider><TeacherPatterns /></TooltipProvider></ThemeProvider>)

    const date = screen.getByRole('button', { name: 'Go to reference today' })
    expect(date).toHaveAccessibleDescription('2 days ago')

    await user.click(screen.getByRole('button', { name: 'Relative date' }))

    expect(date).not.toHaveAccessibleDescription()
    expect(date.querySelector('[aria-hidden="true"]')).toBeNull()
    expect(date).not.toHaveClass('flex-col')

    const overview = screen.getByRole('tab', { name: 'Overview' })
    overview.focus()
    await user.keyboard('{ArrowRight}')
    const details = screen.getByRole('tab', { name: 'Work details' })
    expect(details).toHaveFocus()
    expect(details).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tabpanel', { name: 'Work details' })).toBeVisible()
  })

  it('demonstrates one student confirmation for all missing attachments', async () => {
    const user = userEvent.setup()
    render(<ThemeProvider><TooltipProvider><StudentAssignmentAttachmentsPattern /></TooltipProvider></ThemeProvider>)

    await user.click(screen.getByRole('button', { name: 'Submit' }))

    const confirmation = screen.getByRole('dialog', { name: 'Submit without attachments?' })
    expect(within(confirmation).getByText('Repo link and Image are missing. Submit anyway?')).toBeInTheDocument()
    await user.click(within(confirmation).getByRole('button', { name: 'Submit anyway' }))
    expect(screen.getByRole('status')).toHaveTextContent('Submit anyway selected')
  })

  it('demonstrates teacher hover, pin, and exit states', async () => {
    const user = userEvent.setup()
    renderGallery('teacher')
    const preview = within(screen.getByTestId('history-preview-gallery'))

    expect(screen.getByText(/additions and deletions across the actual activity days/i)).toBeInTheDocument()
    const [previewPoint, latestPreviewPoint] = preview.getAllByRole('button', {
      name: 'History point',
    })
    expect(preview.getByTestId('teacher-preview-mode')).toHaveTextContent('focused')
    expect(preview.getByTestId('teacher-preview-mode')).toHaveAttribute('data-content-blocks', '23')
    expect(preview.getByTestId('teacher-preview-mode')).toHaveAttribute('data-changed-blocks', '14')
    expect(previewPoint).toHaveAttribute('data-show-heading', 'no')
    expect(previewPoint).toHaveAttribute('data-entry-count', '5')
    expect(screen.getByText(/six-week project/i)).toBeInTheDocument()
    expect(screen.getByText(/two-week project/i)).toBeInTheDocument()
    expect(screen.getByText(/final-day crunch/i)).toBeInTheDocument()

    fireEvent.mouseEnter(previewPoint)
    expect(preview.getByTestId('teacher-preview-mode')).toHaveTextContent('focused')
    expect(preview.getByTestId('teacher-preview-mode')).toHaveAttribute('data-content-blocks', '9')
    expect(preview.getByTestId('teacher-preview-mode')).toHaveAttribute('data-changed-blocks', '9')

    fireEvent.mouseEnter(latestPreviewPoint)
    expect(preview.getByTestId('teacher-preview-mode')).toHaveAttribute('data-content-blocks', '42')
    expect(preview.getByTestId('teacher-preview-mode')).toHaveAttribute('data-changed-blocks', '20')

    await user.click(latestPreviewPoint)
    expect(preview.getByTestId('teacher-preview-mode')).toHaveTextContent('locked')
    expect(latestPreviewPoint).toHaveAttribute('data-hover-enabled', 'no')

    fireEvent.mouseEnter(previewPoint)
    expect(preview.getByTestId('teacher-preview-mode')).toHaveTextContent('locked')

    await user.click(preview.getByRole('button', { name: 'Exit preview' }))
    expect(preview.getByTestId('teacher-preview-mode')).toHaveTextContent('current')
    expect(preview.getByTestId('teacher-preview-mode')).toHaveAttribute('data-content-blocks', '41')
    expect(preview.getByTestId('teacher-preview-mode')).toHaveAttribute('data-changed-blocks', '0')
  })

  it('uses the same preview lifecycle for the student surface', () => {
    renderGallery('student')
    expect(screen.queryByRole('button', { name: 'Open assignment example' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Open material example' })).not.toBeInTheDocument()
    expect(screen.getByTestId('student-image-upload-fixture')).toHaveAttribute('data-image-upload', 'enabled')

    const previewPoint = screen.getAllByRole('button', { name: 'History point' })[0]
    expect(screen.getByTestId('student-preview-mode')).toHaveTextContent('focused')
    expect(screen.getByTestId('student-preview-mode')).toHaveAttribute('data-content-blocks', '23')
    expect(screen.getByTestId('student-preview-mode')).toHaveAttribute('data-changed-blocks', '14')

    fireEvent.mouseEnter(previewPoint)
    expect(screen.getByTestId('student-preview-mode')).toHaveTextContent('focused')
    expect(screen.getByTestId('student-preview-mode')).toHaveAttribute('data-content-blocks', '9')
    expect(screen.getByTestId('student-preview-mode')).toHaveAttribute('data-changed-blocks', '9')

    fireEvent.click(previewPoint)
    expect(screen.getByTestId('student-preview-mode')).toHaveTextContent('locked')
  })
})
