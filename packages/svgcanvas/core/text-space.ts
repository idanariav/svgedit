/**
 * The white space of a `<text>`: which of it is content and which is the file's layout. One rule for the load, the save and the
 * health check.
 *
 * A row split into styled runs is several text nodes, and the spaces at their edges are what separates the words, so nothing
 * inside a `<text>` may be trimmed node by node. Only white space holding a line break is layout: the editor never writes one
 * inside a text (a row is a `<tspan>`).
 * @module text-space
 * @license MIT
 */

/** White space that only lays out the file: nothing but space, with a line break in it. */
export const isLayoutSpace = (value: string): boolean => !/\S/.test(value) && /[\r\n]/.test(value)

const preservesSpace = (el: Element): boolean => {
  for (let node: Element | null = el; node; node = node.parentElement) {
    const space = node.getAttribute('xml:space')
    if (space) return space === 'preserve'
  }
  return false
}

const textNodesOf = (node: Node, out: Text[] = []): Text[] => {
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === 3) out.push(child as Text)
    else if (child.nodeType === 1 && !['title', 'desc'].includes((child as Element).localName)) textNodesOf(child, out)
  }
  return out
}

/** Layout space between two inline pieces still reads as one space unless `xml:space` keeps it (SVG collapses it). */
const separatesWords = (node: Text): boolean => {
  const next = node.nextSibling as Element | null
  return Boolean(node.previousSibling && next?.nodeType === 1 && !['x', 'y', 'dy'].some((a) => next.hasAttribute(a)))
}

/**
 * Make a loaded `<text>`'s text nodes hold its content only, as the SVG white space rules render it: layout line breaks and
 * indentation go; without `xml:space="preserve"` runs of white space become one space and the text's two ends are trimmed.
 */
export const normalizeTextSpace = (text: Element): void => {
  for (const node of textNodesOf(text)) {
    const parent = node.parentElement as Element
    const preserve = preservesSpace(parent)
    let value = node.data
    if (isLayoutSpace(value) && parent.firstElementChild) {
      value = !preserve && separatesWords(node) ? ' ' : ''
    } else if (preserve) {
      value = value.replace(/^\s*[\r\n]\s*|\s*[\r\n]\s*$/g, '').replace(/\r\n|[\r\n]/g, ' ')
    } else {
      value = value.replace(/[ \t\r\n]+/g, ' ')
    }
    if (value) node.data = value
    else node.remove()
  }
  // Without `xml:space="preserve"` white space collapses across nodes too, and the two ends of the text have none.
  const nodes = textNodesOf(text)
  let afterSpace = true
  for (const node of nodes) {
    if (afterSpace && !preservesSpace(node.parentElement as Element)) node.data = node.data.replace(/^ /, '')
    if (node.data) afterSpace = node.data.endsWith(' ')
  }
  for (const node of [...nodes].reverse()) {
    if (!preservesSpace(node.parentElement as Element)) node.data = node.data.replace(/ $/, '')
    if (node.data) break
  }
  for (const node of nodes) if (!node.data) node.remove()
}
