import { describe, expect, it } from 'vitest'
import { activityHistogram } from '@/lib/server/repolight-activity-histogram'

describe('RepoLight comment histogram', () => {
  const day = 86_400_000
  const start = Date.parse('2026-10-01T04:00:00Z')

  it.each([[1,1], [7,7], [8,4], [16,8], [17,6], [24,8], [25,7], [28,4], [56,8], [57,5], [84,6], [367,8]])(
    'groups %i local dates into %i bars',
    (dayCount, binCount) => {
      const end = Date.parse(`2026-10-01T06:00:00Z`) + (dayCount - 1) * day
      const histogram = activityHistogram({start,end,captured:end,timezone:'America/Toronto',daily:new Map(),complete:true})
      expect(histogram.text.split('\n')).toHaveLength(binCount)
    },
  )

  it('caps every bar on the same scale and preserves the exact counts', () => {
    const end = start + 3 * day
    const daily = new Map([['2026-10-01',100],['2026-10-02',50],['2026-10-03',1]])
    const histogram = activityHistogram({start,end,captured:end,timezone:'America/Toronto',daily,complete:true})
    expect(histogram.text).toMatch(/^Oct 1  █{10}  100  \. Start$/m)
    expect(histogram.text).toMatch(/^Oct 2  █{5}\s+50$/m)
    expect(histogram.text).toMatch(/^Oct 3  █\s+1  \. Due Oct 4$/m)
  })

  it('keeps both boundary bars and labels on their date rows', () => {
    const end = start + 3 * day - 1
    const daily = new Map([['2026-10-01',2],['2026-10-03',3]])
    const {text} = activityHistogram({start,end,captured:end,timezone:'America/Toronto',daily,complete:true})
    expect(text.split('\n')).toEqual([
      'Oct 1  ██\u2003  2  . Start',
      'Oct 2  \u2003\u2003\u2003  0',
      'Oct 3  ███  3  . Due',
    ])
  })

  it('shows both markers on one row for a same-day jam', () => {
    const end = start + day - 1
    const {text} = activityHistogram({start,end,captured:end,timezone:'America/Toronto',daily:new Map(),complete:true})
    expect(text).toMatch(/^Oct 1\s+0  \. Start  \. Due$/)
  })
})
