/**
 * The Select tool's editor side: its options bar (which objects a rubber band takes) and its hover (what a click would
 * select, outlined before the press). Select itself is the canvas's built-in mode (`core/event-select.ts`); registering a
 * tool of the same id adds what a registered tool carries (an options bar, hover) and declines every press, so the canvas
 * handles them as before.
 */
import { t } from './locale.ts'
import { MARQUEE_MODES, normalizeMarqueeMode } from '@svgedit/svgcanvas/core/hit.ts'
import { measureBetween, measureToPage, type Measure } from '@svgedit/svgcanvas/core/distance-guides.ts'
import { distanceMarks } from '@svgedit/svgcanvas/core/snap-overlay.ts'
import { boxToContent } from '@svgedit/svgcanvas/core/snap-targets.ts'
import { getMatrixToContent } from '@svgedit/svgcanvas/core/math.ts'

/** The pointer as the hover last saw it: the move event and the document point under it. */
interface Hover { evt: MouseEvent, x: number, y: number }

/** The Select tool's registration in the editor. */
export const initSelectTool = (editor: EditorInstance): void => {
  const { svgCanvas, configObj } = editor

  // ---- hover: outline what a click would select, and with Alt measure the selection to it ---------------------------
  // One outline is shared with the Layers panel (`svgCanvas.objectHighlight`); this one only clears what it drew itself.
  let hovered: Element | null = null
  let pending: Hover | null = null
  let last: Hover | null = null
  let frame = 0
  let measuring = false

  const outline = (el: Element | null): void => {
    // (the same object again is drawn again when the Layers panel used the outline meanwhile)
    if (el === hovered && (!el || svgCanvas.objectHighlight.current() === el)) return
    // the Layers panel may be showing a row's object: never take that down
    if (hovered && svgCanvas.objectHighlight.current() === hovered) svgCanvas.objectHighlight.show(null)
    hovered = el
    if (el) svgCanvas.objectHighlight.show(el)
  }

  /** The base unit's number and name, as the other readouts give lengths. */
  const unit = (): string => configObj.curConfig.baseUnit || 'px'
  const label = (m: Measure): string => {
    const v = unit() === 'px' ? m.value : Number(svgCanvas.convertUnit(m.value, unit()))
    return `${Number(v.toFixed(2))} ${unit()}`
  }

  /** The painted box of `els` in content space (they share a parent, a layer or the group being edited). */
  const contentBox = (els: Element[]) => {
    const box = svgCanvas.getStrokedBBoxDefaultVisible(els)
    const parent = els[0]?.parentElement
    return box ? boxToContent(box, parent ? getMatrixToContent(parent) : null) : null
  }

  /** Alt over another object, or over empty page: how far the selection is from it (core/distance-guides.ts). */
  const measure = (at: { x: number, y: number }, target: Element | null): void => {
    const selected = svgCanvas.getSelectedElements().filter((el): el is Element => Boolean(el))
    let show = false
    if (selected.length) {
      const from = contentBox(selected)
      if (from) {
        const to = target && !selected.includes(target) ? contentBox([target]) : null
        const res = svgCanvas.getResolution()
        const onPage = at.x >= 0 && at.y >= 0 && at.x <= res.w && at.y <= res.h
        const measures = to ? measureBetween(from, to) : target || !onPage ? [] : measureToPage(from, res)
        if (measures.length) {
          svgCanvas.showSnapOverlay?.(distanceMarks(measures, to, measures.map(label)))
          show = true
        }
      }
    }
    if (!show && measuring) svgCanvas.showSnapOverlay?.(null)
    measuring = show
  }

  /**
   * Where a click would land, outlined unless it is already selected (its own box says so) or a grip, or nothing; and the
   * cursor for what a drag there would do.
   */
  const settle = (): void => {
    frame = 0
    const hover = pending
    pending = null
    if (!hover || svgCanvas.getMode() !== 'select' || svgCanvas.activeGesture()) { outline(null); measure({ x: -1, y: -1 }, null); return }
    const press = svgCanvas.pressUnder(hover.evt)
    // a button held without a gesture is a pan or a context menu: the cursor is theirs
    if (press && !hover.evt.buttons) svgCanvas.setCursorHint(press.cursor)
    const target = press?.target ?? null
    outline(target && !svgCanvas.getSelectedElements().includes(target) ? target : null)
    if (hover.evt.altKey) measure(hover, target)
    else measure({ x: -1, y: -1 }, null)
  }

  const schedule = (hover: Hover): void => {
    pending = last = hover
    if (!frame) frame = requestAnimationFrame(settle)
  }

  const stopHover = (): void => {
    if (frame) cancelAnimationFrame(frame)
    frame = 0
    pending = null
    last = null
    outline(null)
    measure({ x: -1, y: -1 }, null)
  }

  // Alt or Shift going down or up changes what is shown (the measures, which object a click would pick, whether the
  // selection's box takes a press) without the pointer moving
  const onModifier = (e: KeyboardEvent): void => {
    if ((e.key !== 'Alt' && e.key !== 'Shift') || !last || svgCanvas.getMode() !== 'select') return
    const evt = new MouseEvent('mousemove', { clientX: last.evt.clientX, clientY: last.evt.clientY, altKey: e.altKey, shiftKey: e.shiftKey, metaKey: e.metaKey, ctrlKey: e.ctrlKey })
    schedule({ evt, x: last.x, y: last.y })
  }
  const abort = svgCanvas.destroyAbort?.signal
  svgCanvas.getSvgRoot().ownerDocument.addEventListener('mousedown', stopHover, { capture: true, ...(abort ? { signal: abort } : {}) })
  window.addEventListener('keydown', onModifier, abort ? { signal: abort } : undefined)
  window.addEventListener('keyup', onModifier, abort ? { signal: abort } : undefined)

  svgCanvas.registerTool({
    id: 'select',
    // the canvas's own Select handles every press (no `pointerDown` here); the outline goes the moment one begins (above)
    wantsHover: true,
    pointerMove: (_ctx, ev) => schedule({ evt: ev.event, x: ev.rawX, y: ev.rawY }),
    deactivate: stopHover,
    options: () => [{
      id: 'marquee',
      type: 'select',
      label: t('selectTool.marquee'),
      title: t('selectTool.marquee_title'),
      value: normalizeMarqueeMode(svgCanvas.getCurConfig().marqueeMode),
      choices: MARQUEE_MODES.map((value) => ({ value, label: t(`selectTool.marquee_${value}`) })),
      rank: 3
    }],
    setOption: (id, value) => {
      if (id !== 'marquee') return
      const mode = normalizeMarqueeMode(value)
      svgCanvas.getCurConfig().marqueeMode = mode
      configObj.pref('marquee_mode', mode, true)
    }
  })
}
