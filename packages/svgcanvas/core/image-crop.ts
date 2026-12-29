/**
 * Destructive crop for imported raster `<image>` elements.
 *
 * A dashed rect + 8 handles (seeded from the image's current x/y/width/height;
 * `crop-box-view.ts`, outside the drawing) resize/reposition the crop rect,
 * clamped to the image's original bounds; nothing is written to the element or
 * undo history until Apply.
 *
 * The session ends with whatever ends it: Escape, another mode, the drawing being
 * replaced, or any step of the history (a delete, nudge or undo changes the image
 * the box was drawn on). As in VectorCraft's Crop Image tool, leaving the tool
 * forgets the box.
 *
 * Applying resamples just the cropped region into a new canvas and replaces
 * `href`/`x`/`y`/`width`/`height` in one undoable step — this is what lets a
 * later "Convert to editable SVG" trace operate on far less pixel data. The
 * picture does not always fill its box (`preserveAspectRatio` letterboxes or
 * slices it), so what is kept is what the crop rect showed of it: `shownPicture`.
 *
 * @module image-crop
 * @license MIT
 */

import type SvgCanvas from '../svgcanvas.ts'
import { getHref, setHref } from './dom-utils.ts'
import { loadImage } from './load-image.ts'
import { createCropBoxView } from './crop-box-view.ts'
import type { CropBoxView, Rect } from './crop-box-view.ts'

const MIN_SIZE = 4

/**
 * Clamp a candidate crop rect so it never exceeds the image's original bounds,
 * enforcing a minimum size.
 */
export const clampCropRect = (candidate: Rect, origBounds: Rect, minSize = MIN_SIZE): Rect => {
  const width = Math.max(minSize, Math.min(candidate.width, origBounds.width))
  const height = Math.max(minSize, Math.min(candidate.height, origBounds.height))
  const x = Math.min(Math.max(candidate.x, origBounds.x), origBounds.x + origBounds.width - width)
  const y = Math.min(Math.max(candidate.y, origBounds.y), origBounds.y + origBounds.height - height)
  return { x, y, width, height }
}

/**
 * What an `<image>` shows of its picture under its `preserveAspectRatio`: the part of the picture, in its own pixels,
 * and where that part lies, in the element's user space. (`meet`, the default, letterboxes the picture inside the box;
 * `slice` fills the box and cuts the rest off; `none` stretches it.)
 * @param box the element's x / y / width / height
 */
export const shownPicture = (box: Rect, naturalW: number, naturalH: number, preserveAspectRatio = ''): { source: Rect, rect: Rect } => {
  const whole = { x: 0, y: 0, width: naturalW, height: naturalH }
  const [align = '', fit] = preserveAspectRatio.trim().replace(/^defer\s+/, '').split(/\s+/)
  if (align === 'none') return { source: whole, rect: box }
  const slice = fit === 'slice'
  const scale = (slice ? Math.max : Math.min)(box.width / naturalW, box.height / naturalH)
  const at = (axis: 'x' | 'Y'): number => align.includes(axis + 'Min') ? 0 : align.includes(axis + 'Max') ? 1 : 0.5
  const width = naturalW * scale
  const height = naturalH * scale
  const x = box.x + (box.width - width) * at('x')
  const y = box.y + (box.height - height) * at('Y')
  if (!slice) return { source: whole, rect: { x, y, width, height } }
  return { source: { x: (box.x - x) / scale, y: (box.y - y) / scale, width: box.width / scale, height: box.height / scale }, rect: box }
}

/** The part of `a` inside `b`, or null when they do not overlap. */
const intersect = (a: Rect, b: Rect): Rect | null => {
  const x = Math.max(a.x, b.x)
  const y = Math.max(a.y, b.y)
  const width = Math.min(a.x + a.width, b.x + b.width) - x
  const height = Math.min(a.y + a.height, b.y + b.height) - y
  return width > 0 && height > 0 ? { x, y, width, height } : null
}

/**
 * Map a crop rect (in the image's display/user space) into its natural pixel
 * space, given where the picture (or the part of it shown) lies and how many
 * pixels that part has.
 */
export const computeSourceRect = (origBounds: Rect, cropRect: Rect, naturalWidth: number, naturalHeight: number): { sx: number, sy: number, sw: number, sh: number } => {
  const scaleX = naturalWidth / origBounds.width
  const scaleY = naturalHeight / origBounds.height
  return {
    sx: (cropRect.x - origBounds.x) * scaleX,
    sy: (cropRect.y - origBounds.y) * scaleY,
    sw: cropRect.width * scaleX,
    sh: cropRect.height * scaleY
  }
}

/**
 * Whether an `<image>` element is eligible for cropping in v1: a plain raster
 * import (not vault-linked, not transformed/rotated).
 */
export const isCropEligible = (elem: Element): boolean =>
  Boolean(elem) &&
  elem.tagName === 'image' &&
  !elem.hasAttribute('data-vault-link') &&
  !elem.hasAttribute('transform')

const sniffMimeType = (href: string | null): string => {
  const match = /^data:([^;,]+)/.exec(href || '')
  return match ? match[1] : 'image/png'
}

/** The image-crop session of one canvas (`svgCanvas.imageCrop`): an overlay on one `<image>` with draggable handles. */
export interface ImageCrop {
  /** Open the overlay on an eligible image and enter the `imagecrop` mode (a no-op for an ineligible one). */
  start (imageElem: Element): void
  /** Bake the crop into the image as one undo step; a rect left unchanged just cancels. Rejects when the source cannot be loaded. */
  apply (): Promise<void>
  /** Drop the overlay without touching history. */
  cancel (): void
  /** Whether an image can be cropped (a plain imported image, not vault-linked or transformed). */
  isEligible (elem: Element | null | undefined): boolean
  /** Whether a crop session is open. */
  isCropping (): boolean
  /** Draw the box again: the zoom or the canvas box changed. */
  refresh (): void
}

/** What the crop session reads from its canvas. */
type Host = Pick<SvgCanvas, 'destroyAbort' | 'selectorManager' | 'getMode' | 'setMode' | 'getZoom' | 'getSvgContent' | 'getSvgRoot' | 'getSelectedElements' | 'frames' | 'undoMgr' | 'setElementAttributes' | 'addEventListener'>

export const createImageCrop = (svgCanvas: Host): ImageCrop => {
  interface Session {
    imageElem: Element
    origBounds: Rect
    cropRect: Rect
    view: CropBoxView
    /** Ends the handle or box drag in progress. */
    drag: AbortController | null
  }
  let session: Session | null = null

  /** The open crop session; the overlay's handlers only run while one is open. */
  const live = (): Session => {
    if (!session) throw new Error('No image crop is in progress')
    return session
  }

  const render = (): void => {
    const { view, imageElem, cropRect } = live()
    view.render(imageElem, cropRect)
  }

  /** Follow the pointer until the button goes up, or the session ends. */
  const startDrag = (move: (p: DOMPoint) => Rect): void => {
    const s = live()
    s.drag?.abort()
    const drag = s.drag = new AbortController()
    const opts = { capture: true, signal: drag.signal }
    document.addEventListener('mousemove', (evt) => {
      s.cropRect = clampCropRect(move(s.view.toLocal(evt)), s.origBounds)
      render()
    }, opts)
    document.addEventListener('mouseup', () => drag.abort(), opts)
  }

  const startHandleDrag = (dir: string): void => {
    const startRect = { ...live().cropRect }
    const right = startRect.x + startRect.width
    const bottom = startRect.y + startRect.height
    startDrag((p) => {
      let { x, y, width, height } = startRect
      if (dir.includes('w')) { x = p.x; width = right - p.x }
      if (dir.includes('e')) { width = p.x - startRect.x }
      if (dir.includes('n')) { y = p.y; height = bottom - p.y }
      if (dir.includes('s')) { height = p.y - startRect.y }
      return { x, y, width, height }
    })
  }

  const startBodyDrag = (evt0: MouseEvent): void => {
    const startRect = { ...live().cropRect }
    const startP = live().view.toLocal(evt0)
    startDrag((p) => ({ ...startRect, x: startRect.x + (p.x - startP.x), y: startRect.y + (p.y - startP.y) }))
  }

  /** Drop the session and its overlay, and give a still-selected image its grips back. */
  const end = (): void => {
    if (!session) return
    const { imageElem, view, drag } = session
    drag?.abort()
    view.remove()
    session = null
    if (imageElem.isConnected && svgCanvas.getSelectedElements().includes(imageElem)) {
      svgCanvas.selectorManager.requestSelector(imageElem)?.resize()
    }
  }

  /** Enter crop mode for the given `<image>` element. */
  const startImageCrop = (imageElem: Element): void => {
    if (!isCropEligible(imageElem)) return
    end()

    const origBounds = {
      x: Number(imageElem.getAttribute('x')) || 0,
      y: Number(imageElem.getAttribute('y')) || 0,
      width: Number(imageElem.getAttribute('width')) || 0,
      height: Number(imageElem.getAttribute('height')) || 0
    }

    svgCanvas.setMode('imagecrop')
    svgCanvas.selectorManager.releaseSelector(imageElem)
    const view = createCropBoxView(svgCanvas, (dir, evt) => dir ? startHandleDrag(dir) : startBodyDrag(evt))
    session = { imageElem, origBounds, cropRect: { ...origBounds }, view, drag: null }
    render()
  }

  /** Exit crop mode without applying any change. */
  const cancelImageCrop = (): void => {
    if (!session) return
    end()
    if (svgCanvas.getMode() === 'imagecrop') svgCanvas.setMode('select')
  }

  /**
   * Bake the current crop rect into the image: resample the source pixels to
   * just the cropped region and rewrite href/x/y/width/height as one undoable
   * `BatchCommand`.
   */
  const applyImageCrop = async (): Promise<void> => {
    if (!session) return
    const activeSession = session
    const { imageElem, origBounds, cropRect } = activeSession
    const unchanged = cropRect.x === origBounds.x && cropRect.y === origBounds.y &&
      cropRect.width === origBounds.width && cropRect.height === origBounds.height
    if (unchanged) {
      cancelImageCrop()
      return
    }

    const href = getHref(imageElem)
    const img = await loadImage(href as string)

    // The crop may have been cancelled (Escape) or superseded by a new
    // startImageCrop() call while that load was pending -- baking the crop
    // in now would silently apply a change the user already backed out of,
    // and resurrect the overlay/selector for a session that's no longer
    // current. Bail out without touching the DOM or undo history.
    if (session !== activeSession || !imageElem.parentNode) return

    const { source, rect } = shownPicture(
      origBounds, img.naturalWidth || img.width, img.naturalHeight || img.height,
      imageElem.getAttribute('preserveAspectRatio') ?? ''
    )
    // what the crop rect showed of the picture; a rect wholly in the blank margin shows none of it
    const kept = intersect(cropRect, rect)
    if (!kept) {
      cancelImageCrop()
      return
    }
    const { sx, sy, sw, sh } = computeSourceRect(rect, kept, source.width, source.height)
    const canvasEl = document.createElement('canvas')
    canvasEl.width = Math.max(1, Math.round(sw))
    canvasEl.height = Math.max(1, Math.round(sh))
    const ctx = canvasEl.getContext('2d')
    if (!ctx) throw new Error('This image can\'t be cropped — no 2D canvas is available.')
    ctx.drawImage(img, source.x + sx, source.y + sy, sw, sh, 0, 0, canvasEl.width, canvasEl.height)

    let newHref: string
    try {
      newHref = canvasEl.toDataURL(sniffMimeType(href))
    } catch {
      throw new Error('This image can\'t be cropped — its source is cross-origin (CORS). Re-import it as an embedded file.')
    }

    const values = { x: String(kept.x), y: String(kept.y), width: String(kept.width), height: String(kept.height) }
    // the session is over before the step lands (a step would end it); the drag's mode and grips follow
    end()
    // The model gets the new source and box (one step); an image without an id is edited in the DOM
    if (!svgCanvas.setElementAttributes('Crop Image', imageElem, { href: newHref, ...values })) {
      setHref(imageElem, newHref)
      for (const [name, value] of Object.entries(values)) imageElem.setAttribute(name, value)

      svgCanvas.undoMgr.record('Crop Image')
    }
    if (svgCanvas.getMode() === 'imagecrop') svgCanvas.setMode('select')
    svgCanvas.selectorManager.requestSelector(imageElem)?.resize()
  }

  // a step, an undo or a redo changes the drawing under the box
  svgCanvas.addEventListener('historyChanged', cancelImageCrop, { signal: svgCanvas.destroyAbort.signal })

  document.addEventListener('keydown', (evt) => {
    if (evt.key === 'Escape' && svgCanvas.getMode() === 'imagecrop') cancelImageCrop()
  }, { signal: svgCanvas.destroyAbort.signal })

  return {
    start: startImageCrop,
    apply: applyImageCrop,
    cancel: cancelImageCrop,
    isEligible: isCropEligible,
    isCropping: () => session !== null,
    refresh: () => { if (session) render() }
  }
}
