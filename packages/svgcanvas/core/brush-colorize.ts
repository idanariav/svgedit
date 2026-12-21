/**
 * Brush colorization: the art of an art or pattern brush recoloured toward the stroke's colour, as a pure function of the art's
 * paints and the stroke paint (so a brushed stroke follows its stroke colour, and the art copy in the group keeps its own).
 *
 * - **Tints**: the art's lightness picks a tint of the stroke colour (the art's black is the stroke colour, white stays white).
 * - **Tints and shades**: the art's mid grey is the stroke colour, darker parts shade it toward black, lighter ones tint it toward white.
 * - **Hue shift**: every colour of the art turns by the difference between the stroke's hue and the art's key colour's hue;
 *   a colour that is the key colour itself becomes the stroke colour.
 *
 * Only plain colours are mapped: a gradient, a pattern or `none` in the art stays as it is, and so does any art when the stroke is
 * not a plain colour.
 *
 * Ported from VectorCraft (https://github.com/storytold/vectorcraft), `crates/brush/src/colorize.rs`, MIT OR Apache-2.0.
 *
 * @module brush-colorize
 * @license MIT
 */

import { parseOpaque, rgbToHsb, hsbToRgb, toHex } from './color.ts'
import type { Rgb } from './color.ts'
import type { ArtPath } from './art-brush.ts'

export const COLORIZATIONS = ['none', 'tints', 'tintsShades', 'hueShift'] as const
export type Colorization = (typeof COLORIZATIONS)[number]

const WHITE: Rgb = [255, 255, 255]
const BLACK: Rgb = [0, 0, 0]

/** How light a colour is, 0 black to 1 white (VectorCraft weights the gamma-encoded channels). */
const lightness = ([r, g, b]: Rgb): number => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255

const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]

/** Recolour one colour of the art for a stroke painted `key`. `artKey`: the art's key colour (hue shift only). */
const mapColor = (c: Rgb, mode: Colorization, key: Rgb, artKey: Rgb | null): Rgb => {
  const light = lightness(c)
  switch (mode) {
    case 'tints': return mix(key, WHITE, light)
    case 'tintsShades': return light < 0.5 ? mix(key, BLACK, 1 - light * 2) : mix(key, WHITE, (light - 0.5) * 2)
    case 'hueShift': {
      if (!artKey) return c
      if (c.reduce((sum, v, i) => sum + Math.abs(v - artKey[i]) / 255, 0) < 0.02) return key
      const [kh] = rgbToHsb(artKey)
      const [th] = rgbToHsb(key)
      const [h, s, v] = rgbToHsb(c)
      return hsbToRgb(((h + th - kh) % 360 + 360) % 360, s, v)
    }
    default: return c
  }
}

/** The first plain colour of some art (its fill, else its stroke, path by path): the key colour a hue shift starts from. */
export const keyColorOf = (paths: readonly ArtPath[]): Rgb | null => {
  for (const p of paths) {
    for (const name of ['fill', 'stroke']) {
      const c = parseOpaque(p.attrs?.[name])
      if (c) return c
    }
  }
  return null
}

/**
 * The art recoloured for a stroke painted `stroke`.
 * @param artKey the art's key colour for a hue shift (a `#rrggbb`); empty: the first colour of the art
 */
export const colorizePaths = (paths: ArtPath[], mode: Colorization, stroke: string | null | undefined, artKey = ''): ArtPath[] => {
  const key = mode === 'none' ? null : parseOpaque(stroke)
  if (!key) return paths
  const art = mode === 'hueShift' ? parseOpaque(artKey) ?? keyColorOf(paths) : null
  return paths.map((p) => {
    if (!p.attrs) return p
    const attrs = { ...p.attrs }
    for (const name of ['fill', 'stroke']) {
      const c = parseOpaque(attrs[name])
      if (c) attrs[name] = toHex(mapColor(c, mode, key, art))
    }
    return { ...p, attrs }
  })
}
