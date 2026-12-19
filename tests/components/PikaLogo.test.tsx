import { act, cleanup, render, screen } from '@testing-library/react'
import { fromZonedTime } from 'date-fns-tz'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PikaDailyDoodle, PikaLogo } from '@/components/PikaLogo'
import { getPikaSeason } from '@/lib/pika-season'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('Pika seasonal artwork', () => {
  it.each([
    [2022, 18], // Sunday Christmas goes back a full week.
    [2023, 17], // Monday
    [2029, 16], // Tuesday
    [2024, 15], // Wednesday
    [2025, 14], // Thursday
    [2026, 13], // Friday
    [2027, 19], // Saturday
  ])('starts on the last Sunday at least six days before Christmas in %i', (year, sunday) => {
    expect(getPikaSeason(`${year}-12-${sunday - 1}`)).toBe('everyday')
    for (let day = sunday; day <= 26; day++) {
      expect(getPikaSeason(`${year}-12-${day}`)).toBe('christmas')
    }
    expect(getPikaSeason(`${year}-12-27`)).toBe('new-year')
    expect(getPikaSeason(`${year}-12-31`)).toBe('new-year')
  })

  it.each([
    [2023, 6], // Sunday January 1, Monday January 2
    [2024, 12], // Monday January 1, Monday January 8
    [2030, 11], // Tuesday
    [2025, 10], // Wednesday
    [2026, 9], // Thursday
    [2027, 8], // Friday
    [2028, 7], // Saturday
  ])('keeps New Year through the first full school week after January 1 in %i', (year, friday) => {
    const january = (day: number) => `${year}-01-${String(day).padStart(2, '0')}`
    for (let day = 1; day <= friday; day++) {
      expect(getPikaSeason(january(day))).toBe('new-year')
    }
    expect(getPikaSeason(january(friday + 1))).toBe('everyday')
  })

  it.each([
    ['2027-02-06', 'chinese-new-year'],
    ['2027-02-14', 'valentines'],
    ['2027-03-01', 'spring'],
    ['2027-03-14', 'pi-day'],
    ['2027-03-17', 'st-patricks'],
    ['2027-04-01', 'april-fools'],
    ['2027-04-22', 'earth-day'],
    ['2027-05-04', 'may-the-fourth'],
    ['2027-06-01', 'summer'],
    ['2027-09-01', 'autumn'],
    ['2027-09-15', 'mid-autumn'],
    ['2027-10-25', 'halloween'],
    ['2027-12-01', 'winter'],
  ])('shows the same %s artwork in the logo and Daily', (today, season) => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(`${today}T16:00:00Z`))
    const { container } = render(<><PikaLogo /><PikaDailyDoodle today={today} /></>)
    const logo = screen.getByRole('img', { name: 'Pika' })
    const daily = container.querySelector('svg[aria-hidden="true"]')
    expect(logo).toHaveAttribute('data-pika-season', season)
    expect(daily).toHaveAttribute('data-pika-season', season)
    expect(daily?.innerHTML).toBe(logo.innerHTML)
    expect(logo.querySelector('image')).toBeNull()
  })

  it.each([
    ['2026-02-17', 'chinese-new-year'],
    ['2026-09-25', 'mid-autumn'],
    ['2027-02-07', 'everyday'],
    ['2028-01-26', 'chinese-new-year'],
    ['2028-10-03', 'mid-autumn'],
    ['2030-02-03', 'chinese-new-year'],
    ['2048-02-14', 'valentines'],
    ['2048-02-15', 'chinese-new-year'],
    ['2027-10-24', 'everyday'],
    ['2027-10-31', 'halloween'],
    ['2027-11-01', 'everyday'],
    ['2027-06-25', 'everyday'],
    ['2027-09-07', 'everyday'],
    ['2028-02-29', 'everyday'],
    ['2027-08-13', 'everyday'],
  ])('resolves calendar boundaries and exclusions on %s', (today, expected) => {
    expect(getPikaSeason(today)).toBe(expected)
  })

  it.each([
    ['2027-02-06', 'everyday', 'chinese-new-year'],
    ['2027-04-02', 'april-fools', 'everyday'],
    ['2026-12-13', 'everyday', 'christmas'],
    ['2026-12-27', 'christmas', 'new-year'],
    ['2027-01-09', 'new-year', 'everyday'],
  ])('changes an open logo at Toronto midnight on %s', (date, before, after) => {
    vi.useFakeTimers()
    const midnight = fromZonedTime(`${date}T00:00:00`, 'America/Toronto')
    vi.setSystemTime(midnight.getTime() - 1000)
    render(<PikaLogo />)
    const logo = screen.getByRole('img', { name: 'Pika' })
    expect(logo).toHaveAttribute('data-pika-season', before)
    act(() => vi.advanceTimersByTime(1100))
    expect(logo).toHaveAttribute('data-pika-season', after)
  })

  it('fits the 32px doodle into the existing Daily heading on all screens', () => {
    const { container } = render(<PikaDailyDoodle today="2026-12-25" />)
    const mark = container.querySelector('svg')
    expect(mark).toHaveClass('h-8', 'w-8', '-mt-2', '-mb-1')
    expect(mark?.getAttribute('class')).not.toMatch(/\b(?:sm|md|lg|xl|2xl):(?:h|w)-/)
  })

  it('decorates only holiday Daily headings without adding a second accessible name', () => {
    const { container, rerender } = render(<PikaDailyDoodle today="2026-12-12" />)
    expect(container).toBeEmptyDOMElement()
    rerender(<PikaDailyDoodle today="2026-12-25" />)
    expect(container.firstChild).toHaveAttribute('data-pika-season', 'christmas')
    expect(container.firstChild).toHaveAttribute('aria-hidden', 'true')
    rerender(<PikaDailyDoodle today="2027-01-08" />)
    expect(container.firstChild).toHaveAttribute('data-pika-season', 'new-year')
    rerender(<PikaDailyDoodle today="2027-01-09" />)
    expect(container).toBeEmptyDOMElement()
  })
})
