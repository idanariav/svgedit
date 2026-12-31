/**
 * Tools for SVG sanitization.
 * @module sanitize
 * @license MIT
 *
 * @copyright 2010 Alexis Deveria, 2010 Jeff Schiller
 */

import { getReverseNS, isForeignNS, NS } from './namespaces.ts'
import { getHref, setHref, getUrlFromAttr } from './dom-utils.ts'
import { warn } from '../common/logger.ts'
import type { LoadReport } from './load-report.ts'
import { keptStyleDeclarations } from './transparency.ts'
import { normalizeTextSpace } from './text-space.ts'
import { cssTransformToAttr } from './transform-origin.ts'
import { restatePercentOpacity } from './percent-opacity.ts'

const REVERSE_NS = getReverseNS()
/** What a CSS `transform` needs to draw as it did, beside it in the `style`. */
const CSS_TRANSFORM = ['transform', 'transform-origin', 'transform-box', 'backface-visibility']
const FONT_ATTRIBUTES = ['font-family', 'font-size', 'font-stretch', 'font-style', 'font-variant', 'font-weight']

// Todo: Split out into core attributes, presentation attributes, etc. so consistent
/**
 * This defines which elements and attributes that we support (or at least
 * don't remove).
 */
/* eslint-disable max-len */
// What changes how a drawing looks is kept wherever it stands: a property left on a group, a link or the root `<svg>`
// reaches the children by inheritance. (`transform-origin`/`transform-box` are folded into `transform` after the load;
// beside a CSS `transform` the attribute cannot say, they stay CSS with it.)
const PRESENTATION_ATTRIBUTES = [
  ...FONT_ATTRIBUTES, 'clip-path', 'clip-rule', 'color', 'color-interpolation', 'direction', 'dominant-baseline', 'fill',
  'fill-opacity', 'fill-rule', 'filter', 'image-rendering', 'letter-spacing', 'marker-end', 'marker-mid', 'marker-start',
  'mask', 'opacity', 'paint-order', 'shape-rendering', 'stroke', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-linecap',
  'stroke-linejoin', 'stroke-miterlimit', 'stroke-opacity', 'stroke-width', 'text-anchor', 'text-decoration',
  'text-rendering', 'transform-box', 'transform-origin', 'unicode-bidi', 'vector-effect', 'visibility', 'word-spacing',
  'writing-mode'
]
/** The presentation attributes a child takes from its parent (the rest act on the element that carries them alone). */
export const INHERITED_ATTRIBUTES: readonly string[] = PRESENTATION_ATTRIBUTES.filter((name) =>
  !['clip-path', 'filter', 'mask', 'opacity', 'transform-box', 'transform-origin', 'unicode-bidi', 'vector-effect'].includes(name))

/** Elements that run or embed something: never taken from element JSON. */
const ACTIVE_ELEMENTS = new Set(['script', 'handler', 'iframe', 'object', 'embed'])

/**
 * Element JSON (a clipboard's) without what would run once built: scripts and embeds, `on*` handlers, `javascript:` links
 * and animations of one. Anything can have written the text on a clipboard; a file's markup goes through `sanitizeSvg`.
 */
export const withoutActiveContent = <T>(entries: T[]): T[] => entries.flatMap((entry) => {
  if (!entry || typeof entry !== 'object') return [entry]
  const { element, attr, children } = entry as { element?: unknown, attr?: Record<string, unknown>, children?: unknown[] }
  const name = String(element ?? '').split(':').pop() as string
  // (white space and control characters do not stop a `javascript:` URL)
  // eslint-disable-next-line no-control-regex
  const isScriptUrl = (value: unknown): boolean => /^javascript:/i.test(String(value).replace(/[\u0000-\u0020]/g, ''))
  if (ACTIVE_ELEMENTS.has(name.toLowerCase()) || (/^(set|animate)/i.test(name) && /href$/i.test(String(attr?.attributeName ?? '')))) return []
  const kept = Object.entries(attr ?? {}).filter(([key, value]) => !/^on/i.test(key) && !(/(^|:)(href|src|action|formaction)$/i.test(key) && isScriptUrl(value)))
  return [{ ...entry, ...(attr ? { attr: Object.fromEntries(kept) } : {}), ...(Array.isArray(children) ? { children: withoutActiveContent(children) } : {}) }]
})

const svgGenericWhiteList: string[] = ['class', 'id', 'display', 'transform', 'style', ...PRESENTATION_ATTRIBUTES]
const svgWhiteList_: Record<string, string[]> = {
  // SVG Elements
  a: ['clip-path', 'clip-rule', 'fill', 'fill-opacity', 'fill-rule', 'filter', 'href', 'mask', 'opacity', 'stroke', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'stroke-opacity', 'stroke-width', 'systemLanguage', 'xlink:href', 'xlink:title'],
  circle: ['clip-path', 'clip-rule', 'cx', 'cy', 'enable-background', 'fill', 'fill-opacity', 'fill-rule', 'filter', 'mask', 'opacity', 'r', 'requiredFeatures', 'stroke', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'stroke-opacity', 'stroke-width', 'systemLanguage'],
  clipPath: ['clipPathUnits'],
  defs: [],
  desc: [],
  ellipse: ['clip-path', 'clip-rule', 'cx', 'cy', 'fill', 'fill-opacity', 'fill-rule', 'filter', 'mask', 'opacity', 'requiredFeatures', 'rx', 'ry', 'stroke', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'stroke-opacity', 'stroke-width', 'systemLanguage'],
  feBlend: ['in', 'in2'],
  feColorMatrix: ['in', 'type', 'value', 'result', 'values'],
  feComposite: ['in', 'operator', 'result', 'in2'],
  feFlood: ['flood-color', 'in', 'result', 'flood-opacity'],
  feGaussianBlur: ['color-interpolation-filters', 'in', 'requiredFeatures', 'stdDeviation', 'result'],
  feMerge: ['result'],
  feMergeNode: ['in'],
  feMorphology: ['in', 'operator', 'radius', 'result'],
  feDropShadow: ['dx', 'dy', 'stdDeviation', 'flood-color', 'flood-opacity', 'in', 'result'],
  feOffset: ['dx', 'in', 'dy', 'result'],
  filter: ['color-interpolation-filters', 'filterRes', 'filterUnits', 'height', 'href', 'primitiveUnits', 'requiredFeatures', 'width', 'x', 'xlink:href', 'y'],
  foreignObject: ['font-size', 'height', 'opacity', 'requiredFeatures', 'width', 'x', 'y'],
  g: [...FONT_ATTRIBUTES, 'clip-path', 'clip-rule', 'fill', 'fill-opacity', 'fill-rule', 'filter', 'mask', 'opacity', 'requiredFeatures', 'stroke', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'stroke-opacity', 'stroke-width', 'systemLanguage', 'text-anchor'],
  image: [
    'clip-path', 'clip-rule', 'filter', 'height', 'mask', 'opacity',
    'preserveAspectRatio', 'requiredFeatures', 'systemLanguage', 'viewBox',
    'width', 'x', 'href', 'xlink:href', 'xlink:title', 'y'
  ],
  line: ['clip-path', 'clip-rule', 'fill', 'fill-opacity', 'fill-rule', 'filter', 'marker-end', 'marker-mid', 'marker-start', 'mask', 'opacity', 'requiredFeatures', 'stroke', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'stroke-opacity', 'stroke-width', 'systemLanguage', 'x1', 'x2', 'y1', 'y2', 'se:bind-start', 'se:bind-end'],
  linearGradient: ['gradientTransform', 'gradientUnits', 'requiredFeatures', 'spreadMethod', 'systemLanguage', 'x1', 'x2', 'href', 'xlink:href', 'y1', 'y2'],
  marker: ['markerHeight', 'markerUnits', 'markerWidth', 'orient', 'preserveAspectRatio', 'refX', 'refY', 'se_type', 'systemLanguage', 'viewBox'],
  mask: ['height', 'mask-type', 'maskContentUnits', 'maskUnits', 'width', 'x', 'y'],
  metadata: [],
  path: ['clip-path', 'clip-rule', 'd', 'enable-background', 'fill', 'fill-opacity', 'fill-rule', 'filter', 'marker-end', 'marker-mid', 'marker-start', 'mask', 'opacity', 'requiredFeatures', 'stroke', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'stroke-opacity', 'stroke-width', 'systemLanguage'],
  pattern: ['height', 'patternContentUnits', 'patternTransform', 'patternUnits', 'requiredFeatures', 'systemLanguage', 'viewBox', 'width', 'x', 'href', 'xlink:href', 'y'],
  polygon: ['clip-path', 'clip-rule', 'fill', 'fill-opacity', 'fill-rule', 'filter', 'marker-end', 'marker-mid', 'marker-start', 'mask', 'opacity', 'points', 'requiredFeatures', 'stroke', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'stroke-opacity', 'stroke-width', 'systemLanguage', 'sides', 'shape', 'edge', 'point', 'starRadiusMultiplier', 'r', 'radialshift', 'r2', 'orient', 'cx', 'cy'],
  polyline: ['clip-path', 'clip-rule', 'fill', 'fill-opacity', 'fill-rule', 'filter', 'marker-end', 'marker-mid', 'marker-start', 'mask', 'opacity', 'points', 'requiredFeatures', 'stroke', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'stroke-opacity', 'stroke-width', 'systemLanguage', 'se:connector'],
  radialGradient: ['cx', 'cy', 'fx', 'fy', 'gradientTransform', 'gradientUnits', 'r', 'requiredFeatures', 'spreadMethod', 'systemLanguage', 'href', 'xlink:href'],
  rect: ['clip-path', 'clip-rule', 'fill', 'fill-opacity', 'fill-rule', 'filter', 'height', 'mask', 'opacity', 'requiredFeatures', 'rx', 'ry', 'stroke', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'stroke-opacity', 'stroke-width', 'systemLanguage', 'width', 'x', 'y'],
  stop: ['offset', 'requiredFeatures', 'stop-opacity', 'systemLanguage', 'stop-color', 'gradientUnits', 'gradientTransform'],
  style: ['type'],
  svg: ['clip-path', 'clip-rule', 'enable-background', 'filter', 'height', 'mask', 'preserveAspectRatio', 'requiredFeatures', 'systemLanguage', 'version', 'viewBox', 'width', 'x', 'xmlns', 'xmlns:se', 'xmlns:xlink', 'xmlns:oi', 'oi:animations', 'y', 'stroke-linejoin', 'fill-rule', 'aria-label', 'stroke-width', 'fill-rule', 'xml:space'],
  switch: ['requiredFeatures', 'systemLanguage'],
  symbol: [...FONT_ATTRIBUTES, 'fill', 'fill-opacity', 'fill-rule', 'filter', 'opacity', 'overflow', 'preserveAspectRatio', 'requiredFeatures', 'stroke', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'stroke-opacity', 'stroke-width', 'systemLanguage', 'viewBox', 'width', 'height'],
  text: [...FONT_ATTRIBUTES, 'baseline-shift', 'clip-path', 'clip-rule', 'dominant-baseline', 'fill', 'fill-opacity', 'fill-rule', 'filter', 'mask', 'opacity', 'requiredFeatures', 'stroke', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'stroke-opacity', 'stroke-width', 'systemLanguage', 'text-anchor', 'letter-spacing', 'word-spacing', 'text-decoration', 'textLength', 'lengthAdjust', 'x', 'xml:space', 'y'],
  textPath: ['dominant-baseline', 'href', 'method', 'requiredFeatures', 'spacing', 'startOffset', 'systemLanguage', 'xlink:href'],
  title: [],
  tspan: [...FONT_ATTRIBUTES, 'baseline-shift', 'clip-path', 'clip-rule', 'dx', 'dy', 'dominant-baseline', 'fill', 'fill-opacity', 'fill-rule', 'filter', 'mask', 'opacity', 'requiredFeatures', 'rotate', 'stroke', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'stroke-opacity', 'stroke-width', 'systemLanguage', 'text-anchor', 'textLength', 'x', 'xml:space', 'y'],
  use: ['clip-path', 'clip-rule', 'fill', 'fill-opacity', 'fill-rule', 'filter', 'height', 'href', 'mask', 'stroke', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'stroke-opacity', 'stroke-width', 'width', 'x', 'xlink:href', 'y', 'overflow'],
  // Filter Primitives
  feComponentTransfer: ['in', 'result'],
  feFuncR: ['type', 'tableValues', 'slope', 'intercept', 'amplitude', 'exponent', 'offset'],
  feFuncG: ['type', 'tableValues', 'slope', 'intercept', 'amplitude', 'exponent', 'offset'],
  feFuncB: ['type', 'tableValues', 'slope', 'intercept', 'amplitude', 'exponent', 'offset'],
  feFuncA: ['type', 'tableValues', 'slope', 'intercept', 'amplitude', 'exponent', 'offset'],
  feConvolveMatrix: ['in', 'order', 'kernelMatrix', 'divisor', 'bias', 'targetX', 'targetY', 'edgeMode', 'kernelUnitLength', 'preserveAlpha'],
  feDiffuseLighting: ['in', 'surfaceScale', 'diffuseConstant', 'kernelUnitLength', 'lighting-color'],
  feSpecularLighting: ['in', 'surfaceScale', 'specularConstant', 'specularExponent', 'kernelUnitLength', 'lighting-color'],
  feDisplacementMap: ['in', 'in2', 'scale', 'xChannelSelector', 'yChannelSelector'],
  feTurbulence: ['baseFrequency', 'numOctaves', 'result', 'seed', 'stitchTiles', 'type'],
  feTile: ['in'],

  // MathML Elements
  annotation: ['encoding'],
  'annotation-xml': ['encoding'],
  maction: ['actiontype', 'other', 'selection'],
  math: ['xmlns'],
  menclose: ['notation'],
  merror: [],
  mfrac: ['linethickness'],
  mi: ['mathvariant'],
  mmultiscripts: [],
  mn: [],
  mo: ['fence', 'lspace', 'maxsize', 'minsize', 'rspace', 'stretchy'],
  mover: [],
  mpadded: ['lspace', 'width', 'height', 'depth', 'voffset'],
  mphantom: [],
  mprescripts: [],
  mroot: [],
  mrow: ['href', 'xlink:href', 'xlink:type', 'xmlns:xlink'],
  mspace: ['depth', 'height', 'width'],
  msqrt: [],
  mstyle: ['displaystyle', 'mathbackground', 'mathcolor', 'mathvariant', 'scriptlevel'],
  msub: [],
  msubsup: [],
  msup: [],
  mtable: ['align', 'columnalign', 'columnlines', 'columnspacing', 'displaystyle', 'equalcolumns', 'equalrows', 'frame', 'rowalign', 'rowlines', 'rowspacing', 'width'],
  mtd: ['columnalign', 'columnspan', 'rowalign', 'rowspan'],
  mtext: [],
  mtr: ['columnalign', 'rowalign'],
  munder: [],
  munderover: [],
  none: [],
  semantics: [],

  // HTML Elements for use in a foreignObject
  div: [],
  p: [],
  li: [],
  pre: [],
  ol: [],
  ul: [],
  span: [],
  hr: [],
  br: [],
  h1: [],
  h2: [],
  h3: [],
  h4: [],
  h5: [],
  h6: []
}

// add generic attributes to all elements of the whitelist
for (const [element, attrs] of Object.entries(svgWhiteList_)) {
  svgWhiteList_[element] = [...attrs, ...svgGenericWhiteList]
}

// Produce a Namespace-aware version of svgWhitelist
const svgWhiteListNS_: Record<string, Record<string, string | null>> = {}
for (const [elt, atts] of Object.entries(svgWhiteList_)) {
  const attNS: Record<string, string | null> = {}
  for (const att of atts) {
    if (att.includes(':')) {
      const [prefix, localName] = att.split(':')
      attNS[localName] = NS[prefix.toUpperCase() as keyof typeof NS]
    } else {
      attNS[att] = att === 'xmlns' ? NS.XMLNS : null
    }
  }
  svgWhiteListNS_[elt] = attNS
}

/** Attributes outside SVG's own vocabulary that are data about the drawing, kept as they are. */
const isDataAttribute = (name: string): boolean => name.startsWith('aria-') || ['role', 'tabindex', 'lang', 'xml:lang'].includes(name)

/**
 * Keep another app's element (or what stands in `<metadata>`) as data. Nothing in it may be SVG, HTML or MathML: a
 * `<script>` there runs like any other.
 */
const sanitizeForeign = (node: Element, report?: LoadReport): void => {
  if ([NS.SVG, NS.HTML, NS.MATH].some(ns => ns === node.namespaceURI)) {
    report?.add('element', node.nodeName)
    node.remove()
    return
  }
  for (const attr of Array.from(node.attributes)) {
    const active = attr.namespaceURI ? !isForeignNS(attr.namespaceURI) && ![NS.XML, NS.XMLNS].some(ns => ns === attr.namespaceURI) : /^on/i.test(attr.name)
    if (active) {
      report?.add('attribute', attr.name)
      node.removeAttributeNode(attr)
    }
  }
  for (const child of Array.from(node.children)) sanitizeForeign(child, report)
}

/**
 * The declarations of a `style` attribute as CSS applies them: comments dropped, a `;` or `:` inside quotes or
 * parentheses part of the value, and the last declaration of a property winning unless an earlier one is `!important`.
 */
const cascadedStyle = (style: string): Map<string, string> => {
  const won = new Map<string, { value: string, important: boolean }>()
  const css = style.replace(/("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|\/\*[\s\S]*?(?:\*\/|$)/g, (_, quoted?: string) => quoted ?? ' ')
  for (const part of css.match(/(?:"[^"]*"|'[^']*'|\([^)]*\)|[^;])+/g) ?? []) {
    const colon = part.indexOf(':')
    const name = (colon < 0 ? part : part.slice(0, colon)).trim()
    const raw = colon < 0 ? '' : part.slice(colon + 1).trim()
    // an attribute has no priority: `fill: #fff !important` is `fill="#fff"` (kept, the value is invalid and paints black)
    const value = raw.replace(/\s*!\s*important$/i, '')
    const important = value !== raw
    if (name && (important || !won.get(name)?.important)) won.set(name, { value, important })
  }
  return new Map(Array.from(won, ([name, { value }]) => [name, value]))
}

/**
 * Sanitizes the input node and its children.
 * It only keeps what is allowed from our whitelist defined above.
 * @param node - The DOM element to be checked (we'll also check its children) or text node to be cleaned up
 * @param report - Where to record what is dropped
 */
export const sanitizeSvg = (node: Element, report?: LoadReport): void => {
  // Cleanup text nodes
  if (node.nodeType === 3) { // 3 === TEXT_NODE
    // inside a <text> white space is content: the whole text is normalized at once, below. In a <foreignObject>'s HTML it
    // is content too (`Hello <span>big</span> world`), and stays as the file has it
    if (node.parentElement?.closest('text, foreignObject')) return
    // Trim whitespace
    node.nodeValue = (node.nodeValue as string).trim()
    // Remove if empty
    if (!node.nodeValue.length) {
      node.remove()
    }
  }

  // We only care about element nodes.
  // Automatically return for all non-element nodes, such as comments, etc.
  if (node.nodeType !== 1) { // 1 == ELEMENT_NODE
    return
  }

  const doc = node.ownerDocument
  const parent = node.parentNode
  // can parent ever be null here?  I think the root node's parent is the document...
  if (!doc || !parent) {
    return
  }

  const allowedAttrs = svgWhiteList_[node.nodeName]
  const allowedAttrsNS = svgWhiteListNS_[node.nodeName]
  // if this element is supported, sanitize it
  if (typeof allowedAttrs !== 'undefined') {
    const seAttrs: Array<[string, string, string | null]> = []
    // what the `style`'s CSS `transform` asks of the attributes, done after the walk over them
    let cssOnly: string[] = []
    let flatTransform: string | null = null
    // browsers read `transform-box` from CSS only: an attribute of that name draws nothing, and must not be folded
    node.removeAttribute('transform-box')
    let i = node.attributes.length
    while (i--) {
      // if the attribute is not in our whitelist, then remove it
      const attr = node.attributes.item(i) as Attr
      const attrName = attr.nodeName
      const attrLocalName = attr.localName
      const attrNsURI = attr.namespaceURI
      // Check that an attribute with the correct localName in the correct namespace is on
      // our whitelist or is a namespace declaration for one of our allowed namespaces
      if (attrNsURI !== allowedAttrsNS[attrLocalName] && attrNsURI !== NS.XMLNS &&
       !(attrNsURI === NS.XMLNS && REVERSE_NS[attr.value])) {
        // Special case: allow href attribute even without namespace if it's in the whitelist
        const isHrefAttribute = (attrLocalName === 'href' && allowedAttrs.includes('href'))
        if (!isHrefAttribute) {
          // Bypassing the whitelist to allow se: and oi: prefixes
          // We can add specific namepaces on demand for now.
          // Is there a more appropriate way to do this?
          if (isForeignNS(attrNsURI) || isDataAttribute(attrName)) {
            // stays where it is, as it is
          } else if (attrName.startsWith('se:') || attrName.startsWith('oi:') || attrName.startsWith('data-')) {
            // We should bypass the namespace aswell
            const seAttrNS = (attrName.startsWith('se:')) ? NS.SE : ((attrName.startsWith('oi:')) ? NS.OI : null)
            seAttrs.push([attrName, attr.value, seAttrNS])
          } else {
            warn(`attribute ${attrName} in element ${node.nodeName} not in whitelist is removed: ${node.outerHTML}`, null, 'sanitize')
            node.removeAttributeNS(attrNsURI, attrLocalName)
            report?.add('attribute', attrName)
          }
        }
      }

      // For the style attribute, rewrite it in terms of XML presentational attributes
      if (attrName === 'style') {
        // the base of a paint-layers wrapper whose stroke a generated layer draws hides its own with `style="stroke: none"`
        // while `stroke` keeps the real colour (core/paint-layers.ts): the rewrite below would overwrite that colour
        const hiddenStroke = node.hasAttribute('stroke') && node.getAttribute('stroke') !== 'none' && !node.hasAttribute('se:layer') &&
          node.parentElement?.hasAttribute('se:layers') === true && /(^|;)\s*stroke\s*:\s*none\s*(;|$)/.test(attr.value)
        const declared = cascadedStyle(attr.value)
        // A CSS `transform` overrides the attribute. A flat one is restated in the attribute's syntax; one it cannot say
        // (text perspective's 3D turn, a relative unit) stays CSS, with what places it, and the attribute is not touched.
        const transform = declared.get('transform')
        // (not the root's: a transform on the editor's content root would move the drawing under its own overlays)
        const canTransform = allowedAttrs.includes('transform') && node.parentNode !== doc
        const flat = transform && canTransform ? cssTransformToAttr(transform) : null
        cssOnly = []
        if (transform && flat === null && canTransform) {
          for (const name of CSS_TRANSFORM) {
            const value = declared.get(name) ?? (name === 'transform-origin' ? node.getAttribute(name) : null)
            if (value) cssOnly.push(`${name}: ${value}`)
          }
        }
        for (const [name, value] of declared) {
          // Now check that this attribute is supported
          if (name === 'transform') {
            if (flat !== null) flatTransform = flat
          } else if (value && allowedAttrs.includes(name) && !(hiddenStroke && name === 'stroke') && !(cssOnly.length && CSS_TRANSFORM.includes(name))) {
            node.setAttribute(name, value)
          }
        }
        // what has no attribute form stays CSS: a blend mode, a group's isolation (core/transparency.ts)
        const css = keptStyleDeclarations(Array.from(declared, ([name, value]) => `${name}: ${value}`).join('; '), node.nodeName)
        for (const name of declared.keys()) {
          // a vendor's own properties (`-inkscape-…`) change nothing outside its app
          // (and the root's own isolation is written again by every save)
          const regenerated = name === 'isolation' && node.parentNode === doc
          const moved = cssOnly.length && CSS_TRANSFORM.includes(name)
          if (!name.startsWith('-') && !regenerated && !moved && !allowedAttrs.includes(name) && !css.includes(name)) report?.add('attribute', name)
        }
        const kept = [css, ...cssOnly, hiddenStroke ? 'stroke: none' : ''].filter(Boolean).join('; ')
        if (kept) node.setAttribute('style', kept)
        else node.removeAttribute('style')
      }
    }

    restatePercentOpacity(node) // after the style, which may have written one

    if (flatTransform) node.setAttribute('transform', flatTransform)
    else if (flatTransform === '') node.removeAttribute('transform') // `transform: none`
    // left as attributes, the load would fold them into the attribute the CSS overrides
    if (cssOnly.length) for (const name of ['transform-origin', 'transform-box']) node.removeAttribute(name)

    // If legacy xlink:href is present but href is missing, mirror it to href for modern browsers
    const xlinkHref = node.getAttributeNS(NS.XLINK, 'href')
    if (xlinkHref) {
      // a plain `href` wins over the legacy one, as every SVG 2 viewer reads it
      if (!node.hasAttribute('href')) node.setAttribute('href', xlinkHref)
      node.removeAttributeNS(NS.XLINK, 'href')
    }

    Object.values(seAttrs).forEach(([att, val, ns]) => {
      node.setAttributeNS(ns, att, val)
    })

    // for some elements that have a xlink:href or href, ensure the URI refers to a local element
    // (but not for links and other elements where external hrefs are allowed)
    const href = getHref(node)
    if (href &&
      ['filter', 'linearGradient', 'pattern',
        'radialGradient', 'textPath', 'use'].includes(node.nodeName) && href[0] !== '#') {
      // remove the attribute (but keep the element)
      setHref(node, '')
      warn(`attribute href in element ${node.nodeName} pointing to a non-local reference (${href}) is removed: ${node.outerHTML}`, null, 'sanitize')
      node.removeAttributeNS(NS.XLINK, 'href')
      node.removeAttribute('href')
      report?.add('reference', node.nodeName)
    }

    // Safari crashes on a <use> without a xlink:href, so we just remove the node here
    if (node.nodeName === 'use' && !getHref(node)) {
      warn(`element ${node.nodeName} without a xlink:href or href is removed: ${node.outerHTML}`, null, 'sanitize')
      report?.add('element', node.nodeName)
      node.remove()
      return
    }
    // if the element has attributes pointing to a non-local reference,
    // need to remove the attribute
    ['clip-path', 'fill', 'filter', 'marker-end', 'marker-mid', 'marker-start', 'mask', 'stroke'].forEach((attr) => {
      let val = node.getAttribute(attr)
      if (val) {
        // `url( #id )` is the same local reference as `url(#id)`, the one form every reader of a reference knows
        const local = val.replace(/^url\(\s*(["']?)\s*(#[^"')\s]+)\s*\1\s*\)/, (url, _quote, id: string) => /\s/.test(url) ? `url(${id})` : url)
        if (local !== val) node.setAttribute(attr, val = local)
        val = getUrlFromAttr(val)
        // simply check for first character being a '#'
        if (val && val[0] !== '#') {
          node.setAttribute(attr, '')
          warn(`attribute ${attr} in element ${node.nodeName} pointing to a non-local reference (${val}) is removed: ${node.outerHTML}`, null, 'sanitize')
          node.removeAttribute(attr)
          report?.add('reference', node.nodeName)
        }
      }
    })

    if (node.nodeName === 'metadata') {
      for (const child of Array.from(node.children)) sanitizeForeign(child, report)
      return
    }
    // recurse to children
    i = node.childNodes.length
    while (i--) { sanitizeSvg(node.childNodes.item(i) as Element, report) }
    if (node.localName === 'text') normalizeTextSpace(node)
  // another app's own element, under its prefix
  } else if (node.prefix && isForeignNS(node.namespaceURI)) {
    sanitizeForeign(node, report)
  // else (element not supported), remove it
  } else {
    // remove all children from this node and insert them before this node
    // TODO: in the case of animation elements this will hardly ever be correct
    warn(`element ${node.nodeName} not supported is removed: ${node.outerHTML}`, null, 'sanitize')
    report?.add('element', node.nodeName)
    // its text goes with it unless it lands where text is drawn or read: loose in a group it is invisible junk every save
    // keeps, and a script's source is never text
    const keepsText = node.localName !== 'script' && Boolean((parent as Element).closest?.('text, title, desc, foreignObject'))
    const children: Node[] = []
    while (node.hasChildNodes()) {
      const child = node.firstChild as ChildNode
      if (!keepsText && (child.nodeType === 3 || child.nodeType === 4)) child.remove() // text, CDATA
      else children.push(parent.insertBefore(child, node))
    }

    // remove this node from the document altogether
    node.remove()

    // call sanitizeSvg on each of those children
    let i = children.length
    while (i--) { sanitizeSvg(children[i] as Element, report) }
  }
}
