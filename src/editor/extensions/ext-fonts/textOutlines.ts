/**
 * Text to outlines: the glyph shapes of a `<text>` as plain `<path>` data, placed where the browser drew each run. The
 * browser gives the position of every character (`getStartPositionOfChar`), so leading, columns, indents, anchors, baseline
 * shifts and text on a path all come out as they were drawn; the font file (read with fontkit) gives the shapes and does the
 * shaping (ligatures, kerning, OpenType features, variable axes). The runs of one paint become one compound path.
 *
 * Pure of the editor: the font comes from a callback, so the geometry is unit-tested with a stub font. Not covered:
 * right-to-left text (the browser's start position of a run is its right edge), text decorations, and a text in a pattern.
 * @module textOutlines
 * @license MIT
 */

import { blendModeOf } from '@svgedit/svgcanvas/core/transparency.ts'

/** The part of a fontkit `Font` the outliner uses. */
export interface OutlineFont {
  unitsPerEm: number
  variationAxes?: Record<string, unknown>
  getVariation?: (settings: Record<string, number>) => OutlineFont
  layout: (text: string, features?: Record<string, boolean>, script?: string | null, language?: string | null, direction?: string | null) => {
    glyphs: Array<{ path: { commands: Array<{ command: string, args: number[] }> }, codePoints: number[] }>
    positions: Array<{ xAdvance: number, yAdvance: number, xOffset: number, yOffset: number }>
  }
}

/** What a family is asked for: the font file is picked by family, weight and slant. */
export interface FontQuery { family: string, weight: number, italic: boolean }

export type OutlineJson = { element: string, attr: Record<string, string>, children?: OutlineJson[] }

export type OutlineResult = { json: OutlineJson } | { error: string }

// (the range ends before U+FEFF, the byte-order mark, which the linter reads as stray whitespace)
const RTL = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFE]/

const round = (n: number): number => Math.round(n * 100) / 100

const toHex = (c: string): string => {
  const m = /^rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)/.exec(c)
  if (!m) return c
  return '#' + [m[1], m[2], m[3]].map((v) => Number(v).toString(16).padStart(2, '0')).join('')
}

const paintOf = (cs: CSSStyleDeclaration): Record<string, string> => {
  const attr: Record<string, string> = {}
  const fill = cs.fill || 'rgb(0, 0, 0)'
  attr.fill = fill === 'none' ? 'none' : toHex(fill.replace(/url\("?([^")]*)"?\)/, 'url($1)'))
  if (cs.stroke && cs.stroke !== 'none') {
    attr.stroke = toHex(cs.stroke.replace(/url\("?([^")]*)"?\)/, 'url($1)'))
    attr['stroke-width'] = String(round(Number.parseFloat(cs.strokeWidth) || 1))
    if (cs.strokeLinejoin && cs.strokeLinejoin !== 'miter') attr['stroke-linejoin'] = cs.strokeLinejoin
    if (cs.strokeLinecap && cs.strokeLinecap !== 'butt') attr['stroke-linecap'] = cs.strokeLinecap
    if (cs.paintOrder && cs.paintOrder !== 'normal') attr['paint-order'] = cs.paintOrder
  }
  if (cs.fillOpacity && Number(cs.fillOpacity) !== 1) attr['fill-opacity'] = cs.fillOpacity
  if (cs.strokeOpacity && Number(cs.strokeOpacity) !== 1 && attr.stroke) attr['stroke-opacity'] = cs.strokeOpacity
  return attr
}

/** The palette links of a run's paints: each is the link of the element, up to the text, that names that paint. */
const swatchesOf = (run: Element, text: Element, attr: Record<string, string>): Record<string, string> => {
  const links: Record<string, string> = {}
  for (const prop of ['fill', 'stroke']) {
    let owner = run
    while (owner !== text && !owner.hasAttribute(prop)) owner = owner.parentElement as Element
    const id = owner.getAttribute(`se:${prop}-swatch`)
    if (id && attr[prop] && attr[prop] !== 'none') links[`se:${prop}-swatch`] = id
  }
  return links
}

const featuresOf = (cs: CSSStyleDeclaration): Record<string, boolean> => {
  const out: Record<string, boolean> = {}
  const caps = cs.fontVariantCaps
  if (caps === 'small-caps' || caps === 'all-small-caps') out.smcp = true
  if (caps === 'all-small-caps') out.c2sc = true
  for (const m of (cs.fontFeatureSettings || '').matchAll(/["'](\w{4})["']\s*(on|off|\d+)?/g)) {
    out[m[1]] = !(m[2] === 'off' || m[2] === '0')
  }
  return out
}

const variationsOf = (cs: CSSStyleDeclaration, font: OutlineFont): Record<string, number> => {
  const out: Record<string, number> = {}
  if (font.variationAxes?.wght) out.wght = Number.parseFloat(cs.fontWeight) || 400
  for (const m of (cs.fontVariationSettings || '').matchAll(/["'](\w{4})["']\s*(-?[\d.]+)/g)) out[m[1]] = Number(m[2])
  return out
}

/** The path data of a glyph under the matrix (a b c d e f), rounded. */
const glyphD = (commands: Array<{ command: string, args: number[] }>, m: number[]): string => {
  const [a, b, c, d, e, f] = m
  const pt = (x: number, y: number): string => `${round(a * x + c * y + e)},${round(b * x + d * y + f)}`
  let out = ''
  for (const { command, args } of commands) {
    if (command === 'moveTo') out += `M${pt(args[0], args[1])}`
    else if (command === 'lineTo') out += `L${pt(args[0], args[1])}`
    else if (command === 'quadraticCurveTo') out += `Q${pt(args[0], args[1])} ${pt(args[2], args[3])}`
    else if (command === 'bezierCurveTo') out += `C${pt(args[0], args[1])} ${pt(args[2], args[3])} ${pt(args[4], args[5])}`
    else if (command === 'closePath') out += 'Z'
  }
  return out
}

const WRAPPER_ATTRS = ['transform', 'opacity', 'filter', 'clip-path', 'mask']

/**
 * The outlines of `text`.
 * @param text - A `<text>` in the drawing (laid out: the browser's character positions are read)
 * @param fontFor - The font file for a family (`null` when it is not available)
 * @returns The element that replaces the text (one `<path>`, or a `<g>` of them when the runs have different paint), or why not
 */
export const outlineText = (text: SVGTextContentElement, fontFor: (query: FontQuery) => OutlineFont | null): OutlineResult => {
  const onPath = text.getElementsByTagName('textPath').length > 0
  const groups = new Map<string, { attr: Record<string, string>, d: string }>()
  const missing = new Set<string>()
  let index = 0

  const place = (node: Text): void => {
    const start = index
    index += node.data.length
    const el = node.parentElement
    if (!el || !node.data.trim()) return
    if (RTL.test(node.data)) { missing.add('\u0000rtl'); return }
    const cs = getComputedStyle(el)
    const size = Number.parseFloat(cs.fontSize) || 16
    const family = (cs.fontFamily.split(',').map((f) => f.trim().replace(/^['"]|['"]$/g, ''))[0]) || ''
    const base = fontFor({ family, weight: Number.parseFloat(cs.fontWeight) || 400, italic: cs.fontStyle !== 'normal' })
    if (!base) { missing.add(family); return }
    const variation = variationsOf(cs, base)
    const font = Object.keys(variation).length && base.getVariation ? base.getVariation(variation) : base
    const features = featuresOf(cs)
    const scale = size / font.unitsPerEm
    const letter = cs.letterSpacing === 'normal' ? 0 : Number.parseFloat(cs.letterSpacing) || 0
    const word = cs.wordSpacing === 'normal' ? 0 : Number.parseFloat(cs.wordSpacing) || 0
    const upper = cs.textTransform === 'uppercase'
    const painted = paintOf(cs)
    const attr = { ...painted, ...swatchesOf(el, text, painted) }
    const key = JSON.stringify(attr)
    const entry = groups.get(key) ?? { attr, d: '' }
    groups.set(key, entry)

    // Each piece is laid out whole (ligatures, kerning), starting where the browser drew its first character; on a path each
    // character is placed and turned by the browser's own answer.
    const pieces = onPath ? Array.from(node.data, (ch, i) => ({ s: upper ? ch.toUpperCase() : ch, at: start + i })) : [{ s: upper ? node.data.toUpperCase() : node.data, at: start }]
    for (const piece of pieces) {
      let origin: DOMPoint
      let rotation = 0
      try {
        origin = text.getStartPositionOfChar(piece.at)
        if (onPath) rotation = (text.getRotationOfChar(piece.at) * Math.PI) / 180
      } catch { continue }
      const run = font.layout(piece.s, features, null, null, 'ltr')
      const cos = Math.cos(rotation)
      const sin = Math.sin(rotation)
      let pen = 0
      run.glyphs.forEach((glyph, i) => {
        const pos = run.positions[i]
        const px = pen + pos.xOffset * scale
        const py = -pos.yOffset * scale
        // pen offsets turn with the character; the glyph's own matrix is the browser's rotation times (scale, -scale)
        const e = origin.x + px * cos - py * sin
        const f = origin.y + px * sin + py * cos
        entry.d += glyphD(glyph.path.commands, [scale * cos, scale * sin, scale * sin, -scale * cos, e, f])
        pen += pos.xAdvance * scale + letter + (glyph.codePoints[0] === 0x20 ? word : 0)
      })
    }
  }

  const walk = (node: Node): void => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === 3) place(child as Text)
      else if (child.nodeType === 1) walk(child)
    }
  }
  walk(text)

  if (missing.has('\u0000rtl')) return { error: 'Right-to-left text cannot be turned into outlines yet.' }
  if (missing.size) return { error: `Outlines need the font file, and "${[...missing].join('", "')}" is not available to the editor. Pick a font from the font library (it is saved with the drawing) or an installed font, then try again.` }
  const paths = [...groups.values()].filter((g) => g.d)
  if (!paths.length) return { error: 'The text has no shapes to outline.' }

  const wrapper: Record<string, string> = {}
  for (const name of WRAPPER_ATTRS) {
    const v = text.getAttribute(name)
    if (v !== null) wrapper[name] = v
  }
  // a blend mode is a `style` declaration, not an attribute (core/transparency.ts)
  const mode = blendModeOf(text)
  if (mode !== 'normal') wrapper.style = `mix-blend-mode: ${mode}`
  if (text.id) wrapper.id = text.id
  if (paths.length === 1) return { json: { element: 'path', attr: { ...wrapper, ...paths[0].attr, d: paths[0].d } } }
  return { json: { element: 'g', attr: wrapper, children: paths.map((p) => ({ element: 'path', attr: { ...p.attr, d: p.d } })) } }
}
