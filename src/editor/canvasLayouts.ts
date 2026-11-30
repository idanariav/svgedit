/**
 * canvasLayouts.ts — saved canvas "layouts" (templates) for the Canvas Settings
 * popover (`seCanvasSettings.js`).
 *
 * A layout captures the whole canvas as-is: its proportions, page background
 * color, and every shape/text object. Applying a layout overwrites *only* the
 * canvas proportions and background color, and re-injects the saved objects onto
 * a separate layer named `Layout: <name>`. That layer is left inactive after
 * apply, so its objects are protected by svgedit's native layer behavior
 * (inactive layers get `pointer-events: none`) — the user must switch to the
 * layer before they can move its placeholders. Pre-existing canvas objects are
 * never touched (we only add a layer; we never call `setSvgString`).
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
import { getUserDataAdapter } from './userDataAdapter.ts'
import { error as logError } from '@svgedit/svgcanvas/common/logger.ts'

/** One saved layout. Only name/w/h/bg/svg are required; the rest come from a host. */
export interface CanvasLayout {
  name: string
  w: number
  h: number
  bg: string
  svg: string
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
    .map(({ name, w, h, bg, svg, id, thumbnail, group, vaultLink, readOnly }) => {
      const layout: CanvasLayout = { name, w, h, bg: typeof bg === 'string' ? bg : '#FFFFFF', svg }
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
  return {
    name: name.trim(),
    w: Math.round(res.w),
    h: Math.round(res.h),
    bg: configObj.pref('bkgd_color') || '#FFFFFF',
    svg: svgCanvas.getSvgString()
  }
}

/**
 * Apply a layout: overwrite canvas proportions + background, then re-inject the
 * saved objects onto a fresh `Layout: <name>` layer (replacing any same-named
 * layer from a previous apply). Existing canvas objects are preserved.
 * @param editor The owning Editor instance
 */
export const applyLayout = (editor: EditorInstance, layout: CanvasLayout): void => {
  const { svgCanvas } = editor
  const drawing = svgCanvas.getCurrentDrawing()
  const originalLayer = drawing.getCurrentLayerName()

  // 1. Proportions + background (the only canvas-wide state a layout overwrites).
  svgCanvas.setResolution(layout.w, layout.h)
  editor.updateCanvas()
  editor.setBackground(layout.bg, undefined, undefined, true)

  // 2. Parse the saved canvas and collect its drawable objects + defs.
  const doc = new DOMParser().parseFromString(layout.svg, 'image/svg+xml')
  if (doc.querySelector('parsererror')) {
    logError('Failed to parse layout SVG', layout.name, 'canvasLayouts')
    return
  }
  const drawables: Element[] = []
  doc.querySelectorAll('g.layer').forEach(layer => {
    layer.childNodes.forEach(node => {
      if (node instanceof Element && node.localName !== 'title') drawables.push(node)
    })
  })
  const defs: Element[] = []
  doc.querySelector('defs')?.childNodes.forEach(node => {
    if (node instanceof Element) defs.push(node)
  })
  if (!drawables.length && !defs.length) return

  // 3. Convert to JSON and give every element a fresh unique id, remapping
  //    internal references — same scheme svgedit's paste flow uses
  //    (packages/svgcanvas/core/paste-elem.js).
  const defsJson = defs.map(n => svgCanvas.getJsonFromSvgElements(n))
  const drawJson = drawables.map(n => svgCanvas.getJsonFromSvgElements(n))
  const changedIDs: Record<string, string> = {}
  const checkIDs = (elem: import('@svgedit/svgcanvas').SVGElementJSON) => {
    if (elem?.attr?.id) {
      changedIDs[String(elem.attr.id)] = svgCanvas.getNextId()
      elem.attr.id = changedIDs[String(elem.attr.id)]
    }
    elem?.children?.forEach(checkIDs)
  }
  const remapReferences = (elem: import('@svgedit/svgcanvas').SVGElementJSON) => {
    const attrs = elem?.attr
    if (attrs) {
      for (const [attrName, attrVal] of Object.entries(attrs)) {
        if (typeof attrVal !== 'string' || !attrVal) continue
        if ((attrName === 'href' || attrName === 'xlink:href') && attrVal.startsWith('#')) {
          const refId = attrVal.slice(1)
          if (refId in changedIDs) attrs[attrName] = `#${changedIDs[refId]}`
          continue
        }
        const m = /url\(#([^)]+)\)/.exec(attrVal)
        if (m && m[1] in changedIDs) {
          attrs[attrName] = attrVal.replace(`#${m[1]}`, `#${changedIDs[m[1]]}`)
        }
      }
    }
    elem?.children?.forEach(remapReferences)
  }
  const all = [...defsJson, ...drawJson]
  all.forEach(checkIDs)
  all.forEach(remapReferences)

  // 4. Replace any same-named layer from a previous apply, then create fresh.
  const layerName = LAYER_PREFIX + layout.name
  if (drawing.hasLayer(layerName)) {
    svgCanvas.setCurrentLayer(layerName)
    svgCanvas.deleteCurrentLayer()
  }
  svgCanvas.createLayer(layerName) // becomes the current/active layer

  // 5. Inject defs (created on the layout layer, then moved into <defs>) and the
  //    drawable objects (which land on the current = layout layer).
  const defsElem = svgCanvas.findDefs()
  defsJson.forEach(j => {
    const el = svgCanvas.addSVGElementsFromJson(j)
    if (el) defsElem.append(el)
  })
  drawJson.forEach(j => {
    const el = svgCanvas.addSVGElementsFromJson(j)
    // Same provenance stamp an editable vault import carries (insertImage.ts),
    // so the host can list the layout's source among the drawing's links.
    if (el && layout.vaultLink) el.setAttribute('data-vault-link', layout.vaultLink)
  })

  // 6. Switch back so the layout layer becomes inactive (pointer-events: none),
  //    protecting its placeholders until the user explicitly selects the layer.
  svgCanvas.setCurrentLayer(originalLayer)
  editor.rightPanel.populateLayers()
  editor.updateCanvas()
}
