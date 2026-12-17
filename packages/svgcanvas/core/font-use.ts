/**
 * Which fonts a drawing's texts ask for, and whether this machine can draw them: the list the exporter embeds from and the
 * "font is not installed" warning reads. Pure functions of a root element; the only global they read is `document.fonts`
 * and a scratch canvas for measuring.
 * @module font-use
 * @license MIT
 */

/** CSS generic families (and the editor's own generic-ish names): always available, never embedded. */
const GENERIC = new Set([
  'serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'ui-serif', 'ui-sans-serif', 'ui-monospace', 'ui-rounded',
  'math', 'emoji', 'fangsong', 'inherit', 'initial', 'unset'
])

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
