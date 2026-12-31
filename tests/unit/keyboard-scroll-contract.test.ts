import { describe, expect, it } from 'vitest'
import { observeKeyboardScroll } from '../../e2e/helpers/keyboard-scroll'

describe('Calendar reading region keyboard scroll contract', () => {
  it('waits for native completion on this region, not initial progress or another scroller', () => {
    const region = new EventTarget()
    const movement = observeKeyboardScroll(region)
    region.dispatchEvent(new Event('scroll'))
    new EventTarget().dispatchEvent(new Event('scrollend'))
    expect(movement.complete).toBe(false)
    region.dispatchEvent(new Event('scrollend'))
    expect(movement.complete).toBe(true)
  })

  it('requires a new completion for the reverse key even if the first scroll ended immediately', () => {
    const region = new EventTarget()
    const down = observeKeyboardScroll(region)
    region.dispatchEvent(new Event('scrollend'))
    const home = observeKeyboardScroll(region)
    expect(down.complete).toBe(true)
    expect(home.complete).toBe(false)
    region.dispatchEvent(new Event('scrollend'))
    expect(home.complete).toBe(true)
  })
})
