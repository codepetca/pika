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
    [2023, 24], // Monday
    [2029, 23], // Tuesday
    [2024, 22], // Wednesday
    [2025, 21], // Thursday
    [2026, 20], // Friday
    [2027, 19], // Saturday
  ])('starts on the previous Sunday in %i', (year, sunday) => {
    expect(getPikaSeason(`${year}-12-${sunday - 1}`)).toBe('everyday')
    for (let day = sunday; day <= 26; day++) {
      expect(getPikaSeason(`${year}-12-${day}`)).toBe('christmas')
    }
    expect(getPikaSeason(`${year}-12-27`)).toBe('new-year')
    expect(getPikaSeason(`${year}-12-31`)).toBe('new-year')
    expect(getPikaSeason(`${year + 1}-01-01`)).toBe('new-year')
    expect(getPikaSeason(`${year + 1}-01-02`)).toBe('new-year')
    expect(getPikaSeason(`${year + 1}-01-03`)).toBe('everyday')
  })

  it.each([
    ['2026-12-20', 'everyday', 'christmas'],
    ['2026-12-27', 'christmas', 'new-year'],
    ['2027-01-03', 'new-year', 'everyday'],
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
    const { container, rerender } = render(<PikaDailyDoodle today="2026-12-19" />)
    expect(container).toBeEmptyDOMElement()
    rerender(<PikaDailyDoodle today="2026-12-25" />)
    expect(container.firstChild).toHaveAttribute('data-pika-season', 'christmas')
    expect(container.firstChild).toHaveAttribute('aria-hidden', 'true')
    rerender(<PikaDailyDoodle today="2027-01-02" />)
    expect(container.firstChild).toHaveAttribute('data-pika-season', 'new-year')
    rerender(<PikaDailyDoodle today="2027-01-03" />)
    expect(container).toBeEmptyDOMElement()
  })
})
