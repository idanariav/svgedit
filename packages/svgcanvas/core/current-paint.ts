/**
 * The current fill and stroke as paints that outlive the drawing they were picked in: a gradient or pattern is `url(#id)`,
 * a name that only means something while the drawing holds that definition. This keeps the definitions behind it, and puts
 * them back (`use`) when the next thing drawn would name one that is gone: after New or Open, or once a save dropped the
 * definition nothing used any more. Also the one importer of definitions carried from elsewhere (`importDefinitions`).
 *
 * VectorCraft needs no such step: its `Paint` is a value that holds its own stops (`crates/color`), so a new document cannot
 * orphan the current one. An SVG paint is a reference, so the value is kept beside it.
 * @module current-paint
 * @license MIT
 */
import type SvgCanvas from '../svgcanvas.ts'
import { addDefinition } from './model/edit.ts'
import { readDom } from './model-render.ts'
import type { ModelElement } from './model/node.ts'

export type PaintProp = 'fill' | 'stroke'

const PAINT_REF = /url\(\s*["']?#([^"')\s]+)["']?\s*\)/
const PAINT_SERVERS = new Set(['linearGradient', 'radialGradient', 'pattern'])

type Importer = Pick<SvgCanvas, 'getSvgContent' | 'snapshotHistory' | 'getElement' | 'getNextId'>
type Host = Importer & Pick<SvgCanvas, 'getCurShape' | 'setCurShape' | 'getCurrentDrawing' | 'getDOMDocument' | 'getReferencedDefElements'>

/** Whether two definitions draw the same thing, whatever they are called. */
const sameDefinition = (a: Element, b: Element): boolean => {
  const bare = (el: Element) => {
    const copy = el.cloneNode(true) as Element
    const id = copy.getAttributeNode('id')
    if (id) copy.removeAttributeNode(id)
    // a parsed copy declares its namespaces, the drawing's own node does not
    for (const attr of Array.from(copy.attributes)) if (attr.name === 'xmlns' || attr.prefix === 'xmlns') copy.removeAttributeNode(attr)
    return copy
  }
  return bare(a).isEqualNode(bare(b))
}

/**
 * Put `incoming` definitions (detached copies, each after the ones it refers to) into this drawing, reusing one that draws
 * the same; written on the model, so inside a transaction it is part of that step. Returns what each id they came with is called here.
 */
export const importDefinitions = (canvas: Importer, incoming: Element[]): Map<string, string> => {
  const ids = new Map<string, string>()
  const repoint = (def: Element): void => {
    for (const node of [def, ...Array.from(def.querySelectorAll('*'))]) {
      for (const attr of Array.from(node.attributes)) {
        const url = PAINT_REF.exec(attr.value)?.[1]
        const href = attr.localName === 'href' && attr.value.startsWith('#') ? attr.value.slice(1) : undefined
        if (url && ids.has(url)) attr.value = `url(#${ids.get(url)})`
        else if (href && ids.has(href)) attr.value = `#${ids.get(href)}`
      }
    }
  }
  for (const def of incoming) {
    const saved = def.getAttribute('id') ?? ''
    repoint(def)
    const twin = Array.from(canvas.getSvgContent().querySelectorAll('defs > *')).find((d) => d.id && sameDefinition(d, def))
    if (!twin) {
      def.id = canvas.getNextId()
      // a stop or a pattern's shape may carry an id this drawing already uses
      for (const inner of Array.from(def.querySelectorAll('[id]'))) {
        if (!canvas.getElement(inner.id)) continue
        const next = canvas.getNextId()
        ids.set(inner.id, next)
        inner.id = next
      }
      repoint(def)
      canvas.snapshotHistory.edit('Add paint', (root) => addDefinition(root, readDom(def) as ModelElement))
    }
    ids.set(saved, (twin ?? def).id)
  }
  return ids
}

interface Held {
  value: string
  id: string
  node: Element
  drawing: unknown
  /** The definition and what it refers to, dependencies first. */
  defs: Element[]
}

/** The current paint's definitions (`svgCanvas.currentPaint`). */
export interface CurrentPaint {
  /** The current paint was set to `value`: remember the definitions it names. */
  keep (prop: PaintProp, value: unknown): void
  /** The current paint for something about to be drawn, its definitions put back into the drawing if they are gone. */
  use (prop: PaintProp): string
}

export const createCurrentPaint = (canvas: Host): CurrentPaint => {
  const held: Partial<Record<PaintProp, Held>> = {}

  return {
    keep (prop, value) {
      const id = typeof value === 'string' ? PAINT_REF.exec(value)?.[1] : undefined
      const node = id ? canvas.getElement(id) : null
      if (!node || !PAINT_SERVERS.has(node.tagName)) {
        // the same name set again, its definition already gone, keeps what is held
        if (held[prop]?.value !== value) delete held[prop]
        return
      }
      // what it inherits from first; another program's drawing may keep a gradient outside <defs>
      const defs = [...canvas.getReferencedDefElements([node]).filter((def) => def !== node), node]
      held[prop] = { value: value as string, id: node.id, node, drawing: canvas.getCurrentDrawing(), defs }
    },

    use (prop) {
      const value = canvas.getCurShape()[prop] as string
      const paint = held[prop]
      if (!paint || paint.value !== value) return value
      const here = canvas.getElement(paint.id)
      // another drawing's element of the same name is another thing altogether
      if (here && (here === paint.node || (paint.drawing === canvas.getCurrentDrawing() && PAINT_SERVERS.has(here.tagName)))) return value
      const copies = paint.defs.map((def) => canvas.getDOMDocument().importNode(def, true))
      const next = `url(#${importDefinitions(canvas, copies).get(paint.id)})`
      canvas.setCurShape(prop, next)
      return next
    }
  }
}
