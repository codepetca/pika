import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TestReferencesControl } from '@/components/test-workspace/TestReferencesControl'
import { TestDocumentsEditor } from '@/components/TestDocumentsEditor'
import { DialogPanel, TooltipProvider } from '@/ui'

afterEach(cleanup)

describe('TestReferencesControl', () => {
  it('opens an empty panel and restores focus when Escape is pressed inside an enclosing dialog', () => {
    const onClose = vi.fn()
    render(<TooltipProvider><DialogPanel isOpen onClose={onClose} ariaLabelledBy="editor-title"><h2 id="editor-title">Test editor</h2>
      <TestReferencesControl titles={[]} add={<button>Add reference</button>}>
        {() => <span>Empty list</span>}
      </TestReferencesControl>
    </DialogPanel></TooltipProvider>)
    const trigger = screen.getByRole('button', { name: 'Add reference' })
    fireEvent.click(trigger)
    const panel = screen.getByRole('dialog', { name: 'References' })
    expect(within(panel).getByRole('button', { name: 'Close references' })).toHaveFocus()
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: 'References' })).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('filters visible titles without removing hidden documents from a save', async () => {
    const docs = Array.from({ length: 7 }, (_, i) => ({ id: `doc-${i}`, title: `Reference ${i}`, source: 'link' as const, url: `https://example.com/${i}` }))
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => ({ ok: true, json: async () => ({ test: { documents: docs.slice(1) } }) }))
    vi.stubGlobal('fetch', fetchMock)
    render(<TooltipProvider><TestReferencesControl titles={docs.map((doc) => doc.title)} add={<button>Add reference</button>}>
      {(search) => <TestDocumentsEditor testId="test-1" documents={docs} isEditable addButtonPlacement="none" search={search} />}
    </TestReferencesControl></TooltipProvider>)
    fireEvent.click(screen.getByRole('button', { name: 'References, 7' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Search references' }), { target: { value: 'REFERENCE 0' } })
    expect(screen.queryByRole('button', { name: 'Remove Reference 1' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Remove Reference 0' }))
    expect(fetchMock).toHaveBeenCalledOnce()
    expect(JSON.parse(String(fetchMock.mock.calls[0][1].body)).documents).toHaveLength(6)
    vi.unstubAllGlobals()
  })
})
