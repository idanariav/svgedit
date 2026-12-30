// @ts-check
/**
 * brushOptions.js — the Brush tool's options bar: the five saved brushes as a row of buttons, each drawing a sample
 * stroke of its brush (the one in use is highlighted, one edited since it was loaded is dashed), Size and Opacity, Save
 * / Delete for the current slot, and the brush's shape (smoothing, angle, roundness, tapers) as `detail` options in the
 * bar's "⋯". Pure logic over injected dependencies so it is testable without an editor; `ext-brush` wires it to the
 * canvas and `customBrushes.js`.
 * @module brushOptions
 */

import { buildBrushOutline } from '@svgedit/svgcanvas/core/brush-stroke.ts'
import { toSpec, paramsOf, formatBrushSpec, outlineKinds, DEFAULT_BRUSH, VARIATION_MODES } from '@svgedit/svgcanvas/core/brush-model.ts'
import type { BrushPoint } from '@svgedit/svgcanvas/core/brush-model.ts'

/** The kinds of brush the tool draws: the three live nib kinds, and "art", which draws a path and brushes it with a library art brush. */
const KINDS = [['calligraphic', 'Calligraphic'], ['scatter', 'Scatter'], ['bristle', 'Bristle'], ['art', 'Art brush']] as const
const MODES: Array<[string, string]> = VARIATION_MODES.map((m) => [m, m[0].toUpperCase() + m.slice(1)])

type Kind = typeof KINDS[number][0]
const NIB: Kind[] = ['calligraphic', 'scatter']
const LIVE: Kind[] = ['calligraphic', 'scatter', 'bristle']

/**
 * The numeric controls: [param key (also the option id), scale between the stored value and the field, label, min, max, step,
 * the kinds it applies to, whether it is a detail]. Size and Opacity are on the bar; the rest are its "⋯" details (set once per brush).
 */
const FIELDS: Array<readonly [string, number, string, number, number, number, Kind[], boolean]> = [
  ['thickness', 1, 'Size', 1, 200, 1, LIVE, false],
  ['opacity', 100, 'Opacity', 0, 100, 5, [...LIVE, 'art'], false],
  ['smoothness', 100, 'Smooth', 0, 100, 5, [...LIVE, 'art'], true],
  ['angle', 1, 'Angle', 0, 180, 5, NIB, true],
  ['roundness', 1, 'Round', 0, 100, 5, NIB, true],
  ['taperStart', 1, 'Taper in', 0, 100, 5, LIVE, true],
  ['taperEnd', 1, 'Taper out', 0, 100, 5, LIVE, true],
  ['spacing', 1, 'Spacing', 5, 400, 5, ['scatter'], true],
  ['scatter', 1, 'Scatter', 0, 300, 5, ['scatter'], true],
  ['density', 1, 'Bristles', 1, 100, 5, ['bristle'], true],
  ['length', 1, 'Length', 25, 300, 5, ['bristle'], true],
  ['sizeAmount', 1, 'Size by %', 0, 100, 5, LIVE, true],
  ['angleAmount', 1, 'Angle by °', 0, 180, 5, NIB, true],
  ['roundAmount', 1, 'Round by %', 0, 100, 5, NIB, true]
]
/** What the size, angle and roundness follow (a select each): [param key, label, the kinds it applies to] */
const FOLLOWS: Array<readonly [string, string, Kind[]]> = [
  ['sizeMode', 'Size follows', LIVE],
  ['angleMode', 'Angle follows', NIB],
  ['roundMode', 'Round follows', NIB]
]
const KEYS = ['kind', 'artBrush', ...FIELDS.map(([key]) => key), ...FOLLOWS.map(([key]) => key)]

const kindOf = (params: Record<string, unknown>): Kind => (KINDS.some(([k]) => k === params.kind) ? params.kind as Kind : 'calligraphic')

/** What a slot saved before a field existed stands for: that field's default, never the live brush's value. */
const SLOT_DEFAULTS: Record<string, unknown> = { ...paramsOf(DEFAULT_BRUSH), artBrush: '', opacity: 1, smoothness: 0.3 }

/** The library art brush the 'art' kind draws with: the chosen one, else (none chosen yet, or one of another drawing) the first. */
export const artBrushOf = (id: unknown, choices: Array<{ value: string }>): string =>
  choices.some((c) => c.value === id) ? String(id) : choices[0]?.value ?? ''

/** @returns whether both brushes are the same (a field a slot was saved without is the default there) */
export const sameBrush = (a: Record<string, unknown> | null | undefined, b: Record<string, unknown> | null | undefined): boolean => {
  if (!a || !b) return false
  const num = (v: unknown, fallback: number): number => (Number.isFinite(Number(v)) && v !== undefined && v !== null && v !== '' ? Number(v) : fallback)
  return formatBrushSpec(toSpec(a)) === formatBrushSpec(toSpec(b)) &&
    num(a.opacity, 1) === num(b.opacity, 1) && num(a.smoothness, 0.3) === num(b.smoothness, 0.3) &&
    String(a.artBrush ?? '') === String(b.artBrush ?? '')
}

/** The sample stroke a slot button draws: a gentle S across a 48 × 16 box. */
const PREVIEW_POINTS: BrushPoint[] = Array.from({ length: 25 }, (_, i) => {
  const t = i / 24
  return { x: 5 + t * 38, y: 8 - Math.sin(t * Math.PI * 2) * 3.5 }
})

/**
 * A brush drawn as a small sample stroke: its nib, angle, tapers and kind as they are, its size squeezed into the button
 * (a 1px and a 200px brush both have to show) and its opacity.
 */
export const brushPreview = (params: Record<string, unknown>): import('@svgedit/svgcanvas').ToolOptionPreview => {
  const num = (k: string, fallback: number) => Number.isFinite(Number(params[k])) ? Number(params[k]) : fallback
  const spec = toSpec({ ...params, thickness: Math.min(9, 1.2 + Math.sqrt(Math.max(0, num('thickness', 6))) * 0.8) })
  // the art kind has no nib of its own: it shows as a plain round line
  const kind = LIVE.includes(spec.kind as Kind) ? spec.kind : 'calligraphic'
  const shown = { ...spec, kind: kind as typeof spec.kind, spacing: Math.max(spec.spacing, 30) }
  const d = shown.kind === 'calligraphic' ? buildBrushOutline(PREVIEW_POINTS, shown) : outlineKinds[shown.kind](PREVIEW_POINTS, shown)
  return { d, viewBox: '0 0 48 16', opacity: Math.max(0.25, Math.min(1, num('opacity', 1))) }
}

export interface BrushDeps {
  slotCount: number
  /** the live brush */
  getParams: () => Record<string, unknown>
  setParams: (params: Record<string, unknown>) => void
  getSlot: (i: number) => Record<string, unknown> | null
  saveSlot: (i: number, params: Record<string, unknown>) => void
  deleteSlot: (i: number) => void
  renameSlot: (i: number, name: string) => void
  askName: (i: number, current: string) => Promise<string | null>
  /** the library art brushes the 'art' kind can draw with */
  artChoices: () => Array<{ value: string, label: string }>
  /** the selection holds live brush strokes the live brush can be applied to */
  canApply: () => boolean
  /** re-brush the selected brush strokes with the live brush (one undo step) */
  apply: () => void
}

export const createBrushOptions = (deps: BrushDeps): { options: () => import('@svgedit/svgcanvas').ToolOption[], setOption: (id: string, value: number | string | boolean) => void } => {
  /** the slot last loaded or saved: kept so it can show as edited once the live brush drifts from it */
  let lastSlot = null as number | null

  const slotState = (i: number, live: Record<string, unknown>, anyActive: boolean) => {
    const saved = deps.getSlot(i)
    if (!saved) return 'empty'
    if (sameBrush(saved, live)) return 'active'
    return !anyActive && lastSlot === i ? 'modified' : 'filled'
  }

  const options = () => {
    const live = deps.getParams()
    const anyActive = Array.from({ length: deps.slotCount }, (_, i) => deps.getSlot(i)).some((s) => sameBrush(s, live))
    const choices = Array.from({ length: deps.slotCount }, (_, i) => {
      const state = slotState(i, live, anyActive)
      const name = deps.getSlot(i)?.name || `Brush ${i + 1}`
      const title = {
        empty: `Save the current brush to slot ${i + 1}`,
        active: `${name} (in use) — double-click to rename`,
        modified: `${name} (edited) — click to reload, double-click to rename`,
        filled: `${name} — double-click to rename`
      }[state]
      const saved = deps.getSlot(i)
      // a saved brush shows its stroke (and its name, when it has one); an empty slot a "+"
      return saved
        ? { value: String(i), label: String(saved.name ?? ''), title, state, preview: brushPreview(saved) }
        : { value: String(i), label: '+', title, state }
    })
    const current = lastSlot !== null ? slotState(lastSlot, live, anyActive) : 'empty'
    const kind = kindOf(live)
    const art = deps.artChoices()
    // "art" is only offered once the drawing has an art brush to draw with
    const kinds = KINDS.filter(([k]) => k !== 'art' || art.length > 0 || kind === 'art')
    const defaults = paramsOf(DEFAULT_BRUSH)
    return ([
      { id: 'slot', type: 'buttons', label: 'Brushes', value: lastSlot === null ? '' : String(lastSlot), choices, rank: 7 },
      { id: 'update', type: 'button', label: 'Save', value: false, title: `Save the edits into slot ${(lastSlot ?? 0) + 1}`, hidden: current !== 'modified', rank: 6 },
      { id: 'delete', type: 'button', label: '✕', value: false, title: `Delete slot ${(lastSlot ?? 0) + 1}`, hidden: current === 'empty', rank: 3 },
      { id: 'kind', type: 'select', label: 'Brush', title: 'The kind of stroke: a nib swept along the line, dots spread along it, many bristle strands, or a library art brush', value: kind, choices: kinds.map(([value, label]) => ({ value, label })), rank: 8 },
      { id: 'artBrush', type: 'select', label: 'Art', title: 'The art brush from the drawing\'s library the strokes are drawn with', value: artBrushOf(live.artBrush, art), choices: art, hidden: kind !== 'art', rank: 8 },
      ...FIELDS.map(([key, scale, label, min, max, step, applies, detail]) => ({
        id: key, type: 'number', label, value: Number(live[key] ?? defaults[key]) * scale, min, max, step, hidden: !applies.includes(kind), ...(detail ? { detail: true } : { rank: key === 'thickness' ? 9 : 4 })
      })),
      ...FOLLOWS.map(([key, label, applies]) => ({
        id: key,
        type: 'select',
        label,
        title: 'What it follows along the stroke: the pen\'s pressure, tilt or lean, or smooth chance. A mouse gives none of the first three.',
        value: String(live[key] ?? defaults[key]),
        choices: MODES.map(([value, text]) => ({ value, label: text })),
        hidden: !applies.includes(kind),
        detail: true
      })),
      { id: 'apply', type: 'button', label: 'Apply', title: 'Give the selected brush strokes this brush', value: false, hidden: !deps.canApply(), rank: 5 }
    ] as import('@svgedit/svgcanvas').ToolOption[])
  }

  const loadSlot = (i: number): void => {
    const saved = deps.getSlot(i)
    if (!saved) {
      deps.saveSlot(i, pick(deps.getParams()))
    } else {
      deps.setParams({ ...SLOT_DEFAULTS, ...pick(saved) })
    }
    lastSlot = i
  }

  /** @returns only the brush parameters (a slot also carries its name) */
  const pick = (from: Record<string, unknown>): Record<string, unknown> => Object.fromEntries(KEYS.filter((k) => from[k] !== undefined).map((k) => [k, from[k]]))

  const setOption = (id: string, value: number | string | boolean) => {
    if (id === 'slot') {
      const text = String(value)
      if (text.startsWith('dblclick:')) {
        const i = Number(text.slice('dblclick:'.length))
        const existing = deps.getSlot(i)
        if (existing) {
          deps.askName(i, String(existing.name ?? '')).then((name) => { if (name !== null) deps.renameSlot(i, name.trim()) })
        }
        return
      }
      loadSlot(Number(text))
    } else if (id === 'update') {
      if (lastSlot === null) return
      const name = deps.getSlot(lastSlot)?.name
      deps.saveSlot(lastSlot, { ...pick(deps.getParams()), ...(name ? { name } : {}) })
    } else if (id === 'delete') {
      if (lastSlot === null) return
      deps.deleteSlot(lastSlot)
      lastSlot = null
    } else if (id === 'apply') {
      deps.apply()
    } else if (id === 'kind' || id === 'artBrush' || FOLLOWS.some(([key]) => key === id)) {
      deps.setParams({ [id]: String(value) })
    } else {
      const field = FIELDS.find(([key]) => key === id)
      const n = Number(value)
      if (field && Number.isFinite(n)) deps.setParams({ [id]: n / field[1] })
    }
  }

  return { options, setOption }
}
