/**
 * Pen input: what the mouse events a tool is driven by do not carry. The editor's pipeline is mouse based (touch is
 * converted to synthetic mouse events too), but pointer events fire immediately before their compatibility mouse
 * events, so a passive listener can keep what only they have: the pen's pressure and tilt, and **every position the
 * browser coalesced** into one `pointermove` (`getCoalescedEvents()`: a fast stroke on a 120 Hz pen delivers several
 * points per frame, and a freehand curve built from only the last one is visibly coarser).
 *
 * The tool registry reads it once per mouse event (`take()`) and hands the result to the tool as `ev.pen` and
 * `ev.samples`; a tool never listens for pointer events itself. Pressure and tilt are only reported for a pen: a mouse
 * reports 0.5 while a button is down and a finger a made-up value, which would thin every line drawn with them.
 *
 * A stroke's samples are one pointer's, as its mouse events are (`touch.ts`): while it is down, what other contacts
 * report (a resting palm, a second finger) is not part of it. A stylus outranks whatever landed before it.
 *
 * `getCoalescedEvents` is not Baseline: it is feature-detected, and without it each pointer event is its own sample.
 *
 * @module pen-input
 * @license MIT
 */

/** One position the pointer was at, in client coordinates. */
export interface PenSample {
  clientX: number
  clientY: number
  /** 0-1; only a pen reports one */
  pressure?: number
  /** degrees from upright, -90 to 90; only a pen that senses tilt reports them */
  tiltX?: number
  tiltY?: number
}

/** What the device drawing right now is. */
export interface PenState {
  pointerType: string
  /** 0-1; only a pen reports one */
  pressure?: number
  tiltX?: number
  tiltY?: number
}

/** Samples kept between two mouse events: a stroke longer than this between frames has lost nothing a fit can use. */
const MAX_BUFFER = 256

export interface PenInput {
  /** The samples since the last `take()` (oldest first), and the pen state at the newest. Empties the buffer. */
  take(): { samples: PenSample[], pen: PenState | null }
  /** The pen state of the newest pointer event, without emptying anything. */
  peek(): PenState | null
  /** Forget what was buffered (a new press starts clean). */
  reset(): void
}

const sampleOf = (e: PointerEvent): PenSample => {
  const s: PenSample = { clientX: e.clientX, clientY: e.clientY }
  if (e.pointerType === 'pen') {
    s.pressure = e.pressure
    // tilt 0,0 is a valid upright pen, but a pen that cannot tilt reports it too: keep it, the tools treat 0 as upright
    s.tiltX = e.tiltX
    s.tiltY = e.tiltY
  }
  return s
}

const stateOf = (e: PointerEvent): PenState => {
  const s: PenState = { pointerType: e.pointerType || 'mouse' }
  if (e.pointerType === 'pen') {
    s.pressure = e.pressure
    s.tiltX = e.tiltX
    s.tiltY = e.tiltY
  }
  return s
}

/**
 * Listen on `target` for pointer events and keep their samples.
 * @param signal removes the listeners when aborted (the canvas's destroy signal)
 */
export const createPenInput = (target: EventTarget, signal?: AbortSignal): PenInput => {
  let buffer: PenSample[] = []
  let state: PenState | null = null

  const push = (e: PointerEvent): void => {
    const list = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : []
    for (const c of list.length ? list : [e]) buffer.push(sampleOf(c))
    if (buffer.length > MAX_BUFFER) buffer = buffer.slice(-MAX_BUFFER)
  }

  /** The pointer whose stroke this is, while it is down. */
  let owner: { id: number, type: string } | null = null
  const owns = (pe: PointerEvent): boolean => !owner || owner.id === pe.pointerId

  const onDown = (e: Event): void => {
    const pe = e as PointerEvent
    const outranks = pe.pointerType === 'pen' && owner?.type !== 'pen'
    // a second primary pointer of the same type cannot be: the owner's release never arrived
    const stale = pe.isPrimary && pe.pointerType === owner?.type
    if (!owns(pe) && !outranks && !stale) return
    owner = { id: pe.pointerId, type: pe.pointerType }
    buffer = []
    state = stateOf(pe)
    buffer.push(sampleOf(pe))
  }
  const onMove = (e: Event): void => {
    const pe = e as PointerEvent
    if (!owns(pe)) return
    state = stateOf(pe)
    // a hover (nothing pressed, a pen not touching) is not part of any stroke
    if (pe.buttons === 0 && !(pe.pointerType === 'pen' && pe.pressure > 0)) {
      buffer = []
      return
    }
    push(pe)
  }

  const opts = { passive: true, capture: true, signal } as AddEventListenerOptions
  target.addEventListener('pointerdown', onDown, opts)
  target.addEventListener('pointermove', onMove, opts)
  // the release may land anywhere
  const onUp = (e: Event): void => {
    if (owner?.id === (e as PointerEvent).pointerId) owner = null
  }
  for (const on of [target, window]) {
    on.addEventListener('pointerup', onUp, opts)
    on.addEventListener('pointercancel', onUp, opts)
  }

  return {
    take () {
      const out = { samples: buffer, pen: state }
      buffer = []
      return out
    },
    peek: () => state,
    reset () {
      buffer = []
    }
  }
}
