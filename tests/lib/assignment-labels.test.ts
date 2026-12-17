import { describe, expect, it } from 'vitest'
import { assignmentCodes, assignmentLabel, stripAssignmentPrefix } from '@/lib/assignment-labels'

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

  it('replaces manual codes without eating meaningful title text', () => {
    expect(assignmentLabel('A14: Final Project', 'A10')).toBe('A10: Final Project')
    expect(assignmentLabel(' A0: A3: Unit 4: Arrays', 'A1')).toBe('A1: Unit 4: Arrays')
    for (const title of ['A4 paper', 'A1: ', 'Unit 4: A1: Example', 'A12B: Test']) {
      expect(stripAssignmentPrefix(title)).toBe(title)
    }
  })
})
