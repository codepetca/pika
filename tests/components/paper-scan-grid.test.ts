import { describe, expect, it } from 'vitest'
import { parsePaperScanGrid } from '@/lib/paper-scan-grid'

const options = new Map([['q1', 4]])
describe('paper scan grid', () => {
  it('accepts only bounded integer geometry for known questions', () => {
    expect(parsePaperScanGrid('[ ["q1",1000,2000,500,0,100] ]', options)).toEqual([{ questionId: 'q1', x: 1000, y: 2000, dx: 500, dy: 0, r: 100 }])
    for (const value of ['oops', '[["other",1000,2000,500,0,100]]', '[["q1",1000,2000,500,0,0]]', '[["q1",1000.5,2000,500,0,100]]', '[["q1",9000,2000,500,0,100]]', '[["q1",1000,2000,500,0,100],["q1",1000,2000,500,0,100]]']) {
      expect(parsePaperScanGrid(value, options)).toEqual([])
    }
  })
})
