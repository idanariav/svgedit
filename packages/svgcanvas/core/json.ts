/**
 * Tools for SVG handle on JSON format.
 * @module svgcanvas
 * @license MIT
 *
 * @copyright 2010 Alexis Deveria, 2010 Jeff Schiller
 */
import type SvgCanvas from '../svgcanvas.ts'
import type { SVGElementJSON } from '../svgcanvas.ts'
import type { StyleProps } from './canvas-state.ts'
import { assignAttributes, cleanupElement } from './dom-utils.ts'
import { normalizeOpaque } from './color.ts'
import { NS } from './namespaces.ts'
import { EPHEMERAL_ATTR } from './history.js'

/** An element as JSON (children may be text), or the text of a text node. */
type JsonElement = Omit<SVGElementJSON, 'children'> & { children?: JsonNode[] }
type JsonNode = JsonElement | string

/** The members `json.ts` gives its canvas. */
export interface JsonApi {
  getJsonFromSvgElements(data: Element): SVGElementJSON
  // Element creation / lookup
  addSVGElementsFromJson(data: SVGElementJSON): Element
  /** The element `data` describes, styled and cleaned up like `addSVGElementsFromJson` makes it, but loose: in no document and no layer. */
  buildElementFromJson(data: SVGElementJSON): Element | null
}

export const createJson = (canvas: SvgCanvas): JsonApi => {
  const svgCanvas = canvas // per-instance; functions below are closed over it
  const svgdoc_: Document | null = canvas.getDOMDocument?.() || (typeof document !== 'undefined' ? document : null)
  /** Iterate an element and return its JSON format (text nodes become strings; comments and the like are dropped). */
  const getJsonFromSvgElements = (data: Node | null | undefined): JsonNode | null => {
    if (!data) return null

    // Text node
    if (data.nodeType === 3 || data.nodeType === 4) return data.nodeValue
    // Ignore non-element nodes (e.g., comments)
    if (data.nodeType !== 1) return null

    const retval: JsonElement & { attr: Record<string, string>, children: JsonNode[] } = {
      element: (data as Element).tagName,
      // namespace: nsMap[data.namespaceURI],
      attr: {},
      children: []
    }

    // Iterate attributes
    const attributes = (data as Element).attributes
    if (attributes) {
      for (let i = 0; i < attributes.length; i++) {
        const attr = attributes[i]
        if (!attr) continue
        retval.attr[attr.name] = attr.value
      }
    }

    // Iterate children
    const childNodes = data.childNodes
    if (childNodes) {
      for (let i = 0; i < childNodes.length; i++) {
        const node = childNodes[i]
        // a preview's throwaway node is not part of the drawing: a copy or a saved layout must not take it
        if (node.nodeType === 1 && (node as Element).hasAttribute(EPHEMERAL_ATTR)) continue
        const child = getJsonFromSvgElements(node)
        if (child !== null && child !== undefined) {
          retval.children.push(child)
        }
      }
    }

    return retval
  }

  /** A shape drawn with a paint picked from the palette is linked to its slot, while the current colour is still the slot's. */
  const linkCurrentPaint = (shape: Element, cur: Partial<StyleProps>): void => {
    for (const prop of ['fill', 'stroke'] as const) {
      const held = cur[`${prop}_swatch`]
      if (held && normalizeOpaque(cur[prop]) === held.color) shape.setAttributeNS(NS.SE, `se:${prop}-swatch`, held.id)
    }
  }

  const dropDefaults = (root: Element): void => {
    [root, ...root.querySelectorAll('*')].forEach(cleanupElement)
  }

  const addLoose = (data: JsonNode | null | undefined): Node | null => {
    if (!svgdoc_) { return null }
    if (data === null || data === undefined) return svgdoc_.createTextNode('')
    if (typeof data === 'string') return svgdoc_.createTextNode(data)

    const attrs = data.attr || {}
    const id = attrs.id
    let shape: Element | null | undefined = null
    if (typeof id === 'string' && id) {
      try {
        shape = svgCanvas.getElement(id)
      } catch (e) {
      // Ignore (CSS selector may be invalid); fallback to getElementById below
      }
      if (!shape) {
        const byId = svgdoc_.getElementById?.(id)
        const svgRoot = svgCanvas?.getSvgRoot?.()
        if (byId && (!svgRoot || svgRoot.contains(byId))) {
          shape = byId
        }
      }
    }
    // if shape is a path but we need to create a rect/ellipse, then remove the path
    // Resolve the layer that should receive new content: the current layer, unless
    // it is locked, in which case the nearest unlocked layer is used instead.
    const targetLayer = svgCanvas?.getDrawing?.()?.getTargetLayerGroup?.()
    if (shape && data.element !== shape.tagName) {
      shape.remove()
      shape = null
    }
    if (!shape) {
      const ns = data.namespace || NS.SVG
      shape = svgdoc_.createElementNS(ns, data.element)
      if (targetLayer) {
        (svgCanvas.getCurrentGroup() || targetLayer).append(shape)
      }
    }
    const curShape: Partial<StyleProps> = svgCanvas.getCurShape?.() || {}
    if (data.curStyles) {
      const curOpacity = Number(curShape.opacity)
      const opacity = Number.isFinite(curOpacity) ? (curOpacity / 2) : 0.5
      assignAttributes(shape, {
        fill: attrs.fill ?? svgCanvas.currentPaint.use('fill'),
        stroke: attrs.stroke ?? svgCanvas.currentPaint.use('stroke'),
        'stroke-width': curShape.stroke_width,
        'stroke-dasharray': curShape.stroke_dasharray,
        'stroke-linejoin': curShape.stroke_linejoin,
        'stroke-linecap': curShape.stroke_linecap,
        'stroke-opacity': curShape.stroke_opacity,
        'fill-opacity': curShape.fill_opacity,
        // Paint the stroke beneath the fill so it grows outward instead of
        // eating into the fill (keeps text/shape interiors fully visible).
        'paint-order': 'stroke',
        opacity
      }, 100)
      linkCurrentPaint(shape, curShape)
    }
    assignAttributes(shape, attrs, 100)

    // Children
    if (data.children) {
      while (shape.firstChild) {
        shape.firstChild.remove()
      }
      data.children.forEach((child) => {
        const childNode = addLoose(child)
        if (childNode) {
          shape.append(childNode)
        }
      })
    }

    return shape
  }

  const addSVGElementsFromJson = (data: JsonNode | null | undefined): Node | null => {
    const made = addLoose(data)
    // Only now that every element has its parents: a default that overrides what a group sets is not redundant
    if (made?.nodeType === 1) dropDefaults(made as Element)
    return made
  }

  // The canvas types promise element-only JSON (`SVGElementJSON`); text children are strings here, which no caller relies on.
  // (declared as Element; a string or null argument yields a text node / null, which no caller relies on)

  /** The element tree `data` describes, defaults still written out. */
  const buildLoose = (data: JsonNode | null | undefined): Node | null => {
    if (!svgdoc_) return null
    if (data === null || data === undefined) return svgdoc_.createTextNode('')
    if (typeof data === 'string') return svgdoc_.createTextNode(data)
    const shape = svgdoc_.createElementNS(data.namespace || NS.SVG, data.element)
    const curShape: Partial<StyleProps> = svgCanvas.getCurShape?.() || {}
    if (data.curStyles) {
      const curOpacity = Number(curShape.opacity)
      const opacity = Number.isFinite(curOpacity) ? (curOpacity / 2) : 0.5
      assignAttributes(shape, {
        fill: data.attr?.fill ?? svgCanvas.currentPaint.use('fill'),
        stroke: data.attr?.stroke ?? svgCanvas.currentPaint.use('stroke'),
        'stroke-width': curShape.stroke_width,
        'stroke-dasharray': curShape.stroke_dasharray,
        'stroke-linejoin': curShape.stroke_linejoin,
        'stroke-linecap': curShape.stroke_linecap,
        'stroke-opacity': curShape.stroke_opacity,
        'fill-opacity': curShape.fill_opacity,
        'paint-order': 'stroke',
        opacity
      }, 100)
      linkCurrentPaint(shape, curShape)
    }
    assignAttributes(shape, data.attr || {}, 100)
    for (const child of data.children ?? []) {
      const node = buildLoose(child)
      if (node) shape.append(node)
    }
    return shape
  }

  const buildElementFromJson = (data: JsonNode | null | undefined): Node | null => {
    const built = buildLoose(data)
    // As above: cleaned once the tree is whole
    if (built?.nodeType === 1) dropDefaults(built as Element)
    return built
  }

  return {
    buildElementFromJson: buildElementFromJson as unknown as SvgCanvas['buildElementFromJson'],
    getJsonFromSvgElements: getJsonFromSvgElements as unknown as SvgCanvas['getJsonFromSvgElements'],
    addSVGElementsFromJson: addSVGElementsFromJson as unknown as SvgCanvas['addSVGElementsFromJson']
  }
}
