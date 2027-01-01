/**
 * Palette files: read and write a list of colours as a GIMP / Inkscape / Krita palette (`.gpl`), a plain list of hex colours (`.hex`,
 * `.txt`: one per line), a Paint.NET palette (`.txt`, `AARRGGBB`, read only) or JSON (an array, or `{ name, colors }`), so a limited palette can be carried between
 * drawings and vaults, or into another tool. Colours are written as `#rrggbb`; on reading, any CSS colour is accepted and transparent ones
 * are skipped (a palette holds paints, not alpha).
 *
 * Inspired by VectorCraft (https://github.com/storytold/vectorcraft), `crates/color/src/palette_io.rs` (the same formats for swatch
 * libraries; its binary ones, ASE and ACO, are not ported), MIT OR Apache-2.0.
 * @module palette-io
 * @license MIT
 */

import { normalizeOpaque } from './color.ts'

export interface PaletteColor { hex: string, name?: string }
export interface PaletteFile { name: string, colors: PaletteColor[] }
export type PaletteFormat = 'gpl' | 'hex' | 'json'

export const PALETTE_FORMATS: readonly { id: PaletteFormat, label: string, extension: string, mime: string }[] = Object.freeze([
  { id: 'gpl', label: 'GIMP palette (.gpl)', extension: 'gpl', mime: 'text/plain' },
  { id: 'hex', label: 'Hex list (.hex)', extension: 'hex', mime: 'text/plain' },
  { id: 'json', label: 'JSON (.json)', extension: 'json', mime: 'application/json' }
])

/** What a palette file may hold: a bigger one is not a palette */
export const MAX_PALETTE_COLORS = 1024
const MAX_TEXT = 1_000_000

const clean = (s: string): string => s.replace(/[\r\n\t]+/g, ' ').trim()

/** The palette as text in `format`. */
export const writePalette = (file: PaletteFile, format: PaletteFormat): string => {
  const colors = file.colors.slice(0, MAX_PALETTE_COLORS)
  if (format === 'hex') return colors.map((c) => c.hex.slice(1)).join('\n') + '\n'
  if (format === 'json') return JSON.stringify({ name: file.name, colors: colors.map((c) => (c.name ? { hex: c.hex, name: c.name } : { hex: c.hex })) }, null, 2) + '\n'
  const lines = ['GIMP Palette', `Name: ${clean(file.name) || 'Palette'}`, 'Columns: 0', '#']
  for (const c of colors) {
    const n = Number.parseInt(c.hex.slice(1), 16)
    const [r, g, b] = [n >> 16 & 255, n >> 8 & 255, n & 255].map((x) => String(x).padStart(3, ' '))
    lines.push(`${r} ${g} ${b}\t${clean(c.name ?? '') || c.hex}`)
  }
  return lines.join('\n') + '\n'
}

const asColor = (value: unknown, name?: unknown): PaletteColor | null => {
  if (typeof value !== 'string') return null
  const text = value.trim()
  // a bare run of hex digits is a hex colour, as palette files write them
  const hex = normalizeOpaque(/^[0-9a-f]{3}$|^[0-9a-f]{6}$/i.test(text) ? '#' + text : text)
  if (!hex) return null
  const label = typeof name === 'string' ? clean(name) : ''
  return label && label.toLowerCase() !== hex ? { hex, name: label } : { hex }
}

const readGpl = (text: string): PaletteFile => {
  let name = ''
  const colors: PaletteColor[] = []
  for (const line of text.split(/\r?\n/).slice(1)) {
    const t = line.trim()
    if (!t || t.startsWith('#')) continue
    const meta = /^(\w+)\s*:\s*(.*)$/.exec(t)
    if (meta) { if (/^name$/i.test(meta[1])) name = meta[2].trim(); continue }
    const m = /^(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})(?:\s+(.*))?$/.exec(t)
    if (!m) continue
    const [r, g, b] = [m[1], m[2], m[3]].map(Number)
    if ([r, g, b].some((x) => x > 255)) continue
    const c = asColor('#' + [r, g, b].map((x) => x.toString(16).padStart(2, '0')).join(''), m[4])
    if (c) colors.push(c)
  }
  return { name, colors }
}

const readJson = (text: string): PaletteFile => {
  const data: unknown = JSON.parse(text)
  const list = Array.isArray(data) ? data : (data as { colors?: unknown })?.colors
  if (!Array.isArray(list)) throw new Error('JSON palette: expected an array of colours or { "colors": [...] }')
  const colors: PaletteColor[] = []
  for (const item of list) {
    const c = typeof item === 'string'
      ? asColor(item)
      : item && typeof item === 'object' ? asColor((item as { hex?: unknown }).hex ?? (item as { color?: unknown }).color, (item as { name?: unknown }).name) : null
    if (c) colors.push(c)
  }
  const name = !Array.isArray(data) && typeof (data as { name?: unknown })?.name === 'string' ? (data as { name: string }).name : ''
  return { name, colors }
}

const PAINT_NET_HEADER = /^;\s*paint\.net palette/i

/** Paint.NET's `.txt` (the "TXT" download of Lospec): `;` comments, then one `AARRGGBB` per line. */
const readPaintNet = (text: string): PaletteFile => {
  const colors: PaletteColor[] = []
  for (const line of text.split(/\r?\n/)) {
    // only the opaque ones: a palette holds paints, not alpha
    const m = /^ff([0-9a-f]{6})$/i.exec(line.trim())
    const c = m && asColor(m[1])
    if (c) colors.push(c)
  }
  return { name: '', colors }
}

const readHexList = (text: string): PaletteFile => {
  const colors: PaletteColor[] = []
  // one colour per line, or several separated by commas / spaces; a line that holds a function colour is kept whole
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim().replace(/^[-*]\s+/, '')
    // a comment: `//`, `;`, or a `#` that no hex colour follows directly (`# Warm gold` names no colour)
    if (!t || t.startsWith('//') || t.startsWith(';') || /^#(\s|$)/.test(t)) continue
    const whole = asColor(t)
    if (whole) { colors.push(whole); continue }
    // a function colour (`rgb(0 255 0)`) is one token, whatever it holds
    for (const token of t.match(/[a-z][\w-]*\([^)]*\)|[^\s,;]+/gi) ?? []) {
      const c = asColor(token)
      if (c) colors.push(c)
    }
  }
  return { name: '', colors }
}

/**
 * Read a palette file, whatever its format (told by its content, the file name only breaks a tie).
 * @param fileName e.g. `brand.gpl`, used as the palette's name when the file names none
 * @throws a message for the user when the text holds no colours
 */
export const readPalette = (text: string, fileName = ''): PaletteFile => {
  if (text.length > MAX_TEXT) throw new Error('Palette file is too large')
  const body = text.replace(/^\uFEFF/, '')
  const trimmed = body.trimStart()
  let file: PaletteFile
  if (/^GIMP Palette/i.test(trimmed)) file = readGpl(trimmed)
  else if (PAINT_NET_HEADER.test(trimmed)) file = readPaintNet(trimmed)
  else if (/^[[{]/.test(trimmed) || /\.json$/i.test(fileName)) file = readJson(trimmed)
  else file = readHexList(body)
  if (!file.colors.length) throw new Error('No colours found in this palette file')
  const base = fileName.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '')
  return { name: file.name || base, colors: dedupe(file.colors).slice(0, MAX_PALETTE_COLORS) }
}

/** The colours with each hex once (the first name wins) */
export const dedupe = (colors: readonly PaletteColor[]): PaletteColor[] => {
  const seen = new Set<string>()
  return colors.filter((c) => !seen.has(c.hex) && !!seen.add(c.hex))
}
