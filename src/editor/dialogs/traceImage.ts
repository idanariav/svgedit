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

/**
 * Load an image href into an ImageData via an offscreen canvas, drawn no larger than the tracer works at (a huge
 * picture is never read back at full size). Reading pixels back taints-checks the canvas: data-URL imports (the
 * common case) read fine; a cross-origin remote URL without CORS headers throws a SecurityError, which
 * we translate into a friendly message.
 * @param href - Data URL or remote image URL.
 */
const loadImageData = async (href: string): Promise<ImageData> => {
  const img = await loadImage(href)
  const naturalW = img.naturalWidth || img.width
  const naturalH = img.naturalHeight || img.height
  if (naturalW * naturalH > MAX_SOURCE_PIXELS) throw new TraceError('This image is too large to trace. Make it smaller first.')
  const size = fitSize(naturalW, naturalH, MAX_TRACE_PIXELS)
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('No 2D canvas context to trace with.')
  ctx.drawImage(img, 0, 0, size.width, size.height)
  try {
    return ctx.getImageData(0, 0, canvas.width, canvas.height)
  } catch {
    throw new Error('This image can\'t be traced — its source is cross-origin (CORS). Re-import it as an embedded file.')
  }
}

/**
 * Vectorize a selected `<image>` element into editable `<path>` elements placed
 * over the original. The original image is left untouched (non-destructive); the
 * traced paths are inserted as one undo step and left selected.
 * @param style one of the dialog's styles (`auto`, `color`, `gray`, `bw`, `lines`, `strokes`)
 * @param params the dialog's values over the style's (`colors`, `paths` = Detail, `corners`, `noise`, `ignoreWhite`)
 */
export const traceImageToSvg = async (editor: EditorInstance, imageElem: Element, style: string, params: Partial<TraceParams> = {}): Promise<void> => {
  const svgCanvas = editor.svgCanvas
  const href = svgCanvas.getHref(imageElem)
  if (!href) throw new Error('No image source to trace.')

  const imagedata = await loadImageData(href)
  const result = await trace(imagedata, buildTraceParams(style, params))
  if (!result.paths.length) throw new Error('Nothing was found to trace in this image. Try another style.')

  // Position/scale the trace to overlay the source image (user-space rect,
  // transform-aware). insertSvgElements maps the trace's intrinsic pixel size
  // onto this rect instead of centering it on the page.
  const bbox = svgCanvas.getStrokedBBox([imageElem])
  insertSvgElements(editor, traceToSvg(result), { asPaths: true, fitTo: bbox ?? undefined })
}
