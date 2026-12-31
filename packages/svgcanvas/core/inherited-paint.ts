/**
 * What a group paints its children with by inheritance (fill, stroke, font, visibility …), written onto the children
 * themselves, so they look the same after the group is gone. A pure model edit.
 * @module inherited-paint
 * @license MIT
 */

import { getAttr, setAttr } from './model/node.ts'
import { findById, pathOfId, setAttrsById, withChildren } from './model/edit.ts'
import { isResourceName } from './hoist-resources.ts'
import type { ModelElement } from './model/node.ts'

/** The SVG presentation properties a child takes from its parent when it sets none itself. */
const INHERITED = [
  'clip-rule', 'color', 'color-interpolation', 'color-interpolation-filters', 'color-rendering', 'direction',
  'dominant-baseline', 'fill', 'fill-opacity', 'fill-rule', 'font-family', 'font-size', 'font-size-adjust', 'font-stretch',
  'font-style', 'font-variant', 'font-weight', 'image-rendering', 'letter-spacing', 'marker-end', 'marker-mid',
  'marker-start', 'paint-order', 'shape-rendering', 'stroke', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-linecap',
  'stroke-linejoin', 'stroke-miterlimit', 'stroke-opacity', 'stroke-width', 'text-anchor', 'text-rendering', 'visibility',
  'word-spacing', 'writing-mode'
]

/** Children that paint nothing, so inherit nothing. */
export const UNPAINTED = new Set(['title', 'desc', 'metadata', 'defs', 'style', 'script'])

type Declaration = [name: string, value: string]

/** The declarations of a `style` attribute (a `;` inside quotes or parentheses does not end one). */
const declarations = (el: ModelElement): Declaration[] =>
  (getAttr(el, 'style')?.match(/(?:"[^"]*"|'[^']*'|\([^)]*\)|[^;])+/g) ?? []).flatMap((part) => {
    const colon = part.indexOf(':')
    return colon < 0 ? [] : [[part.slice(0, colon).trim().toLowerCase(), part.slice(colon + 1).trim()] as Declaration]
  })

/** What `el` itself says `prop` is (its style wins over its attribute), or undefined when it leaves it to its parent. */
const ownValue = (el: ModelElement, style: readonly Declaration[], prop: string): string | undefined => {
  const value = ([...style].reverse().find(([name]) => name === prop)?.[1] ?? getAttr(el, prop))?.replace(/\s*!important$/i, '')
  return value === 'inherit' ? undefined : value
}

/** Drop `prop` from the `style` attribute, which would otherwise win over the attribute about to be set. */
const dropDeclaration = (el: ModelElement, prop: string): ModelElement => {
  const style = declarations(el)
  if (!style.some(([name]) => name === prop)) return el
  const rest = style.filter(([name]) => name !== prop).map(([name, value]) => `${name}: ${value}`).join('; ')
  return setAttr(el, 'style', rest || null)
}

/**
 * What the shapes a `<use>` shows inherit from above the drawing's tree: `from` are the elements that stand between them and
 * the `<use>`'s parent, nearest first (the `<symbol>`, then the `<use>`). Returns the attributes a group taking their place
 * needs, without `opacity`, which adds up instead of being inherited.
 */
export const paintHandedDown = (...from: Element[]): Record<string, string> => Object.fromEntries(
  [...INHERITED, 'display'].flatMap((prop) => {
    for (const el of from) {
      const value = ((el as SVGElement).style?.getPropertyValue(prop) || el.getAttribute(prop))?.trim()
      if (value && value !== 'inherit') return [[prop, value]]
    }
    return []
  })
)

/**
 * Give each child of the group `groupId` what it was inheriting from it, as presentation attributes (which a child's own
 * style sheet rule still beats, as it beat the inheritance). A child that sets a property keeps its own. A group that is
 * not displayed hides its children whatever they say, so they are all hidden. Returns `root` when the group sets nothing.
 */
export const inheritFromGroup = (groupId: string) => (root: ModelElement): ModelElement => {
  const group = findById(root, groupId)
  if (!group) return root
  const groupStyle = declarations(group)
  const given = INHERITED.flatMap((prop) => {
    const value = ownValue(group, groupStyle, prop)
    return value === undefined ? [] : [[prop, value] as Declaration]
  })
  const hidden = ownValue(group, groupStyle, 'display') === 'none'
  if (!given.length && !hidden) return root
  return withChildren(root, pathOfId(root, groupId) as number[], (children) => children.map((child) => {
    if (child.kind !== 'element' || UNPAINTED.has(child.name)) return child
    let out = child
    const style = declarations(child)
    for (const [prop, value] of given) {
      if (ownValue(child, style, prop) === undefined) out = setAttr(dropDeclaration(out, prop), prop, value)
    }
    return hidden ? setAttr(dropDeclaration(out, 'display'), 'display', 'none') : out
  }))
}

/** What `el` itself says `prop` is in the live drawing (its style wins over its attribute). */
const domValue = (el: Element, prop: string): string =>
  ((el as SVGElement).style?.getPropertyValue(prop) || el.getAttribute(prop) || '').trim()

/** The group's own look that its children can carry instead: what they inherit, `display` and `opacity`. Equal texts look alike. */
export const bakeableLook = (group: Element): string =>
  JSON.stringify([...INHERITED, 'display', 'opacity'].map((prop) => domValue(group, prop)))

/** Does the group draw with something that works on its art as a whole, so no child can carry it? */
export const hasWholeLook = (group: Element): boolean =>
  ['clip-path', 'mask', 'filter'].some((prop) => !['', 'none'].includes(domValue(group, prop))) ||
  !['', 'normal'].includes(domValue(group, 'mix-blend-mode'))

/**
 * Move the group's `bakeableLook` onto its children and take it off the group, so what is put into the group (or taken
 * out of it) keeps looking as it did. Opacity multiplies into each child's own, as in Ungroup.
 */
export const dissolveLook = (groupId: string) => (root: ModelElement): ModelElement => {
  let out = inheritFromGroup(groupId)(root)
  const group = findById(out, groupId)
  if (!group) return root
  const opacity = Number(ownValue(group, declarations(group), 'opacity') ?? 1)
  if (opacity !== 1) {
    out = withChildren(out, pathOfId(out, groupId) as number[], (children) => children.map((child) => {
      if (child.kind !== 'element' || UNPAINTED.has(child.name) || isResourceName(child.name)) return child
      const own = Number(ownValue(child, declarations(child), 'opacity') ?? 1)
      return setAttr(dropDeclaration(child, 'opacity'), 'opacity', String(Math.round(own * opacity * 100) / 100))
    }))
  }
  const props = [...INHERITED, 'display', 'opacity']
  const bare = props.reduce(dropDeclaration, findById(out, groupId) as ModelElement)
  return setAttrsById(out, groupId, { ...Object.fromEntries(props.map((prop) => [prop, null])), style: getAttr(bare, 'style') ?? null })
}
