/**
 * @file ext-color-shift.ts
 *
 * @license Apache-2.0
 *
 * Adds a "Color Shift" section to the right-hand side panel (next to Layers).
 * Provides four numeric inputs that shift the colours of the current
 * selection by a relative delta from a per-selection snapshot:
 *
 *   H  Hue rotation, −180° to 180°
 *   S  Saturation delta, ±100 percentage points
 *   L  Lightness delta, ±100 percentage points
 *   T  Transparency delta, ±100 (positive = more transparent)
 *
 * and a "Set opacity" input (0–100 %) that sets the fill / stroke opacity of
 * every shape in the selection, groups included, to one absolute value.
 *
 * Plus Fill and Stroke toggles to scope the shift to one channel or both,
 * and a Reset button that reverts to the snapshot.
 *
 * The applied delta is remembered per element, so reselecting an element
 * repopulates the inputs with the shift currently applied to it (and the
 * snapshot stays pinned to the element's pre-shift colours so Reset can still
 * revert). Elements with no active shift re-baseline their snapshot on every
 * selection, so colour changes made by other means become the new baseline.
 * A shape that inherits its paint is shifted from the colour it shows, a paint
 * keeps its alpha, and one whose colour does not change keeps what it had (its
 * spelling, or no attribute at all).
 *
 * Each input change rebuilds the element state from
 *   snapshot + current delta — so successive shifts overwrite each other
 * cleanly rather than compounding, and Reset (delta=0) restores the snapshot.
 */

import { defineFeature, addFeatureLocale } from '../defineFeature.ts'
import { placeSection } from '../../panels/panelSections.ts'
import { parseCss, toHexAlpha, rgbToHsl as rgbToHslUnit, hslToRgb as hslUnitToRgb } from '@svgedit/svgcanvas/core/color.ts'
import { effectivePaint } from '@svgedit/svgcanvas/core/paint-sample.ts'

const name = 'color-shift'

// ── Colour helpers ────────────────────────────────────────────────────────

export type Rgb = { r: number, g: number, b: number, a?: number }

/** the applied shift (hue, saturation, lightness, transparency) */
export type Delta = { h: number, s: number, l: number, t: number }

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))

/** a paint's colour (any CSS syntax, alpha kept), or null for none / transparent / a gradient or pattern */
const parseColor = (str: string | CanvasGradient | CanvasPattern): Rgb | null => {
  if (!str || typeof str !== 'string') return null
  const c = parseCss(str)
  return c && c.a > 0 ? c : null
}

/** h in degrees, s and l in percent */
const rgbToHsl = ({ r, g, b }: Rgb) => {
  const [h, s, l] = rgbToHslUnit([r, g, b])
  return { h, s: s * 100, l: l * 100 }
}

const hslToRgb = ({ h, s, l }: { h: number, s: number, l: number }) => {
  const [r, g, b] = hslUnitToRgb(h, clamp(s, 0, 100) / 100, clamp(l, 0, 100) / 100)
  return { r: Math.round(r), g: Math.round(g), b: Math.round(b) }
}

const hexOf = ({ r, g, b, a = 1 }: Rgb) => toHexAlpha({ r, g, b, a })

/** The paint value for `color` shifted by `delta`: `raw`, what the element had, when its colour does not change. */
const shiftedPaint = (color: Rgb, raw: string | null, { h, s, l }: { h: number, s: number, l: number }) => {
  const hsl = rgbToHsl(color)
  const next = hexOf({ ...hslToRgb({ h: hsl.h + h, s: hsl.s + s, l: hsl.l + l }), a: color.a })
  return next === hexOf(color) ? raw : next
}

/** The paint a shape shows: its own, else what its groups give it. */
const shownPaint = (elem: Element, prop: 'fill' | 'stroke') => {
  const own = elem.getAttribute(prop)
  if (own !== null && own !== 'inherit') return own
  return elem.parentElement ? effectivePaint(elem.parentElement, prop) : null
}

// ── Extension ─────────────────────────────────────────────────────────────

// Tags that have a paintable fill/stroke worth shifting. `<g>` is excluded —
// its children carry the actual fills.
const PAINTABLE_TAGS = new Set([
  'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon',
  'path', 'text', 'tspan', 'foreignObject'
])

export default defineFeature({
  name,
  async init (svgEditor) {
    const { svgCanvas } = svgEditor
    const { $id, $req } = svgCanvas
    addFeatureLocale(svgEditor, name, import.meta.glob('./locale/*.js', { eager: true }) as Record<string, { default: object }>)

    // Per-element baseline. Keyed by element node so multi-select works even
    // when elements have different starting colours.
    const snapshots: WeakMap<Element, ReturnType<typeof captureSnapshot>> = new WeakMap()
    // Per-element applied delta {h,s,l,t}, so reselecting an element restores
    // the inputs to the shift currently applied to it.
    const deltas: WeakMap<Element, Delta> = new WeakMap()

    const isZeroDelta = (d: Delta | undefined) => !d || (!d.h && !d.s && !d.l && !d.t)

    /** The element stands where its shift started from: the shift was undone. (A redo brings both back.) */
    const isUndone = (elem: Element) => {
      const snap = snapshots.get(elem)
      return Boolean(snap) && !isZeroDelta(deltas.get(elem)) && ([['fill', snap?.fillRaw], ['stroke', snap?.strokeRaw],
        ['fill-opacity', snap?.fillOpacityRaw], ['stroke-opacity', snap?.strokeOpacityRaw]] as const)
        .every(([attr, raw]) => elem.getAttribute(attr) === raw)
    }

    const isPaintable = (el: { tagName: string; }) => el && PAINTABLE_TAGS.has(el.tagName)

    // Expand a selected node into the paintable elements it represents. A
    // paintable leaf is itself; a `<g>` (possibly nested) yields its paintable
    // descendants, so selecting a group shifts every shape inside it.
    const collectPaintable = (el: Element | null, out: Element[]) => {
      if (!el) return
      if (isPaintable(el)) out.push(el)
      else if (el.tagName === 'g') {
        for (const child of el.children) collectPaintable(child, out)
      }
    }

    const paintableSelection = () => {
      const out: Element[] = []
      for (const el of svgCanvas.getSelectedElements()) collectPaintable(el, out)
      return out
    }

    const captureSnapshot = (elem: Element) => {
      const fillRaw = elem.getAttribute('fill')
      const strokeRaw = elem.getAttribute('stroke')
      const fill = shownPaint(elem, 'fill') ?? '#000000' // SVG's initial values
      const stroke = shownPaint(elem, 'stroke') ?? 'none'
      // fill-opacity / stroke-opacity inherit, and a shape's own value replaces its group's rather than multiplying
      // it, so the shift starts from the effective value and must know what the shape would inherit without its own
      const own = getComputedStyle(elem)
      const inherited = elem.parentElement ? getComputedStyle(elem.parentElement) : null
      return {
        fillRaw,
        strokeRaw,
        fill,
        stroke,
        fillOpacity: Number(own.fillOpacity),
        strokeOpacity: Number(own.strokeOpacity),
        fillOpacityRaw: elem.getAttribute('fill-opacity'),
        strokeOpacityRaw: elem.getAttribute('stroke-opacity'),
        fillOpacityInherited: inherited ? Number(inherited.fillOpacity) : 1,
        strokeOpacityInherited: inherited ? Number(inherited.strokeOpacity) : 1,
        fillColor: parseColor(fill),
        strokeColor: parseColor(stroke)
      }
    }

    const ensureSnapshot = (elem: Element) => {
      let s = snapshots.get(elem)
      if (!s) {
        s = captureSnapshot(elem)
        snapshots.set(elem, s)
      }
      return s
    }

    const getValues = () => ({
      h: Number($req('color_shift_h').value) || 0,
      s: Number($req('color_shift_s').value) || 0,
      l: Number($req('color_shift_l').value) || 0,
      t: Number($req('color_shift_t').value) || 0,
      applyFill: $req('color_shift_fill').checked,
      applyStroke: $req('color_shift_stroke').checked
    })

    /**
     * Compute new value for an attribute and, if it differs from the current
     * attribute string, write it and record the old value for undo.
     *
     * `value === null` means "remove the attribute".
     */
    const setAttrIfChanged = (elem: Element, attr: string, value: string | number | null, changes: Record<string, string | null>) => {
      const current = elem.getAttribute(attr)
      const next = value === null ? null : String(value)
      if (current === next) return
      changes[attr] = next
    }

    /**
     * The `fill-opacity` / `stroke-opacity` attribute that gives the shape the snapshot's effective opacity shifted by
     * `t`: the original attribute when there is no shift, none when the shape would inherit that value anyway.
     */
    const opacityAttr = (effective: number, inherited: number, raw: string | null, t: number) => {
      if (!t) return raw
      // Round to 3 dp to avoid noisy float strings in saved SVG.
      const next = Math.round(clamp(effective - t / 100, 0, 1) * 1000) / 1000
      return next === Math.round(inherited * 1000) / 1000 ? null : String(next)
    }

    /**
     * Apply current input values to every paintable element in the selection.
     * Each call is one undo step, stated on the model.
     */
    const applyShift = () => {
      const { h, s, l, t, applyFill, applyStroke } = getValues()
      const elems = paintableSelection()
      if (!elems.length) return

      const entries: Array<{ el: Element, attrs: Record<string, string | null> }> = []

      for (const elem of elems) {
        const snap = ensureSnapshot(elem)
        const oldAttrs: Record<string, string | null> = {}

        // Fill channel
        if (applyFill) {
          if (snap.fillColor) {
            setAttrIfChanged(elem, 'fill', shiftedPaint(snap.fillColor, snap.fillRaw, { h, s, l }), oldAttrs)
          }
          setAttrIfChanged(elem, 'fill-opacity',
            opacityAttr(snap.fillOpacity, snap.fillOpacityInherited, snap.fillOpacityRaw, t), oldAttrs)
        }

        // Stroke channel
        if (applyStroke) {
          if (snap.strokeColor) {
            setAttrIfChanged(elem, 'stroke', shiftedPaint(snap.strokeColor, snap.strokeRaw, { h, s, l }), oldAttrs)
            setAttrIfChanged(elem, 'stroke-opacity',
              opacityAttr(snap.strokeOpacity, snap.strokeOpacityInherited, snap.strokeOpacityRaw, t), oldAttrs)
          }
        }

        // Remember the delta applied to this element so reselecting it
        // restores the inputs (and so a zero delta re-baselines on select).
        deltas.set(elem, { h, s, l, t })

        if (Object.keys(oldAttrs).length) {
          elem.id ||= svgCanvas.getNextId() // the model addresses elements by id
          entries.push({ el: elem, attrs: oldAttrs })
        }
      }

      // The colours are stated on the model: one step, the renderer writes them
      if (entries.length) svgCanvas.setElementsAttributes('Color shift', entries)
      showOpacity(elems)
    }

    /**
     * Set the fill / stroke opacity of every paintable shape in the selection to
     * the "Set opacity" value, as one undo step. A channel that paints nothing
     * (`none`) is left alone. The set value becomes the shapes' new baseline, so
     * a later Transparency shift starts from it.
     */
    const setOpacity = () => {
      const { applyFill, applyStroke } = getValues()
      const value = clamp(Math.round(Number($req('color_shift_o').value) || 0), 0, 100) / 100
      const elems = paintableSelection()
      if (!elems.length) return

      const entries: Array<{ el: Element, attrs: Record<string, string | null> }> = []
      for (const elem of elems) {
        const snap = ensureSnapshot(elem)
        const attrs: Record<string, string | null> = {}
        if (applyFill && snap.fill !== 'none') {
          const raw = value === Math.round(snap.fillOpacityInherited * 1000) / 1000 ? null : String(value)
          setAttrIfChanged(elem, 'fill-opacity', raw, attrs)
          Object.assign(snap, { fillOpacity: value, fillOpacityRaw: raw })
        }
        if (applyStroke && snap.stroke !== 'none') {
          const raw = value === Math.round(snap.strokeOpacityInherited * 1000) / 1000 ? null : String(value)
          setAttrIfChanged(elem, 'stroke-opacity', raw, attrs)
          Object.assign(snap, { strokeOpacity: value, strokeOpacityRaw: raw })
        }
        const d = deltas.get(elem)
        if (d) deltas.set(elem, { ...d, t: 0 })
        if (Object.keys(attrs).length) {
          elem.id ||= svgCanvas.getNextId() // the model addresses elements by id
          entries.push({ el: elem, attrs })
        }
      }
      $req('color_shift_t').value = 0
      if (entries.length) svgCanvas.setElementsAttributes('Set opacity', entries)
    }

    /**
     * Show the first shape's effective opacity in "Set opacity": its fill's when
     * the fill channel applies and paints, otherwise its stroke's.
     */
    const showOpacity = (elems: Element[]) => {
      const { applyFill, applyStroke } = getValues()
      let opacity = 1
      for (const elem of elems) {
        const cs = getComputedStyle(elem)
        if (applyFill && cs.fill !== 'none') { opacity = Number(cs.fillOpacity); break }
        if (applyStroke && cs.stroke !== 'none') { opacity = Number(cs.strokeOpacity); break }
      }
      $req('color_shift_o').value = Math.round(opacity * 100)
    }

    const resetInputs = () => {
      $req('color_shift_h').value = 0
      $req('color_shift_s').value = 0
      $req('color_shift_l').value = 0
      $req('color_shift_t').value = 0
    }

    /**
     * Sync panel ↔ selection on every selection change.
     *
     * Elements with no active shift re-baseline their snapshot from current
     * state, so colour changes made elsewhere become the new baseline. Elements
     * with an active shift keep their original snapshot so Reset still reverts.
     * The inputs are populated from the representative (first) element's delta,
     * so reselecting a shifted element shows the shift applied to it.
     */
    const syncToSelection = () => {
      const elems = paintableSelection()
      for (const elem of elems) {
        if (isZeroDelta(deltas.get(elem))) {
          snapshots.set(elem, captureSnapshot(elem))
        }
      }
      const d: Delta = (elems[0] && !isUndone(elems[0]) && deltas.get(elems[0])) || { h: 0, s: 0, l: 0, t: 0 }
      $req('color_shift_h').value = d.h || 0
      $req('color_shift_s').value = d.s || 0
      $req('color_shift_l').value = d.l || 0
      $req('color_shift_t').value = d.t || 0
      showOpacity(elems)
    }

    const updateVisibility = () => {
      const panel = $id('color_shift_panel')
      const hint = $id('color_shift_hint')
      const body = $id('color_shift_body')
      if (!panel) return
      // nothing selected: the Properties panel shows the document, not this section's "select shapes" hint
      panel.style.display = svgCanvas.getSelectedElements().some(Boolean) ? '' : 'none'
      const hasPaintable = paintableSelection().length > 0
      if (hint) hint.style.display = hasPaintable ? 'none' : ''
      if (body) body.style.display = hasPaintable ? '' : 'none'
    }

    const t = (key: string) => svgEditor.i18next.t(`${name}:${key}`)

    svgCanvas.bind('selectedChanged', (_win: Window) => {
      syncToSelection()
      updateVisibility()
    })

    return {
      name: t('name'),

      callback () {
        // Properties › Effects, last of the colour effects
        const panel = $id('tab_properties')
        if (!panel) return

        const tpl = document.createElement('template')
        tpl.innerHTML = `
          <div id="color_shift_panel" style="display:none">
            <div id="color_shift_label">${t('panelTitle')}</div>
            <div id="color_shift_hint">${t('hint')}</div>
            <div id="color_shift_body" style="display:none">
              <div class="color_shift_grid">
                <se-spin-input id="color_shift_h" label="Hue" min="-180" max="180" step="1" value="0"
                  title="${t('inputs.hue.title')}"></se-spin-input>
                <se-spin-input id="color_shift_s" label="Saturation" min="-100" max="100" step="1" value="0"
                  title="${t('inputs.saturation.title')}"></se-spin-input>
                <se-spin-input id="color_shift_l" label="Lightness" min="-100" max="100" step="1" value="0"
                  title="${t('inputs.lightness.title')}"></se-spin-input>
                <se-spin-input id="color_shift_t" label="Transparency" min="-100" max="100" step="1" value="0"
                  title="${t('inputs.transparency.title')}"></se-spin-input>
                <se-spin-input id="color_shift_o" label="Set opacity" min="0" max="100" step="5" value="100"
                  title="${t('inputs.opacity.title')}"></se-spin-input>
              </div>
              <div class="color_shift_toggles">
                <label title="${t('toggles.fill.title')}">
                  <input id="color_shift_fill" type="checkbox" checked>
                  <span>${t('toggles.fill.label')}</span>
                </label>
                <label title="${t('toggles.stroke.title')}">
                  <input id="color_shift_stroke" type="checkbox" checked>
                  <span>${t('toggles.stroke.label')}</span>
                </label>
                <button id="color_shift_reset" type="button"
                  title="${t('reset.title')}">Reset</button>
              </div>
            </div>
          </div>
        `
        placeSection(panel, tpl.content.cloneNode(true), 'effects', 70)

        ;['color_shift_h', 'color_shift_s', 'color_shift_l', 'color_shift_t']
          .forEach((id) => $id(id)?.addEventListener('change', applyShift))
        $id('color_shift_o')?.addEventListener('change', setOpacity)
        // Toggling a channel mid-edit should re-apply with current deltas so
        // the other channel reverts immediately.
        ;['color_shift_fill', 'color_shift_stroke']
          .forEach((id) => $id(id)?.addEventListener('change', applyShift))

        $req('color_shift_reset').addEventListener('click', () => {
          resetInputs()
          applyShift() // delta=0 → restores snapshot values
        })

        updateVisibility()
      },
    }
  }
})
