/**
 * PatternPanel.ts — the tiling-pattern tab of the colour dialog: a motif (stripes, dots, grid, checkerboard), its colour and
 * ground, the tile size, the motif's weight and the angle of the whole tiling, with a live preview of the tile. Factory
 * function, like the other panels; the settings are what `core/pattern-paint.ts` builds the `<pattern>` from.
 */

import { createSlider } from './shared/Slider.ts'
import { paintToState } from '../PaintModel.ts'
import { PATTERN_KINDS, DEFAULT_PATTERN, clampPattern, buildPattern, readPattern, type PatternParams } from '@svgedit/svgcanvas/core/pattern-paint.ts'
import { t } from '../../../locale.ts'

const SVG_NS = 'http://www.w3.org/2000/svg'
const KIND_LABEL: Record<string, string> = { stripes: 'Stripes', dots: 'Dots', grid: 'Grid', checker: 'Checkerboard' }

export function createPatternPanel (paint: import('@svgedit/svgcanvas/core/paint.ts').default | null): import('../PaintModel.ts').PaintPanel {
  const start = paintToState(paint)
  let params: PatternParams = clampPattern(start.tab === 'pattern' ? start.pattern : DEFAULT_PATTERN)
  let alpha = start.alpha ?? 100 // the paint's, whatever its kind was
  // A pattern another program drew has no settings: it stays the paint until a motif control replaces it with one of ours.
  const foreignOf = (p: typeof paint): SVGPatternElement | null => (p?.type === 'pattern' && !readPattern(p.pattern) ? p.pattern : null)
  let foreign = foreignOf(paint)

  const panel = document.createElement('div') as import('../PaintModel.ts').PaintPanel
  panel.className = 'cp-body cp-body-pattern'

  // The preview: the tile as it fills a rectangle.
  const preview = document.createElementNS(SVG_NS, 'svg')
  preview.setAttribute('class', 'cp-pattern-preview')
  preview.setAttribute('width', '100%')
  preview.setAttribute('height', '96')
  const defs = document.createElementNS(SVG_NS, 'defs')
  const sample = document.createElementNS(SVG_NS, 'rect')
  sample.setAttribute('width', '100%')
  sample.setAttribute('height', '100%')
  preview.append(defs, sample)
  panel.append(preview)

  const kinds = document.createElement('div')
  kinds.className = 'cp-pattern-kinds'
  const kindButtons = PATTERN_KINDS.map((kind) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'cp-pattern-kind'
    b.dataset.kind = kind
    b.textContent = t(`config.pattern_${kind}`) || KIND_LABEL[kind]
    b.addEventListener('click', () => { edit({ kind }); update() })
    kinds.append(b)
    return b
  })
  panel.append(kinds)

  /** A motif control was used: from here the paint is a pattern of the editor's own. */
  function edit (change: Partial<PatternParams>) {
    foreign = null
    params = clampPattern({ ...params, ...change })
  }

  const colorRow = (label: string, key: 'fg' | 'bg'): { input: HTMLInputElement, none?: HTMLInputElement } => {
    const row = document.createElement('label')
    row.className = 'cp-pattern-color'
    const span = document.createElement('span')
    span.textContent = label
    const input = document.createElement('input')
    input.type = 'color'
    input.addEventListener('input', () => { edit({ [key]: input.value }); update() })
    row.append(span, input)
    let none: HTMLInputElement | undefined
    if (key === 'bg') {
      none = document.createElement('input')
      none.type = 'checkbox'
      none.title = 'No ground'
      none.addEventListener('change', () => { edit({ bg: none?.checked ? 'none' : (input.value || DEFAULT_PATTERN.bg) }); update() })
      const nl = document.createElement('span')
      nl.className = 'cp-pattern-none'
      nl.textContent = 'none'
      row.append(none, nl)
    }
    panel.append(row)
    return { input, none }
  }
  const fg = colorRow('Motif', 'fg')
  const bg = colorRow('Ground', 'bg')

  const slider = (label: string, min: number, max: number, unit: string, key: 'size' | 'thickness' | 'angle', step = 1) => {
    const s = createSlider({ label, min, max, value: params[key], unit, step })
    s.addEventListener('change', (e) => { edit({ [key]: (e as CustomEvent).detail.value }); update(false) })
    panel.append(s)
    return s
  }
  const size = slider('Size', 2, 100, '', 'size')
  const weight = slider('Weight', 1, 100, '', 'thickness')
  const angle = slider('Angle', -180, 180, '°', 'angle', 5)
  const opacity = createSlider({ label: t('config.jgraduate_opac') || 'Opacity', min: 0, max: 100, value: alpha, unit: '%' })
  opacity.addEventListener('change', (e) => { alpha = (e as CustomEvent).detail.value; update(false) })
  panel.append(opacity)

  /** Redraw the preview and tell the dialog; `sync` also moves the controls (a change of motif or a colour). */
  function update (sync = true) {
    const el = foreign ? foreign.cloneNode(true) as SVGPatternElement : buildPattern(document, params)
    el.id = 'cp-pattern-sample'
    defs.replaceChildren(el)
    sample.setAttribute('fill', 'url(#cp-pattern-sample)')
    sample.setAttribute('opacity', String(alpha / 100))
    kindButtons.forEach((b) => b.classList.toggle('is-active', !foreign && b.dataset.kind === params.kind))
    if (sync) {
      fg.input.value = params.fg
      bg.input.value = params.bg === 'none' ? DEFAULT_PATTERN.bg : params.bg
      if (bg.none) bg.none.checked = params.bg === 'none'
      size.setValue(params.size)
      weight.setValue(params.thickness)
      angle.setValue(params.angle)
    }
    // a weight past the tile makes no sense: the controls follow the clamp
    if (weight.getValue() !== params.thickness) weight.setValue(params.thickness)
    panel.dispatchEvent(new CustomEvent('color-change', { bubbles: true }))
  }
  update()

  panel.getPaintState = () => ({ tab: 'pattern', pattern: params, alpha, foreignPattern: foreign ?? undefined })
  panel.setFromPaint = (p) => {
    const s = paintToState(p)
    if (s.tab === 'pattern' && s.pattern) { foreign = foreignOf(p); params = clampPattern(s.pattern); alpha = s.alpha ?? 100; opacity.setValue(alpha); update() }
  }
  panel.setFromHex = (hex: string) => { edit({ fg: '#' + hex.replace('#', '') }); update() }
  return panel
}
