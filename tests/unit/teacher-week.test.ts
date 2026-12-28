import { describe, expect, it } from 'vitest'
import { includeWeekend, isWeekStart, teacherWeekDates, teacherWeekStart } from '@/lib/teacher-week'

describe('teacher week plain dates', () => {
  it('finds Sunday and spans DST and year boundaries without shifting dates', () => {
    expect(teacherWeekStart('2026-03-10')).toBe('2026-03-08')
    expect(teacherWeekDates('2026-03-08')).toEqual([
      '2026-03-08', '2026-03-09', '2026-03-10', '2026-03-11', '2026-03-12', '2026-03-13', '2026-03-14',
      '2026-03-15', '2026-03-16', '2026-03-17', '2026-03-18', '2026-03-19', '2026-03-20', '2026-03-21',
    ])
    expect(teacherWeekDates('2026-12-31').at(-1)).toBe('2027-01-09')
    expect(teacherWeekDates('2026-11-01')[7]).toBe('2026-11-08')
  })

  it('accepts only real Sundays within the supported range', () => {
    expect(isWeekStart('2024-02-25')).toBe(true)
    for (const date of ['2024-02-29', '2023-02-29', '2026-2-01', '1899-12-31', '2101-01-02', '2026-13-01', '2026-03-01extra']) {
      expect(isWeekStart(date)).toBe(false)
    }
    expect(() => teacherWeekStart('2023-02-29')).toThrow(RangeError)
  })

  it('retains weekdays, today and active weekends', () => {
    expect(includeWeekend(false, '2026-03-09', '2026-03-09', false)).toBe(true)
    expect(includeWeekend(false, '2026-03-09', '2026-03-08', false)).toBe(false)
    expect(includeWeekend(true, '2026-03-09', '2026-03-08', false)).toBe(true)
    expect(includeWeekend(false, '2026-03-09', '2026-03-08', true)).toBe(true)
    expect(includeWeekend(false, '2026-03-08', '2026-03-08', false)).toBe(true)
  })
})
