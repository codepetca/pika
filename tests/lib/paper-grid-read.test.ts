import { describe, expect, it, vi } from 'vitest'
import { getPrintedGrids, readBookletSuggestions, serializePaperGrid } from '@/lib/server/paper-grid-read'
import type { PaperScanAccess, PaperScanBatch } from '@/lib/server/paper-scan-store'

const { ranges, observe, read } = vi.hoisted(() => ({ ranges: vi.fn(), observe: vi.fn(), read: vi.fn() }))
vi.mock('@/lib/server/paper-scan-page-ranges', () => ({ loadPaperPageRanges: ranges }))
vi.mock('@/lib/server/paper-submission-pdf', () => ({ observeIndexedPaperPage: observe }))
vi.mock('@/lib/paper-bubble-read', () => ({ readPaperBubbles: read }))

const questionId = '00000000-0000-4000-8000-000000000104'
const grid = { version: 2, rows: [{ questionId, x: 75, y: 110, step: 18, labels: 'TF' }] }
const form = 'ABCDabcdefgh'
function db(data: unknown) {
  return { rpc: vi.fn().mockResolvedValue({ data }) } as unknown as PaperScanAccess['supabase']
}
describe('adaptive paper evidence', () => {
  it('only accepts bounded issued geometry for the requested form and attempt', async () => {
    const supabase = db({ pageCount: 3, pages: [{ page: 2, grid }] })
    const maps = await getPrintedGrids(supabase, 'test', form, 7, 'attempt')
    expect(maps?.get('P1|ABCDabcdefgh|007|2|3')).toEqual(grid)
    expect(supabase.rpc).toHaveBeenCalledWith('paper_test_grid_v1', {
      p_attempt_id: 'attempt', p_booklet: 7, p_test_id: 'test', p_form_code: form,
    })
    for (const data of [null, { pageCount: 2, pages: null }, { pageCount: 1, pages: [{page: 2, grid}] },
      { pageCount: 2, pages: [{page: 1, grid},{page: 2, grid}] },
      { pageCount: 1, pages: [{page: 1, grid: { ...grid, version: 1 }}] }]) {
      expect(await getPrintedGrids(db(data), 'test', form, 7)).toBeNull()
    }
  })
  it('transmits only normalized geometry and ids, with no selections or answer key', () => {
    const header = serializePaperGrid([{questionId, state: 'single', selectedOption: 0, x: .12345, y: .4, dx: .03, dy: -.0002, r: .007}])
    expect(JSON.parse(header)).toEqual([[questionId,1235,4000,300,-2,70]])
  })
  it('only inspects selected MC pages and never borrows marks from another booklet', async () => {
    const access = { testId: 'test', supabase: db({ pageCount: 2, pages: [{ page: 1, grid }] }) } as PaperScanAccess
    const batch = { sha256: 'hash', storagePath: 'path' } as PaperScanBatch
    const booklet = {
      form, booklet: 7, studentId: 'student', needsStudent: false, studentConflict: false, names: [],
      ready: true, imported: false, pages: [
        { page: 1, ordinals: [1, 3], selected: 3, missingAccepted: false },
        { page: 2, ordinals: [2], selected: 2, missingAccepted: false },
      ],
    }
    const questions = [{ id: questionId, question_type: 'multiple_choice', options: ['True', 'False'], pages: [1] }]
    const inspect = (change = {}) => readBookletSuggestions(access, batch, { ...booklet, ...change }, questions, { indexedOnly: true })
    await inspect({ ready: false })
    await inspect({ imported: true })
    await inspect({ pages: [{ ...booklet.pages[0], selected: null, missingAccepted: true }, booklet.pages[1]] })
    expect(ranges).not.toHaveBeenCalled()
    ranges.mockResolvedValue({ pages: ['third'], readRange: vi.fn() })
    observe.mockResolvedValueOnce({ barcode: 'P1|ABCDabcdefgh|008|1|2' })
    await expect(inspect()).rejects.toMatchObject({ statusCode: 409 })
    expect(ranges).toHaveBeenCalledWith(expect.objectContaining({ testId: 'test' }), [3], { indexedOnly: true })
    expect(observe).toHaveBeenCalledWith('third', expect.any(Function), 'P1|ABCDabcdefgh|007|1|2')
    expect(read).not.toHaveBeenCalled()
    observe.mockResolvedValueOnce({ barcode: 'P1|ABCDabcdefgh|007|1|2' })
    read.mockReturnValue([{ questionId, selectedOption: null, state: 'multiple' }])
    expect((await inspect()).get(questionId)).toEqual({ selectedOption: null, state: 'multiple' })
  })
  it('keeps the largest page below a 7 KiB header budget', () => {
    const header = serializePaperGrid(Array.from({ length: 100 }, () => ({
      questionId, state: 'single', selectedOption: 0, x: .92345, y: .94, dx: .03, dy: -.002, r: .007,
    })))
    expect(header.length).toBeLessThan(7 * 1024)
  })
})
