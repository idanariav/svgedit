/**
 * The raster a trace reads, and the limits that keep a trace from taking the editor down.
 *
 * A trace reads `ImageData`-shaped input (`{ data, width, height }`, RGBA), never the DOM. A picture over
 * `MAX_TRACE_PIXELS` is averaged down to that size first (the outline is a curve, so the detail lost is
 * what the picture could not show at that size anyway); one over `MAX_SOURCE_PIXELS` is refused before
 * anything is allocated for it. After VectorCraft (https://github.com/storytold/vectorcraft),
 * `crates/trace/src/raster.rs` (`MAX_PIXELS`, `MAX_SOURCE_PIXELS`), MIT OR Apache-2.0.
 *
 * @module trace/raster
 * @license MIT
 */

export interface Raster {
  /** RGBA, 4 bytes a pixel, rows top to bottom */
  data: ArrayLike<number>
  width: number
  height: number
}

/** A picture with more pixels than this is traced at a smaller size (about 2000 × 2000). */
export const MAX_TRACE_PIXELS = 4_000_000
/** A picture with more pixels than this is refused. */
export const MAX_SOURCE_PIXELS = 40_000_000
/** A trace that would make more anchors than this is refused: the paths would be too heavy for the document. */
export const MAX_ANCHORS = 300_000

/** A trace that cannot go ahead; the message is meant for the person at the dialog. */
export class TraceError extends Error {
  constructor (message: string) {
    super(message)
    this.name = 'TraceError'
  }
}

/**
 * The size a `width × height` picture is traced at: its own, or smaller with the same shape when it has
 * more than `maxPixels` pixels.
 */
export const fitSize = (width: number, height: number, maxPixels: number = MAX_TRACE_PIXELS): { width: number, height: number, scale: number } => {
  if (width * height <= maxPixels) return { width, height, scale: 1 }
  const scale = Math.sqrt(maxPixels / (width * height))
  return { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)), scale }
}

/**
 * Average a raster down to `width × height` (a box filter, colour weighted by alpha so a transparent
 * pixel's hidden colour does not bleed in).
 */
export const downscale = (src: Raster, width: number, height: number): Raster => {
  const out = new Uint8ClampedArray(width * height * 4)
  const sx = src.width / width
  const sy = src.height / height
  for (let y = 0; y < height; y++) {
    const y0 = Math.floor(y * sy)
    const y1 = Math.max(y0 + 1, Math.min(src.height, Math.ceil((y + 1) * sy)))
    for (let x = 0; x < width; x++) {
      const x0 = Math.floor(x * sx)
      const x1 = Math.max(x0 + 1, Math.min(src.width, Math.ceil((x + 1) * sx)))
      let r = 0
      let g = 0
      let b = 0
      let a = 0
      let n = 0
      for (let yy = y0; yy < y1; yy++) {
        for (let xx = x0; xx < x1; xx++) {
          const i = (yy * src.width + xx) * 4
          const al = src.data[i + 3]
          r += src.data[i] * al
          g += src.data[i + 1] * al
          b += src.data[i + 2] * al
          a += al
          n++
        }
      }
      const o = (y * width + x) * 4
      if (a > 0) {
        out[o] = r / a
        out[o + 1] = g / a
        out[o + 2] = b / a
      }
      out[o + 3] = a / n
    }
  }
  return { data: out, width, height }
}
