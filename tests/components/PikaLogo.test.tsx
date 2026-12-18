import { act, cleanup, render, screen } from '@testing-library/react'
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
    ['2026-12-13', 'everyday', 'christmas'],
    ['2026-12-27', 'christmas', 'new-year'],
    ['2027-01-09', 'new-year', 'everyday'],
  ])('changes an open logo at Toronto midnight on %s', (date, before, after) => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(`${date}T04:59:59Z`))
    render(<PikaLogo />)
    const logo = screen.getByRole('img', { name: 'Pika' })
    expect(logo).toHaveAttribute('data-pika-season', before)
    act(() => vi.advanceTimersByTime(1100))
    expect(logo).toHaveAttribute('data-pika-season', after)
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
