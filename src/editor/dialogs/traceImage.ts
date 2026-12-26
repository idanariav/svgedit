// traceImage.ts — `traceImageToSvg(editor, imageElem, style, params)` — vectorizes a selected `<image>` (PNG/raster) into editable `<path>` elements positioned over the original, with the pure tracer in `core/trace/`
import { insertSvgElements } from './insertImage.ts'
import { loadImage } from '@svgedit/svgcanvas/core/load-image.ts'
import { trace, traceToSvg, PRESETS } from '@svgedit/svgcanvas/core/trace/trace.ts'
import type { TraceParams } from '@svgedit/svgcanvas/core/trace/trace.ts'
import { fitSize, MAX_SOURCE_PIXELS, MAX_TRACE_PIXELS, TraceError } from '@svgedit/svgcanvas/core/trace/raster.ts'

/**
 * The trace parameters of a dialog style: the style's preset with the dialog's slider values over it.
 * @param style a key of `PRESETS` (an unknown one is `auto`)
 * @param overrides the dialog's own values
 */
export const buildTraceParams = (style: string, overrides: Partial<TraceParams> = {}): TraceParams => ({ ...(PRESETS[style] ?? PRESETS.auto), ...overrides })

interface Rect { x: number, y: number, width: number, height: number }

/**
 * What an `<image>` shows of its picture under its `preserveAspectRatio`: the part of the picture, in its own pixels,
 * and where that part lies, in the element's user space. (`meet`, the default, letterboxes the picture inside the box;
 * `slice` fills the box and cuts the rest off; `none` stretches it.)
 * @param box the element's x / y / width / height
 */
export const shownPicture = (box: Rect, naturalW: number, naturalH: number, preserveAspectRatio = ''): { source: Rect, rect: Rect } => {
  const whole = { x: 0, y: 0, width: naturalW, height: naturalH }
  const [align, fit] = preserveAspectRatio.trim().replace(/^defer\s+/, '').split(/\s+/)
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

/**
 * Load the part of an `<image>`'s picture that it shows into an ImageData via an offscreen canvas, drawn no larger
 * than the tracer works at (a huge picture is never read back at full size). Reading pixels back taints-checks the
 * canvas: data-URL imports (the common case) read fine; a cross-origin remote URL without CORS headers throws a SecurityError, which
 * we translate into a friendly message.
 * @param href - Data URL or remote image URL.
 * @param imageElem - The element showing it.
 * @returns The pixels, and where they lie in the element's user space.
 */
const loadImageData = async (href: string, imageElem: SVGGraphicsElement): Promise<{ imagedata: ImageData, rect: Rect }> => {
  const img = await loadImage(href)
  const naturalW = img.naturalWidth || img.width
  const naturalH = img.naturalHeight || img.height
  if (naturalW * naturalH > MAX_SOURCE_PIXELS) throw new TraceError('This image is too large to trace. Make it smaller first.')
  const { source, rect } = shownPicture(imageElem.getBBox(), naturalW, naturalH, imageElem.getAttribute('preserveAspectRatio') ?? '')
  const size = fitSize(Math.max(1, Math.round(source.width)), Math.max(1, Math.round(source.height)), MAX_TRACE_PIXELS)
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('No 2D canvas context to trace with.')
  ctx.drawImage(img, source.x, source.y, source.width, source.height, 0, 0, size.width, size.height)
  try {
    return { imagedata: ctx.getImageData(0, 0, canvas.width, canvas.height), rect }
  } catch {
    throw new Error('This image can\'t be traced — its source is cross-origin (CORS). Re-import it as an embedded file.')
  }
}

/**
 * Vectorize a selected `<image>` element into editable `<path>` elements placed
 * over the original, in its parent and under its own transform (VectorCraft places a trace by the image's transform).
 * The original image is left untouched (non-destructive); the traced paths are inserted as one undo step and left selected.
 * @param style one of the dialog's styles (`auto`, `color`, `gray`, `bw`, `lines`, `strokes`)
 * @param params the dialog's values over the style's (`colors`, `paths` = Detail, `corners`, `noise`, `ignoreWhite`)
 * @param signal aborted when the dialog is dismissed: nothing is then added
 */
export const traceImageToSvg = async (editor: EditorInstance, imageElem: Element, style: string, params: Partial<TraceParams> = {}, signal?: AbortSignal): Promise<void> => {
  const svgCanvas = editor.svgCanvas
  const href = svgCanvas.getHref(imageElem)
  if (!href) throw new Error('No image source to trace.')

  const { imagedata, rect } = await loadImageData(href, imageElem as SVGGraphicsElement)
  const result = await trace(imagedata, buildTraceParams(style, params), signal).catch((err: unknown) => {
    if (signal?.aborted) return null
    throw err
  })
  if (!result || signal?.aborted) return
  if (!imageElem.isConnected) throw new Error('The image is no longer in the drawing.')
  if (!result.paths.length) throw new Error('Nothing was found to trace in this image. Try another style.')

  insertSvgElements(editor, traceToSvg(result), { asPaths: true, over: { element: imageElem, rect } })
}
