// Runs in the browser. Subscribe before the key so even a single-frame scroll
// is observed. Only the intended scroller can finish this particular movement.
export function observeKeyboardScroll(element: EventTarget) {
  const movement = { complete: false }
  function finish(event: Event) {
    if (event.target !== element) return
    element.removeEventListener('scrollend', finish)
    movement.complete = true
  }
  element.addEventListener('scrollend', finish)
  return movement
}
