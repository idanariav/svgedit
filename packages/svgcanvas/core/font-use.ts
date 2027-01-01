/**
 * Which fonts a drawing's texts ask for, and whether this machine can draw them: the list the exporter embeds from and the
 * "font is not installed" warning reads, and their `@font-face` rules in an exported file. Functions of a root element; the
 * only global they read is `document.fonts` and a scratch canvas for measuring.
 * @module font-use
 * @license MIT
 */

import { NS } from './namespaces.ts'

/** CSS generic families (and the editor's own generic-ish names): always available, never embedded. */
const GENERIC = new Set([
  'serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'ui-serif', 'ui-sans-serif', 'ui-monospace', 'ui-rounded',
  'math', 'emoji', 'fangsong', 'inherit', 'initial', 'unset'
])

/** A word CSS reads as an identifier, so a family made of such words needs no quotes. One led by a digit is not. */
const CSS_IDENT = /^(?:--|-?(?![\d-])[\w\u0080-\uffff])[\w\u0080-\uffff-]*$/

/**
 * A `font-family` value CSS accepts: a family whose name it cannot read unquoted (`Press Start 2P`, `Exo 2`) is quoted,
 * without which the browser drops the whole declaration and draws the text in the inherited font. A value that is already
 * valid comes back as it was written, and so does one holding more than names (`var()`, escapes, `!important`, …).
 */
export const cssFontFamily = (value: string): string => {
  if (/[^\p{L}\p{M}\p{N} _,'"-]/u.test(value)) return value
  let quoted = false
  const parts = (value.match(/(?:"[^"]*"|'[^']*'|[^,])+/g) ?? []).map((part) => {
    const family = part.trim()
    if (!family || /^(?:"[^"]*"|'[^']*')$/.test(family) || family.split(/\s+/).every((word) => CSS_IDENT.test(word))) return family
    quoted = true
    const mark = family.includes("'") ? '"' : "'"
    return `${mark}${family.split(mark).join('')}${mark}`
  })
  return quoted ? parts.join(', ') : value
}

/**
 * An `@font-face` rule as the exporter writes it (`fontFaceRule`), its family captured; also one written with a name CSS
 * cannot read, before it was quoted. `&#x27;` is a quote in a saved file's text.
 */
export const EMBEDDED_FACE_RE = /@font-face\{font-family:((?:&#x27;|[^;{}])*);font-style:normal;font-weight:normal;src:url\(data:font\/woff2;base64,[A-Za-z0-9+/=]*\);\}/g

/** The `@font-face` rule that embeds a downloaded font in an exported file. No `format()`: nothing in it needs escaping. */
export const fontFaceRule = (family: string, base64: string): string =>
  `@font-face{font-family:${cssFontFamily(family)};font-style:normal;font-weight:normal;src:url(data:font/woff2;base64,${base64});}`

/** Split a `font-family` value into its families, unquoted, in order. */
export const parseFontStack = (value: string): string[] =>
  value.split(',').map((f) => f.trim().replace(/^['"]|['"]$/g, '').trim()).filter(Boolean)

/** The `font-family` stacks of the given texts and runs (each distinct stack once). */
export const stacksOf = (elems: Iterable<Element>): string[][] => {
  const seen = new Set<string>()
  const out: string[][] = []
  for (const el of elems) {
    const value = el.getAttribute('font-family') || (el as SVGElement).style?.fontFamily
    if (!value || seen.has(value)) continue
    seen.add(value)
    const stack = parseFontStack(value)
    if (stack.length) out.push(stack)
  }
  return out
}

/** The `font-family` stacks of every text and run under `root`. */
export const fontStacks = (root: ParentNode): string[][] => stacksOf(root.querySelectorAll('text, tspan'))

/** Whether `family` is a CSS generic name. */
export const isGenericFamily = (family: string): boolean => GENERIC.has(family.toLowerCase())

/** Every non-generic family the texts under `root` name, once each. */
export const usedFontFamilies = (root: ParentNode): string[] =>
  [...new Set(fontStacks(root).flat().filter((f) => !isGenericFamily(f)))]

let scratch: CanvasRenderingContext2D | null | undefined

const widthOf = (family: string, base: string): number => {
  scratch!.font = `72px ${family}, ${base}`
  return scratch!.measureText('mmmmmmmmmmlliWW@#0123456789').width
}

/**
 * Whether the page can draw `family`: a face registered with `document.fonts` (an embedded or downloaded one) or an
 * installed font, found by measuring a string against two different fallbacks (a missing family measures as the fallback in
 * both). Where nothing can be measured (no canvas) it says yes, so a warning never shows on a guess.
 */
export const isFontAvailable = (family: string): boolean => {
  if (isGenericFamily(family)) return true
  try {
    for (const face of document.fonts) {
      if (face.family.replace(/^['"]|['"]$/g, '') === family && face.status === 'loaded') return true
    }
  } catch { /* no FontFaceSet */ }
  if (scratch === undefined) {
    try { scratch = document.createElement('canvas').getContext('2d') } catch { scratch = null }
  }
  if (!scratch) return true
  const quoted = `"${family.replace(/"/g, '')}"`
  // the same width on top of both fallbacks means the fallback was drawn
  return widthOf(quoted, 'monospace') !== widthOf('monospace', 'monospace') || widthOf(quoted, 'serif') !== widthOf('serif', 'serif')
}

/**
 * The families a drawing names that this machine cannot draw. A stack is satisfied by any of its non-generic families, so
 * `"Inter", Helvetica` is only missing when neither is there; the family reported is the stack's first.
 */
export const missingFontsOf = (stacks: string[][]): string[] => {
  const out = new Set<string>()
  for (const stack of stacks) {
    const named = stack.filter((f) => !isGenericFamily(f))
    if (named.length && !named.some(isFontAvailable)) out.add(named[0])
  }
  return [...out]
}

/** The families the texts under `root` name that this machine cannot draw. */
export const missingFonts = (root: ParentNode): string[] => missingFontsOf(fontStacks(root))

/**
 * Put an `@font-face` for every downloaded font the texts under `svgContent` use into its `<defs>`, so the file draws them
 * anywhere. Writes into an export's copy of the drawing only.
 *
 * A file that was exported and opened again already holds the faces of that export. Those of the fonts this machine has
 * are taken out first (and written again, if still used), so a file never grows by a second copy, nor keeps a font no text
 * uses. A face of a font only the file has stays.
 * @param fonts the downloaded fonts: family to base64 woff2
 * @returns the inserted `<style>`, or null if there was nothing to embed
 */
export const embedFonts = (svgContent: SVGSVGElement, fonts: Record<string, string>): SVGStyleElement | null => {
  for (const style of svgContent.querySelectorAll('style')) {
    const css = style.textContent ?? ''
    const kept = css.replace(EMBEDDED_FACE_RE, (rule, family: string) => fonts[parseFontStack(family)[0]] ? '' : rule)
    if (kept === css) continue
    if (kept.trim()) style.textContent = kept
    else style.remove()
  }

  // every family a text or run names, a stack's later entries too (`"Lobster", cursive` embeds Lobster)
  const faces = usedFontFamilies(svgContent).filter((family) => fonts[family]).map((family) => fontFaceRule(family, fonts[family]))
  if (!faces.length) return null

  // find (or create) the <defs> within the given root, not the live document
  let defs = svgContent.getElementsByTagNameNS(NS.SVG, 'defs')[0]
  if (!defs) {
    defs = svgContent.ownerDocument.createElementNS(NS.SVG, 'defs')
    svgContent.insertBefore(defs, svgContent.firstChild)
  }
  const style = svgContent.ownerDocument.createElementNS(NS.SVG, 'style')
  style.setAttribute('type', 'text/css')
  // base64 and CSS punctuation hold nothing XML has to escape, so a text node serializes intact
  style.textContent = faces.join('')
  defs.appendChild(style)
  return style
}
