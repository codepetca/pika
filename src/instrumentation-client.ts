// Next loads this entry before its router. Window listeners run in registration
// order in Chromium even when a later listener uses capture, so forwarding
// synchronously lets an active follow-up guard stop the original event first.
window.addEventListener('popstate', (event: PopStateEvent) => {
  window.dispatchEvent(new CustomEvent<PopStateEvent>('pika:follow-up-popstate', { detail: event }))
})
import { installLegacyHistoryPositions } from '@/lib/follow-up-history'

installLegacyHistoryPositions()

