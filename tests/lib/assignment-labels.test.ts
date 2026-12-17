import { describe, expect, it } from 'vitest'
import { assignmentCodes, assessmentLabel, stripAssignmentPrefix, testCodes } from '@/lib/assignment-labels'

describe('Gradebook assignment labels', () => {
  const rows = [
    { id: 'c', position: 7, title: 'Arrays' },
    { id: 'b', position: 1, title: 'Zoo' },
    { id: 'a', position: 1, title: 'Apple' },
  ]
  it('uses position, title and id independently of list direction or gaps', () => {
    const tied = { ...rows[2], id: 'd' }
    expect([...assignmentCodes([tied, ...rows])]).toEqual([['a', 'A1'], ['d', 'A2'], ['b', 'A3'], ['c', 'A4']])
    expect(assignmentCodes(rows).get('c')).toBe('A3')
    expect(assignmentCodes([{ ...rows[0], position: 0 }, ...rows.slice(1)]).get('c')).toBe('A1')
    expect(rows[0].id).toBe('c')
  })

  it('numbers tests independently using canonical titles for draft ties', () => {
    const overlay = { ...rows[2], title: 'ZZZ', gradebook_title: 'Apple' }
    expect([...testCodes([rows[0], rows[1], overlay])]).toEqual([['a', 'T1'], ['b', 'T2'], ['c', 'T3']])
    expect(assessmentLabel('T4: T2: Geometry', 'T1')).toBe('T1 Geometry')
    expect(assessmentLabel('T4 slip', 'T1')).toBe('T1 T4 slip')
    expect(assessmentLabel('A1: Practice', 'T1')).toBe('T1 A1: Practice')
  })

  it('replaces manual codes without eating meaningful title text', () => {
    expect(assessmentLabel('A14: Final Project', 'A10')).toBe('A10 Final Project')
    expect(assessmentLabel(' A0: A3: Unit 4: Arrays', 'A1')).toBe('A1 Unit 4: Arrays')
    for (const title of ['A4 paper', 'A1: ', 'Unit 4: A1: Example', 'A12B: Test']) {
      expect(stripAssignmentPrefix(title)).toBe(title)
    }
  })
})
