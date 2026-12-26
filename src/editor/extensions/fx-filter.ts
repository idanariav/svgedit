/**
 * @file fx-filter.ts
 *
 * @license Apache-2.0
 *
 * Shared per-element SVG filter composer for the editor's filter-based effects
 * (outline halo, outer/inner glow and drop shadow). An element's `filter` attribute can reference
 * only ONE filter, so outline and shadow cannot live in independent filters
 * without clobbering each other. This module owns a single per-element filter
 * and rebuilds its whole primitive chain from a combined spec:
 *
 *   { blur:    { amount } | null,
 *     feather: { radius } | null,
 *     outline: { width, color, opacity } | null,
 *     glow:    { outer: { blur, color, opacity } | null,
 *                inner: { blur, color, opacity, source: 'edge' | 'centre' } | null },
 *     shadow:  { dx, dy, blur, color, opacity } | null,
 *     grayscale: { amount } | null }
 *
 * (`blur`, `glow`, `feather` and `grayscale` may be omitted by callers: they read as "off".) ext-outline,
 * ext-glow and ext-shadow all funnel through it: each reads the current
 * combined spec, mutates only its own slice, and writes the whole spec back.
 * So does the Blur field (`svgCanvas.setBlur`, through `svgCanvas.composedFilterBlur`), once the element wears an
 * effect: a plain blur filter (`{id}_blur`) is taken into the spec when the first effect is added, so the two never
 * replace each other.
 * Effect blocks are identified by primitive type / `result` name (no marker
 * attribute needed), so a shadow-only filter is byte-identical to what
 * ext-shadow produced before this module existed, and so is an outline-only one.
 *
 * A filter the element came with (not ours, not a plain blur) is named in `se:fx-base` while effects replace it, so
 * removing them gives it back, after a save and reload too (the attribute keeps its definition).
 *
 * Filter id is the element's currently-referenced filter when we own it
 * (so legacy `{id}_shadow` files keep their id and gain outline primitives in
 * place — no load-time migration), otherwise a fresh `{id}_fx`.
 *
 * The region uses absolute userSpaceOnUse units (not objectBoundingBox) so that
 * axis-aligned lines — whose bounding box is zero in one dimension — are not
 * clipped to invisibility (`core/fx-region.ts`, shared with the load-time
 * realignment); {@link createFxComposer}'s `refreshRegion` re-derives it after a move.
 *
 * Composed chain when every effect is active:
 *   blur:       feGaussianBlur(SourceGraphic, σ=amount)  → fx_blur
 *   (with a blur, `fx_blur` stands in for SourceGraphic AND SourceAlpha in every
 *   block below: the effects are those of the blurred object)
 *   feather:    feGaussianBlur(SourceAlpha, σ=radius/2)  → fx_feather_soft
 *               feComposite(SourceGraphic in soft)       → fx_feather_mul
 *               feComposite(mul in SourceAlpha)          → fx_feathered
 *   (with a feather, `fx_feathered` stands in for SourceGraphic AND SourceAlpha
 *   in every block below, so the outline, glows and shadow follow the soft edge)
 *   feMorphology(SourceAlpha, dilate, radius=width) → fx_dil
 *   feFlood(color, opacity)                          → fx_flood
 *   feComposite(in=fx_flood, in2=fx_dil, operator=in)→ fx_outline
 *   feMerge[ fx_outline, SourceGraphic ]             → fx_outlined
 *   outer glow: feGaussianBlur(fx_outlined, σ=blur/2)→ fx_oglow_blur
 *               feFlood                              → fx_oglow_flood
 *               feComposite(flood in blur)           → fx_oglow
 *               feMerge[ fx_oglow, fx_outlined ]     → fx_oglowed   (under)
 *   inner glow: [feComponentTransfer(SourceAlpha, 1→0) → fx_iglow_inv  (edge only)]
 *               feGaussianBlur(inv | SourceAlpha, σ) → fx_iglow_blur
 *               feFlood                              → fx_iglow_flood
 *               feComposite(flood in blur)           → fx_iglow_col
 *               feComposite(col in SourceAlpha)      → fx_iglow
 *               feMerge[ <stack so far>, fx_iglow ]  → fx_iglowed   (over)
 *   feDropShadow(in=<last result>, ...)
 *   grayscale:  feColorMatrix(saturate, 1 − amount)  → fx_gray   (last: greys the
 *               whole result, glow and shadow included; `in` left out = the
 *               previous primitive's result, or SourceGraphic when it is alone)
 * Each block is dropped when its effect is off; with no outline or glow the
 * feDropShadow takes its default `in="SourceGraphic"`. Every glow primitive has
 * a distinct `result` so reading the filter back never confuses the glow's
 * flood/blur with the outline's. A filter with a glow, feather or grayscale gets
 * `color-interpolation-filters="sRGB"` (it changes blur falloff, so existing
 * outline/shadow filters are left untouched). The shadow is cast by the whole
 * merged result, glow included. Glow follows VectorCraft's SVG export
 * (`crates/svg/src/export.rs`); the blend is normal, not screen, since a
 * filter cannot blend with what is behind the element.
 *
 * NOTE on the outline technique: feMorphology `dilate` grows the source alpha by
 * a box kernel, so corners/ends are mildly squared-off at large widths. This is
 * intentional and visually negligible for thin lines/arrows — not a bug.
 */

import { effectRegion } from '@svgedit/svgcanvas/core/fx-region.ts'

/** The filter an element came with, while its effects' filter stands in for it. */
const BASE_ATTR = 'se:fx-base'

export type OuterGlow = { blur: number, color: string, opacity: number, spread?: number }

/** `source`: `'edge'` or `'centre'` */
export type InnerGlow = OuterGlow & { source: string }

export interface FxSpec {
  /** `amount`: the blur's standard deviation (the Blur field's value) */
  blur?: { amount: number } | null
  feather?: { radius: number } | null
  outline: { width: number, color: string, opacity: number } | null
  glow?: { outer?: OuterGlow | null, inner?: InnerGlow | null }
  shadow: { dx: number, dy: number, blur: number, color: string, opacity: number } | null
  /** `amount`: 0..1 desaturation (1 = fully grey) */
  grayscale?: { amount: number } | null
}
/** The combined effects of one element; a caller may leave out `feather`, `glow` and `grayscale`. */
/** what `readEffects` returns */
export type FullFxSpec = FxSpec & { blur: { amount: number } | null, feather: { radius: number } | null, glow: { outer: OuterGlow | null, inner: InnerGlow | null }, grayscale: { amount: number } | null }

/**
 * Build a shared filter composer bound to a canvas. A single instance must be
 * shared by every effect extension so they agree on the per-element filter.
 * Callers should store one instance on `svgEditor`.
 */
export const createFxComposer = (svgCanvas: import('@svgedit/svgcanvas').default) => {
  /** Resolve the <filter> element an element currently references, or null. */
  const getRefFilter = (elem: Element) => {
    const attr = elem.getAttribute('filter')
    if (!attr) return null
    const m = /url\(["']?#([^"')]+)["']?\)/.exec(attr)
    if (!m) return null
    return svgCanvas.getElement(m[1]) ?? null
  }

  /**
   * True when the referenced filter is one we manage for this element.
   * Ownership is marked by the `data-fx` attribute stamped in {@link buildFilter}
   * so it survives a duplicate/paste that gives the filter a fresh id (an
   * id-suffix check alone breaks the moment the filter's id no longer matches
   * `${elem.id}_fx`, e.g. after cloning) — the `${elem.id}_...` suffix check is
   * kept only as a fallback for filters saved before this attribute existed,
   * until the next load-time pass (svg-exec's convertDropShadowFilters) stamps
   * them too.
   */
  const isOurFilter = (elem: Element, filter: Element | null): filter is Element =>
    !!filter && (filter.hasAttribute('data-fx') || filter.id === `${elem.id}_fx` || filter.id === `${elem.id}_shadow`)

  const blurOf = (spec: FxSpec) => (spec.blur && spec.blur.amount > 0 ? spec.blur : null)

  /** A filter that is only a blur of the element (the Blur field's `{id}_blur`): the composer takes it in as its blur slice. */
  const plainBlurOf = (filter: Element): number | null => {
    const kids = [...filter.children]
    const only = kids.length === 1 ? kids[0] : null
    if (!only || only.tagName !== 'feGaussianBlur' || only.hasAttribute('result')) return null
    if (!['SourceGraphic', null].includes(only.getAttribute('in'))) return null
    const amount = Number(only.getAttribute('stdDeviation'))
    return amount > 0 ? amount : null
  }

  const featherOf = (spec: FxSpec) => (spec.feather && spec.feather.radius > 0 ? spec.feather : null)

  const grayOf = (spec: FxSpec) => (spec.grayscale && spec.grayscale.amount > 0 ? { amount: Math.min(1, spec.grayscale.amount) } : null)

  const hasEffects = (spec: FxSpec) => {
    const { outer, inner } = glowOf(spec)
    return !!(spec.outline || spec.shadow || outer || inner || blurOf(spec) || featherOf(spec) || grayOf(spec))
  }

  /** A filter child by its `result` name. */
  const byResult = (filter: Element, tag: string, result: string) =>
    [...filter.querySelectorAll(tag)].find((el) => el.getAttribute('result') === result) || null

  /** The outer / inner glow of a spec (callers may omit `glow`). */
  const glowOf = (spec: FxSpec) => ({ outer: spec.glow?.outer || null, inner: spec.glow?.inner || null })

  /** Read the combined effect spec off an element's referenced filter. */
  const readEffects = (elem: Element): FullFxSpec => {
    const spec: FullFxSpec = { blur: null, feather: null, outline: null, glow: { outer: null, inner: null }, shadow: null, grayscale: null }
    if (!elem) return spec
    const filter = getRefFilter(elem)
    if (!filter) return spec
    if (!isOurFilter(elem, filter)) {
      const amount = plainBlurOf(filter)
      if (amount !== null) spec.blur = { amount }
      return spec
    }
    const blur = byResult(filter, 'feGaussianBlur', 'fx_blur')
    if (blur) spec.blur = { amount: Number(blur.getAttribute('stdDeviation')) || 0 }
    // The outline's dilate, not the outer glow's spread (`fx_oglow_dil`).
    const morph = byResult(filter, 'feMorphology', 'fx_dil') ||
      [...filter.querySelectorAll('feMorphology')].find((el) => el.getAttribute('result') !== 'fx_oglow_dil')
    // The outline's flood is `fx_flood`; never take "the first feFlood" — a
    // glow's flood may come first. (Older filters without result names fall
    // back to the first flood that is not a glow's.)
    const flood = byResult(filter, 'feFlood', 'fx_flood') ||
      [...filter.querySelectorAll('feFlood')].find((el) => !/^fx_[oi]glow/.test(el.getAttribute('result') || ''))
    const soft = byResult(filter, 'feGaussianBlur', 'fx_feather_soft')
    if (soft) spec.feather = { radius: (Number(soft.getAttribute('stdDeviation')) || 0) * 2 }
    const oFlood = byResult(filter, 'feFlood', 'fx_oglow_flood')
    const oBlur = byResult(filter, 'feGaussianBlur', 'fx_oglow_blur')
    if (oFlood && oBlur) {
      spec.glow.outer = {
        blur: (Number(oBlur.getAttribute('stdDeviation')) || 0) * 2,
        color: oFlood.getAttribute('flood-color') || '#ffff00',
        opacity: Number(oFlood.getAttribute('flood-opacity') ?? 1)
      }
      const oDil = byResult(filter, 'feMorphology', 'fx_oglow_dil')
      if (oDil) spec.glow.outer.spread = Number(oDil.getAttribute('radius')) || 0
    }
    const iFlood = byResult(filter, 'feFlood', 'fx_iglow_flood')
    const iBlur = byResult(filter, 'feGaussianBlur', 'fx_iglow_blur')
    if (iFlood && iBlur) {
      spec.glow.inner = {
        blur: (Number(iBlur.getAttribute('stdDeviation')) || 0) * 2,
        color: iFlood.getAttribute('flood-color') || '#ffffff',
        opacity: Number(iFlood.getAttribute('flood-opacity') ?? 1),
        source: byResult(filter, 'feComponentTransfer', 'fx_iglow_inv') ? 'edge' : 'centre'
      }
    }
    if (morph && flood) {
      spec.outline = {
        width: Number(morph.getAttribute('radius')) || 0,
        color: flood.getAttribute('flood-color') || '#000000',
        opacity: Number(flood.getAttribute('flood-opacity') ?? 1)
      }
    }
    const gray = byResult(filter, 'feColorMatrix', 'fx_gray')
    if (gray) {
      const amount = 1 - (Number(gray.getAttribute('values') ?? 1) || 0)
      if (amount > 0) spec.grayscale = { amount: Math.min(1, amount) }
    }
    const ds = filter.querySelector('feDropShadow')
    if (ds) {
      spec.shadow = {
        dx: Number(ds.getAttribute('dx') ?? 0),
        dy: Number(ds.getAttribute('dy') ?? 0),
        blur: Number(ds.getAttribute('stdDeviation') ?? 4),
        color: ds.getAttribute('flood-color') ?? '#000000',
        opacity: Number(ds.getAttribute('flood-opacity') ?? 0.5)
      }
    }
    return spec
  }

  /**
   * Set the filter region (absolute, padded for whichever effect reaches furthest: `core/fx-region.ts`, the same function the
   * load-time realignment uses). An absolute region does not follow the element on its own; {@link refreshRegion}
   * re-derives it on move (see the extensions' `gestureEnded` / elementChanged handlers). Must be called after the element
   * has layout.
   */
  const setRegion = (filter: Element, elem: Element) => {
    for (const [name, value] of Object.entries(effectRegion(filter, elem, (elem as SVGGraphicsElement).getBBox()))) filter.setAttribute(name, value)
  }

  /**
   * Re-derive the absolute filter region from the element's current geometry.
   * No-op unless the element wears one of our effect filters. Not recorded in
   * undo — the region is derived state, refreshed after a move so the filter
   * does not clip the relocated element. Safe to call repeatedly.
   */
  const refreshRegion = (elem: Element | null | undefined) => {
    if (!elem) return
    // a change on a group (a stroke width it passes down) moves the regions of what it holds
    for (const child of Array.from(elem.querySelectorAll('[filter]'))) refreshOne(child)
    refreshOne(elem)
  }
  const refreshOne = (elem: Element) => {
    const filter = getRefFilter(elem)
    if (!filter || !isOurFilter(elem, filter)) return
    const spec = readEffects(elem)
    if (!hasEffects(spec)) return
    setRegion(filter, elem)
  }

  /** Assemble a fresh <filter> (with children) from the spec. Detached. */
  const buildFilter = (elem: Element, spec: FxSpec, filterId: string) => {
    const children: import('@svgedit/svgcanvas').SVGElementJSON[] = []
    const { outer, inner } = glowOf(spec)
    const feather = featherOf(spec)
    const blur = blurOf(spec)
    // The object as the effects see it: blurred, or the original.
    const sourceGraphic = blur ? 'fx_blur' : 'SourceGraphic'
    const sourceAlpha = blur ? 'fx_blur' : 'SourceAlpha'
    // The object's own image and alpha: the source, or the feathered result.
    const graphic = feather ? 'fx_feathered' : sourceGraphic
    const alpha = feather ? 'fx_feathered' : sourceAlpha
    // Name of the newest merged image: the input of the next block (and of the
    // drop shadow). null = nothing yet, i.e. the plain SourceGraphic.
    let last: string | null = null
    if (blur) {
      children.push({ element: 'feGaussianBlur', attr: { in: 'SourceGraphic', stdDeviation: String(blur.amount), result: 'fx_blur' } })
      last = 'fx_blur'
    }
    if (feather) {
      // Fade the edge inward: the shape times its own blurred alpha, clipped to the shape.
      children.push(
        { element: 'feGaussianBlur', attr: { in: sourceAlpha, stdDeviation: String(feather.radius / 2), result: 'fx_feather_soft' } },
        { element: 'feComposite', attr: { in: sourceGraphic, in2: 'fx_feather_soft', operator: 'in', result: 'fx_feather_mul' } },
        { element: 'feComposite', attr: { in: 'fx_feather_mul', in2: sourceAlpha, operator: 'in', result: 'fx_feathered' } }
      )
      last = 'fx_feathered'
    }
    if (spec.outline) {
      const { width, color, opacity } = spec.outline
      children.push(
        { element: 'feMorphology', attr: { in: alpha, operator: 'dilate', radius: String(width), result: 'fx_dil' } },
        { element: 'feFlood', attr: { 'flood-color': color, 'flood-opacity': String(opacity), result: 'fx_flood' } },
        { element: 'feComposite', attr: { in: 'fx_flood', in2: 'fx_dil', operator: 'in', result: 'fx_outline' } },
        {
          element: 'feMerge',
          attr: { result: 'fx_outlined' },
          children: [
            { element: 'feMergeNode', attr: { in: 'fx_outline' } },
            { element: 'feMergeNode', attr: { in: graphic } }
          ]
        }
      )
      last = 'fx_outlined'
    }
    if (outer) {
      // Blurred, coloured silhouette (grown by `spread` first) painted under what is there so far.
      const spread = outer.spread && outer.spread > 0 ? outer.spread : 0
      if (spread) children.push({ element: 'feMorphology', attr: { in: last || alpha, operator: 'dilate', radius: String(spread), result: 'fx_oglow_dil' } })
      children.push(
        { element: 'feGaussianBlur', attr: { in: spread ? 'fx_oglow_dil' : (last || alpha), stdDeviation: String(outer.blur / 2), result: 'fx_oglow_blur' } },
        { element: 'feFlood', attr: { 'flood-color': outer.color, 'flood-opacity': String(outer.opacity), result: 'fx_oglow_flood' } },
        { element: 'feComposite', attr: { in: 'fx_oglow_flood', in2: 'fx_oglow_blur', operator: 'in', result: 'fx_oglow' } },
        {
          element: 'feMerge',
          attr: { result: 'fx_oglowed' },
          children: [
            { element: 'feMergeNode', attr: { in: 'fx_oglow' } },
            { element: 'feMergeNode', attr: { in: last || graphic } }
          ]
        }
      )
      last = 'fx_oglowed'
    }
    if (inner) {
      // Colour inside the shape: blurred inverted alpha (strongest at the edge)
      // or blurred alpha (strongest at the centre), clipped to the shape.
      const edge = inner.source === 'edge'
      if (edge) {
        children.push({
          element: 'feComponentTransfer',
          attr: { in: alpha, result: 'fx_iglow_inv' },
          children: [{ element: 'feFuncA', attr: { type: 'table', tableValues: '1 0' } }]
        })
      }
      children.push(
        { element: 'feGaussianBlur', attr: { in: edge ? 'fx_iglow_inv' : alpha, stdDeviation: String(inner.blur / 2), result: 'fx_iglow_blur' } },
        { element: 'feFlood', attr: { 'flood-color': inner.color, 'flood-opacity': String(inner.opacity), result: 'fx_iglow_flood' } },
        { element: 'feComposite', attr: { in: 'fx_iglow_flood', in2: 'fx_iglow_blur', operator: 'in', result: 'fx_iglow_col' } },
        { element: 'feComposite', attr: { in: 'fx_iglow_col', in2: alpha, operator: 'in', result: 'fx_iglow' } },
        {
          element: 'feMerge',
          attr: { result: 'fx_iglowed' },
          children: [
            { element: 'feMergeNode', attr: { in: last || graphic } },
            { element: 'feMergeNode', attr: { in: 'fx_iglow' } }
          ]
        }
      )
      last = 'fx_iglowed'
    }
    if (spec.shadow) {
      const { dx, dy, blur, color, opacity } = spec.shadow
      const attr: Record<string, string> = {
        dx: String(dx),
        dy: String(dy),
        stdDeviation: String(blur),
        'flood-color': color,
        'flood-opacity': String(opacity)
      }
      if (last) attr.in = last
      children.push({ element: 'feDropShadow', attr })
    }
    const gray = grayOf(spec)
    if (gray) {
      // Desaturate everything above; no `in`, so it takes the previous result (the drop shadow has no result name).
      children.push({ element: 'feColorMatrix', attr: { type: 'saturate', values: String(+(1 - gray.amount).toFixed(4)), result: 'fx_gray' } })
    }
    const filterAttr: Record<string, string> = { id: filterId, 'data-fx': '1' }
    // sRGB also makes the desaturation match CSS `grayscale()` (a linearRGB saturate reads too light)
    if (outer || inner || feather || gray) filterAttr['color-interpolation-filters'] = 'sRGB'
    const filter = svgCanvas.buildElementFromJson({
      element: 'filter',
      attr: filterAttr,
      children
    })
    if (filter) setRegion(filter, elem)
    return filter
  }

  /**
   * Apply a combined effect spec to an element, through the model (no selection assumptions): the filter is rebuilt wholesale
   * (remove the old, insert the new, point the element at it) as one step, which joins the caller's transaction if it has one.
   *   */
  const writeEffects = (elem: Element, spec: FxSpec) => {
    if (!elem) return
    const existing = getRefFilter(elem)
    const ours = isOurFilter(elem, existing)
    const hasAny = hasEffects(spec)
    // Nothing to write on an element that wears none of our effects: its `filter`, if any, came with the drawing and is not
    // ours to remove (a plain blur is: `readEffects` takes it in as the blur slice, so an empty spec means "no blur").
    if (!hasAny && !ours && !(existing && plainBlurOf(existing) !== null)) return
    const oldFilterAttr = elem.getAttribute('filter')

    // The model gets the filter (and the reference to it); the renderer writes the DOM. Nested in the caller's step if it has one.
    elem.id ||= svgCanvas.getNextId()

    // --- Removal: no effects left ---
    if (!hasAny) {
      svgCanvas.transact('Effects', () => {
        if (ours) svgCanvas.removeElements('Effects', [existing])
        if (oldFilterAttr) {
          let saved = elem.getAttribute(BASE_ATTR)
          // Restore only a filter this drawing still holds: a reference to a missing one hides the element.
          if (saved && !svgCanvas.getElement(/#([^"')]+)/.exec(saved)?.[1] ?? '')) saved = null
          svgCanvas.setElementAttributes('Effects', elem, { filter: saved, [BASE_ATTR]: null })
        }
      })
      return
    }

    // --- Build / replace ---
    const filterId = ours ? existing.id : `${elem.id}_fx`
    // A plain blur is taken into the spec (`readEffects`): its filter goes, nothing to restore. Any other foreign filter
    // is kept, to be restored on full removal.
    const absorbed = !ours && existing && plainBlurOf(existing) !== null ? existing : null
    const base: Record<string, string> = !ours && oldFilterAttr && !absorbed ? { [BASE_ATTR]: oldFilterAttr } : {}
    const filter = buildFilter(elem, spec, filterId)
    // buildFilter() can return null (e.g. no live document yet): bail rather than corrupt <defs> with an incomplete effect.
    if (!filter) return
    svgCanvas.transact('Effects', () => {
      // Replace our previous filter wholesale.
      if (ours) svgCanvas.removeElements('Effects', [existing])
      if (absorbed && !isReferencedElsewhere(absorbed, elem)) svgCanvas.removeElements('Effects', [absorbed])
      svgCanvas.insertLooseElements([{ parent: svgCanvas.findDefs(), el: filter }], 'Effects')
      const newFilterAttr = `url(#${filterId})`
      if (oldFilterAttr !== newFilterAttr) svgCanvas.setElementAttributes('Effects', elem, { ...base, filter: newFilterAttr })
    })
  }

  /** Does an element other than `elem` reference `filter`? */
  const isReferencedElsewhere = (filter: Element, elem: Element) =>
    [...svgCanvas.getSvgContent().querySelectorAll('[filter]')].some((el) => el !== elem && getRefFilter(el) === filter)

  // The Blur field of an element wearing this filter: the blur slice (svgCanvas.setBlur delegates here)
  svgCanvas.composedFilterBlur = (elem, val) => {
    const spec = readEffects(elem)
    spec.blur = val > 0 ? { amount: val } : null
    writeEffects(elem, spec)
  }

  return { readEffects, writeEffects, refreshRegion }
}
