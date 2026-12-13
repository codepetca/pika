import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PaperReviewSetting } from '@/components/test-workspace/PaperReviewSetting'

const response = (enabled: boolean, has_paper = true) => Response.json({ enabled, has_paper })

describe('Allow detailed paper review', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('is absent for a test without paper', async () => {
    const json = vi.fn().mockResolvedValue({ enabled: false, has_paper: false })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json }))
    const { container } = render(<PaperReviewSetting testId="t" />)
    await vi.waitFor(() => expect(json).toHaveBeenCalled())
    expect(container).toBeEmptyDOMElement()
  })
  it('disables while saving, confirms the server response, and allows closing review', async () => {
    let finish!: (r: Response) => void
    const fetcher = vi.fn().mockResolvedValueOnce(response(false))
      .mockImplementationOnce(() => new Promise<Response>(resolve => { finish = resolve }))
      .mockResolvedValueOnce(response(false))
    vi.stubGlobal('fetch', fetcher)
    render(<PaperReviewSetting testId="t" />)
    const toggle = await screen.findByRole('switch', { name: 'Allow detailed paper review' })
    expect(toggle).not.toBeChecked()
    fireEvent.click(toggle)
    expect(toggle).toBeDisabled()
    expect(fetcher).toHaveBeenLastCalledWith('/api/teacher/tests/t/paper/review', expect.objectContaining({
      method: 'PATCH', body: JSON.stringify({ enabled: true }),
    }))
    finish(response(true))
    await vi.waitFor(() => expect(toggle).toBeChecked())
    fireEvent.click(toggle)
    await vi.waitFor(() => expect(toggle).not.toBeChecked())
  })
  it('rechecks an uncertain write before accepting another change', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(response(true))
      .mockRejectedValueOnce(new Error('connection lost')).mockResolvedValueOnce(response(false)))
    render(<PaperReviewSetting testId="t" />)
    fireEvent.click(await screen.findByRole('switch'))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('switch')).not.toBeChecked()
  })
})
