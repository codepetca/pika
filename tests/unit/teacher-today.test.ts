import { describe, expect, it } from 'vitest'
import { readTeacherClassroomTab, rememberTeacherClassroomTab, teacherHomeView, teacherTodayWindow } from '@/lib/teacher-today'

const teacher = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const other = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const room = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'

describe('teacher Today helpers', () => {
  it('uses Toronto midnight on both sides of daylight saving changes', () => {
    expect(teacherTodayWindow(new Date('2026-03-08T15:00:00Z'))).toEqual({
      date: '2026-03-08', start: '2026-03-08T05:00:00.000Z', end: '2026-03-09T04:00:00.000Z',
    })
    expect(teacherTodayWindow(new Date('2026-11-01T15:00:00Z'))).toEqual({
      date: '2026-11-01', start: '2026-11-01T04:00:00.000Z', end: '2026-11-02T05:00:00.000Z',
    })
    expect(teacherTodayWindow(new Date('2026-03-09T03:59:59Z')).date).toBe('2026-03-08')
    expect(teacherTodayWindow(new Date('2026-03-09T04:00:00Z')).date).toBe('2026-03-09')
  })

  it('accepts only explicit home views', () => {
    expect(teacherHomeView('today')).toBe('today')
    expect(teacherHomeView('classrooms')).toBe('classrooms')
    expect(teacherHomeView('/classrooms?view=today')).toBeNull()
    expect(teacherHomeView(undefined)).toBeNull()
  })

  it('scopes safe tabs to teacher and room and falls back if unavailable', () => {
    const values = new Map<string, string>()
    const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value) } }
    rememberTeacherClassroomTab(storage, teacher, room, 'tests')
    expect(readTeacherClassroomTab(storage, teacher, room, ['daily', 'tests'])).toBe('tests')
    expect(readTeacherClassroomTab(storage, other, room, ['daily', 'tests'])).toBe('daily')
    expect(readTeacherClassroomTab(storage, teacher, other, ['daily', 'tests'])).toBe('daily')
    expect(readTeacherClassroomTab(storage, teacher, room, ['daily'])).toBe('daily')
    rememberTeacherClassroomTab(storage, teacher, room, 'tests?testId=private')
    expect(readTeacherClassroomTab(storage, teacher, room, ['daily', 'tests'])).toBe('tests')
    expect(readTeacherClassroomTab(storage, 'invalid', room, ['daily', 'tests'])).toBe('daily')
  })

  it('handles blocked storage', () => {
    const blocked = { getItem: () => { throw new Error() }, setItem: () => { throw new Error() } }
    expect(readTeacherClassroomTab(blocked, teacher, room, ['daily'])).toBe('daily')
    expect(() => rememberTeacherClassroomTab(blocked, teacher, room, 'tests')).not.toThrow()
  })
})
