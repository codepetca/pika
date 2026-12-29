const positionKey = '__pikaHistoryPosition'
const installed = Symbol.for('pika.legacyHistoryPositions')

export function historyPosition(state: unknown): number | undefined {
  if (!state || typeof state !== 'object' || Object.getPrototypeOf(state) !== Object.prototype) return undefined
  const entry = state as Record<string, unknown>
  if (entry.__NA !== true) return undefined
  const position = entry[positionKey]
  return typeof position === 'number' && Number.isSafeInteger(position) ? position : undefined
}

export function installLegacyHistoryPositions() {
  const navigation = (window as Window & { navigation?: { currentEntry?: { key?: string } | null; traverseTo?: unknown } }).navigation
  if (navigation?.currentEntry?.key && typeof navigation.traverseTo === 'function') return

  const history = window.history
  if ((history.pushState as typeof history.pushState & { [installed]?: boolean })[installed]) return
  for (const method of ['pushState', 'replaceState'] as const) {
    const original = history[method]
    history[method] = function (state: unknown, unused: string, url?: string | URL | null) {
      if (state && typeof state === 'object' && Object.getPrototypeOf(state) === Object.prototype && (state as { __NA?: unknown }).__NA === true) {
        const current = historyPosition(history.state) ?? 0
        state = { ...state, [positionKey]: method === 'pushState' ? current + 1 : current }
      }
      return original.call(this, state, unused, url)
    }
  }
  Object.defineProperty(history.pushState, installed, { value: true })
}
