/**
 * How an attribute names another element, and what a reference becomes when elements are copied under new ids.
 *
 * Every copy path (duplicate, paste, import, shape library, duplicate layer, canvas layouts) goes through this one rule:
 * a reference to an element that was copied follows the copy, any other stays. No DOM here, so it serves live elements
 * (`dom-utils.ts` `remapReferences`) and clipboard JSON (`remapJsonReferences`) alike.
 * @module id-refs
 * @license MIT
 */

import { seNames } from './se-attrs.ts'

/** `se:` attributes whose whole value is one element id, and those holding a space-separated list (`se-attrs.ts`). */
const ID_ATTRS = new Set(seNames((a) => a.ref === 'id'))
const ID_LIST_ATTRS = new Set(seNames((a) => a.ref === 'id-list'))
/** `url(#id)`, quoted or not, anywhere in a value (a paint with a fallback, a `style`, a spec string). */
const URL_REF = /url\(\s*(["']?)#([^)"'\s]+)\1\s*\)/g

export type IdMap = Readonly<Record<string, string>>

/** The ids named by the `url(#id)`s in a value or a style sheet's text. */
export const urlRefs = (value: string): string[] => Array.from(value.matchAll(URL_REF), (match) => match[2])

const has = (idMap: IdMap, id: string): boolean => Object.prototype.hasOwnProperty.call(idMap, id)
const renamed = (id: string, idMap: IdMap): string => (has(idMap, id) ? idMap[id] : id)

/** The value of attribute `name` with every reference to a key of `idMap` pointed at its new id. */
export const remapRefValue = (name: string, value: string, idMap: IdMap): string => {
  if (ID_ATTRS.has(name)) return renamed(value, idMap)
  if (ID_LIST_ATTRS.has(name)) return value.split(' ').map((id) => renamed(id, idMap)).join(' ')
  if ((name === 'href' || name === 'xlink:href') && value.startsWith('#')) return `#${renamed(value.slice(1), idMap)}`
  return value.replace(URL_REF, (match, _quote, id) => (has(idMap, id) ? `url(#${idMap[id]})` : match))
}

interface JsonNode { attr?: Record<string, unknown>, children?: unknown }

/** `remapRefValue` over element JSON (`getJsonFromSvgElements`) and its children, in place. */
export const remapJsonReferences = (json: unknown, idMap: IdMap): void => {
  const { attr, children } = (json ?? {}) as JsonNode
  for (const [name, value] of Object.entries(attr ?? {})) {
    if (attr && typeof value === 'string' && value) attr[name] = remapRefValue(name, value, idMap)
  }
  if (Array.isArray(children)) children.forEach((child) => remapJsonReferences(child, idMap))
}
