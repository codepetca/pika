import { z } from 'zod'
import type { PaperScanAccess } from '@/lib/server/paper-scan-store'

const count = z.number().int().positive().safe()
const observation = z.discriminatedUnion('recorded', [
  z.object({ recorded: z.literal(false) }).strict(),
  z.object({ recorded: z.literal(true), ownerCount: count, sharedCount: count }).strict(),
])

function limit(value: string | undefined): number | null {
  if (!value || !/^[1-9][0-9]*$/.test(value)) return null
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) ? parsed : null
}

function report(status: 'unavailable' | 'duplicate' | 'configuration' | 'observed', flags?: {
  ownerOver: boolean
  sharedOver: boolean
}) {
  try {
    console.info('[paper-usage-windows]', JSON.stringify({ status, ...flags }))
  } catch {
    // A diagnostic failure cannot authorize or interrupt classroom work.
  }
}

/** One stable claim, regardless of how many legacy keys were checked. This is
 * a demand signal before the final access check, never payment or admission. */
export async function observePaperUsage(
  supabase: PaperScanAccess['supabase'],
  claim: { testId: string; batchId: string; version: number; fingerprint: string; lease: string },
): Promise<void> {
  if (process.env.PIKA_PAPER_USAGE_WINDOWS_ENABLED !== 'true') return
  const owner = limit(process.env.PIKA_PAPER_OWNER_DAILY_REVIEW_LIMIT)
  const shared = limit(process.env.PIKA_PAPER_SHARED_DAILY_REVIEW_LIMIT)
  if (owner === null || shared === null) return report('configuration')

  try {
    const { data, error } = await supabase.rpc('observe_paper_usage_v1', {
      p_test_id: claim.testId, p_batch_id: claim.batchId, p_version: claim.version,
      p_fingerprint: claim.fingerprint, p_lease: claim.lease,
    }).abortSignal(AbortSignal.timeout(800))
    if (process.env.PIKA_PAPER_USAGE_WINDOWS_ENABLED !== 'true') return
    const result = observation.safeParse(data)
    if (error || !result.success) return report('unavailable')
    if (!result.data.recorded) return report('duplicate')
    const { ownerCount, sharedCount } = result.data
    if (ownerCount > sharedCount) return report('unavailable')
    report('observed', { ownerOver: ownerCount > owner, sharedOver: sharedCount > shared })
  } catch {
    if (process.env.PIKA_PAPER_USAGE_WINDOWS_ENABLED === 'true') report('unavailable')
  }
}
