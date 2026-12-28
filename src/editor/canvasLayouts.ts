/**
 * canvasLayouts.ts — saved canvas "layouts" (templates) for the Canvas Settings
 * popover (`seCanvasSettings.js`).
 *
 * A layout captures the whole canvas as-is: its proportions, page background
 * color, and every shape/text object. Applying a layout overwrites *only* the
 * canvas proportions and background color, and adds the saved objects on a
 * separate layer named `Layout: <name>` (a comment layer's notes go to a comment
 * layer of their own, and a hidden or faded layer's objects stay so in a group),
 * all in one undo step. That layer is left inactive after
 * apply, so its objects are protected by svgedit's native layer behavior
 * (inactive layers get `pointer-events: none`) — the user must switch to the
 * layer before they can move its placeholders. Pre-existing canvas objects are
 * never touched (we only add layers; we never call `setSvgString`).
 *
 * Persistence mirrors the canvas-size presets: a host `userDataAdapter`
 * (`getCanvasLayouts`/`setCanvasLayouts`) when present, else `localStorage`.
 *
 * A host can instead own the layouts as its own files (the Obsidian plugin keeps
 * each one as a drawing in a vault folder): `getCanvasLayouts` then returns
 * entries with an `id` (stable key, e.g. a file path), a `thumbnail` URL, a
 * `group` label, a `vaultLink` to stamp onto the applied objects and `readOnly`
 * (the popover offers no overwrite/delete for them), and `saveCanvasLayout`
 * receives each newly saved layout instead of the whole array.
 */
import { removeIds } from '@svgedit/svgcanvas/core/model/edit.ts'
import { NS } from '@svgedit/svgcanvas/core/namespaces.ts'
import { sanitizeSvg } from '@svgedit/svgcanvas/core/sanitize.ts'
import { getUserDataAdapter } from './userDataAdapter.ts'
import { error as logError } from '@svgedit/svgcanvas/common/logger.ts'

/** One saved layout. Only name/w/h/bg/svg are required; the rest come from a host. */
export interface CanvasLayout {
  name: string
  w: number
  h: number
  bg: string
  svg: string
  /** The gradient element's XML, when `bg` is `gradient`. */
  bgGradient?: string
  /** Stable key when names can repeat (a host file path); defaults to `name`. */
  id?: string
  /** Image URL for the picker; without one the picker renders `svg` itself. */
  thumbnail?: string
  /** Picker section heading, e.g. the folder the layout lives in. */
  group?: string
  /** Stamped as `data-vault-link` on every applied object (provenance / backlinks). */
  vaultLink?: string
  /** The host manages this entry; the popover offers no overwrite / delete. */
  readOnly?: boolean
}

/** The key a layout is addressed by in commands (`id`, else `name`). */
export const layoutKey = (l: CanvasLayout): string => l.id || l.name

const STORAGE_KEY = 'svg-edit-canvas-layouts'
const LAYER_PREFIX = 'Layout: '

/**
 * Keep only well-formed layout entries.
 * */
const sanitizeLayouts = (arr: unknown): CanvasLayout[] =>
  (Array.isArray(arr) ? arr : [])
    .filter(l =>
      l && typeof l.name === 'string' && l.name.trim() &&
      Number.isFinite(l.w) && l.w > 0 &&
      Number.isFinite(l.h) && l.h > 0 &&
      typeof l.svg === 'string' && l.svg)
    .map(({ name, w, h, bg, svg, bgGradient, id, thumbnail, group, vaultLink, readOnly }) => {
      const layout: CanvasLayout = { name, w, h, bg: typeof bg === 'string' ? bg : '#FFFFFF', svg }
      if (typeof bgGradient === 'string' && bgGradient) layout.bgGradient = bgGradient
      if (typeof id === 'string' && id) layout.id = id
      if (typeof thumbnail === 'string' && thumbnail) layout.thumbnail = thumbnail
      if (typeof group === 'string' && group) layout.group = group
      if (typeof vaultLink === 'string' && vaultLink) layout.vaultLink = vaultLink
      if (readOnly === true) layout.readOnly = true
      return layout
    })

/**
 * Load saved layouts via the host adapter, else localStorage. Returns [] when
 * nothing valid is stored.
 * */
export const loadLayouts = (): CanvasLayout[] => {
  try {
    const adapter = getUserDataAdapter()
    if (adapter && typeof adapter.getCanvasLayouts === 'function') {
      return sanitizeLayouts(adapter.getCanvasLayouts())
    }
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(STORAGE_KEY)
      return sanitizeLayouts(raw ? JSON.parse(raw) : null)
    }
  } catch (err) {
    logError('Failed to load canvas layouts', err, 'canvasLayouts')
  }
  return []
}

/**
 * Persist layouts via the host adapter, else localStorage.
 * */
export const saveLayouts = (layouts: CanvasLayout[]): void => {
  try {
    const adapter = getUserDataAdapter()
    if (adapter && typeof adapter.setCanvasLayouts === 'function') {
      adapter.setCanvasLayouts(layouts.map(l => ({ ...l })))
    } else if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(layouts))
    }
  } catch (err) {
    logError('Failed to persist canvas layouts', err, 'canvasLayouts')
  }
}

/**
 * Save one layout: handed to the host's `saveCanvasLayout` when it has one (the
 * host decides where it goes and what it is called), else upserted by name into
 * the stored array.
 * */
export const saveLayout = (layout: CanvasLayout): void => {
  const adapter = getUserDataAdapter()
  if (adapter && typeof adapter.saveCanvasLayout === 'function') {
    try {
      Promise.resolve(adapter.saveCanvasLayout({ ...layout })).catch(err =>
        logError('Failed to save canvas layout', err, 'canvasLayouts'))
    } catch (err) {
      logError('Failed to save canvas layout', err, 'canvasLayouts')
    }
    return
  }
  const layouts = loadLayouts()
  const at = layouts.findIndex(l => !l.readOnly && l.name === layout.name)
  if (at >= 0) layouts[at] = layout
  else layouts.push(layout)
  saveLayouts(layouts)
}

/**
 * Capture the current canvas (size, page background, and full SVG) as a layout.
 * @param editor The owning Editor instance
 */
export const captureCurrentLayout = (editor: EditorInstance, name: string): CanvasLayout => {
  const { svgCanvas, configObj } = editor
  const res = svgCanvas.getResolution()
  const layout: CanvasLayout = {
    name: name.trim(),
    w: Math.round(res.w),
    h: Math.round(res.h),
    bg: configObj.pref('bkgd_color') || '#FFFFFF',
    svg: svgCanvas.getSvgString()
  }
  if (layout.bg === 'gradient') layout.bgGradient = configObj.pref('bkgd_gradient') || ''
  return layout
}

const isLayer = (el: Element): boolean => el.localName === 'g' && el.classList.contains('layer')
const layerTitle = (layer: Element): string => layer.querySelector(':scope > title')?.textContent ?? ''

/** What a source layer does to its objects (hidden, faded, blended…): everything but its identity and layer flags. */
const layerLook = (layer: Element): Attr[] =>
  Array.from(layer.attributes).filter(a => a.name !== 'class' && a.name !== 'id' && !a.name.startsWith('se:'))

/** A layout's content: its defs, and the objects of its layers, apart from those of comment layers. */
const readLayout = (svgCanvas: EditorInstance['svgCanvas'], svg: string, vaultLink?: string) => {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
  if (doc.querySelector('parsererror')) return null
  const root = doc.documentElement
  sanitizeSvg(root) // a layout is a file from outside, like any drawing that is opened
  const adopt = (el: Element) => document.importNode(el, true)
  const defs = Array.from(root.querySelectorAll(':scope > defs > *'), adopt)
  const art: Element[] = []
  const notes: Element[] = []
  let notesFlags: Attr[] = []
  let notesBelow = false
  for (const layer of Array.from(root.children).filter(isLayer)) {
    let objects = Array.from(layer.children).filter(el => el.localName !== 'title').map(adopt)
    if (!objects.length) continue
    // Same provenance stamp an editable vault import carries (insertImage.ts),
    // so the host can list the layout's source among the drawing's links.
    if (vaultLink) objects.forEach(el => el.setAttribute('data-vault-link', vaultLink))
    const look = layerLook(layer)
    if (look.length) {
      // the layout gets one layer, so a layer's own look goes on a group of its objects
      const group = document.createElementNS(NS.SVG, 'g')
      look.forEach(a => group.setAttributeNS(a.namespaceURI, a.name, a.value))
      group.setAttribute('id', svgCanvas.getNextId())
      group.append(...objects)
      objects = [group]
    }
    if (layer.getAttributeNS(NS.SE, 'comment') === 'true') {
      if (!notes.length) {
        notesFlags = Array.from(layer.attributes).filter(a => a.name.startsWith('se:'))
        notesBelow = !art.length
      }
      notes.push(...objects)
    } else art.push(...objects)
  }
  // fresh ids, with every internal reference (url(#…), href, se:*) following
  svgCanvas.remapElementIdsAndRefs([...defs, ...art, ...notes], () => svgCanvas.getNextId())
  return { defs, art, notes, notesFlags, notesBelow }
}

/**
 * Apply a layout: overwrite canvas proportions + background, then add the saved
 * objects on a fresh `Layout: <name>` layer (replacing any same-named layer from
 * a previous apply; a comment layer's notes go to a comment layer of their own).
 * Existing canvas objects are preserved. One undo step.
 * @param editor The owning Editor instance
 */
export const applyLayout = (editor: EditorInstance, layout: CanvasLayout): void => {
  const { svgCanvas } = editor
  // 1. Read the layout first: one that cannot be read changes nothing.
  const content = readLayout(svgCanvas, layout.svg, layout.vaultLink)
  if (!content) {
    logError('Failed to parse layout SVG', layout.name, 'canvasLayouts')
    return
  }
  // the content goes to its own layer, not into a group being edited
  svgCanvas.leaveContext()
  const originalLayer = svgCanvas.getCurrentDrawing().getCurrentLayer()
  const gradient = layout.bg === 'gradient' && layout.bgGradient
    ? editor.gradientElemFromXml(layout.bgGradient)
    : undefined

  svgCanvas.transact('Apply canvas layout', () => {
    // 2. Proportions + background (the only canvas-wide state a layout overwrites).
    svgCanvas.setResolution(layout.w, layout.h)
    editor.updateCanvas()
    // a gradient that was not saved with the layout cannot be shown: white
    const color = layout.bg === 'gradient' && !gradient ? '#FFFFFF' : layout.bg
    editor.setBackground(color, '', gradient, true)

    const { defs, art, notes, notesFlags, notesBelow } = content
    if (!defs.length && !art.length && !notes.length) return

    // 3. Build the layers loose and hand them to the model, defs first so references resolve.
    const svgContent = svgCanvas.getSvgContent()
    const layerName = LAYER_PREFIX + layout.name
    const notesName = `${layerName} (notes)`
    const replaced = Array.from(svgContent.children)
      .filter(el => isLayer(el) && [layerName, notesName].includes(layerTitle(el)))
    const makeLayer = (name: string, objects: Element[], flags: Attr[] = []) => {
      const layer = document.createElementNS(NS.SVG, 'g')
      flags.forEach(a => layer.setAttributeNS(a.namespaceURI, a.name, a.value))
      layer.setAttribute('class', 'layer')
      layer.setAttribute('id', svgCanvas.getNextId())
      const title = document.createElementNS(NS.SVG, 'title')
      title.textContent = name
      layer.append(title, ...objects)
      return layer
    }
    const layers = [makeLayer(layerName, art)]
    if (notes.length) {
      // notes stay on the side of the art they were on (a tracing template under it)
      const notesLayer = makeLayer(notesName, notes, notesFlags)
      if (notesBelow) layers.unshift(notesLayer)
      else layers.push(notesLayer)
    }
    if (defs.length) {
      svgCanvas.insertLooseElements(defs.map(el => ({ parent: svgCanvas.findDefs(), el })), 'Apply canvas layout')
    }
    svgCanvas.insertLooseElements(layers.map(el => ({ parent: svgContent, el })), 'Apply canvas layout')
    // added first, removed after: a drawing is never left with no layer
    if (replaced.length) {
      svgCanvas.snapshotHistory.edit('Apply canvas layout', (root) => removeIds(root, replaced.map(el => el.id)))
    }

    // 4. Back to the layer the user was on, so the layout layer is inactive
    //    (pointer-events: none) until it is explicitly selected.
    const wasReplaced = !originalLayer || replaced.includes(originalLayer)
    svgCanvas.identifyLayers()
    svgCanvas.setCurrentLayer(wasReplaced ? layerName : originalLayer)
  })
  editor.rightPanel.populateLayers()
  editor.updateCanvas()
}
