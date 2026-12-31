/**
 * Grouping operations (group, ungroup, convert-to-group, push group properties
 * down to children), split out of selected-elem.js. Created per SvgCanvas
 * instance and attached to the canvas; selected-elem's `init()` calls this.
 * @module group-ops
 * @license MIT
 */

import { NS } from './namespaces.ts'
import { clearAlignBoxMarks, dropAlignBoxMarks } from './align-box.ts'
import { reparentEdit } from './object-state.ts'
import { hoistResources, isResourceName } from './hoist-resources.ts'
import { inheritFromGroup, paintHandedDown, UNPAINTED } from './inherited-paint.ts'
import { nestingIssue } from './group-depth.ts'
import { blendModeOf, isIsolated, styleWith } from './transparency.ts'
import { copyFilterFor } from './paper-utils.ts'
import { element } from './model/node.ts'
import { wrapIds, unwrapId, pathOfId, withChildren } from './model/edit.ts'
import { warn, error } from '../common/logger.ts'
import { getHref, getRotationAngle, walkTreePost, getFeGaussianBlur, remapReferences } from './dom-utils.ts'
import { splitRotation } from './rotation-first.ts'
import {
  requireBBox
} from './bbox-utils.ts'
import {
  transformPoint,
  matrixMultiply,
  transformListToTransform,
  getTransformList,
  isIdentity
} from './math.ts'
import { isGecko } from '../common/browser.ts'
import { getParents } from '../common/util.ts'
import type SvgCanvas from '../svgcanvas.ts'

/** The members `group-ops.ts` gives its canvas. */
export interface GroupOpsApi {
  groupSelectedElements(type?: string, urlArg?: string): void
  /**
   * Take one group apart as one undo step: its transform, paint, opacity and filter go down to its children, which take its
   * place. Does not touch the selection. Also how a live object (a blend) gives its shapes back.
   * @returns the children, in order
   */
  releaseGroup(group: Element): Element[]
  /**
   * Wrap `els` (any order) in a new group, as one undo step, where the front-most of them stood; the members keep their stacking
   * order inside it. Does not touch the selection.
   * @returns the group, or null when there was nothing to group or the groups would nest too deep (`groupingIssue`)
   */
  groupElements(els: readonly Element[], options?: { type?: string, url?: string, label?: string }): Element | null
  /** Why `els` cannot be grouped (groups would nest past the limit, nothing to group), or null. */
  groupingIssue(els: readonly Element[]): string | null
  pushGroupProperties(g: SVGAElement | SVGGElement): void
  ungroupSelectedElement(): void
}

/** The attributes, besides its `se:` data and `style`, that are an object's own and not its shapes'. */
const OBJECT_OWN = ['class', 'clip-path', 'mask', 'filter', 'data-name']
/** References stated in the coordinates of the object that wears them. */
const FRAMED_REFS = ['clip-path', 'mask', 'filter']

export const createGroupOps = (canvas: SvgCanvas): GroupOpsApi => {
  const svgCanvas = canvas // per-instance; functions below are closed over it

  /** What a group made of `els` goes into: their shared parent, else the group being edited or the current layer. */
  const containerFor = (els: readonly Element[]): Element | null => {
    const parents = new Set(els.map((el) => (el.parentNode as Element | null)))
    const [only] = parents
    if (parents.size === 1 && only?.nodeType === 1) return only
    return svgCanvas.getCurrentGroup() || (svgCanvas.getDrawing().getTargetLayerGroup() as Element | null)
  }

  /** The elements a group takes, in document order (bottom first); a lone child of an anchor goes with its anchor. */
  const membersOf = (els: readonly Element[]): Element[] => {
    const out = new Set<Element>()
    for (const el of els) {
      if (!el?.id) continue
      const parent = el.parentNode as Element | null
      out.add(parent?.tagName === 'a' && parent.childNodes.length === 1 && parent.id ? parent : el)
    }
    return [...out].sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))
  }

  const groupingIssue = (els: readonly Element[]): string | null => {
    const members = membersOf(els)
    if (!members.length) return 'nothing to group'
    return nestingIssue(containerFor(members), members, 1)
  }

  const groupElements = (els: readonly Element[], options: { type?: string, url?: string, label?: string } = {}): Element | null => {
    const members = membersOf(els)
    if (!members.length || groupingIssue(els)) return null
    const type = options.type === 'a' ? 'a' : 'g'
    const container = containerFor(members)
    const groupId = svgCanvas.getNextId(type)
    const attrs = [{ name: 'id', value: groupId }]
    if (type === 'a') attrs.push({ name: 'href', value: options.url ?? '' })
    const model = element(type, attrs, [])
    const label = options.label ?? (type === 'a' ? 'Make hyperlink' : 'Group Elements')
    // members from different parents (a layer and a transformed group) keep where they are drawn inside the new group
    const crossing = container ? members.filter((m) => m.parentNode !== container).map((el) => ({ el, to: container })) : []
    svgCanvas.transact(label, () => {
      // a new group starts with no alignment box: a member may still carry the mark of a group it was cut out of
      reparentEdit(svgCanvas, label, crossing, (root) =>
        wrapIds(dropAlignBoxMarks(members)(root), container?.id ?? '', model, members.map((m) => m.id)))
    })
    return svgCanvas.getElement(groupId) ?? null
  }

  /**
 * Wraps all the selected elements in a group (`g`) element.
 * @param type - type of element to group into, defaults to `<g>`
 */
  const groupSelectedElements = (type?: string, urlArg?: string): void => {
    const g = groupElements(svgCanvas.getSelectedElements().filter((el): el is Element => Boolean(el)), { type, url: urlArg })
    // update selection
    if (g) svgCanvas.selectOnly([g], true)
  }

  /**
   * The group's filter, down to one child: a child with none gets a copy of its own; a plain blur of its own takes the
   * group's on top; any other filter (an effect) is its own and stays.
   */
  const pushFilter = (g: Element, elem: Element, url: string): void => {
    const own = elem.getAttribute('filter')
    if (!own) {
      const source = svgCanvas.getRefElem(url)
      if (!source) return
      const copy = svgCanvas.getDrawing().copyElem(source)
      // guarded: append() would coerce a failed copy into an "undefined" text node in <defs>
      if (!copy) return
      const id = `${elem.id}_${getFeGaussianBlur(copy) ? 'blur' : 'filter'}`
      if (!svgCanvas.getElement(id)) copy.id = id
      svgCanvas.findDefs().append(copy)
      svgCanvas.changeSelectedAttribute('filter', `url(#${copy.id})`, [elem])
      return
    }
    const filter = svgCanvas.getRefElem(own)
    const blur = filter?.children.length === 1 ? getFeGaussianBlur(filter) : null
    const groupBlur = Number(svgCanvas.getBlur(g))
    if (!filter || !blur || !groupBlur) return
    const sum = groupBlur + Number(svgCanvas.getBlur(elem))
    svgCanvas.changeSelectedAttribute('stdDeviation', sum, [blur])
    svgCanvas.setBlurOffsets(filter, sum)
  }

  /**
 * Pushes all appropriate parent group properties down to its children, then
 * removes them from the group. The group's blend mode is not pushed down: it goes with the group, as in VectorCraft
 * (`object.ungroup`), since children blending one by one would not look like the group did.
 */
  const pushGroupProperty = (g: SVGAElement | SVGGElement): void => {
    const children = g.childNodes
    const len = children.length
    const xform = g.getAttribute('transform')

    const glist = getTransformList(g) as SVGTransformList
    const m = transformListToTransform(glist).matrix

    const gangle = getRotationAngle(g)

    const gattrs: { filter: string | null, opacity: string | null } = {
      filter: g.getAttribute('filter'),
      opacity: g.getAttribute('opacity')
    }

    for (let i = 0; i < len; i++) {
      const elem = children[i] as Element

      // a resource moves to the drawing's <defs> (`releaseGroup`): nothing of the group's goes onto it
      if (elem.nodeType !== 1 || UNPAINTED.has(elem.localName) || isResourceName(elem.localName)) {
        continue
      }

      if (gattrs.opacity !== null) { // (the attribute is a string, so it was never equal to 1)
      // const c_opac = elem.getAttribute('opacity') || 1;
        const newOpac =
        Math.round(Number(elem.getAttribute('opacity') || 1) * Number(gattrs.opacity) * 100) /
        100
        svgCanvas.changeSelectedAttribute('opacity', newOpac, [elem])
      }

      if (gattrs.filter) pushFilter(g, elem, gattrs.filter)

      let chtlist: SVGTransformList | null | undefined = getTransformList(elem)

      // Don't process gradient transforms
      if (elem.tagName.includes('Gradient')) {
        chtlist = null
      }

      // Hopefully not a problem to add this. Necessary for elements like <desc/>
      if (!chtlist) {
        continue
      }

      if (glist.numberOfItems) {
      // TODO: if the group's transform is just a rotate, we can always transfer the
      // rotate() down to the children (collapsing consecutive rotates and factoring
      // out any translates)
        if (gangle && glist.numberOfItems === 1) {
        // [Rg] [Rc] [Mc]
        // we want [Tr] [Rc2] [Mc] where:
        //  - [Rc2] is at the child's current center but has the
        // sum of the group and child's rotation angles
        //  - [Tr] is the equivalent translation that this child
        // undergoes if the group wasn't there

          // [Tr] = [Rg] [Rc] [Rc2_inv]

          // get group's rotation matrix (Rg)
          const rgm = glist.getItem(0).matrix

          // get child's rotation matrix (Rc)
          let rcm = svgCanvas.getSvgRoot().createSVGMatrix()
          const cangle = getRotationAngle(elem)
          if (cangle) {
            rcm = chtlist.getItem(0).matrix
          }

          // get child's old center of rotation
          const cbox = requireBBox(elem)
          const ceqm = transformListToTransform(chtlist).matrix
          const coldc = transformPoint(
            cbox.x + cbox.width / 2,
            cbox.y + cbox.height / 2,
            ceqm
          )

          // sum group and child's angles
          const sangle = gangle + cangle

          // get child's rotation at the old center (Rc2_inv)
          const r2 = svgCanvas.getSvgRoot().createSVGTransform()
          r2.setRotate(sangle, coldc.x, coldc.y)

          // calculate equivalent translate
          const trm = matrixMultiply(rgm, rcm, r2.matrix.inverse())

          // set up tlist
          if (cangle) {
            chtlist.removeItem(0)
          }

          if (sangle) {
            if (chtlist.numberOfItems) {
              chtlist.insertItemBefore(r2, 0)
            } else {
              chtlist.appendItem(r2)
            }
          }

          if (trm.e || trm.f) {
            const tr = svgCanvas.getSvgRoot().createSVGTransform()
            tr.setTranslate(trm.e, trm.f)
            if (chtlist.numberOfItems) {
              chtlist.insertItemBefore(tr, 0)
            } else {
              chtlist.appendItem(tr)
            }
          }
        } else {
        // more complicated than just a rotate
        // transfer the group's transform down to each child and then
        // call recalculateDimensions()

          // New transform = [group transform] [child transform], written rotation-first: prepending the group's
          // matrix would leave the child's rotate() behind it (or a turned group's turn inside it), where the selection
          // box and the rotate handle read the child as turned by the wrong angle
          const cbox = (elem as SVGGraphicsElement).getBBox?.()
          if (cbox) {
            const total = matrixMultiply(m, transformListToTransform(chtlist).matrix)
            const centre = { x: cbox.x + cbox.width / 2, y: cbox.y + cbox.height / 2 }
            const sign = m.a * m.d - m.b * m.c < 0 ? -1 : 1
            const { angle, cx, cy, rest } = splitRotation(total, centre, gangle + sign * getRotationAngle(elem))
            // written through the list, as the rest of this push-down is: rotate(a cx cy), then the rest as one matrix
            while (chtlist.numberOfItems) chtlist.removeItem(0)
            const root = svgCanvas.getSvgRoot()
            if (angle) {
              const turn = root.createSVGTransform()
              turn.setRotate(angle, cx, cy)
              chtlist.appendItem(turn)
            }
            const restM = root.createSVGMatrix()
            // field by field: `rest` may be the SVGMatrix passed in, whose a…f are getters Object.assign would not copy
            restM.a = rest.a; restM.b = rest.b; restM.c = rest.c; restM.d = rest.d; restM.e = rest.e; restM.f = rest.f
            if (!isIdentity(restM)) {
              const t = root.createSVGTransform()
              t.setMatrix(restM)
              chtlist.appendItem(t)
            }
          } else {
            const newxform = svgCanvas.getSvgRoot().createSVGTransform()
            newxform.setMatrix(m)
            if (chtlist.numberOfItems) {
              chtlist.insertItemBefore(newxform, 0)
            } else {
              chtlist.appendItem(newxform)
            }
          }
        }
      // NOTE: We intentionally do NOT call recalculateDimensions here because:
      // 1. It reorders transforms (moves rotate before translate), changing the visual result
      // 2. It recalculates rotation centers, causing elements to jump
      // 3. The prepended group transform is already in the correct position
      // Just leave the transforms as-is after prepending the group's transform
      }
    }

    if (xform) {
      g.setAttribute('transform', '')
      g.removeAttribute('transform')
    }
  }

  /**
 * Converts selected/given `<use>` or child SVG element to a group.
 */
  /**
   * Turn an imported `<use>` (or `<svg>`) into a group, as one step. The imported file's own `<defs>`, `<style>`s, masks,
   * metadata and comments are not shapes: they go to the drawing's `<defs>` (or away), so an ungroup does not put them in the
   * layer (`hoist-resources.ts`; ids were uniquified, so what the shapes refer to still resolves).
   */
  const convertToGroup = (elem: Element): void => {
    svgCanvas.transact('Convert to Group', () => {
      const g = convertToGroupInDom(elem)
      if (g?.id) svgCanvas.snapshotHistory.edit('Convert to Group', (root) => hoistResources(root, g.id))
    })
  }

  /**
   * Give the group `to` what belongs to the object `from` as a whole, not to the shapes in it: its name, class, `se:` data,
   * clip, mask, filter and how it blends. Its transform, paint and opacity are the caller's. What `to` has stays.
   */
  const carryObjectLook = (from: Element, to: Element): void => {
    const own = Array.from(from.attributes)
      .filter((a) => a.namespaceURI === NS.SE || OBJECT_OWN.includes(a.name))
      .filter((a) => !to.hasAttribute(a.name))
    svgCanvas.assignAttributes(to, Object.fromEntries(own.map((a) => [a.name, a.value])))
    let style = to.getAttribute('style')
    if (blendModeOf(from) !== 'normal') style = styleWith(style, 'mix-blend-mode', blendModeOf(from))
    if (isIsolated(from)) style = styleWith(style, 'isolation', 'isolate')
    if (style) svgCanvas.assignAttributes(to, { style })
  }

  /**
   * The matrix from the user space of what an `<svg>` (or a `<use>` of a `<symbol>`) shows to its parent's: its `x`/`y` and
   * its `viewBox` fitted to its size. `attr` answers its attributes.
   */
  const viewportMatrix = (attr: (name: string) => string | null): DOMMatrix => {
    const length = (name: string, otherwise: string): number =>
      Number(svgCanvas.convertToNum(name, attr(name) || otherwise)) || 0
    const matrix = svgCanvas.getSvgRoot().createSVGMatrix()
    matrix.e = length('x', '0')
    matrix.f = length('y', '0')
    const [vbx, vby, vbw, vbh] = (attr('viewBox') ?? '').trim().split(/[\s,]+/).map(Number)
    if (!(vbw > 0 && vbh > 0)) return matrix
    const width = length('width', '100%') || vbw
    const height = length('height', '100%') || vbh
    matrix.a = width / vbw
    matrix.d = height / vbh
    const [align = 'xMidYMid', fit] = (attr('preserveAspectRatio') || 'xMidYMid').trim().split(/\s+/)
    if (align !== 'none') {
      const scale = (fit === 'slice' ? Math.max : Math.min)(matrix.a, matrix.d)
      const share = (at: string): number => at === 'Min' ? 0 : at === 'Max' ? 1 : 0.5
      matrix.e += (width - vbw * scale) * share(align.slice(1, 4))
      matrix.f += (height - vbh * scale) * share(align.slice(5, 8))
      matrix.a = matrix.d = scale
    }
    matrix.e -= vbx * matrix.a
    matrix.f -= vby * matrix.d
    return matrix
  }

  /** The DOM half of `convertToGroup`; returns the group a `<use>` became. */
  const convertToGroupInDom = (elem: Element): Element | null => {
    const selectedElements = svgCanvas.getSelectedElements()
    if (!elem) {
      elem = selectedElements[0]
    }
    const $elem = elem
    let ts: string
    const dataStorage = svgCanvas.getDataStorage()
    if (dataStorage.has($elem, 'gsvg')) {
    // The wrapper is the new group: it takes what the <svg> draws, where and how the <svg> drew it
      const svg = elem.firstChild as Element
      const viewport = viewportMatrix((name) => svg.getAttribute(name))
      if (!isIdentity(viewport)) {
        const xform = svgCanvas.getSvgRoot().createSVGTransform()
        xform.setMatrix(viewport)
        ;(getTransformList(elem) as SVGTransformList).appendItem(xform)
      }

      svgCanvas.assignAttributes(elem, paintHandedDown(svg))
      const opacity = Number(svg.getAttribute('opacity') || 1) * Number(elem.getAttribute('opacity') || 1)
      if (opacity < 1) svgCanvas.assignAttributes(elem, { opacity: String(Math.round(opacity * 100) / 100) })
      carryObjectLook(svg, elem)
      dataStorage.remove(elem, 'gsvg')
      // the <svg> goes, its children stay where it was
      svgCanvas.snapshotHistory.edit('Convert to Group', (root) => {
        const at = pathOfId(root, elem.id)
        return at ? withChildren(root, at, (kids) => kids.flatMap((k) => k.kind === 'element' && k.name === 'svg' ? k.children : [k])) : root
      })

      svgCanvas.recalculateDimensions(elem)
      svgCanvas.call('selected', [elem])
    } else if (dataStorage.has($elem, 'symbol')) {
      elem = dataStorage.get($elem, 'symbol')
      if (!elem) {
        warn('Unable to convert <use>: missing symbol reference', null, 'selected-elem')
        return null
      }

      // A <symbol> (or <svg>) is a container: the group takes its children. Any other target is a shape or group of the
      // drawing that the <use> shows again (another program's clone): the group takes a copy of it, and it stays
      const symbol = elem
      const container = symbol.localName === 'symbol' || symbol.localName === 'svg'
      // Where the <use> drew it: its transform and x/y, then a symbol's viewBox fitted to the size the <use> gives it
      // (else the symbol's own, else the whole page)
      const viewport = viewportMatrix((name) => name === 'x' || name === 'y'
        ? $elem.getAttribute(name)
        : !container ? null : (name === 'width' || name === 'height' ? $elem.getAttribute(name) : null) || symbol.getAttribute(name))
      const x = Number(svgCanvas.convertToNum('x', $elem.getAttribute('x') || '0')) || 0
      const y = Number(svgCanvas.convertToNum('y', $elem.getAttribute('y') || '0')) || 0
      ts = [$elem.getAttribute('transform'), x || y ? `translate(${x},${y})` : ''].filter(Boolean).join(' ')
      const fit = [
        viewport.e !== x || viewport.f !== y ? `translate(${viewport.e - x},${viewport.f - y})` : '',
        viewport.a !== 1 || viewport.d !== 1 ? `scale(${viewport.a},${viewport.d})` : ''
      ].filter(Boolean).join(' ')
      // A clip, mask or filter on the <use> is stated in the <use>'s coordinates: the group keeps that frame (its transform
      // is not handed down to the shapes) and only the viewBox fit, which they are not stated in, goes to the shapes
      const framed = FRAMED_REFS.some((name) => $elem.hasAttribute(name))
      if (!framed) ts = `${ts} ${fit}`.trim()

      const useParent = $elem.parentNode as Element
      const useNextSibling = $elem.nextSibling

      // Remove <use> element
      $elem.remove()

      // See if other elements reference this symbol
      const hasMore = Array.from(svgCanvas.getSvgContent().querySelectorAll('use')).some((use) => getHref(use) === '#' + elem.id)

      const g = svgCanvas.getDOMDocument().createElementNS(NS.SVG, 'g')
      // the <use>'s own title first: the group's name, over one the target brought
      const notes = Array.from($elem.children).filter((c) => c.localName === 'title' || c.localName === 'desc')
      const childs = [...notes, ...(container ? Array.from(elem.childNodes) : [elem])]

      let i: number
      for (i = 0; i < childs.length; i++) {
        g.append(childs[i]!.cloneNode(true))
      }
      // the <use> (and a symbol, an imported file's <svg> root) go away: what they painted the shapes with goes to the
      // group, before the ids in it are made unique
      const above = container ? [elem, $elem] : [$elem]
      svgCanvas.assignAttributes(g, paintHandedDown(...above))
      const opacity = above.reduce((o, el) => o * Number((el as SVGElement).style.opacity || el.getAttribute('opacity') || 1), 1)

      // Duplicate the gradients for Gecko, since they weren't included in the <symbol>
      if (isGecko()) {
        const svgElement = svgCanvas.findDefs()
        const gradients = svgElement.querySelectorAll(
          'linearGradient,radialGradient,pattern'
        )
        for (let i = 0, im = gradients.length; im > i; i++) {
          g.appendChild(gradients[i].cloneNode(true))
        }
      }

      if (ts) g.setAttribute('transform', ts)
      if (framed && fit) {
        for (const child of Array.from(g.children)) {
          if (child.matches(svgCanvas.getVisElems())) {
            svgCanvas.assignAttributes(child, { transform: `${fit} ${child.getAttribute('transform') ?? ''}`.trim() })
          }
        }
      }

      const parent = elem.parentNode as Element

      svgCanvas.uniquifyElems(g)

      // Put the dupe gradients back into <defs> (after uniquifying them)
      if (isGecko()) {
        const svgElement = svgCanvas.findDefs()
        const elements = g.querySelectorAll(
          'linearGradient,radialGradient,pattern'
        )
        for (let i = 0, im = elements.length; im > i; i++) {
          svgElement.appendChild(elements[i])
        }
      }

      // now give the g itself a new id
      g.id = svgCanvas.getNextId()

      if (useParent) {
        useParent.insertBefore(g, useNextSibling)
      }

      if (parent) {
        // a definition nothing else shows goes with its <use>; what the drawing itself shows stays
        if (!hasMore && container && (elem.localName === 'symbol' || elem.closest('defs'))) {
          elem.remove()
        }
      }

      // what named the <use> (a connector's end, a clone of it) now names the group that took its place
      if ($elem.id) remapReferences([svgCanvas.getSvgContent()], { [$elem.id]: g.id })

      svgCanvas.setUseData(g)

      if (isGecko()) {
        svgCanvas.convertGradients(svgCanvas.findDefs())
      } else {
        svgCanvas.convertGradients(g)
      }

      // recalculate dimensions on the top-level children so that unnecessary transforms
      // are removed
      walkTreePost(g, n => {
        if (framed && n === g) return
        try {
          svgCanvas.recalculateDimensions(n)
        } catch (e) {
          error('Error recalculating dimensions', e, 'selected-elem')
        }
      })

      // Give ID for any visible element missing one
      const visElems = g.querySelectorAll(svgCanvas.getVisElems())
      visElems.forEach((el) => {
        if (!el.id) {
          el.id = svgCanvas.getNextId()
        }
      })

      svgCanvas.selectOnly([g])

      if (!framed) pushGroupProperty(g)
      // after the push-down, which would leave it on the group and on each child too
      if (opacity < 1) svgCanvas.assignAttributes(g, { opacity: String(Math.round(opacity * 100) / 100) })
      carryObjectLook($elem, g)
      // a filter is one element's, found by its id (a blur is `{id}_blur`): the group gets its own
      const filter = $elem.getAttribute('filter')
      const source = filter && filter !== 'none' ? svgCanvas.getRefElem(filter) : null
      if (source) {
        const copy = copyFilterFor(source, $elem.id, g.id, svgCanvas)
        svgCanvas.assignAttributes(g, { filter: `url(#${copy.id})` })
      }

      svgCanvas.undoMgr.record('Convert to Group')
      return g
    } else {
      warn('Unexpected element to ungroup:', elem, 'selected-elem')
    }
    return null
  }

  /**
   * Take one group (`g`, or an `a` anchor) apart: its properties go down to its children, which take its place in the order they
   * had, and it goes. Its resources (a `<defs>`, a mask, a gradient) go to the drawing's `<defs>` (`hoist-resources.ts`).
   * Does not touch the selection.
   * @returns the children, in order
   */
  const releaseGroup = (group: Element): Element[] => {
    const kids = Array.from(group.children).filter((c) => c.tagName !== 'title' && !isResourceName(c.localName))
    // The properties go down to the children (measuring, still DOM work), then the model drops the group: one step
    let children: Element[] = []
    svgCanvas.transact('Ungroup Elements', () => {
      pushGroupProperty(group as SVGGElement)
      // the children leave the group: an alignment box mark would mean nothing (or the wrong thing in a later group)
      svgCanvas.snapshotHistory.edit('Ungroup Elements', (root) =>
        unwrapId(hoistResources(inheritFromGroup(group.id)(clearAlignBoxMarks(group)(root)), group.id), group.id))
      children = kids.map((c) => svgCanvas.getElement(c.id)).filter((c): c is Element => Boolean(c))
    })
    return children
  }

  /** A plain group or anchor, which `releaseGroup` can take apart (not an imported `<svg>` or `<use>`, which convert instead). */
  const isReleasable = (el: Element): boolean =>
    (el.tagName === 'g' || el.tagName === 'a') && !svgCanvas.getDataStorage().has(el, 'gsvg') && !svgCanvas.getDataStorage().has(el, 'symbol')

  /**
 * Unwraps every selected group (`g`) element, as one undo step: each one's children take its place, in order, and the other
 * selected objects stay selected beside them. A single selected imported `<svg>` or `<use>` is converted to a group instead.
 * Requires significant recalculations to apply the group's transforms, etc. to its children.
 */
  const ungroupSelectedElement = (): void => {
    const selectedElements = svgCanvas.getSelectedElements().filter((el): el is Element => Boolean(el))
    const dataStorage = svgCanvas.getDataStorage()
    let g: Element | undefined = selectedElements[0]
    if (!g) {
      return
    }
    if (selectedElements.length === 1) {
      if (dataStorage.has(g, 'gsvg') || dataStorage.has(g, 'symbol')) {
        // Is svg, so actually convert to group
        convertToGroup(g)
        return
      }
      if (g.tagName === 'use') {
        // Somehow doesn't have data set, so retrieve
        const href = getHref(g)
        if (!href || !href.startsWith('#')) {
          warn('Unexpected <use> without local reference:', g, 'selected-elem')
          return
        }
        const symbol = svgCanvas.getElement(href.slice(1))
        if (!symbol) {
          warn('Unexpected <use> without resolved reference:', g, 'selected-elem')
          return
        }
        dataStorage.put(g, 'symbol', symbol)
        dataStorage.put(g, 'ref', symbol)
        convertToGroup(g)
        return
      }
      // Look for parent "a"
      const parentsA = getParents(g.parentNode as Node, 'a')
      if (parentsA?.length) {
        g = parentsA[0]
      }
    }

    // The groups to take apart (an object inside another selected group goes with that one), in document order
    const groups = (selectedElements.length === 1 ? [g] : selectedElements).filter(isReleasable)
    const outermost = groups.filter((el) => !groups.some((other) => other !== el && other.contains(el)))
    if (!outermost.length) return
    outermost.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))
    const kept = selectedElements.filter((el) => !outermost.some((group) => group === el || group.contains(el)))
    const children: Element[] = []
    // the groups leave the selection before they leave the drawing
    svgCanvas.clearSelection()
    // the model addresses elements by id: an imported group or child may have none
    for (const group of outermost) {
      for (const el of [group, ...Array.from(group.children).filter((c) => c.tagName !== 'title')]) {
        if (!el.id) el.id = svgCanvas.getNextId()
      }
    }
    svgCanvas.transact('Ungroup Elements', () => {
      for (const group of outermost) {
        // a brushed path's hidden artwork and spine are the brush's, not objects to set free: its art is what comes apart
        svgCanvas.expandArtBrushGroup(group)
        children.push(...releaseGroup(group))
      }
    })
    svgCanvas.addToSelection([...kept, ...children])
  }

  return {
    groupSelectedElements, // Wraps all the selected elements in a group (`g`) element.
    groupElements, // Wraps the given elements in a group where the front-most stood
    groupingIssue, // Why they cannot be grouped, or null
    pushGroupProperties: pushGroupProperty, // Pushes all appropriate parent group properties down to its children
    releaseGroup, // Takes one group apart, its properties going to its children
    ungroupSelectedElement // Unwraps all the elements in a selected group (`g`) element
  }
}
