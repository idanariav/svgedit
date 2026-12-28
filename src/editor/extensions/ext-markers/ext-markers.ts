// ext-markers.ts — Arrow/marker decorators
import { error as logError } from '@svgedit/svgcanvas/common/logger.ts'
import { defineFeature } from '../defineFeature.ts'
import type { DocumentChangedDetail } from '@svgedit/svgcanvas/core/document-changes.ts'
import { placeSection } from '../../panels/panelSections.ts'
import { markerUsedElsewhere, freeMarkerId, copyMarker } from '../../markerRefs.ts'
/**
 * @file ext-markers.ts
 *
 * @license Apache-2.0
 *
 * @copyright 2010 Will Schleter based on ext-arrows.js by Copyright(c) 2010 Alexis Deveria
 * @copyright 2021 OptimistikSAS
 *
 * This extension provides for the addition of markers to the either end
 * or the middle of a line, polyline, path, polygon.
 *
 * Markers are graphics
 *
 * to simplify the coding and make the implementation as robust as possible,
 * markers are not shared - every object has its own set of markers.
 * this relationship is maintained by a naming convention between the
 * ids of the markers and the ids of the object
 *
 * The following restrictions exist for simplicty of use and programming
 *    objects and their markers to have the same color
 *    marker size is fixed
 *    an application specific attribute - se_type - is added to each marker element
 *        to store the type of marker
 *
 * @todo
 *    remove some of the restrictions above
 *
*/

const name = 'markers'
/** A head's `markerWidth` / `markerHeight` at 100 %, in stroke widths. */
const DEFAULT_SIZE = 5

export default defineFeature({
  name,
  async init (svgEditor) {
    const { svgCanvas } = svgEditor
    const { $id, $req, addSVGElementsFromJson: addElem } = svgCanvas
    const mtypes: Array<'start' | 'mid' | 'end'> = ['start', 'mid', 'end']
    const markerElems = ['line', 'path', 'polyline', 'polygon']

    // note - to add additional marker types add them below with a unique id
    // and add the associated icon(s) to marker-icons.svg
    // the geometry is normalized to a 100x100 box with the origin at lower left
    // Safari did not like negative values for low left of viewBox
    // remember that the coordinate system has +y downward
    const markerTypes: Record<string, { element?: string, attr?: Record<string, string | number>, children?: unknown[] } & Record<string, unknown>> = {
      nomarker: {},
      leftarrow:
        { element: 'path', attr: { d: 'M0,50 L100,90 L70,50 L100,10 Z' } },
      rightarrow:
        { element: 'path', attr: { d: 'M100,50 L0,90 L30,50 L0,10 Z' } },
      box:
        { element: 'path', attr: { d: 'M20,20 L20,80 L80,80 L80,20 Z' } },
      mcircle:
        { element: 'circle', attr: { r: 30, cx: 50, cy: 50 } },
      triangle:
        { element: 'path', attr: { d: 'M0,10 L100,50 L0,90 Z' } },
      diamond:
        { element: 'path', attr: { d: 'M0,50 L50,10 L100,50 L50,90 Z' } },
      openarrow:
        { element: 'path', attr: { d: 'M0,10 L100,50 L0,90' } },
      star:
        { element: 'path', attr: { d: 'M50,5 L61,39 L97,39 L68,61 L79,95 L50,75 L21,95 L32,61 L3,39 L39,39 Z' } },
      xmark:
        { element: 'path', attr: { d: 'M20,20 L80,80 M80,20 L20,80' } },
      forwardslash:
        { element: 'path', attr: { d: 'M20,80 L80,20' } },
      reverseslash:
        { element: 'path', attr: { d: 'M20,20 L80,80' } },
      verticalslash:
        { element: 'path', attr: { d: 'M50,10 L50,90' } },
      // half arrows (one barb), a double head, a head with a stub for its shaft and an open double V (drawn here, 100x100, tip at +x)
      halfarrowtop:
        { element: 'path', attr: { d: 'M0,10 L100,50 L0,50 Z' } },
      halfarrowbottom:
        { element: 'path', attr: { d: 'M0,90 L100,50 L0,50 Z' } },
      doublearrow:
        { element: 'path', attr: { d: 'M0,15 L45,50 L0,85 Z M50,15 L100,50 L50,85 Z' } },
      barbed:
        { element: 'path', attr: { d: 'M100,50 L15,92 L15,60 L0,60 L0,40 L15,40 L15,8 Z' } },
      doublechevron:
        { element: 'path', attr: { d: 'M0,10 L45,50 L0,90 M50,10 L100,50 L50,90' } }
    };

    // duplicate shapes to support unfilled (open) marker types with an _o suffix
    ['leftarrow', 'rightarrow', 'box', 'mcircle', 'triangle', 'star', 'diamond'].forEach((v) => {
      markerTypes[v + '_o'] = markerTypes[v]
    })

    // markers that are open strokes (lines / chevron) - never filled, even
    // without the _o suffix, otherwise SVG auto-closes them for the fill
    const strokeOnly = ['openarrow', 'doublechevron', 'forwardslash', 'reverseslash', 'verticalslash', 'xmark']

    /**
 * @param elem - A graphic element will have an attribute like marker-start
 * @returns The marker element that is linked to the graphic element
     */
    /**
     * What a head of `elem` is painted with: a width stroke is a filled outline, so its paint is the fill. A paint the
     * element does not name is its group's.
     */
    const paintOf = (elem: Element): string => {
      const prop = elem.hasAttribute('se:taper-d') ? 'fill' : 'stroke'
      for (let node: Element | null = elem; node && node !== svgCanvas.getSvgContent(); node = node.parentElement) {
        const value = (node as SVGElement).style?.getPropertyValue(prop) || node.getAttribute(prop)
        if (value && value !== 'inherit') return value
      }
      // no attribute names one: a class in the file's own stylesheet may
      return getComputedStyle(elem).getPropertyValue(prop) || 'none'
    }
    /** How see-through that paint is (`1`: not at all): SVG does not hand an element's stroke opacity to its markers. */
    const opacityOf = (elem: Element): string => {
      const prop = elem.hasAttribute('se:taper-d') ? 'fill-opacity' : 'stroke-opacity'
      for (let node: Element | null = elem; node && node !== svgCanvas.getSvgContent(); node = node.parentElement) {
        const value = (node as SVGElement).style?.getPropertyValue(prop) || node.getAttribute(prop)
        if (value && value !== 'inherit') return value
      }
      return '1'
    }
    /** The paint attributes of a head of kind `seType` on `elem` (null: not written). */
    const headPaint = (elem: Element, seType: string): Record<string, string | null> => {
      const color = paintOf(elem)
      const opacity = Number(opacityOf(elem)) < 1 ? opacityOf(elem) : null
      return { fill: isOpen(seType) ? 'none' : color, stroke: color, 'fill-opacity': opacity, 'stroke-opacity': opacity }
    }
    const paintHead = (head: Element, paint: Record<string, string | null>): void => {
      for (const [attr, value] of Object.entries(paint)) {
        if (value === null) head.removeAttribute(attr)
        else head.setAttribute(attr, value)
      }
    }
    const isOpen = (seType: string): boolean => seType.endsWith('_o') || strokeOnly.includes(seType)
    /** Where `elem` names its head: `marker-*`, or `se:head-*` on a width stroke, whose outline draws it. */
    const refAttr = (elem: Element, attr: 'marker-start' | 'marker-mid' | 'marker-end'): string =>
      elem.hasAttribute('se:taper-d') ? attr.replace('marker-', 'se:head-') : attr
    const getLinked = (elem: Element, attr: 'marker-start' | 'marker-mid' | 'marker-end'): Element | null => {
      const str = elem.getAttribute(refAttr(elem, attr))
      if (!str) { return null }
      const m = str.match(/\(#(.*)\)/)
      // "url(#mkr_end_svg_1)" would give m[1] = "mkr_end_svg_1"
      if (!m || m.length !== 2) {
        return null
      }
      return svgCanvas.getElement(m[1]) ?? null
    }

    /** A head's size as a percent of the default (`markerWidth` 5 stroke widths): what the Size fields show. */
    const sizeOf = (marker: Element | null): number => Math.round((parseFloat(marker?.getAttribute('markerWidth') ?? '') || DEFAULT_SIZE) / DEFAULT_SIZE * 100)

    /** Toggles context tool panel off/on. */
    const showPanel = (on: boolean, elem: Element | null | undefined = null): void => {
      $req('marker_panel').style.display = (on) ? 'block' : 'none'
      if (on && elem) {
        const align = $req('marker_align') as HTMLElementTagNameMap['se-select']
        align.value = svgCanvas.getArrowAlign(elem) ?? 'center'
        align.toggleAttribute('disabled', !svgCanvas.canAlignArrows(elem))
        mtypes.forEach((pos) => {
          const marker = getLinked(elem, `marker-${pos}`)
          if (marker?.hasAttribute('se_type')) {
            $req(`${pos}_marker_list_opts`).setAttribute('value', String(marker.getAttribute('se_type')))
          } else {
            $req(`${pos}_marker_list_opts`).setAttribute('value', 'nomarker')
          }
          const size = $req(`${pos}_marker_size`) as HTMLInputElement
          size.value = String(sizeOf(marker?.hasAttribute('se_type') ? marker : null))
          size.toggleAttribute('disabled', !marker?.hasAttribute('se_type'))
        })
      }
    }

    const addMarker = (id: string, seType: string, el: Element = svgCanvas.getSelectedElements()[0]): SVGMarkerElement | undefined => {
      let marker: Element | null | undefined = svgCanvas.getElement(id)
      if (marker) { return undefined }
      if (seType === '' || seType === 'nomarker') { return undefined }
      const strokeWidth = 10
      const refX = 50
      const refY = 50
      const viewBox = '0 0 100 100'
      const markerWidth = DEFAULT_SIZE
      const markerHeight = DEFAULT_SIZE

      if (!markerTypes[seType]) {
        logError(`unknown marker type: ${seType}`, undefined, 'ext-markers')
        return undefined
      }

      // create a generic marker
      marker = addElem({
        element: 'marker',
        attr: {
          id,
          markerUnits: 'strokeWidth',
          orient: 'auto',
          se_type: seType
        }
      })

      // addElem (addSVGElementsFromJson) can return null (e.g. no live
      // document yet). marker.append(mel) below would throw on that, and
      // even findDefs().append(marker) further down wouldn't fail loudly --
      // it'd silently insert a literal "undefined" text node into <defs> --
      // so bail explicitly rather than either.
      if (!marker) return undefined

      const mel = addElem(markerTypes[seType] as import('@svgedit/svgcanvas').SVGElementJSON)
      paintHead(mel, headPaint(el, seType))
      mel.setAttribute('stroke-width', String(strokeWidth))
      marker.append(mel)

      marker.setAttribute('viewBox', viewBox)
      marker.setAttribute('markerWidth', String(markerWidth))
      marker.setAttribute('markerHeight', String(markerHeight))
      marker.setAttribute('refX', String(refX))
      marker.setAttribute('refY', String(refY))
      svgCanvas.findDefs().append(marker)

      return (marker as SVGMarkerElement)
    }

    /** Size one head as a percent of the default, as one undo step; an aligned element is trimmed again for the new size. */
    const setMarkerSize = (pos: 'start' | 'mid' | 'end', percent: number): void => {
      const el = svgCanvas.getSelectedElements()[0]
      let marker = el && getLinked(el, `marker-${pos}`)
      if (!marker?.hasAttribute('se_type') || !(percent > 0)) return
      const size = String(Math.round(DEFAULT_SIZE * percent) / 100)
      if (marker.getAttribute('markerWidth') === size) return
      svgCanvas.transact('Marker size', () => {
        const ref = refAttr(el, `marker-${pos}`)
        // a head others draw with too is left to them
        if (markerUsedElsewhere(svgCanvas, marker as Element, el, ref)) {
          svgCanvas.changeSelectedAttribute(ref, copyMarker(svgCanvas, marker as Element, el, pos), [el])
          marker = getLinked(el, `marker-${pos}`) as Element
        }
        marker = marker as Element
        marker.setAttribute('markerWidth', size)
        marker.setAttribute('markerHeight', size)
        if (el.hasAttribute('se:taper-d')) svgCanvas.redrawWidthStroke(el)
        else svgCanvas.syncArrowAlign(el)
      })
      svgCanvas.selectorManager.requestSelector(el).resize()
    }

    const convertline = (elem: Element): SVGPolylineElement => {
      // this routine came from the connectors extension
      // it is needed because midpoint markers don't work with line elements
      if (elem.tagName !== 'line') { return (elem as SVGPolylineElement) }

      // Convert to polyline to accept mid-arrow
      const x1 = Number(elem.getAttribute('x1'))
      const x2 = Number(elem.getAttribute('x2'))
      const y1 = Number(elem.getAttribute('y1'))
      const y2 = Number(elem.getAttribute('y2'))
      const { id } = elem

      // An aligned line is drawn trimmed: the new polyline starts from its real ends and trims again.
      const [p1, p2] = svgCanvas.getArrowSourcePoints(elem) ?? [{ x: x1, y: y1 }, { x: x2, y: y2 }]
      const pline = addElem({
        element: 'polyline',
        attr: {
          points: (p1.x + ',' + p1.y + ' ' + ((p1.x + p2.x) / 2) + ',' + ((p1.y + p2.y) / 2) + ' ' + p2.x + ',' + p2.y),
          fill: 'none'
        }
      })
      // It is the same object: everything but the line's geometry (and the trim of it) goes along, the title too.
      const geometry = ['id', 'fill', 'x1', 'y1', 'x2', 'y2', 'se:arrow-align', 'se:arrow-pts', 'se:arrow-trim']
      for (const { namespaceURI, name, value } of elem.attributes) {
        if (!geometry.includes(name)) pline.setAttributeNS(namespaceURI, name, value)
      }
      pline.append(...elem.childNodes)
      const align = svgCanvas.getArrowAlign(elem)

      elem.insertAdjacentElement('afterend', pline)
      elem.remove()
      svgCanvas.clearSelection()
      pline.id = id
      if (align) svgCanvas.setArrowAlign(pline, align)
      svgCanvas.addToSelection([pline])
      svgCanvas.undoMgr.record('Convert to polyline')
      return (pline as SVGPolylineElement)
    }

    const setMarker = (pos: 'start' | 'mid' | 'end', markerType: string): void => {
      const selElems = svgCanvas.getSelectedElements()
      if (selElems.length === 0) return
      // One undo step for the marker, its alignment and the trimmed geometry.
      svgCanvas.transact('Set marker', () => {
        const markerName = `marker-${pos}` as 'marker-start' | 'marker-mid' | 'marker-end'
        let el = selElems[0]
        const marker = getLinked(el, markerName)
        const ref = refAttr(el, markerName)
        el.removeAttribute(ref)
        if (marker && !markerUsedElsewhere(svgCanvas, marker, el)) { marker.remove() }
        let val = markerType
        if (val === '') { val = 'nomarker' }
        if (val !== 'nomarker') {
          // Set marker on element
          const id = freeMarkerId(svgCanvas, el, pos)
          addMarker(id, val)
          svgCanvas.changeSelectedAttribute(ref, 'url(#' + id + ')')
          if (el.tagName === 'line' && pos === 'mid') {
            el = convertline(el)
          }
        }
        // New heads go tip-on-end; an aligned element follows its markers.
        if (pos !== 'mid' && val !== 'nomarker' && !svgCanvas.getArrowAlign(el)) svgCanvas.setArrowAlign(el, 'tip')
        if (el.hasAttribute('se:taper-d')) svgCanvas.redrawWidthStroke(el)
        else svgCanvas.syncArrowAlign(el)
      })
    }

    /**
     * Called when the main system modifies an object. This routine changes
     *   the associated markers to be the same color.
     */
    const colorChanged = (elem: Element): void => {
      mtypes.forEach((pos) => {
        let marker = getLinked(elem, `marker-${pos}`)
        if (!marker) { return }
        if (!marker.hasAttribute('se_type')) { return } // not created by this extension
        let ch = marker.lastElementChild
        if (!ch) { return }
        // from the kind, not from what the head shows now: a line that had no stroke gets its heads back
        const paint = headPaint(elem, marker.getAttribute('se_type') as string)
        const head = ch
        if (Object.entries(paint).every(([attr, value]) => head.getAttribute(attr) === value)) { return }
        // each object owns its heads: one that others draw with too is copied before it is repainted
        if (markerUsedElsewhere(svgCanvas, marker, elem, '*')) {
          elem.setAttribute(refAttr(elem, `marker-${pos}`), copyMarker(svgCanvas, marker, elem, pos))
          marker = getLinked(elem, `marker-${pos}`) as Element
          ch = marker.lastElementChild as Element
        }
        paintHead(ch, paint)
      })
    }

    /**
    * Called when the main system creates or modifies an object. It gives an element that shares a
    * marker with another one (a copy made without duplicating <defs>) a marker of its own.
    * Clone and paste already duplicate the markers inside the copy's own undo step, so they need nothing here.
     */
    const updateReferences = (el: Element): void => {
      const selElems = svgCanvas.getSelectedElements()
      mtypes.forEach((pos) => {
        const markerName = `marker-${pos}` as 'marker-start' | 'marker-mid' | 'marker-end'
        const marker = getLinked(el, markerName)
        if (!marker || !marker.hasAttribute('se_type')) { return } // not created by this extension
        const ref = refAttr(el, markerName)
        const url = el.getAttribute(ref)
        // Mirror twins stay linked to their source and share its markers on purpose.
        const partners = (other: Element) => other.getAttribute('se:mirror-of') === el.id || el.getAttribute('se:mirror-of') === other.id
        const shared = Array.from(svgCanvas.getSvgContent().querySelectorAll('*'))
          .some((other) => other !== el && other.getAttribute(ref) === url && !partners(other))
        // the element the marker is named after keeps it
        if (shared && url !== `url(#mkr_${pos}_${el.id})`) {
          svgCanvas.changeSelectedAttribute(ref, copyMarker(svgCanvas, marker, el, pos), [el])
          colorChanged(el)
          svgCanvas.syncArrowAlign(el)
          svgCanvas.call('changed', selElems)
        }
      })
    }

    svgCanvas.bind('selectedChanged', (_win: Window, opts: { elems: Element[], selectedElement: Element | null, multiselected: boolean }) => {
      // Use this to update the current selected elements
      if (opts.elems.length === 0) showPanel(false)
      opts.elems.forEach((elem) => {
        if (elem && markerElems.includes(elem.tagName)) {
          if (opts.selectedElement && !opts.multiselected) {
            showPanel(true, elem)
          } else {
            showPanel(false)
          }
        } else {
          showPanel(false)
        }
      })
    })

    const hasMarkers = (elem: Element): boolean => Boolean(
      mtypes.some((pos) => elem.getAttribute(refAttr(elem, `marker-${pos}`))))

    // Derived from each element that differs: the trimmed geometry follows the stroke width, the markers or the source; a
    // marker's colour follows the stroke.
    svgCanvas.bind('documentChanged', (_win: Window, opts: DocumentChangedDetail) => {
      for (const elem of opts.elems) {
        if (elem.hasAttribute('se:arrow-align') && svgCanvas.syncArrowAlign(elem)) {
          svgCanvas.selectorManager.requestSelector(elem).resize()
        }
        if (hasMarkers(elem)) colorChanged(elem)
      }
    })

    // A structural fix-up with an undo step of its own, so it stays on the edit's own `changed` call.
    svgCanvas.bind('elementChanged', (_win: Window, opts: { elems: Element[] }) => {
      const elem = opts.elems[0]
      if (elem && hasMarkers(elem)) updateReferences(elem)
    })

    return {
      name: svgEditor.i18next.t(`${name}:name`),
      // The callback should be used to load the DOM with the appropriate UI items
      callback () {
        // Add the context panel and its handler(s)
        const panelTemplate = document.createElement('template')
        // create the marker panel as a Design-tab side-panel section
        const posLabels: Record<string, string> = { start: 'Start', mid: 'Mid', end: 'End' }
        let innerHTML = '<div id="marker_panel" class="sidepanel_section" style="display:none">'
        innerHTML += '<div class="sidepanel_section_label">Markers</div>'
        innerHTML += '<div class="sidepanel_btn_row">'
        mtypes.forEach((pos) => {
          innerHTML += `<div><div class="sub_label">${posLabels[pos]}</div>`
          innerHTML += `<se-list id="${pos}_marker_list_opts" title="tools.${pos}_marker_list_opts" label="" width="22px" height="22px">`
          Object.entries(markerTypes).forEach(([marker, _mkr]) => {
            innerHTML += `<se-list-item id="mkr_${pos}_${marker}" value="${marker}" title="tools.mkr_${marker}" src="${marker}.svg" img-height="22px"></se-list-item>`
          })
          innerHTML += '</se-list></div>'
        })
        innerHTML += '</div>'
        innerHTML += '<div class="sidepanel_btn_row">'
        mtypes.forEach((pos) => {
          innerHTML += `<se-spin-input id="${pos}_marker_size" label="${posLabels[pos]} size %" title="Size of the ${pos} head, in percent of the default" min="10" max="1000" step="10" value="100"></se-spin-input>`
        })
        innerHTML += '</div>'
        innerHTML += '<se-select id="marker_align" label="Head position" title="Where the head sits on the end of the line"></se-select>'
        innerHTML += '</div>'
        panelTemplate.innerHTML = innerHTML
        // Properties › Appearance, right after Stroke & Blending; the top toolbar when there is no panel
        if (!placeSection($id('tab_properties'), panelTemplate.content, 'appearance', 20)) $req('tools_top').appendChild(panelTemplate.content)
        const align = $req('marker_align') as HTMLElementTagNameMap['se-select']
        align.addOption('center', 'Centered on the end')
        align.addOption('tip', 'Tip on the end')
        align.addOption('extend', 'Tip past the end')
        align.addEventListener('change', (evt) => {
          const el = svgCanvas.getSelectedElements()[0]
          const picked = (evt.target as HTMLInputElement).value
          const mode = picked === 'center' ? null : (picked as 'tip' | 'extend')
          if (!el || svgCanvas.getArrowAlign(el) === mode) return
          svgCanvas.transact('Head position', () => svgCanvas.setArrowAlign(el, mode))
          svgCanvas.selectorManager.requestSelector(el).resize()
        })
        // don't display the panels on start
        showPanel(false)
        mtypes.forEach((pos) => {
          $req(`${pos}_marker_list_opts`).addEventListener('change', (evt) => {
            setMarker(pos, (evt as CustomEvent).detail.value)
          })
          $req(`${pos}_marker_size`).addEventListener('change', (evt) => {
            setMarkerSize(pos, Number((evt.target as HTMLInputElement).value))
          })
        })
      },
    }
  }
})
