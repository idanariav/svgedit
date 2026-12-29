/**
 * @file ext-mirror.ts
 *
 * Mirror drawing mode: while active, every newly drawn element gets a
 * reflected twin across the canvas center axis (vertical by default;
 * Shift+click the toggle for horizontal). A dashed axis line is shown while
 * the mode is on.
 *
 * Live linked symmetry: twins are stamped `se:mirror-of="<sourceId>"` +
 * `se:mirror-axis`, and stay synced with their source — editing/moving the
 * source rebuilds the twin's reflected geometry (during the drag too, via
 * `elementTransition`), whether or not the mode is still on. Syncs are
 * deliberately non-undoable (ext-connector's re-routing precedent): undoing
 * a source edit re-fires `elementChanged`, which re-syncs the twin to match.
 * Dragging a twin directly breaks the link so the manual edit sticks, and so does
 * cutting one with the Scissors (a cut source gives its new piece a twin of its own);
 * dragging source and twin together also unlinks (both then move normally).
 * Deleting a still-linked source or twin takes its partner with it (wraps
 * `svgCanvas.deleteSelectedElements`, pre-populating the selection with any
 * linked partner not already selected), as one undo step — same
 * mode-independent link as the live sync above.
 *
 * Detection: new hand-drawn elements are recorded by core `event.ts` through
 * `svgCanvas.recordInserted`. This extension wraps that method (same precedent
 * as ext-connector wrapping `moveSelectedElements`) and makes the twin first, so
 * the one step that records the source holds the twin too — undoing a mirrored
 * stroke is a single Ctrl+Z. Batched operations (paste, repeat,
 * boolean ops…) pass through untouched.
 *
 * Also adds a "Mirror-copy selection" button (Object/Combine sections) that
 * reflects a copy of the current selection across the canvas vertical axis,
 * usable without the mode.
 *
 * @license Apache-2.0
 */

import { defineFeature, addFeatureLocale } from '../defineFeature.ts'
import { cloneDrawn } from '@svgedit/svgcanvas/core/preview-stand-in.ts'
import { effectRegion } from '@svgedit/svgcanvas/core/fx-region.ts'
import { copyFilterFor } from '@svgedit/svgcanvas/core/paper-utils.ts'
import type { DocumentChangedDetail } from '@svgedit/svgcanvas/core/document-changes.ts'

const name = 'mirror'

const MIRROR_OF_ATTR = 'se:mirror-of'
const AXIS_ATTR = 'se:mirror-axis'

export default defineFeature({
  name,
  async init (svgEditor) {
    addFeatureLocale(svgEditor, name, import.meta.glob('./locale/*.js', { eager: true }) as Record<string, { default: object }>)
    const { svgCanvas } = svgEditor
    const { $id, $req, NS, assignAttributes } = svgCanvas
    const svgdoc = $req('svgcanvas').ownerDocument
    const canvBG = $id('canvasBackground')

    /**
* @type {string | null}
*/
    let axis: 'v' | 'h' | null = null
    let busy = false // reentrancy guard while creating a twin

    // Dashed center-axis overlay (proportion-markers overlay pattern).
    const overlay = svgdoc.createElementNS(NS.SVG, 'svg')
    assignAttributes(overlay, {
      id: 'mirrorAxis',
      width: '100%',
      height: '100%',
      x: 0,
      y: 0,
      overflow: 'visible',
      display: 'none',
      style: 'pointer-events: none;'
    })
    canvBG?.appendChild(overlay)

    const drawAxis = () => {
      if (!axis) {
        overlay.style.display = 'none'
        return
      }
      const zoom = svgCanvas.getZoom()
      const res = svgCanvas.getResolution()
      const w = res.w * zoom
      const h = res.h * zoom
      const ln = svgdoc.createElementNS(NS.SVG, 'line')
      assignAttributes(ln, axis === 'v'
        ? { x1: w / 2, y1: 0, x2: w / 2, y2: h }
        : { x1: 0, y1: h / 2, x2: w, y2: h / 2 })
      assignAttributes(ln, {
        stroke: 'var(--accent, #2962FF)',
        'stroke-width': 1.5,
        'stroke-dasharray': '8 5',
        'stroke-opacity': 0.8
      })
      overlay.replaceChildren(ln)
      overlay.style.display = 'block'
    }

    /**
     * A filter is one element's (an effect's region is sized to it): `twin` wears a copy of the source's under a name
     * of its own, `{twinId}_fx` or `{twinId}_blur`, made anew from the source's on every sync.
     */
    const giveOwnFilter = (src: Element, twin: Element, twinId: string): void => {
      const url = twin.getAttribute('filter')
      const filter = url && url !== 'none' ? svgCanvas.getRefElem(url) : null
      if (!filter) return
      const name = `${twinId}_${filter.id === `${src.id}_blur` ? 'blur' : 'fx'}`
      svgCanvas.getElement(name)?.remove()
      const copy = copyFilterFor(filter, src.id, twinId, svgCanvas, name)
      assignAttributes(twin, { filter: `url(#${copy.id})` })
      if (copy.hasAttribute('data-fx')) assignAttributes(copy, effectRegion(copy, twin, (twin as SVGGraphicsElement).getBBox()))
    }

    /**
     * Create the reflected twin of one element across the canvas center
     * axis. Text is position-mirrored only (no negative scale — glyphs must
     * stay readable). The reflection transform is baked via
     * recalculateDimensions where possible so the twin has clean geometry.
     */
    const makeTwin = (src: Element, ax: 'v' | 'h', keptId?: string): Element | null => {
      // A source that was replaced (Object to Path, Stroke to Path, …) can still reach
      // elementChanged after it left the document; there is nothing to mirror then.
      if (!src.parentNode) return null
      const res = svgCanvas.getResolution()
      const clone = cloneDrawn(src)
      svgCanvas.remapElementIdsAndRefs([clone], () => svgCanvas.getNextId())
      // Namespaced (not plain setAttribute) so svgToString's xmlns:se
      // detection picks it up — otherwise a saved drawing with only mirror
      // twins (no other se:-namespaced attrs) serializes se:mirror-of/-axis
      // with no xmlns:se declaration, which fails to reparse on reload.
      clone.setAttributeNS(NS.SE, MIRROR_OF_ATTR, src.id)
      clone.setAttributeNS(NS.SE, AXIS_ATTR, ax)
      const own = clone.getAttribute('transform')
      let tf
      if (clone.tagName === 'text') {
        const bb = svgCanvas.getStrokedBBox([src])
        if (!bb) return null
        tf = ax === 'v'
          ? `translate(${2 * (res.w / 2 - (bb.x + bb.width / 2))} 0)`
          : `translate(0 ${2 * (res.h / 2 - (bb.y + bb.height / 2))})`
      } else {
        tf = ax === 'v'
          ? `translate(${res.w} 0) scale(-1 1)`
          : `translate(0 ${res.h}) scale(1 -1)`
      }
      clone.setAttribute('transform', own ? `${tf} ${own}` : tf)
      src.parentNode.append(clone)
      // Bake the reflection into clean geometry
      try {
        svgCanvas.recalculateDimensions(clone)
      } catch { /* keep the transform form */ }
      giveOwnFilter(src, clone, keptId ?? clone.id)
      return clone
    }

    /**
     * Each linked source's twin (the element mirroring it), by the source's id. Read once for a whole batch of
     * elements: searched for per element, a change to every shape walked the drawing once per shape.
     */
    const twinsBySource = (): Map<string, Element> => {
      const twins = new Map<string, Element>()
      for (const el of svgCanvas.getSvgContent().querySelectorAll('g > *')) {
        const source = el.getAttribute(MIRROR_OF_ATTR)
        if (source && !twins.has(source)) twins.set(source, el)
      }
      return twins
    }

    /**
     * Find the linked partner of a still-linked source or twin: a twin's
     * source (via its `se:mirror-of` id), or a source's twin (from `twins`).
     */
    const findLinkedPartner = (el: Element, twins: Map<string, Element>): Element | null => {
      const srcId = el.getAttribute(MIRROR_OF_ATTR)
      return srcId ? $id(srcId) : twins.get(el.id) ?? null
    }

    /**
     * Rebuild `twin`'s reflected geometry/style from its source. Builds a
     * fresh reflected clone, copies its attributes and subtree onto the
     * existing twin node (keeping the twin's id + link stamps), then drops
     * the temp. Non-undoable by design — undo of the source edit re-fires
     * elementChanged, which re-syncs.
     */
    const syncTwin = (src: Element, twin: Element): void => {
      const ax = twin.getAttribute(AXIS_ATTR) === 'h' ? 'h' : 'v'
      busy = true
      try {
        const fresh = makeTwin(src, ax, twin.id)
        if (!fresh) return
        // Hidden / locked is per object (the Layers panel lists the twin on its own row): hiding or locking the
        // source must not reach the twin on whichever sync happens to come next (a redo, an edit).
        const keep = new Set([MIRROR_OF_ATTR, AXIS_ATTR, 'id', 'display', 'se:locked'])
        // what the source no longer has goes, the rest is taken over
        const changes: Record<string, string | undefined> = {}
        for (const { name } of Array.from(twin.attributes)) if (!fresh.hasAttribute(name)) changes[name] = undefined
        for (const { name, value } of Array.from(fresh.attributes)) changes[name] = value
        for (const name of keep) delete changes[name]
        assignAttributes(twin, changes)
        if (fresh.childNodes.length || twin.childNodes.length) {
          twin.replaceChildren(...Array.from(fresh.childNodes))
        }
        fresh.remove()
      } finally {
        busy = false
      }
    }

    /**
     * Live-link dispatcher for elementChanged/elementTransition: sources
     * re-sync their twins; a twin the user drags directly is unlinked so the
     * manual edit sticks (interactive only — undo/programmatic changes must
     * not sever links).
 * @param interactive - True during a live drag.
     */
    const handleLinkedElems = (elems: Element[], interactive: boolean): void => {
      if (busy) return
      const twins = twinsBySource()
      const changed = new Set(elems)
      for (const el of elems) {
        if (!el || el.nodeType !== 1 || el.tagName === 'svg') continue
        if (el.hasAttribute(MIRROR_OF_ATTR)) {
          if (interactive) {
            el.removeAttribute(MIRROR_OF_ATTR)
            el.removeAttribute(AXIS_ATTR)
          }
          continue
        }
        const twin = twins.get(el.id)
        // Skip when source and twin move together (both selected): the twin
        // is being dragged in its own right, not shadowing the source.
        if (twin && !changed.has(twin)) syncTwin(el, twin)
      }
    }

    // Wrap the recording of a freshly drawn element: while the mode is on, its twin is made first, so one step holds both.
    const origRecordInserted = svgCanvas.recordInserted.bind(svgCanvas)
    svgCanvas.recordInserted = (elem) => {
      const parent = elem?.parentNode
      const isLayerChild = (parent as Element | null | undefined)?.tagName === 'g' &&
        (parent as Node).parentNode === svgCanvas.getSvgContent()
      if (!axis || busy || !isLayerChild || elem.hasAttribute(MIRROR_OF_ATTR) ||
        elem.hasAttribute('data-frame') || svgCanvas.getCurrentGroup()) {
        origRecordInserted(elem)
        return
      }
      busy = true
      try {
        makeTwin(elem, axis)
      } finally {
        busy = false
      }
      origRecordInserted(elem)
    }

    // Mirror deletion: deleting a still-linked source or twin takes its
    // partner with it, as one undo step (same wrap-the-method precedent as
    // ext-connector/ext-repeat). Pre-populating the selection before the
    // original runs is the same sequence core uses itself (text-actions.js
    // empty-text cleanup): addToSelection, then deleteSelectedElements.
    const origDeleteSelected = svgCanvas.deleteSelectedElements.bind(svgCanvas)
    svgCanvas.deleteSelectedElements = () => {
      const selected = svgCanvas.getSelectedElements().filter(Boolean)
      const twins = twinsBySource()
      const taken = new Set(selected)
      const extra: Element[] = []
      for (const el of selected) {
        const partner = findLinkedPartner(el, twins)
        if (partner && !taken.has(partner)) {
          taken.add(partner)
          extra.push(partner)
        }
      }
      if (extra.length) svgCanvas.addToSelection(extra, false)
      origDeleteSelected()
    }

    // A Scissors cut keeps the link true: the new piece of a source gets a twin of its own (the old twin follows only
    // the piece that kept the id), a source cut away entirely takes its twin, and a cut twin is a manual edit, so it
    // unlinks as a dragged twin does (its source is never touched).
    const origCutPathAt = svgCanvas.cutPathAt.bind(svgCanvas)
    svgCanvas.cutPathAt = (elem, point, options) => {
      const twin = twinsBySource().get(elem.id)
      const isTwin = elem.hasAttribute(MIRROR_OF_ATTR)
      let result: Element[] | null = null
      svgCanvas.transact(options.remove ? 'Remove segment' : 'Cut path', () => {
        result = origCutPathAt(elem, point, options)
        if (!result) return
        if (isTwin) {
          for (const piece of result) {
            svgCanvas.setElementAttributes('Cut path', piece, { [MIRROR_OF_ATTR]: null, [AXIS_ATTR]: null })
          }
        }
        if (!twin) return
        if (!result.length) {
          svgCanvas.removeElements('Remove segment', [twin])
        } else if (result[1]) {
          busy = true
          try {
            makeTwin(result[1], twin.getAttribute(AXIS_ATTR) === 'h' ? 'h' : 'v')
          } finally {
            busy = false
          }
        }
      })
      return result
    }

    const setAxis = (ax: 'v' | 'h' | null) => {
      axis = ax
      drawAxis()
    }

    /**
     * Mirror-copy the current selection across the canvas vertical axis as
     * one undo step (works without the mode).
     */
    const mirrorSelection = (): void => {
      const selected = svgCanvas.getSelectedElements().filter(Boolean)
        .filter((el) => !el.hasAttribute('data-frame'))
      if (!selected.length) return
      let made = false
      busy = true
      try {
        for (const el of selected) {
          if (makeTwin(el, axis || 'v')) made = true
        }
      } finally {
        busy = false
      }
      if (made) svgCanvas.undoMgr.record('Mirror selection')
    }

    svgCanvas.setMirrorAxis = setAxis
    svgCanvas.getMirrorAxis = () => axis
    svgCanvas.mirrorSelection = mirrorSelection

    svgCanvas.bind('zoomChanged', (_win: Window) => {
      drawAxis()
    })

    svgCanvas.bind('elementChanged', (_win: Window, opts: { elems: Element[] | { tagName: string; }[]; }) => {
      // Canvas resize fires elementChanged with the <svg> element — the
      // axis position depends on the resolution.
      if (opts.elems.some((el: { tagName: string; }) => el?.tagName === 'svg')) drawAxis()
    })
    // A source that differs re-syncs its twin, whatever path the change took.
    svgCanvas.bind('documentChanged', (_win: Window, opts: DocumentChangedDetail) => {
      handleLinkedElems(opts.elems, false)
    })

    svgCanvas.bind('elementTransition', (_win: Window, opts: { elems: Element[]; }) => {
      handleLinkedElems(opts.elems, true)
    })

    return {
      name: svgEditor.i18next.t(`${name}:name`),
      callback () {
        // Mirror-copy buttons in the Object (single) + Combine (multi) rows.
        const title = svgEditor.i18next.t(`${name}:mirrorSelection`)
        const addBtn = (id: string, anchor: HTMLElement | null | undefined, after: boolean) => {
          if (!anchor) return
          const btn = document.createElement('se-button')
          btn.id = id
          btn.setAttribute('command', id)
          btn.setAttribute('size', 'small')
          btn.setAttribute('title', title)
          btn.setAttribute('src', 'mirror_copy.svg')
          if (after) btn.setAttribute('data-caption', svgEditor.i18next.t(`${name}:caption`))
          if (after) anchor.after(btn)
          else anchor.append(btn)
          svgEditor.commands.register({
            id,
            viewOf: id === 'tool_mirror_copy' ? undefined : 'tool_mirror_copy',
            label: title,
            group: 'Tools',
            pd: true,
            enabled: () => svgCanvas.getSelectedElements().some(Boolean) ? true : 'No selection',
            run: mirrorSelection
          })
        }
        addBtn('tool_mirror_copy', $id('tool_repeat') || $id('tool_path_offset'), true)
        addBtn('tool_mirror_copy_multi', $id('tool_repeat_multi')?.parentElement || $id('tool_clip_set')?.parentElement, false)
      }
    }
  }
})
