import { describe, expect, it } from 'vitest'
import { effectiveSchedule, formatPeriodRange, hasEligiblePeriods, periodGroups, selectedSchedule, validatePeriods } from '@/lib/teacher-today-periods'

const ids = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333']
const config = { periods: [
  { name: 'P3', roomIds: ids.slice(0, 2), regular: { start: '10:15', end: '11:30' }, short: { start: '09:00', end: '09:30' } },
  { name: 'P5', roomIds: [ids[2]], regular: { start: '10:15', end: '11:30' }, short: null },
], override: null }
const rooms = ids.map(id => ({ id, classDay: true as const }))
const checked = () => { const result = validatePeriods(config); if (!result.success) throw Error('fixture'); return result.data }

describe('teacher periods', () => {
  it('keeps explicitly split and equal-time unrelated periods separate', () => {
    const groups = periodGroups(checked(), rooms, '2026-12-27', new Date('2026-12-27T15:30:00Z'))
    expect(groups.map(group => group.rooms.length)).toEqual([2, 1])
    expect(periodGroups(checked(), [...rooms].reverse(), '2026-12-27', new Date('2026-12-27T15:30:00Z'))[0].rooms.map(room => room.id)).toEqual(ids.slice(0, 2))
    expect(groups.map(group => group.indicator)).toEqual(['Now', null])
    expect(formatPeriodRange('10:15', '11:30')).toBe('10:15 – 11:30 AM')
  })
  it('expires the override and keeps rooms with missing alternate hours outside groups', () => {
    const value = { ...checked(), override: { date: '2026-12-27', schedule: 'short' as const } }
    expect(selectedSchedule(value, '2026-12-28')).toBe('regular')
    expect(periodGroups(value, rooms, '2026-12-27', new Date('2026-12-27T13:00:00Z'))).toHaveLength(1)
  })
  it('omits denied, unknown and non-class-day targets and suppresses stale indicators', () => {
    const result = periodGroups(checked(), [{ ...rooms[0], classDay: 'unknown' as const }, { ...rooms[1], classDay: false }, rooms[2]], '2026-12-27', new Date('2026-12-28T16:00:00Z'))
    expect(result).toHaveLength(1)
    expect(result[0].rooms.map(room => room.id)).toEqual([ids[2]])
    expect(result[0].indicator).toBeNull()
    expect(periodGroups(checked(), [], '2026-12-27', new Date())).toEqual([])
  })
  it('uses the same class-day eligibility for short schedules and grouping', () => {
    const mixed = [{ ...rooms[0], classDay: false as const }, { ...rooms[1], classDay: 'unknown' as const }, rooms[2]]
    const value = { ...checked(), override: { date: '2026-12-27', schedule: 'short' as const } }
    expect(hasEligiblePeriods(value.periods, mixed, 'short')).toBe(false)
    expect(effectiveSchedule(value, mixed, '2026-12-27')).toBe('regular')
    expect(periodGroups(value, mixed, '2026-12-27', new Date('2026-12-27T15:30:00Z')).map(group => group.name)).toEqual(['P5'])
    expect(hasEligiblePeriods(value.periods, [rooms[0], mixed[2]], 'short')).toBe(true)
    expect(effectiveSchedule(value, [rooms[0], mixed[2]], '2026-12-27')).toBe('short')
    expect(hasEligiblePeriods(value.periods, [], 'short')).toBe(false)
  })
  it('rejects duplicate assignments, malformed times, extra stored data and invalid IDs', () => {
    expect(validatePeriods({ ...config, periods: [config.periods[0], { ...config.periods[1], roomIds: [ids[0]] }] }).success).toBe(false)
    expect(validatePeriods({ ...config, periods: [{ ...config.periods[0], regular: { start: '13:00', end: '09:00' } }] }).success).toBe(false)
    expect(validatePeriods({ ...config, title: 'private' }).success).toBe(false)
    expect(validatePeriods({ ...config, periods: [{ ...config.periods[0], roomIds: ['invalid'] }] }).success).toBe(false)
  })
})
