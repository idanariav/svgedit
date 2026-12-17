/**
 * Blend modes and isolated groups (Illustrator's Transparency panel beside opacity): the 16 modes as CSS `mix-blend-mode`
 * and Isolate Blending as `isolation: isolate`, both `style` declarations on the element (they are CSS properties, not SVG
 * presentation attributes, and that is how Illustrator, Inkscape and Figma write them), read and written here; the browser
 * draws them. A drawing that uses a mode is saved with `isolation: isolate` on its root, so its modes blend with the drawing
 * only, never with the page a host shows it on (an Obsidian note, a dark theme).
 *
 * Inspired by VectorCraft (https://github.com/storytold/vectorcraft), `crates/color/src/blend.rs` (`BlendMode`, its order and
 * groups) and `crates/svg/src/css.rs` (`transparency`), MIT OR Apache-2.0.
 * @module transparency
 * @license MIT
 */

import type SvgCanvas from '../svgcanvas.ts'
import { declarations } from './model/style.ts'
import { setAttrsById } from './model/edit.ts'

/** The modes in Transparency-panel order (Normal; darken; lighten; contrast; inversion; component). */
export const BLEND_MODES = [
  'normal',
  'darken', 'multiply', 'color-burn',
  'lighten', 'screen', 'color-dodge',
  'overlay', 'soft-light', 'hard-light',
  'difference', 'exclusion',
  'hue', 'saturation', 'color', 'luminosity'
] as const

export type BlendMode = typeof BLEND_MODES[number]

/** Where the panel draws a divider: the first mode of each group after Normal. */
export const BLEND_GROUP_STARTS: readonly BlendMode[] = ['darken', 'lighten', 'overlay', 'difference', 'hue']

export const isBlendMode = (v: unknown): v is BlendMode => typeof v === 'string' && (BLEND_MODES as readonly string[]).includes(v)

/** The tags Isolate Blending applies to (a container whose children's modes stop at it). */
const ISOLATABLE = new Set(['g', 'a'])

const serialize = (decls: Record<string, string>): string => Object.entries(decls).map(([k, v]) => `${k}: ${v}`).join('; ')

/** `style` text with one declaration set (or, with `null`, removed), the others kept; `null` when nothing is left. */
export const styleWith = (style: string | null, name: string, value: string | null): string | null => {
  const decls = declarations(style ?? undefined)
  if (value === null) delete decls[name]
  else decls[name] = value
  return serialize(decls) || null
}

/** The blend mode `el` itself has (`normal` when none, or an unknown value). */
export const blendModeOf = (el: Element): BlendMode => {
  const v = declarations(el.getAttribute('style') ?? undefined)['mix-blend-mode']?.toLowerCase()
  return isBlendMode(v) ? v : 'normal'
}

/** Whether `el` is a group with Isolate Blending on. */
export const isIsolated = (el: Element): boolean =>
  declarations(el.getAttribute('style') ?? undefined).isolation?.toLowerCase() === 'isolate'

/** `el`'s `style` with `mode` written in (Normal removes the declaration: it is the default). */
export const styleWithBlendMode = (el: Element, mode: BlendMode): string | null =>
  styleWith(el.getAttribute('style'), 'mix-blend-mode', mode === 'normal' ? null : mode)

/** `el`'s `style` with Isolate Blending on or off. */
export const styleWithIsolation = (el: Element, on: boolean): string | null =>
  styleWith(el.getAttribute('style'), 'isolation', on ? 'isolate' : null)

/**
 * The declarations of a loaded `style` that stay CSS (the sanitizer turns the rest into presentation attributes): a known
 * blend mode other than Normal on any element, `isolation: isolate` on a group, the text properties that have no attribute
 * form (OpenType features, variable-font axes, text-transform) on a text. `''` when none.
 */
/** Text properties with no attribute form: kept as CSS on a `<text>` and its `<tspan>`s (`text-runs.ts` writes them). */
const TEXT_CSS = ['font-feature-settings', 'font-variation-settings', 'text-transform', 'font-variant-caps', 'font-variant-numeric', 'font-variant-ligatures']

export const keptStyleDeclarations = (style: string, tag: string): string => {
  const decls = declarations(style)
  const kept: Record<string, string> = {}
  const mode = decls['mix-blend-mode']?.replace(/\s*!important$/i, '').toLowerCase()
  if (isBlendMode(mode) && mode !== 'normal') kept['mix-blend-mode'] = mode
  if (tag === 'text' || tag === 'tspan') {
    for (const p of TEXT_CSS) {
      const v = decls[p]?.replace(/\s*!important$/i, '')
      if (v) kept[p] = v
    }
  }
  if (ISOLATABLE.has(tag) && decls.isolation?.replace(/\s*!important$/i, '').toLowerCase() === 'isolate') kept.isolation = 'isolate'
  return serialize(kept)
}

/** Whether anything under `root` has a blend mode (its saved root is then isolated). */
export const usesBlendModes = (root: Element): boolean =>
  Array.from(root.querySelectorAll('[style*="mix-blend-mode"]')).some((el) => blendModeOf(el) !== 'normal')

type Host = Pick<SvgCanvas, 'getSelectedElements' | 'snapshotHistory'>

/** The blend-mode and isolation operations on the selection (`svgCanvas.transparency`). */
export interface Transparency {
  /** The selection's common mode; `''` when nothing is selected or the modes differ. */
  blendMode (): BlendMode | ''
  /** Give every selected element `mode`, in one undo step. */
  setBlendMode (mode: BlendMode): void
  /** Whether the selected groups are isolated: `true` all, `false` none, `null` mixed or no group selected. */
  isolated (): boolean | null
  /** Turn Isolate Blending on or off on every selected group, in one undo step. */
  setIsolated (on: boolean): void
}

export const createTransparency = (svgCanvas: Host): Transparency => {
  const selected = (): Element[] => svgCanvas.getSelectedElements().filter((el): el is Element => Boolean(el))
  const groups = (): Element[] => selected().filter((el) => ISOLATABLE.has(el.tagName.toLowerCase()))
  /** State each element's new `style` on the model, as one step. */
  const restyle = (label: string, targets: Element[], styleOf: (el: Element) => string | null): void => {
    const changes = targets.filter((el) => el.id).map((el) => [el.id, styleOf(el)] as const)
    if (!changes.length) return
    svgCanvas.snapshotHistory.edit(label, (root) => changes.reduce((out, [id, style]) => setAttrsById(out, id, { style }), root))
  }

  return {
    blendMode () {
      const modes = new Set(selected().map(blendModeOf))
      return modes.size === 1 ? [...modes][0] : ''
    },
    setBlendMode (mode) {
      restyle('Blend mode', selected().filter((el) => blendModeOf(el) !== mode), (el) => styleWithBlendMode(el, mode))
    },
    isolated () {
      const states = new Set(groups().map(isIsolated))
      return states.size === 1 ? [...states][0] : null
    },
    setIsolated (on) {
      restyle(on ? 'Isolate blending' : 'Stop isolating blending', groups().filter((el) => isIsolated(el) !== on), (el) => styleWithIsolation(el, on))
    }
  }
}
