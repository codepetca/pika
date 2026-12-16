import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { CreationModalShell } from '@/components/creation/CreationModalShell'
import { AssignmentForm } from '@/components/AssignmentForm'
import { SaveStatus, TooltipProvider } from '@/ui'

// AssignmentModal composes this form and retires controls through interactionActive;
// these focused modal/mode and keyboard checks cover that inherited contract.
describe('AssignmentForm', () => {
  it.each([true, false])('locks the DateActionBar button and native picker with the editor (split=%s)', (desktopSplit) => {
    const props = { desktopSplit, title: 'Essay', instructionsMarkdown: '', dueAt: '',
      onTitleChange: vi.fn(), onInstructionsMarkdownChange: vi.fn(), onDueAtChange: vi.fn() }
    const { container, rerender } = render(<AssignmentForm {...props} disabled />)
    const date = container.querySelector('input[type="date"]')
    const trigger = screen.getByRole('button', { name: 'Select date' })
    expect(date).toBeDisabled()
    expect(trigger).toBeDisabled()
    trigger.focus()
    expect(trigger).not.toHaveFocus()
    rerender(<AssignmentForm {...props} disabled={false} />)
    expect(date).toBeEnabled()
    trigger.focus()
    expect(trigger).toHaveFocus()
  })

  it('places settings beside preview in the split editor', () => {
    render(<AssignmentForm desktopSplit title="Essay" instructionsMarkdown="" dueAt=""
      onTitleChange={vi.fn()} onInstructionsMarkdownChange={vi.fn()} onDueAtChange={vi.fn()}
      onPreviewInstructions={vi.fn()} settingsAction={<button>Settings</button>} />)
    expect(screen.getByRole('button', { name: 'Preview' }).parentElement)
      .toContainElement(screen.getByRole('button', { name: 'Settings' }))
  })

  it('keeps mode selection and panel dismissal separate in a compact modal', () => {
    const onClose = vi.fn(), onChange = vi.fn()
    render(<CreationModalShell isOpen title="Edit Assignment" titleId="compact-assignment" closeLabel="Close assignment" onClose={onClose}>
      <AssignmentForm desktopSplit title="Essay" instructionsMarkdown="Keep **this**." dueAt=""
        onTitleChange={vi.fn()} onInstructionsMarkdownChange={onChange} onDueAtChange={vi.fn()} />
    </CreationModalShell>)
    fireEvent.click(screen.getByRole('button', { name: 'Markdown', exact: true }))
    expect(screen.getByRole('textbox', { name: 'Instructions Markdown' })).toHaveValue('Keep **this**.')
    expect(onChange).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Close assignment' }))
    expect(onClose).toHaveBeenCalledOnce()
  })
  it('retires the real editor controls while keeping field values and its toolbar strip', async () => {
    const props = { title: 'Essay', instructionsMarkdown: 'Explain **why**.', dueAt: '',
      onTitleChange: vi.fn(), onInstructionsMarkdownChange: vi.fn(), onDueAtChange: vi.fn(), onBlur: vi.fn() }
    const { rerender } = render(<AssignmentForm {...props} />)
    const instructions = await screen.findByRole('textbox', { name: 'Instructions' })
    const title = screen.getByRole('textbox', { name: 'Title' })
    const originalClass = title.className
    expect(screen.getByRole('button', { name: 'Bold' })).toBeInTheDocument()
    rerender(<AssignmentForm {...props} interactionActive={false} />)
    expect(instructions).toHaveAttribute('contenteditable', 'false')
    expect(instructions).toHaveTextContent('Explain why.')
    expect(title).toHaveValue('Essay')
    expect(title.className).toBe(originalClass)
    expect(title).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Bold' })).not.toBeInTheDocument()
    expect(instructions.closest('.simple-editor-wrapper')?.querySelector('.tiptap-toolbar[data-variant="fixed"]')).toBeInTheDocument()
    fireEvent.blur(instructions)
    expect(props.onBlur).not.toHaveBeenCalled()
    expect(props.onInstructionsMarkdownChange).not.toHaveBeenCalled()
  })

  it('uses placeholders while keeping Title and Instructions as accessible labels', async () => {
    render(
      <TooltipProvider><AssignmentForm
        title=""
        instructionsMarkdown=""
        dueAt=""
        onTitleChange={vi.fn()}
        onInstructionsMarkdownChange={vi.fn()}
        onDueAtChange={vi.fn()}
      /></TooltipProvider>,
    )

    const title = screen.getByRole('textbox', { name: 'Title' })
    const titleLabel = document.getElementById(title.getAttribute('aria-labelledby')!)
    expect(title).toHaveAttribute('placeholder', 'Title')
    expect(titleLabel).toHaveClass('sr-only')

    const instructions = await screen.findByRole('textbox', { name: 'Instructions' })
    const instructionsLabel = document.getElementById(instructions.getAttribute('aria-labelledby')!)
    expect(instructionsLabel).toHaveClass('sr-only')
    expect(instructions.querySelector('[data-placeholder="Instructions"]')).not.toBeNull()
  })

  it('edits Markdown source without converting it through the visual editor', () => {
    const onChange = vi.fn()
    render(<AssignmentForm title="Essay" instructionsMarkdown="Explain **why**."
      instructionsMode="markdown" dueAt="" onTitleChange={vi.fn()}
      onInstructionsMarkdownChange={onChange} onDueAtChange={vi.fn()} />)
    const source = screen.getByRole('textbox', { name: 'Instructions Markdown' })
    expect(source).toHaveValue('Explain **why**.')
    fireEvent.change(source, { target: { value: '# New instructions\n\n- First' } })
    expect(onChange).toHaveBeenCalledWith('# New instructions\n\n- First')
    expect(screen.queryByRole('toolbar', { name: 'Formatting options' })).not.toBeInTheDocument()
  })

  it('keeps authoring actions outside the scrollable fields in fill-height mode', async () => {
    render(
      <AssignmentForm
        fillHeight
        title="Essay"
        instructionsMarkdown="Explain why."
        dueAt=""
        onTitleChange={vi.fn()}
        onInstructionsMarkdownChange={vi.fn()}
        onDueAtChange={vi.fn()}
        extraFields={<button>Configure required submissions</button>}
        topRowActions={<button>Post assignment</button>}
      />,
    )
    const instructions = await screen.findByRole('textbox', { name: 'Instructions' })
    const body = instructions.closest('.overflow-y-auto')!
    expect(body).toContainElement(screen.getByRole('button', { name: 'Configure required submissions' }))
    expect(body).not.toContainElement(screen.getByRole('button', { name: 'Post assignment' }))
    expect(body).not.toContainElement(screen.getByRole('textbox', { name: /Title/ }))
    expect(instructions.closest('.simple-editor-wrapper')).toHaveClass('simple-editor-wrapper--fill-height')
  })

  it('groups assignment details and content into separate panes in desktop split mode', async () => {
    render(
      <TooltipProvider><AssignmentForm
        fillHeight
        desktopSplit
        classroomName="Health for Life"
        title="Essay"
        instructionsMarkdown="Explain why."
        dueAt=""
        onTitleChange={vi.fn()}
        onInstructionsMarkdownChange={vi.fn()}
        onDueAtChange={vi.fn()}
        onPreviewInstructions={vi.fn()}
        extraFields={<button>Configure required submissions</button>}
        topRowActions={<button>Post assignment</button>}
      /></TooltipProvider>,
    )

    const details = screen.getByTestId('assignment-editor-details-pane')
    const content = screen.getByTestId('assignment-editor-content-pane')
    const toolbar = await within(content).findByRole('toolbar', { name: 'Formatting options' })
    const actions = screen.getByTestId('assignment-editor-primary-actions')

    const header = screen.getByTitle('Assignment · Health for Life')
    expect(details).toContainElement(header)
    expect(details).toContainElement(screen.getByRole('textbox', { name: 'Title' }))
    expect(details).toContainElement(screen.getByRole('button', { name: 'Preview' }))
    expect(details).toContainElement(screen.getByRole('button', { name: 'Configure required submissions' }))
    expect(details).toContainElement(screen.getByRole('button', { name: 'Post assignment' }))
    expect(details.lastElementChild).toContainElement(actions)
    expect(screen.getByRole('button', { name: 'Preview' }).compareDocumentPosition(actions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(content).toContainElement(toolbar)
    expect(content).toContainElement(screen.getByRole('textbox', { name: 'Instructions' }))
    expect(content).not.toContainElement(screen.getByRole('button', { name: 'Preview' }))
    expect(details).not.toHaveClass('lg:border-r')
  })

  it('keeps the title accessible without a label row and moves saving feedback to the controls', () => {
    render(
      <AssignmentForm
        desktopSplit
        title=""
        instructionsMarkdown=""
        dueAt=""
        onTitleChange={vi.fn()}
        onInstructionsMarkdownChange={vi.fn()}
        onDueAtChange={vi.fn()}
        saveStatusContent={<SaveStatus presentation="indicator" status="saving" />}
      />,
    )

    const details = screen.getByTestId('assignment-editor-details-pane')
    const title = within(details).getByRole('textbox', { name: 'Title' })
    expect(within(details).getByText('Title')).toHaveClass('sr-only')
    expect(title).toHaveValue('')
    expect(title).toHaveAttribute('placeholder', 'Title')
    expect(details).toContainElement(title)
    expect(details).not.toContainElement(screen.getByRole('status'))
    expect(screen.getByTestId('assignment-editor-content-pane')).toContainElement(screen.getByRole('status'))
  })

  it('lets Due fill the bottom row when an assignment has no Post action', async () => {
    render(
      <TooltipProvider><AssignmentForm
        desktopSplit
        title="Published assignment"
        instructionsMarkdown="Read the chapter."
        dueAt=""
        onTitleChange={vi.fn()}
        onInstructionsMarkdownChange={vi.fn()}
        onDueAtChange={vi.fn()}
        onPreviewInstructions={vi.fn()}
      /></TooltipProvider>,
    )

    expect(await screen.findByTestId('assignment-editor-primary-actions')).toHaveClass('grid-cols-1')
  })

  it('places the relative due date inside the date button as a subtitle', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-31T16:00:00.000Z'))

    try {
      render(
        <AssignmentForm
          title="Essay"
          instructionsMarkdown=""
          dueAt="2026-09-01"
          onTitleChange={vi.fn()}
          onInstructionsMarkdownChange={vi.fn()}
          onDueAtChange={vi.fn()}
        />,
      )

      const dueDate = screen.getByRole('button', { name: 'Tue Sep 1' })
      expect(dueDate).toHaveAccessibleDescription('Tomorrow')
      expect(within(dueDate).getByText('Tomorrow')).toHaveClass('text-xs', 'font-normal')
      expect(screen.queryByText('Due tomorrow')).not.toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('presents instructions as a labelled Markdown-safe WYSIWYG field', async () => {
    render(
      <AssignmentForm
        title="Essay"
        instructionsMarkdown="Explain **why**."
        dueAt=""
        onTitleChange={vi.fn()}
        onInstructionsMarkdownChange={vi.fn()}
        onDueAtChange={vi.fn()}
      />,
    )

    const instructions = await screen.findByRole('textbox', { name: 'Instructions' })
    expect(instructions).toHaveAttribute('contenteditable', 'true')
    expect(instructions).toHaveTextContent('Explain why.')
    expect(screen.queryByText('Students see this before they begin.')).not.toBeInTheDocument()
    expect(
      within(instructions.closest('.simple-editor-wrapper')!)
        .getByRole('toolbar', { name: 'Formatting options' }),
    ).toHaveAttribute('data-toolbar-preset', 'markdown-authoring')
  })
})
