/**
 * ContrastRow.ts — the contrast readout of the solid colour tab: the WCAG 2 ratio of the colour being picked against the colour behind
 * it (the canvas background), whether it passes AA and AAA for what the colour is for (normal text, large text, graphics), and a chip of
 * the closest colour that passes, which applies on click. A pure view: it knows nothing of the drawing, `update()` is handed the colours.
 *
 * Inspired by VectorCraft (https://github.com/storytold/vectorcraft), `crates/ui-egui/src/panels/color_wheel.rs` (Show Contrast), MIT OR Apache-2.0.
 */

import {
  CONTRAST_CATEGORIES, closestPassing, contrastLevels, contrastRatio, over, parseOpaque, ratioText, toHex
} from '@svgedit/svgcanvas/core/color.ts'
import type { ContrastCategory } from '@svgedit/svgcanvas/core/color.ts'

const STORAGE_KEY = 'svg-edit-contrast-category'

const loadCategory = (): ContrastCategory => {
  try {
    const v = localStorage.getItem(STORAGE_KEY)
    return CONTRAST_CATEGORIES.some((c) => c.id === v) ? v as ContrastCategory : 'normalText'
  } catch { return 'normalText' }
}

export type ContrastRowElement = HTMLDivElement & {
  /** @param hex the colour being picked, without `#` @param alpha 0-100 */
  update(hex: string, alpha: number): void
}

/**
 * @param backgroundHex the colour behind (`#rrggbb`, any CSS colour), or null to leave the row out
 * @param t translate a key, falling back to the English text
 * @param onFix called with the passing colour (`rrggbb`, no `#`) when its chip is pressed
 */
export function createContrastRow (backgroundHex: string | null, t: (key: string, fallback: string) => string, onFix: (hex: string) => void): ContrastRowElement | null {
  const bg = parseOpaque(backgroundHex)
  if (!bg) return null
  let category = loadCategory()
  let lastHex = ''
  let lastAlpha = 100

  const row = document.createElement('div') as ContrastRowElement
  row.className = 'cp-contrast'
  row.innerHTML = `
    <span class="cp-contrast-label">${t('contrast.label', 'Contrast')}</span>
    <span class="cp-contrast-ratio" data-role="ratio"></span>
    <span class="cp-contrast-level" data-role="aa"></span>
    <span class="cp-contrast-level" data-role="aaa"></span>
    <button type="button" class="cp-contrast-fix" data-role="fix"></button>
    <select class="cp-contrast-for" aria-label="${t('contrast.for', 'Contrast for')}"></select>`
  const ratioEl = row.querySelector('[data-role="ratio"]') as HTMLElement
  const aaEl = row.querySelector('[data-role="aa"]') as HTMLElement
  const aaaEl = row.querySelector('[data-role="aaa"]') as HTMLElement
  const fix = row.querySelector('[data-role="fix"]') as HTMLButtonElement
  const select = row.querySelector('select') as HTMLSelectElement
  row.title = t('contrast.title', 'WCAG 2 contrast ratio against the canvas background')

  for (const c of CONTRAST_CATEGORIES) {
    const opt = document.createElement('option')
    opt.value = c.id
    opt.textContent = t(`contrast.category.${c.id}`, c.label)
    opt.selected = c.id === category
    select.appendChild(opt)
  }

  const mark = (el: HTMLElement, name: string, pass: boolean | null): void => {
    el.hidden = pass === null
    if (pass === null) return
    el.textContent = `${name} ${pass ? '✓' : '✗'}`
    el.classList.toggle('is-pass', pass)
    el.classList.toggle('is-fail', !pass)
    el.setAttribute('aria-label', `${name} ${pass ? t('contrast.pass', 'passes') : t('contrast.fail', 'fails')}`)
  }

  row.update = (hex: string, alpha: number): void => {
    lastHex = hex
    lastAlpha = alpha
    const fg = parseOpaque('#' + hex)
    if (!fg) return
    // a translucent colour looks like what it makes of the background
    const seen = over(fg, alpha / 100, bg)
    const ratio = contrastRatio(seen, bg)
    ratioEl.textContent = ratioText(ratio)
    const levels = contrastLevels(ratio, category)
    mark(aaEl, 'AA', levels.aa)
    mark(aaaEl, 'AAA', levels.aaa)
    // the chip: the nearest colour that passes AA (opaque, so the alpha is left as it is)
    const need = (CONTRAST_CATEGORIES.find((c) => c.id === category) ?? CONTRAST_CATEGORIES[0]).aa
    const better = levels.aa ? null : closestPassing(fg, bg, need)
    fix.hidden = !better
    if (better) {
      const h = toHex(better).slice(1)
      fix.dataset.hex = h
      fix.style.setProperty('--cp-fix', '#' + h)
      fix.title = t('contrast.fix', 'Use the closest colour that passes') + ' #' + h
      fix.setAttribute('aria-label', fix.title)
    }
  }

  select.addEventListener('change', () => {
    category = select.value as ContrastCategory
    try { localStorage.setItem(STORAGE_KEY, category) } catch { /* private mode */ }
    row.update(lastHex, lastAlpha)
  })
  fix.addEventListener('click', () => { if (fix.dataset.hex) onFix(fix.dataset.hex) })
  return row
}
