/**
 * Structural invariants of a healthy drawing, as a pure DOM check.
 *
 * `checkDrawing(svgContent)` returns a list of findings (empty = healthy). It
 * is meant to run *after* edits in tests (the e2e suite runs it after every
 * test; the command sweep runs it after every command), so corruption is
 * caught before it ships rather than repaired after users have saved it.
 * It is deliberately NOT run inside `setSvgString()` in production (cost and
 * noise); when a check catches something common, add a narrow entry to
 * `scripts/repair-drawings.mjs` that repairs the saved files instead (see
 * CLAUDE.md, "Data-corruption bug fixes").
 *
 * Ported in spirit from VectorCraft (https://github.com/storytold/vectorcraft),
 * `crates/testkit/src/invariants.rs` (`check_document`), MIT OR Apache-2.0.
 *
 * Not checked on purpose: a layer without a `<title>` (external SVGs have
 * unnamed layers and the editor loads them fine; only layers it creates itself
 * always carry one), unused `<defs>` (not corruption), references to
 * things outside the drawing (`<image href="https://…">`, vault links — only
 * `#fragment` refs are checked), and "closed subpaths carry an explicit
 * closing lineto" (the node editor repairs that itself when a path enters it,
 * so a `Z`-only subpath is normal data, not corruption).
 * @module drawing-invariants
 * @license MIT
 */

import { EMBEDDED_FACE_RE, cssFontFamily } from './font-use.ts'
import SvgPath from 'svgpath'
import { NS, isForeignNS } from './namespaces.ts'
import { MAX_GROUP_DEPTH, groupDepth } from './group-depth.ts'
import { isLayoutSpace } from './text-space.ts'
import { collapsesBoxRegion, ownsBlurRegion } from './blur-region.ts'

/**
 * A path the old Pen close made by finishing on its last point: one straight-line subpath, closed, whose points sit on at
 * most two places (`M A L B L A Z`, `M A L B Z`), so it runs out and back over itself and shows two nodes on one segment.
 * Shared with `scripts/repair-drawings.mjs`, which rewrites such a path as the open line `M A L B`.
 * @returns the two points of the line, or null when `d` is not such a path
 */
export const retracedLine = (d: string): [[number, number], [number, number]] | null => {
  let segments: Array<[string, ...number[]]>
  try {
    segments = (new SvgPath(d).abs().unshort() as unknown as { segments: Array<[string, ...number[]]> }).segments
  } catch {
    return null
  }
  if (segments.length < 3 || segments[0][0] !== 'M' || segments[segments.length - 1][0] !== 'Z') return null
  const points: Array<[number, number]> = []
  let at: [number, number] = [segments[0][1] as number, segments[0][2] as number]
  points.push(at)
  for (const seg of segments.slice(1, -1)) {
    if (seg[0] === 'L') at = [seg[1] as number, seg[2] as number]
    else if (seg[0] === 'H') at = [seg[1] as number, at[1]]
    else if (seg[0] === 'V') at = [at[0], seg[1] as number]
    else return null
    points.push(at)
  }
  const same = (p: [number, number], q: [number, number]): boolean => Math.abs(p[0] - q[0]) < 1e-6 && Math.abs(p[1] - q[1]) < 1e-6
  const distinct = points.filter((p, i) => points.findIndex((q) => same(p, q)) === i)
  return distinct.length === 2 ? [distinct[0], distinct[1]] : null
}

export interface Finding {
  /** stable rule name, e.g. `duplicate-id` */
  code: string
  /** human-readable */
  message: string
  /** id of the offending element, when it has one */
  id?: string
}

/** Validator for one `se:*` attribute: `true` when the value parses, else a reason. */
export type AttrValidator = (value: string, elem: Element) => true | string

const attrValidators = new Map<string, AttrValidator>()

/**
 * Register the parser-backed check for an `se:*` attribute a module owns.
 * Modules call this from their `init`, like `registerGeometryRemap`.
 * @param attrName e.g. `se:fx`
 */
export const registerAttrValidator = (attrName: string, validator: AttrValidator): void => {
  attrValidators.set(attrName, validator)
}

/** A check a module owns that looks at one element and returns what is wrong with it (messages, empty when healthy). */
export type ElementCheck = (elem: Element) => string[]

const elementChecks = new Map<string, ElementCheck>()

/**
 * Register a per-element check, reported under `code` (e.g. the live stack's `se-stack`).
 * @param code stable rule name
 */
export const registerElementCheck = (code: string, check: ElementCheck): void => {
  elementChecks.set(code, check)
}

/** Validator for attributes that hold SVG path data (`se:fx-d`, `se:orig-d`, `se:taper-d`). */
export const pathDataValidator: AttrValidator = (value) => {
  if (BAD_NUMBER_RE.test(value)) return 'contains a non-number'
  if (!/^\s*[Mm]/.test(value)) return 'does not start with a moveto'
  return /^[MmLlHhVvCcSsQqTtAaZz0-9eE+\-.,\s]*$/.test(value) ? true : 'is not path data'
}

/** Presentation attributes that may reference another element as `url(#id)`. */
const URL_REF_ATTRS = ['fill', 'stroke', 'filter', 'clip-path', 'mask', 'marker-start', 'marker-mid', 'marker-end']
/** Attributes whose value is a number and so must never contain NaN & co. */
const NUMERIC_ATTRS = [
  'x', 'y', 'width', 'height', 'cx', 'cy', 'r', 'rx', 'ry', 'x1', 'y1', 'x2', 'y2',
  'points', 'd', 'transform', 'dx', 'dy', 'stroke-width', 'font-size', 'opacity', 'fill-opacity', 'stroke-opacity'
]
/** Elements that are never rendered, so nothing but the in-group dimming (see `setContext`) ever gives them an `opacity`. */
const NON_RENDERED = new Set(['title', 'desc', 'metadata', 'defs', 'style'])
/**
 * The `pointer-events` the editor once wrote on the drawing (roadmap R11 moved it to the canvas's interaction sheet): an
 * `inherit` on every element it created or loaded, `all` / `none` on the layers, the whole style of a dimmed sibling.
 */
const EDITOR_POINTER_RE = /(?:^|;)\s*pointer-events\s*:\s*inherit\b/
const LAYER_POINTER_RE = /(?:^|;)\s*pointer-events\s*:/
const DIMMED_STYLE_RE = /^\s*pointer-events\s*:\s*none\s*;?\s*$/
/**
 * What never belongs directly in a layer: a resource (it lives in the drawing's `<defs>`) or metadata. Ungrouping an imported
 * file once put its `<defs>`, `<style>`, masks and `<metadata>` there (`hoist-resources.ts`).
 */
const LAYER_RESOURCES = new Set([
  'defs', 'style', 'metadata', 'mask', 'clipPath', 'filter', 'linearGradient', 'radialGradient', 'pattern', 'marker', 'symbol'
])
/** An XML escape the layer rename once stored as text (`toXml`'s own spellings). */
const ESCAPED_ENTITY = /&(?:amp|lt|gt|quot|#x27);/
/** Children allowed directly under `<svg id="svgcontent">` besides layers. */
const ROOT_CHILDREN = new Set(['defs', 'title', 'metadata', 'desc', 'style'])

/**
 * The cursor the text edit once wrote on a `<text>` (`cursor: text` while editing, `cursor: move` after): the editor's state,
 * saved with the drawing. The edit's cursor is a mark on the interaction sheet now (text-actions.ts).
 */
export const EDITOR_CURSOR_RE = /(?:^|;)\s*cursor\s*:\s*(?:move|text)\s*(?=;|$)/i

const ZERO = String.raw`[-+]?0*\.?0+`
const ONE = String.raw`\+?0*1(?:\.0*)?`
const SEP = String.raw`(?:\s*,\s*|\s+)`
/** CSS written into a `transform` attribute (a 3D function, a value with a unit): the browser then ignores all of it. */
const CSS_IN_TRANSFORM_RE = /\b(?:perspective|matrix3d|(?:rotate|translate|scale)(?:X|Y|Z|3d))\s*\(|\d(?:deg|g?rad|turn|px|%)/

/** A transform item that does nothing: `matrix(1 0 0 1 0 0)`, `translate(0)`, `translate(0 0)`. */
const IDENTITY_ITEM_RE = new RegExp(String.raw`\b(?:matrix\(\s*${ONE}${SEP}${ZERO}${SEP}${ZERO}${SEP}${ONE}${SEP}${ZERO}${SEP}${ZERO}\s*\)|translate\(\s*${ZERO}(?:${SEP}${ZERO})?\s*\))[\s,]*`, 'g')
/**
 * A transform attribute without its identity items (a press that wobbled under the drag threshold once left the drag's
 * `matrix(1 0 0 1 0 0)` in front of a group's matrix, and it was saved), trimmed; `''` when nothing else is left. Shared with
 * `scripts/repair-drawings.mjs`.
 */
export const withoutIdentityItems = (transform: string): string => transform.replace(IDENTITY_ITEM_RE, '').trim()

/**
 * The colour dialog once read a loaded gradient's stops by pattern and wrote them back broken: a `#` in front of a colour name or
 * function (`#blue`, `#rgb(0,0,0)`), and a percent offset as a whole number (`50%` became `50`). These two give the value that was
 * meant, or null for one that is fine. Shared with `scripts/repair-drawings.mjs`.
 */
export const unhashedColor = (color: string): string | null => {
  const rest = /^\s*#(.*\S)\s*$/.exec(color)?.[1]
  if (!rest || /^(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(rest)) return null
  return /^(?:[a-z]+|(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(.*\))$/i.test(rest) ? rest : null
}
/**
 * Offsets above 1 are legal SVG (they clamp), so only a gradient that says what the dialog's gradients say is read as broken.
 * @param attr reads an attribute of the gradient
 */
export const unscaledOffset = (offset: string | null, attr: (name: string) => string | null): number | null => {
  const n = Number(offset)
  const dialogMade = attr('gradientUnits') === 'objectBoundingBox' && attr('spreadMethod') !== null
  return dialogMade && Number.isInteger(n) && n > 1 && n <= 100 ? n / 100 : null
}

/** The group Crop Image drew its box in: a dashed blue rect and its eight round handles, nothing else. */
const isLeftCropBox = (g: Element): boolean => {
  const [box, ...handles] = Array.from(g.children)
  return handles.length === 8 && box.localName === 'rect' && box.getAttribute('stroke') === '#3b82f6' &&
    box.getAttribute('fill') === 'transparent' &&
    handles.every((h) => h.localName === 'circle' && h.getAttribute('fill') === '#3b82f6' && h.getAttribute('stroke') === '#fff')
}

/** The elements that draw geometry or a picture, and so hold no words. */
const SHAPE_TAGS = new Set(['rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'path', 'image', 'use'])
/** What draws something, and so only ever sits in a container. */
const DRAWN_TAGS = new Set([...SHAPE_TAGS, 'g', 'text', 'svg', 'foreignObject'])

const URL_RE = /url\(\s*['"]?#([^'")\s]+)/g
const STACKED_TRANSLATE_RE = /translate\([^)]*\)[\s,]*translate\(/
const BAD_NUMBER_RE = /(?:^|[^A-Za-z])(NaN|undefined|Infinity)(?![A-Za-z])/

/** `url(#id)` → `id` */
const refOf = (value: string): string => value.replace(/^url\(\s*['"]?#/, '').replace(/['"]?\s*\)$/, '')

const idOf = (elem: Element): string | undefined => elem.getAttribute('id') || undefined

/**
 * Check a drawing for corruption.
 * @param svgContent the `<svg id="svgcontent">` element (or any drawing root)
 * @returns empty when healthy
 */
export const checkDrawing = (svgContent: Element): Finding[] => {
  const findings: Finding[] = []
  const add = (code: string, message: string, elem: Element): void => {
    const id = elem && idOf(elem)
    findings.push(id ? { code, message, id } : { code, message })
  }

  const all = Array.from(svgContent.querySelectorAll('*'))
  const seenFaces = new Set<string>()

  // se-attr-parse on the drawing root itself (descendants are checked in the loop below)
  for (const attr of Array.from(svgContent.attributes)) {
    const validator = attr.name.startsWith('se:') ? attrValidators.get(attr.name) : undefined
    const verdict = validator ? validator(attr.value, svgContent) : true
    if (verdict !== true) add('se-attr-parse', `<${svgContent.localName}> ${attr.name}="${attr.value.slice(0, 60)}": ${verdict}`, svgContent)
  }

  // empty-id: the ID field emptied used to write a blank id, which nothing can name
  for (const el of all) {
    if (el.getAttribute('id') === '') add('empty-id', `<${el.localName}> has a blank id`, el)
  }

  // duplicate-id
  const ids = new Map<string, number>()
  for (const el of all) {
    const id = el.getAttribute('id')
    if (id) ids.set(id, (ids.get(id) ?? 0) + 1)
  }
  for (const [id, count] of ids) {
    if (count > 1) findings.push({ code: 'duplicate-id', message: `id "${id}" is used by ${count} elements`, id })
  }
  if (svgContent.getAttribute('id')) ids.set(svgContent.getAttribute('id') as string, 1)

  const looseText = (el: Element): void => {
    const node = Array.from(el.childNodes).find((n) => (n.nodeType === 3 || n.nodeType === 4) && /\S/.test(n.nodeValue ?? ''))
    if (node) add('stray-text', `<${el.localName}> holds the loose text "${(node.nodeValue ?? '').trim().slice(0, 40)}"`, el)
  }
  if (svgContent.localName === 'svg') looseText(svgContent)

  // shared-effect-filter: an effect's region is in user space, sized to the one element that wears it, so a second wearer is
  // clipped or not drawn at all (Split Into Grid once gave every cell the shape's filter)
  const wearers = new Map<string, Element[]>()
  for (const el of all) {
    // a filter on a clip's shape does nothing
    const worn = el.closest('clipPath') ? null : el.getAttribute('filter')
    if (worn) wearers.set(refOf(worn), [...wearers.get(refOf(worn)) ?? [], el])
  }
  for (const filter of all) {
    if (filter.localName !== 'filter' || !filter.hasAttribute('data-fx') || filter.getAttribute('filterUnits') !== 'userSpaceOnUse') continue
    const users = wearers.get(filter.getAttribute('id') ?? '') ?? []
    // silhouettes that are copies of one another, all out of sight in <defs>, are clipped by nothing
    if (users.length > 1 && users.some((el) => !el.closest('defs'))) add('shared-effect-filter', `<filter> "${filter.getAttribute('id')}" sizes its region to one element and ${users.length} wear it`, users[1])
  }

  // collapsed-blur-region: a blur's default region is a share of the shape's box, which is empty for an axis-aligned
  // line, so the line was not drawn at all
  for (const filter of all) {
    if (filter.localName !== 'filter' || filter.getAttribute('filterUnits') === 'userSpaceOnUse' || !ownsBlurRegion(filter)) continue
    const hidden = (wearers.get(filter.getAttribute('id') ?? '') ?? []).find((el) => collapsesBoxRegion(el))
    if (hidden) add('collapsed-blur-region', `<filter> "${filter.getAttribute('id')}" takes its region from a flat shape's box, which hides it`, hidden)
  }

  for (const el of all) {
    const tag = el.localName

    // dangling-ref
    for (const name of URL_REF_ATTRS) {
      const value = el.getAttribute(name)
      if (value) {
        for (const m of value.matchAll(URL_RE)) {
          if (!ids.has(m[1])) add('dangling-ref', `<${tag}> ${name}="${value}" references a missing element`, el)
        }
      }
    }
    // the style attribute, or a <style> sheet's rules
    const style = tag === 'style' ? el.textContent : el.getAttribute('style')
    if (style) {
      for (const m of style.matchAll(URL_RE)) {
        if (!ids.has(m[1])) add('dangling-ref', `<${tag}> style references a missing element #${m[1]}`, el)
      }
    }
    for (const href of [el.getAttribute('href'), el.getAttributeNS(NS.XLINK, 'href')]) {
      if (href && href.startsWith('#') && !ids.has(href.slice(1))) {
        add('dangling-ref', `<${tag}> href="${href}" references a missing element`, el)
      }
    }

    // undefined-element: an element built from something that was not one (pasting a JSON array from a note once did)
    if (tag === 'undefined') add('undefined-element', '<undefined> is not an SVG element', el)

    // null-paint: a missing paint written as the word, which no renderer reads
    for (const name of ['fill', 'stroke']) {
      if (el.getAttribute(name) === 'null') add('null-paint', `<${tag}> ${name}="null" is not a paint`, el)
    }

    // bad-number
    for (const name of NUMERIC_ATTRS) {
      const value = el.getAttribute(name)
      if (value && BAD_NUMBER_RE.test(value)) {
        add('bad-number', `<${tag}> ${name}="${value.length > 60 ? value.slice(0, 60) + '…' : value}" contains a non-number`, el)
      }
    }

    // bad-path-data: a `d` that stops parsing part way draws only what came before (the node editor once curved a straight
    // segment into a `C` with no handles, and the next save dropped the rest of the path)
    const d = tag === 'path' ? el.getAttribute('d') : null
    if (d && !BAD_NUMBER_RE.test(d) && (new SvgPath(d) as unknown as { err: string }).err) {
      add('bad-path-data', `<path> d="${d.length > 60 ? d.slice(0, 60) + '…' : d}" does not parse`, el)
    }

    // unlinked-brush: a brushed group names the library brush it follows (`se:brush-from`); the brush went (deleting one unlinks its
    // strokes, which keep their own copy of the art)
    const link = tag === 'g' ? el.getAttribute('se:brush-from') : null
    if (link && !all.some((d) => d.localName === 'g' && d.getAttribute('id') === link && d.hasAttribute('se:brush'))) {
      add('unlinked-brush', `<g> se:brush-from="${link}" names a brush the drawing does not have`, el)
    }

    // stray-text-in-defs
    if (tag === 'defs') {
      for (const node of Array.from(el.childNodes)) {
        if (node.nodeType === 3 && /\S/.test(node.nodeValue ?? '')) {
          add('stray-text-in-defs', `<defs> holds the text "${(node.nodeValue ?? '').trim().slice(0, 40)}"`, el)
        }
      }
    }

    // stray-text: text loose in a group or the root is drawn by nothing and saved for ever (the text of a `<script>` or a
    // `<flowRoot>` the load removed was left there, core/sanitize.ts)
    if (tag === 'g' && !el.closest('foreignObject, metadata, text')) looseText(el)

    // brush-leftover: the hidden artwork copy, the generated art or the invisible spine of a brushed path outside its
    // brushed group (Ungroup once set all three free, until 2026-12): objects nobody can see, left in the drawing
    const part = ['se:art-src', 'se:art-out', 'se:art-spine'].find((name) => el.hasAttribute(name))
    if (part && !el.parentElement?.hasAttribute('se:art-brush')) add('brush-leftover', `<${tag}> has ${part} outside a brushed group`, el)
    // brush-spine-shown: the centre line of a brushed path is hidden by its opacity, which Copy style, and the opacity field
    // after node editing, once wrote over (until 2027-01)
    else if (part === 'se:art-spine' && el.getAttribute('opacity') !== '0') add('brush-spine-shown', `<${tag}> is the centre line of a brushed path and is not hidden`, el)

    // text-in-shape: a shape holding words or rows, which nothing draws (typing reached whatever was selected while a text
    // was being edited, until 2026-12)
    if (SHAPE_TAGS.has(tag) && !el.closest('foreignObject, metadata, text') &&
        Array.from(el.childNodes).some((n) => n.nodeName === 'tspan' || ((n.nodeType === 3 || n.nodeType === 4) && /\S/.test(n.nodeValue ?? '')))) {
      add('text-in-shape', `<${tag}> holds text`, el)
    }

    // shape-in-shape: an object inside a shape or a text, which nothing draws (a double-click inside a mask made the shape
    // under it the editing context, until 2026-12, and what was drawn next went into it)
    if ((SHAPE_TAGS.has(tag) || tag === 'text') && !el.closest('foreignObject, metadata') &&
        Array.from(el.children).some((c) => DRAWN_TAGS.has(c.localName) && c.namespaceURI === NS.SVG)) {
      add('shape-in-shape', `<${tag}> holds an object, which is never drawn`, el)
    }

    // active-content: a script or an event handler in the drawing runs wherever the file is shown; another file's markup
    // gets in through `svgCanvas.sanitizeIncoming` only
    if (!el.closest('metadata') && (tag === 'script' || Array.from(el.attributes).some((a) => !a.namespaceURI && /^on/i.test(a.name)))) {
      add('active-content', `<${tag}> holds a script or an event handler`, el)
    }

    // text-whitespace: layout whitespace between the rows of a text (the save layout indented them until 2026-12): under
    // xml:space="preserve" it renders as spaces outside the editor and pulls a centred or end-anchored row off its x.
    if ((tag === 'text' || tag === 'tspan' || tag === 'textPath') && el.firstElementChild &&
        Array.from(el.childNodes).some((node) => node.nodeType === 3 && isLayoutSpace(node.nodeValue ?? ''))) {
      add('text-whitespace', `<${tag}> holds whitespace-only text between its rows`, el)
    }

    // stacked-translate: a run of translate() items in one transform list (a nudge that
    // was never consolidated); recalculateDimensions/moveSelectedElements merge them.
    const transform = el.getAttribute('transform')
    if (transform && STACKED_TRANSLATE_RE.test(transform)) {
      add('stacked-translate', `<${tag}> transform="${transform.length > 60 ? transform.slice(0, 60) + '…' : transform}" stacks translate() items`, el)
    }

    // css-transform: a `style`'s CSS `transform` copied into the attribute, which cannot say it
    if (transform && CSS_IN_TRANSFORM_RE.test(transform)) {
      add('css-transform', `<${tag}> transform="${transform.length > 60 ? transform.slice(0, 60) + '…' : transform}" holds CSS syntax`, el)
    }
    // identity-transform: an item that does nothing in a transform list (the drag's own translate, left by a press that never
    // became a drag)
    if (transform && withoutIdentityItems(transform) !== transform.trim()) {
      add('identity-transform', `<${tag}> transform="${transform.length > 60 ? transform.slice(0, 60) + '…' : transform}" holds an identity item`, el)
    }

    // empty-path: a <path> with no `d`; measuring a turned rect once added one to the drawing on every call (an overlay that is
    // never saved is not part of the drawing)
    if (tag === 'path' && !el.hasAttribute('d') && !el.closest('[data-se-ephemeral]')) {
      add('empty-path', '<path> has no d attribute', el)
    }

    // crop-box-leak: Crop Image once drew its dashed box and eight handles beside the image, inside the drawing, and every
    // save while cropping (or any way out but Apply / Cancel) kept them. The box is an overlay outside the drawing now.
    if (tag === 'g' && isLeftCropBox(el)) add('crop-box-leak', 'the crop box of Crop Image was left in the drawing', el)

    // dimmed-leak: the in-group dimming (once `opacity="0.33"` on the siblings of the group being edited) outlived the group
    // context: an undo once restored it from a snapshot taken inside the group. It shows on the never-rendered siblings
    // (a layer's <title>, the root's <defs>). The dimming is now a rule in the interaction sheet, never on the drawing.
    if (NON_RENDERED.has(tag) && el.hasAttribute('opacity')) {
      add('dimmed-leak', `<${tag}> has opacity="${el.getAttribute('opacity')}" (the in-group dimming outlived the group)`, el)
    }

    // editor-pointer-events: the editor's interaction state saved as the drawing's (roadmap R11: it is in the canvas's
    // interaction sheet now). The `inherit` it put on what it created or loaded, a layer's `all` / `none`, and the
    // `pointer-events: none` that replaced a dimmed sibling's whole style.
    const inline = el.getAttribute('style') ?? ''
    if (inline && (EDITOR_POINTER_RE.test(inline) || DIMMED_STYLE_RE.test(inline) ||
        (tag === 'g' && el.classList.contains('layer') && LAYER_POINTER_RE.test(inline)))) {
      add('editor-pointer-events', `<${tag}> style="${inline.length > 60 ? inline.slice(0, 60) + '…' : inline}" holds the editor's pointer-events state`, el)
    }

    // unquoted-font-family: a family CSS cannot read unquoted (`Press Start 2P`): the declaration is dropped and the text is
    // drawn in the inherited font. The font library once wrote names as they were.
    const family = el.getAttribute('font-family')
    if (family && cssFontFamily(family) !== family) {
      add('unquoted-font-family', `<${tag}> font-family="${family.slice(0, 60)}" is not a CSS font family`, el)
    }

    // duplicate-font-face: a second copy of an embedded font. Every export of a file that was exported and opened again
    // once added one.
    if (tag === 'style') {
      const faces = el.textContent?.match(EMBEDDED_FACE_RE) ?? []
      const repeated = faces.filter((face) => seenFaces.size === seenFaces.add(face).size)
      if (repeated.length) {
        add('duplicate-font-face', 'an embedded font is held more than once', el.parentElement ?? el)
      }
    }

    // creation-fade: the fade-in of a new shape (an `<animate>` of its opacity, begun from script) saved in the drawing. The
    // shape was settled 200 ms after its release, outside the history, and an undo could bring back that half-made state:
    // the shape it sits on may be a leftover of an undone creation (at half opacity). The fade is an animation of what is
    // shown now, never of the drawing.
    if (tag === 'animate' && el.getAttribute('attributeName') === 'opacity' && el.getAttribute('begin') === 'indefinite' &&
        el.getAttribute('fill') === 'freeze') {
      add('creation-fade', `<${el.parentElement?.localName ?? '?'}${el.parentElement?.id ? ` id="${el.parentElement.id}"` : ''}> holds the editor's creation fade (an undone creation may have left it behind)`, el.parentElement ?? el)
    }

    // editor-cursor-style: the text edit's cursor saved on the <text>
    if (tag === 'text' && EDITOR_CURSOR_RE.test(inline)) {
      add('editor-cursor-style', `<text> style="${inline.length > 60 ? inline.slice(0, 60) + '…' : inline}" holds the text edit's cursor`, el)
    }

    // group-too-deep: groups nested past what the editor will make (group-depth.ts). Reported once, on the first group past the
    // limit; the ones inside it are deeper still.
    if ((tag === 'g' || tag === 'a') && groupDepth(el) === MAX_GROUP_DEPTH + 1) {
      add('group-too-deep', `<${tag}> is nested more than ${MAX_GROUP_DEPTH} groups deep`, el)
    }

    // retraced-path: a closed two-point line (the Pen once closed a path finished on its last point)
    if (tag === 'path' && retracedLine(el.getAttribute('d') ?? '')) {
      add('retraced-path', '<path> is a closed line that runs out and back over itself', el)
    }

    // clip-content: a `<clipPath>` holding what cannot clip (a group, an image), so what it clips shows nothing. Set Clip once
    // copied a group or an image in as it was (clip-mask.ts `clipShapes`).
    if (tag === 'clipPath' && Array.from(el.children).some((c) => ['g', 'a', 'image', 'svg', 'foreignObject'].includes(c.tagName))) {
      add('clip-content', '<clipPath> holds a group or an image, which clips everything away', el)
    }

    // mask-feather-lost: a feathered mask whose silhouette lost its blur. Saving once dropped every `style` that began with the
    // editor's `pointer-events` state, and the feather is appended to exactly that style (clip-mask.ts `applyFeatherTo`; a load
    // turns it into a `filter` attribute). An inverted mask holds its silhouettes in one `data-mask-invert` group.
    const feather = Number(el.getAttribute('data-feather') || 0)
    if (feather && el.hasAttribute('mask')) {
      const mask = svgContent.querySelector(`mask[id="${refOf(el.getAttribute('mask') as string)}"]`)
      const holder = mask?.children.length === 1 && mask.firstElementChild?.hasAttribute('data-mask-invert') ? mask.firstElementChild : mask
      if (holder && Array.from(holder.children).some((child) => !/blur\(/.test(`${child.getAttribute('style') ?? ''} ${child.getAttribute('filter') ?? ''}`))) {
        add('mask-feather-lost', `<${tag}> has data-feather="${feather}" but its mask silhouette is not blurred`, el)
      }
    }

    // gradient-stop-value: stops the colour dialog wrote back broken
    if (tag === 'linearGradient' || tag === 'radialGradient') {
      for (const stop of Array.from(el.children)) {
        const color = /(?:^|;)\s*stop-color\s*:\s*([^;]+)/i.exec(stop.getAttribute('style') ?? '')?.[1] ?? stop.getAttribute('stop-color') ?? ''
        if (unhashedColor(color) !== null) add('gradient-stop-value', `<stop> colour "${color}" is not a colour`, el)
        if (unscaledOffset(stop.getAttribute('offset'), (n) => el.getAttribute(n)) !== null) {
          add('gradient-stop-value', `<stop> offset "${stop.getAttribute('offset')}" is a percentage written as a fraction`, el)
        }
      }
    }

    // module-owned checks (se-stack, …): only elements with `se:` state are worth the call
    if (elementChecks.size && Array.from(el.attributes).some((a) => a.name.startsWith('se:'))) {
      for (const [code, check] of elementChecks) {
        let problems: string[]
        try {
          problems = check(el)
        } catch (err) {
          problems = [`check threw: ${err instanceof Error ? err.message : err}`]
        }
        for (const message of problems) add(code, `<${tag}> ${message}`, el)
      }
    }

    // se-attr-parse
    for (const attr of Array.from(el.attributes)) {
      const validator = attr.name.startsWith('se:') ? attrValidators.get(attr.name) : undefined
      if (!validator) continue
      let verdict: true | string
      try {
        verdict = validator(attr.value, el)
      } catch (err) {
        verdict = `validator threw: ${err instanceof Error ? err.message : err}`
      }
      if (verdict !== true) add('se-attr-parse', `<${tag}> ${attr.name}="${attr.value.slice(0, 60)}": ${verdict}`, el)
    }
  }

  // layer-shape
  const layerNames = new Map<string, Element>()
  for (const child of Array.from(svgContent.children)) {
    const tag = child.localName
    // another app's own element (`sodipodi:namedview`) is data beside the drawing, not an object of it
    if (ROOT_CHILDREN.has(tag) || isForeignNS(child.namespaceURI)) continue
    if (tag !== 'g' || !child.classList.contains('layer')) {
      add('layer-shape', `<${tag}> sits directly under the drawing root instead of inside a layer`, child)
      continue
    }
    // layer-name-duplicate: name-keyed lookups (`getLayerByName`, the saved layer list) reach only one of two layers with a name
    const name = child.querySelector(':scope > title')?.textContent
    if (name) {
      // layer-name-escaped: a rename stored the XML escapes as the name itself (`Tom&#x27;s` in place of `Tom's`)
      if (ESCAPED_ENTITY.test(name)) add('layer-name-escaped', `the layer name "${name}" holds XML escapes as text`, child)
      if (layerNames.has(name)) add('layer-name-duplicate', `two layers are named "${name}" (a layer is told apart by its name in saved layer lists and older commands)`, child)
      else layerNames.set(name, child)
    }
    // resource-in-layer
    for (const kid of Array.from(child.children)) {
      if (LAYER_RESOURCES.has(kid.localName)) add('resource-in-layer', `<${kid.localName}> sits in a layer as if it were a shape (it belongs in <defs>)`, kid)
    }
  }

  return findings
}
