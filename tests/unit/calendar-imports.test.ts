import { expect, it, vi } from 'vitest'

vi.mock('date-holidays', () => {
  throw new Error('Routine calendar imports must not load the holiday database')
})

it('generates class days without initializing the holiday database', async () => {
  const { generateClassDaysFromRange } = await import('@/lib/calendar')
  expect(generateClassDaysFromRange(new Date('2026-12-18T12:00Z'), new Date('2026-12-21T12:00Z')))
    .toEqual(['2026-12-18', '2026-12-21'])
})
