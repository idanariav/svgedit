// copy-elem.js — Copy handler
import { preventClickDefault } from './dom-utils.ts'
import dataStorage from './dataStorage.ts'

/**
 * Make `copy`, a clone of a gradient or filter, carry no ids but its own root's: nothing refers to a `<stop>` or a
 * filter primitive, which are values of their parent, so every copier calls this rather than repeat their ids.
 */
export const dropInnerIds = (copy: Element): void => {
  copy.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'))
}

/**
 * Create a clone of an element, updating its ID and its children's IDs when needed.
 * @param el - DOM element to clone
 * @param getNextId - The getter of the next unique ID. Receives the source element so callers can preserve its id prefix.
 * @param idMap - Collects old id → new id. References are not rewritten here: once every element of the set is copied,
 *   `remapReferences(copies, idMap)`, so a reference between two of them follows the copies
 * @returns The cloned element
 */
export const copyElem = (el: Element, getNextId: (el: Element) => string, idMap?: Record<string, string>): Element => {
  const ownerDocument = el?.ownerDocument || document
  // manually create a copy of the element
  const newEl = ownerDocument.createElementNS(el.namespaceURI, el.nodeName)
  Array.from(el.attributes).forEach((attr) => {
    if (attr.namespaceURI) {
      newEl.setAttributeNS(attr.namespaceURI, attr.name, attr.value)
    } else {
      newEl.setAttribute(attr.name, attr.value)
    }
  })
  // set the copied element's new id
  newEl.id = getNextId(el)
  const oldId = el.getAttribute('id')
  if (idMap && oldId) idMap[oldId] = newEl.id

  // now create copies of all children
  el.childNodes.forEach((child) => {
    switch (child.nodeType) {
      case 1: // element node
        // a preview's throwaway node is not part of what is copied
        if ((child as Element).hasAttribute('data-se-ephemeral')) break
        newEl.append(copyElem(child as Element, getNextId, idMap))
        break
      case 3: // text node
      case 4: // cdata section node
        newEl.append(ownerDocument.createTextNode(child.nodeValue ?? ''))
        break
      default:
        break
    }
  })

  if (dataStorage.has(el, 'gsvg')) {
    const firstChild = newEl.firstElementChild || newEl.firstChild
    if (firstChild) {
      dataStorage.put(newEl, 'gsvg', firstChild)
    }
  }
  if (dataStorage.has(el, 'symbol')) {
    dataStorage.put(newEl, 'symbol', dataStorage.get(el, 'symbol'))
  }
  if (dataStorage.has(el, 'ref')) {
    dataStorage.put(newEl, 'ref', dataStorage.get(el, 'ref'))
  }

  if (newEl.tagName === 'image') {
    preventClickDefault(newEl)
  }

  return newEl
}
