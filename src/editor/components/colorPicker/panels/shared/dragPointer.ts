/**
 * dragPointer.ts — the one press-drag of the colour dialog's controls (sliders, colour square and strips, dial, stops,
 * radial centre): the primary button only, followed for as long as the pointer is down, by mouse, pen or finger.
 */

/** What a press that was taken does while it is held, and when it is let go. */
export interface Drag { move: (e: PointerEvent) => void, end?: () => void }

/**
 * Drag on `el`. `press` starts one: it acts on the press itself and returns what follows it.
 * `touch-action: none` keeps a finger's drag from being taken over as a pan of the page, and the listener goes with the
 * pointer capture, which is lost however the press ends (release or cancel).
 *
 * The idea is VectorCraft's (https://github.com/storytold/vectorcraft, `crates/ui-egui`, MIT OR Apache-2.0): its panels
 * take one shared slider field from their UI toolkit, so no control keeps drag bookkeeping of its own.
 */
export function dragPointer (el: HTMLElement | SVGElement, press: (e: PointerEvent) => Drag): void {
  el.style.touchAction = 'none'
  el.addEventListener('pointerdown', (event) => {
    const down = event as PointerEvent
    if (down.button !== 0) return
    down.preventDefault()
    el.setPointerCapture(down.pointerId)
    const { move, end } = press(down)
    const onMove = (e: Event) => move(e as PointerEvent)
    el.addEventListener('pointermove', onMove)
    el.addEventListener('lostpointercapture', () => {
      el.removeEventListener('pointermove', onMove)
      end?.()
    }, { once: true })
  })
}
