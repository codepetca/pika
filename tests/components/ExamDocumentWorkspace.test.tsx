import type { ReactElement } from 'react'
import { TooltipProvider } from '@/ui'
import { useState } from 'react'
import { act, fireEvent, render as rtlRender, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ExamDocumentWorkspace,
  type ExamDocumentItem,
} from '@/components/ExamDocumentWorkspace'

function render(ui: ReactElement) { return rtlRender(ui, { wrapper: TooltipProvider }) }

const DOCUMENTS: ExamDocumentItem[] = [
  { id: 'start-world', title: 'Start world', source: 'upload', imageType: 'image/png', url: '/api/start/file' },
  {
    id: 'text-doc',
    title: 'Unit 1 Docs',
    source: 'text',
    content: 'Reference content',
  },
  {
    id: 'link-doc',
    title: 'API reference',
    source: 'link',
    url: '/api/reference',
  },
  {
    id: 'second-link-doc',
    title: 'Formula reference',
    source: 'link',
    url: '/formula/reference',
  },
  {
    id: 'pdf-doc',
    title: 'PDF reference',
    source: 'upload',
    url: '/api/reference.pdf',
    isPdf: true,
  },
  {
    id: 'unavailable-doc',
    title: 'Unavailable reference',
    source: 'link',
  },
]

function Harness({ onDocumentInteraction = vi.fn() }: { onDocumentInteraction?: () => void }) {
  const [activeDocument, setActiveDocument] = useState<ExamDocumentItem | null>(null)

  return (
    <ExamDocumentWorkspace
      activeDocument={activeDocument}
      documents={DOCUMENTS}
      questionsPane={references => (
        <section aria-label="Test questions">
          {references}
          <label htmlFor="answer">Answer</label>
          <input id="answer" />
        </section>
      )}
      onCloseDocument={() => setActiveDocument(null)}
      onOpenDocument={setActiveDocument}
      onDocumentInteraction={onDocumentInteraction}
      resetKey="test-1"
      splitTestId="exam-document-split"
    />
  )
}

describe('ExamDocumentWorkspace', () => {
  beforeEach(() => { vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} }) })

  it('renders uploaded images outside frames and preserves the answer through image navigation', () => {
    const onDocumentInteraction = vi.fn()
    render(<Harness onDocumentInteraction={onDocumentInteraction} />)
    const answer = screen.getByRole('textbox', { name: 'Answer' })
    const preloadedImage = screen.getByAltText('Start world')
    expect(preloadedImage.closest('.absolute.inset-0')).toHaveClass('hidden')
    expect(preloadedImage.closest('.absolute.inset-0')).toHaveAttribute('aria-hidden', 'true')
    fireEvent.change(answer, { target: { value: 'Unsaved Karel answer' } })
    fireEvent.click(screen.getByRole('button', { name: 'Start world' }))
    const image = screen.getByAltText('Start world')
    expect(image).toBe(preloadedImage)
    expect(image.closest('.absolute.inset-0')).toHaveAttribute('aria-hidden', 'false')
    expect(image.tagName).toBe('IMG')
    expect(document.querySelector('iframe[src="/api/start/file"]')).toBeNull()
    Object.defineProperties(image, { naturalWidth: { value: 800 }, naturalHeight: { value: 600 } })
    fireEvent.load(image)
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    expect(screen.getByText('125%')).toBeInTheDocument()
    fireEvent.focus(screen.getByRole('button', { name: 'Fit image' }))
    expect(onDocumentInteraction).toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Back to documents list' }))
    expect(answer).toHaveValue('Unsaved Karel answer')
    expect(screen.getByAltText('Start world')).toBe(image)
    expect(image.closest('.absolute.inset-0')).toHaveClass('hidden')
    expect(image.closest('.absolute.inset-0')).toHaveAttribute('aria-hidden', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Start world' }))
    expect(screen.getByText('Fit', { selector: 'span' })).toBeInTheDocument()
  })

  it('keeps desktop references pinned while opening a document and returning to the list', () => {
    render(<Harness />)
    const panel = screen.getByRole('region', { name: 'Test documents' })
    const divider = screen.getByRole('separator')
    for (const action of ['Unit 1 Docs', 'Back to documents list']) {
      fireEvent.click(screen.getByRole('button', { name: action }))
      expect(panel).toBeVisible()
      expect(divider).toBeVisible()
      expect(screen.queryByRole('button', { name: /collapse references/i })).toBeNull()
    }
  })

  it('opens mobile references on demand and keeps the document and draft when folded', async () => {
    const matchMedia = window.matchMedia
    const media = vi.spyOn(window, 'matchMedia').mockImplementation(query => ({
      ...matchMedia(query),
      matches: query === '(max-width: 1023px)',
    }))
    try {
      render(<Harness />)
    } finally {
      media.mockRestore()
    }
    expect(screen.queryByRole('region', { name: 'Test documents' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /References/ }))
    const answer = screen.getByRole('textbox')
    fireEvent.change(answer, { target: { value: 'A draft' } })
    fireEvent.click(screen.getByRole('button', { name: 'Unit 1 Docs' }))
    fireEvent.click(screen.getByRole('button', { name: 'Collapse references' }))
    expect(screen.queryByRole('separator')).toBeNull()
    const expand = screen.getByRole('button', { name: /References/ })
    await waitFor(() => expect(expand).toHaveFocus())
    fireEvent.click(expand)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Back to documents list' })).toHaveFocus())
    expect(screen.getByRole('textbox')).toBe(answer)
    expect(answer).toHaveValue('A draft')
  })

  it('keeps the list at 30/70 and preloads iframe documents before one is opened', () => {
    render(<Harness />)

    const split = screen.getByTestId('exam-document-split').parentElement
    expect(split).toHaveStyle('--exam-documents-grow: 30')
    expect(split).toHaveStyle('--exam-questions-grow: 70')
    expect(screen.getByRole('heading', { name: 'References' })).toBeInTheDocument()
    expect(screen.getByRole('separator')).toHaveAttribute('aria-valuenow', '30')
    expect(screen.getByTitle('API reference')).toHaveAttribute('loading', 'eager')
    expect(screen.getByTitle('API reference')).toHaveAttribute('tabindex', '-1')
    expect(screen.getByTitle('API reference')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByTitle('Formula reference')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByTitle('API reference')).toHaveAttribute('sandbox', 'allow-same-origin allow-scripts allow-forms')
    expect(screen.queryByTitle('PDF reference')).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Test documents' }).parentElement)
      .toHaveClass('flex-1')
    expect(screen.getByRole('region', { name: 'Test questions' }).parentElement)
      .toHaveClass('flex-1')
  })

  it('opens with a persistent header, focuses Back, and restores focus to the trigger', async () => {
    render(<Harness />)

    const documentButton = screen.getByRole('button', { name: 'Unit 1 Docs' })
    fireEvent.click(documentButton)

    const backButton = screen.getByRole('button', { name: 'Back to documents list' })
    await waitFor(() => expect(backButton).toHaveFocus())
    expect(screen.getByRole('heading', { name: 'Unit 1 Docs' })).toBeInTheDocument()
    expect(screen.getByText('Reference content')).toBeInTheDocument()

    fireEvent.click(backButton)
    await waitFor(() => expect(documentButton).toHaveFocus())
    expect(screen.getByRole('heading', { name: 'References' })).toBeInTheDocument()
  })

  it('mounts an unsandboxed PDF only while its document is open', () => {
    render(<Harness />)
    fireEvent.click(screen.getByRole('button', { name: 'PDF reference' }))
    expect(screen.getByTitle('PDF reference')).not.toHaveAttribute('sandbox')
    fireEvent.click(screen.getByRole('button', { name: 'Back to documents list' }))
    expect(screen.queryByTitle('PDF reference')).not.toBeInTheDocument()
  })

  it('clamps pointer and keyboard resizing between 30 and 50 percent', () => {
    const onDocumentInteraction = vi.fn()
    render(<Harness onDocumentInteraction={onDocumentInteraction} />)
    fireEvent.click(screen.getByRole('button', { name: 'API reference' }))

    const split = screen.getByTestId('exam-document-split').parentElement!
    const separator = screen.getByRole('separator', {
      name: 'Resize documents and questions panes',
    })
    expect(separator).toHaveAttribute('aria-valuemin', '30')
    expect(separator).toHaveAttribute('aria-valuemax', '50')
    expect(separator).toHaveAttribute('aria-valuenow', '30')
    expect(screen.getByTitle('API reference')).toHaveAttribute('tabindex', '0')
    expect(screen.getByTitle('API reference')).toHaveAttribute('aria-hidden', 'false')
    expect(screen.getByTitle('Formula reference')).toHaveAttribute('aria-hidden', 'true')

    fireEvent.keyDown(separator, { key: 'ArrowRight' })
    expect(separator).toHaveAttribute('aria-valuenow', '35')
    expect(split).toHaveStyle('--exam-documents-grow: 35')
    expect(split).toHaveStyle('--exam-questions-grow: 65')

    fireEvent.keyDown(separator, { key: 'Home' })
    expect(separator).toHaveAttribute('aria-valuenow', '30')
    fireEvent.keyDown(separator, { key: 'ArrowLeft' })
    expect(separator).toHaveAttribute('aria-valuenow', '30')
    fireEvent.keyDown(separator, { key: 'End' })
    expect(separator).toHaveAttribute('aria-valuenow', '50')
    fireEvent.keyDown(separator, { key: 'ArrowRight' })
    expect(separator).toHaveAttribute('aria-valuenow', '50')

    vi.spyOn(split, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: 1000,
      bottom: 600,
      width: 1000,
      height: 600,
      toJSON: () => ({}),
    })
    let pointerMoveListener: ((event: PointerEvent) => void) | undefined
    const originalAddEventListener = window.addEventListener.bind(window)
    const addEventListener = vi.spyOn(window, 'addEventListener').mockImplementation((type, listener, options) => {
      if (type === 'pointermove') {
        pointerMoveListener = listener as (event: PointerEvent) => void
      }
      return originalAddEventListener(type, listener, options)
    })
    fireEvent.pointerDown(separator, { clientX: 500 })
    act(() => pointerMoveListener?.({ clientX: 100 } as PointerEvent))
    expect(separator).toHaveAttribute('aria-valuenow', '30')
    act(() => pointerMoveListener?.({ clientX: 900 } as PointerEvent))
    expect(separator).toHaveAttribute('aria-valuenow', '50')
    addEventListener.mockRestore()
    expect(onDocumentInteraction).toHaveBeenCalled()
  })

  it('preserves the user width from the list through opening different documents and Back', () => {
    render(<Harness />)
    const separator = screen.getByRole('separator', { name: 'Resize documents and questions panes' })
    fireEvent.keyDown(separator, { key: 'ArrowRight' })
    fireEvent.keyDown(separator, { key: 'ArrowRight' })
    const split = screen.getByTestId('exam-document-split').parentElement!
    const expectUserWidth = () => {
      expect(separator).toHaveAttribute('aria-valuenow', '40')
      expect(split).toHaveStyle('--exam-documents-grow: 40')
      expect(split).toHaveStyle('--exam-questions-grow: 60')
    }
    expectUserWidth()
    fireEvent.click(screen.getByRole('button', { name: 'API reference' }))
    expectUserWidth()
    fireEvent.click(screen.getByRole('button', { name: 'Back to documents list' }))
    expectUserWidth()
    fireEvent.click(screen.getByRole('button', { name: 'Unit 1 Docs' }))
    expectUserWidth()
    fireEvent.doubleClick(separator)
    expect(separator).toHaveAttribute('aria-valuenow', '30')
  })

  it('opens images at maximum width and restores the chosen width after Back', () => {
    render(<Harness />)
    const separator = screen.getByRole('separator', { name: 'Resize documents and questions panes' })
    const split = screen.getByTestId('exam-document-split').parentElement!

    fireEvent.keyDown(separator, { key: 'ArrowRight' })
    fireEvent.keyDown(separator, { key: 'ArrowRight' })
    expect(separator).toHaveAttribute('aria-valuenow', '40')

    fireEvent.click(screen.getByRole('button', { name: 'Start world' }))
    expect(separator).toHaveAttribute('aria-valuenow', '50')
    expect(split).toHaveStyle('--exam-documents-grow: 50')
    expect(split).toHaveStyle('--exam-questions-grow: 50')

    fireEvent.keyDown(separator, { key: 'ArrowLeft' })
    expect(separator).toHaveAttribute('aria-valuenow', '45')
    fireEvent.click(screen.getByRole('button', { name: 'Back to documents list' }))
    expect(separator).toHaveAttribute('aria-valuenow', '40')
    expect(split).toHaveStyle('--exam-documents-grow: 40')

    fireEvent.click(screen.getByRole('button', { name: 'Unit 1 Docs' }))
    expect(separator).toHaveAttribute('aria-valuenow', '40')
  })

  it('keeps question input state mounted through document navigation and resizing', () => {
    render(<Harness />)
    const answer = screen.getByRole('textbox', { name: 'Answer' })
    fireEvent.change(answer, { target: { value: 'Unsaved answer' } })

    fireEvent.click(screen.getByRole('button', { name: 'API reference' }))
    const separator = screen.getByRole('separator', { name: 'Resize documents and questions panes' })
    fireEvent.keyDown(separator, { key: 'ArrowLeft' })
    fireEvent.click(screen.getByRole('button', { name: 'Back to documents list' }))

    expect(screen.getByRole('textbox', { name: 'Answer' })).toHaveValue('Unsaved answer')
  })

  it('shows a bounded unavailable state without unmounting preloaded iframe documents', () => {
    render(<Harness />)
    const iframe = screen.getByTitle('API reference')
    fireEvent.click(screen.getByRole('button', { name: 'Unavailable reference' }))

    expect(screen.getByText('This document is unavailable.')).toBeInTheDocument()
    expect(screen.getByTitle('API reference')).toBe(iframe)
  })
})
