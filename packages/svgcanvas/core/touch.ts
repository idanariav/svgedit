/**
 * Touch on the canvas: a finger or a stylus drives the editor as the mouse does (synthetic mouse events), and on a touch
 * shell two fingers pinch and pan.
 *
 * One contact owns a press. Another one landing meanwhile never moves or ends it: on a touch shell it makes a pinch,
 * which takes the press back (`abandonPress`: what it drew or moved is undone, not released where the finger happened to
 * be), anywhere else it is ignored. A stylus outranks fingers (palm rejection): while it presses they are ignored, and
 * one landing takes back what a resting palm began. A stylus that sends no touch events (a pen tablet drives the canvas
 * with its mouse events) holds the canvas the same way. `pen-input.ts` follows the same rule for a stroke's samples.
 *
 * Translating touch to mouse events after http://ross.posterous.com/2008/08/19/iphone-touch-events-in-javascript/
 *
 * @module touch
 * @license MIT
 */
import type SvgCanvas from '../svgcanvas.ts'

type Host = Pick<SvgCanvas, 'svgroot' | 'getZoom' | 'zoomAtPoint' | '$id' | 'abandonPress' | 'destroyAbort'>

/** Distance between two Touch points in screen pixels. */
const touchDist = (a: Touch, b: Touch): number => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)

/** Whether the editor is showing a touch shell (tablet or mobile mode). */
const isTouchShell = (svgCanvas: Host): boolean => {
  const cls = svgCanvas.svgroot.closest('.svg_editor')?.classList
  return Boolean(cls?.contains('ui-tablet') || cls?.contains('ui-mobile'))
}

export const init = (svgCanvas: Host): void => {
  // Pinch-to-zoom (touch shells) state, per canvas.
  let pinching = false
  let pinchStartDist = 0
  let pinchStartZoom = 1
  let pinchRaf = 0
  // The fingers' midpoint the workarea was last scrolled for: moving both fingers pans.
  let panX = 0
  let panY = 0

  /** The contact driving the press (a screen has many; the canvas has one pointer). */
  let owner: { id: number, pen: boolean } | null = null
  // A contact's pointer event comes before its touch event, and only WebKit's touch events say what touched.
  let landed = ''
  /** The stylus pressing, by pointer id: also when it sends mouse events and no touch events. */
  let stylusDown: number | null = null

  const mouse = (type: string, t: Touch, target: EventTarget = t.target): void => {
    const { screenX, screenY, clientX, clientY } = t
    target.dispatchEvent(new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      view: window,
      detail: 1, // click count
      screenX,
      screenY,
      clientX,
      clientY,
      button: 0,
      relatedTarget: null
    }))
  }

  const press = (t: Touch, pen: boolean): void => {
    owner = { id: t.identifier, pen }
    mouse('mousedown', t)
  }

  /** Undo the owner's press, then release it for those who wait for a release (a pan, a connector's highlight). */
  const takeBack = (t: Touch, why: string): void => {
    owner = null
    svgCanvas.abandonPress(why)
    // on the canvas: the element the finger landed on may have been redrawn since
    mouse('mouseup', t, svgCanvas.svgroot)
  }

  const ownTouch = (list: Iterable<Touch> | undefined): Touch | undefined =>
    owner ? Array.from(list ?? []).find((t) => t.identifier === owner?.id) : undefined

  /** The owner's own movement and release; every other contact's are nobody's. */
  const follow = (ev: TouchEvent): void => {
    const t = ownTouch(ev.changedTouches)
    if (!t) return
    // a stylus has pressed since: this contact's press was taken over by its own
    if (stylusDown !== null && !owner?.pen) {
      owner = null
      return
    }
    if (ev.type === 'touchmove') mouse('mousemove', t)
    else if (ev.type === 'touchend') {
      owner = null
      mouse('mouseup', t)
    } else if (ev.type === 'touchcancel') takeBack(t, 'touch cancelled')
  }

  const touchHandler = (ev: TouchEvent): void => {
    if (ev.type === 'touchstart') {
      // an owner no longer on the screen: its end never reached the canvas
      if (owner && !ownTouch(ev.touches)) owner = null
      const stylus = Array.from(ev.changedTouches).find((t) => (t as Touch & { touchType?: string }).touchType === 'stylus' || landed === 'pen')
      if (stylus && !owner?.pen) {
        ev.preventDefault()
        const palm = ownTouch(ev.touches)
        if (palm) takeBack(palm, 'stylus landed')
        pinching = false
        press(stylus, true)
        return
      }
    }
    // a stylus pressing: whatever else is on the screen is a resting hand
    if (owner?.pen || stylusDown !== null) {
      ev.preventDefault()
      follow(ev)
      return
    }

    // Two-finger pinch-to-zoom and pan — touch shells only.
    if (ev.touches?.length === 2 && (pinching || isTouchShell(svgCanvas))) {
      ev.preventDefault()
      const [t0, t1] = ev.touches
      if (ev.type === 'touchstart') {
        pinching = true
        pinchStartDist = touchDist(t0, t1)
        pinchStartZoom = svgCanvas.getZoom()
        panX = (t0.clientX + t1.clientX) / 2
        panY = (t0.clientY + t1.clientY) / 2
        const began = ownTouch(ev.touches)
        if (began) takeBack(began, 'pinch')
      } else if (ev.type === 'touchmove' && pinching && pinchStartDist > 0) {
        const factor = touchDist(t0, t1) / pinchStartDist
        const target = pinchStartZoom * factor
        const midX = (t0.clientX + t1.clientX) / 2
        const midY = (t0.clientY + t1.clientY) / 2
        // Throttle the heavy updateCanvas to one call per frame.
        if (!pinchRaf) {
          pinchRaf = requestAnimationFrame(() => {
            pinchRaf = 0
            // Pan first (the content follows the fingers), then zoom about where they are now.
            const workarea = svgCanvas.$id('workarea')
            if (workarea) {
              workarea.scrollLeft -= midX - panX
              workarea.scrollTop -= midY - panY
            }
            panX = midX
            panY = midY
            svgCanvas.zoomAtPoint(target, midX, midY)
          })
        }
      }
      return
    }

    // Pinch ended (lifted a finger): stop pinching, swallow the residual event.
    if (pinching) {
      if (!ev.touches || ev.touches.length < 2) {
        pinching = false
        pinchStartDist = 0
      }
      ev.preventDefault()
      return
    }

    ev.preventDefault()
    if (ev.type !== 'touchstart') follow(ev)
    // contacts that land together are no press
    else if (!owner && ev.changedTouches.length === 1) press(ev.changedTouches[0], false)
  }

  const signal = svgCanvas.destroyAbort?.signal
  const passive = { capture: true, passive: true, signal } as AddEventListenerOptions
  svgCanvas.svgroot.addEventListener('pointerdown', (e: Event) => {
    const { pointerType, pointerId } = e as PointerEvent
    landed = pointerType
    if (pointerType === 'pen') stylusDown = pointerId
  }, passive)
  // the release may land anywhere
  const lifted = (e: Event): void => {
    if ((e as PointerEvent).pointerId === stylusDown) stylusDown = null
  }
  window.addEventListener('pointerup', lifted, passive)
  window.addEventListener('pointercancel', lifted, passive)
  // a window out of focus hears no release
  window.addEventListener('blur', () => { stylusDown = null }, { signal })
  svgCanvas.svgroot.addEventListener('touchstart', touchHandler, { passive: false })
  svgCanvas.svgroot.addEventListener('touchmove', touchHandler, { passive: false })
  svgCanvas.svgroot.addEventListener('touchend', touchHandler)
  svgCanvas.svgroot.addEventListener('touchcancel', touchHandler)
}
