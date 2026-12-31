import { z } from 'zod'
import type { getServiceRoleClient } from '@/lib/supabase'
import type { TableInsert } from '@/types/database'

type Client = ReturnType<typeof getServiceRoleClient>
type Checkpoint = { id: string; generated_at: string } | null
type Output = Pick<TableInsert<'log_summaries'>, 'summary_items' | 'initials_map' | 'model'>

const ticketSchema = z.string().uuid()

/** One uncached classroom/day. A failed or missing RPC must not fall back to a direct send or write. */
export function nightlySummaryGuard(
  client: Client,
  classroomId: string,
  date: string,
  previous: Checkpoint,
  entries: { id: string; updated_at: string | null }[],
) {
  let ticket: string | undefined
  return {
    async beforeDispatch(signal: AbortSignal) {
      signal.throwIfAborted()
      const claim = await client.rpc('claim_nightly_summary_v1', {
        p_room: classroomId,
        p_day: date,
        p_previous: previous ? { id: previous.id, generated_at: previous.generated_at } : {},
      })
      const parsed = ticketSchema.safeParse(claim.data)
      if (claim.error || !parsed.success) throw new Error('Nightly summary claim unavailable')
      signal.throwIfAborted()
      const start = await client.rpc('start_nightly_summary_v1', {
        p_ticket: parsed.data,
        p_versions: Object.fromEntries(entries.map(entry => [entry.id, entry.updated_at])),
      })
      if (start.error || start.data !== true) throw new Error('Nightly summary dispatch not confirmed')
      ticket = parsed.data
      // From here even a timeout may mean provider work. Never release in a catch/finally.
    },
    async save(result: Output) {
      if (!ticket) throw new Error('Missing nightly summary claim')
      const saved = await client.rpc('save_nightly_summary_v1', { p_ticket: ticket, p_result: result })
      if (saved.error || saved.data !== true) throw new Error('Nightly summary checkpoint not confirmed')
    },
  }
}
