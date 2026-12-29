/**
 * @file ext-curvature-comb.ts
 *
 * View › Curvature comb: teeth along the selected paths that show how sharply each one bends (`core/curvature-comb.ts`), to
 * judge a curve's fairness by eye and to see a kink the outline hides. A view setting (`curvature_comb` pref), never saved
 * with the drawing: the comb is drawn in an overlay `<svg id="curvatureComb">` inside `#svgroot`, outside `#svgcontent`.
 *
 * @license MIT
 */

import { parseAnchors, segmentCount } from '@svgedit/svgcanvas/core/anchor-path.ts'
import type { SubPath } from '@svgedit/svgcanvas/core/anchor-path.ts'
import { curvatureComb, combToD } from '@svgedit/svgcanvas/core/curvature-comb.ts'
import { screenMatrix } from '@svgedit/svgcanvas/core/frames.ts'
import { defineFeature, addFeatureLocale } from '../defineFeature.ts'

const name = 'curvature-comb'
const PREF = 'curvature_comb'
const TEETH = '#e0457b'
const ENVELOPE = '#e0457b'
/** Tooth length per unit of curvature, screen px (a radius of this many px gives a 1 px tooth) and the longest tooth. */
const GAIN_PX = 1500
const MAX_TOOTH_PX = 90
/** Teeth per segment, and about how many the whole comb may have: a large selection gets fewer on each segment (at least 2). */
const SAMPLES = 24
const MAX_TEETH = 20000

export default defineFeature({
  name,
  async init (svgEditor) {
    const { svgCanvas } = svgEditor
    const { NS, assignAttributes } = svgCanvas
    addFeatureLocale(svgEditor, name, import.meta.glob('./locale/*.js', { eager: true }) as Record<string, { default: object }>)
    const t = (key: string) => svgEditor.i18next.t(`${name}:${key}`)
    const svgdoc = svgCanvas.getSvgRoot().ownerDocument

    const overlay = svgdoc.createElementNS(NS.SVG, 'svg')
    assignAttributes(overlay, { id: 'curvatureComb', overflow: 'visible', style: 'pointer-events: none;' })
    svgCanvas.getSvgRoot().append(overlay)

    const shown = (): boolean => String(svgEditor.configObj.pref(PREF)) === 'true'

    /** The path's subpaths in the root's pixels (the transform chain and the zoom are in the screen matrices). */
    const toRoot = (el: SVGGraphicsElement): SubPath[] | null => {
      const root = svgCanvas.getSvgRoot() as unknown as SVGGraphicsElement
      const m = screenMatrix(el)
      const r = root.getScreenCTM?.()
      if (!m || !r) return null
      const to = r.inverse().multiply(m)
      const map = (p: { x: number, y: number }) => {
        const q = new DOMPoint(p.x, p.y).matrixTransform(to)
        return { x: q.x, y: q.y }
      }
      return parseAnchors(el.getAttribute('d') || '').map((sp) => ({
        closed: sp.closed,
        anchors: sp.anchors.map((a) => ({ p: map(a.p), hIn: map(a.hIn), hOut: map(a.hOut) }))
      }))
    }

    /** The selected paths, and the one whose nodes are being edited (the node editor empties the selection). */
    const combed = (): SVGGraphicsElement[] => {
      const els = new Set<Element | null | undefined>(svgCanvas.getSelectedElements())
      els.add(svgCanvas.pathActions.current()?.elem)
      return [...els].filter((el) => el?.tagName === 'path') as SVGGraphicsElement[]
    }

    const render = (): void => {
      overlay.replaceChildren()
      if (!shown()) return
      const paths = combed().map(toRoot).filter((subs) => subs !== null)
      const segments = paths.flat().reduce((n, sp) => n + segmentCount(sp), 0)
      const samples = Math.min(SAMPLES, Math.floor(MAX_TEETH / Math.max(1, segments)))
      const frag = svgdoc.createDocumentFragment()
      for (const subs of paths) {
        if (!subs.length) continue
        const { teeth, envelope } = combToD(curvatureComb(subs, { samples, gain: GAIN_PX, maxLength: MAX_TOOTH_PX }))
        for (const [d, stroke, width, opacity] of [[teeth, TEETH, 1, 0.55], [envelope, ENVELOPE, 1.25, 1]] as const) {
          const path = svgdoc.createElementNS(NS.SVG, 'path')
          assignAttributes(path, { d, fill: 'none', stroke, 'stroke-width': width, 'stroke-opacity': opacity })
          frag.append(path)
        }
      }
      overlay.append(frag)
    }

    let frame = 0
    const schedule = (): void => {
      if (shown()) frame ||= requestAnimationFrame(() => { frame = 0; render() })
    }

    // The comb follows the drawing as it is on screen, whoever writes it (a tool, the node editor, undo, a zoom): anything
    // under the root but the comb itself. A select-mode drag, rotate or resize writes through the SVG list APIs, which an
    // observer does not see, and announces `elementTransition`; a change of selection need not touch the DOM at all.
    const observer = new MutationObserver((records) => {
      if (records.some((r) => !overlay.contains(r.target))) schedule()
    })
    const watch = (): void => {
      observer.disconnect()
      if (shown()) observer.observe(svgCanvas.getSvgRoot(), { subtree: true, childList: true, attributes: true })
    }
    for (const event of ['selectedChanged', 'elementTransition']) svgCanvas.bind(event, schedule)

    const setShown = (on: boolean): void => {
      svgEditor.configObj.pref(PREF, on ? 'true' : 'false', true)
      watch()
      render()
    }

    svgEditor.commands.register({
      id: 'view_curvature_comb',
      label: `${name}:commands.toggle`,
      group: 'View',
      pd: true,
      run: () => setShown(!shown())
    })

    watch()
    render()

    return { name: t('name') }
  }
})
