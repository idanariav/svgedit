/**
 * HarmonyRow.ts — the colour guide of the solid colour tab: pick a harmony rule (complementary, triad, analogous…) and a strip of the
 * colours that go with the colour being picked appears, or pick "Shades & tints" for the same hue from dark to light. A chip applies its
 * colour. Off by default, so the picker stays calm. The rules are Recolor Artwork's (`core/recolor.ts`).
 *
 * Inspired by VectorCraft (https://github.com/storytold/vectorcraft), `crates/color/src/harmony.rs` and
 * `crates/ui-egui/src/panels/color_guide.rs`, MIT OR Apache-2.0.
 */

import { HARMONIES, harmonyColors } from '@svgedit/svgcanvas/core/recolor.ts'
import { parseOpaque, shadesAndTints, toHex } from '@svgedit/svgcanvas/core/color.ts'

const STORAGE_KEY = 'svg-edit-color-guide'
const OFF = ''
const SHADES = 'shades'

const loadRule = (): string => {
  try {
    const v = localStorage.getItem(STORAGE_KEY)
    return v === SHADES || HARMONIES.some((h) => h.id === v) ? (v as string) : OFF
  } catch { return OFF }
}

export type HarmonyRowElement = HTMLDivElement & {
  /** @param hex the colour being picked, without `#` */
  update(hex: string): void
}

/**
 * @param t translate a key, falling back to the English text
 * @param onPick called with the chosen colour (`rrggbb`, no `#`)
 */
export function createHarmonyRow (t: (key: string, fallback: string) => string, onPick: (hex: string) => void): HarmonyRowElement {
  let rule = loadRule()
  let lastHex = ''

  const row = document.createElement('div') as HarmonyRowElement
  row.className = 'cp-guide'
  row.innerHTML = `
    <span class="cp-guide-label">${t('guide.label', 'Guide')}</span>
    <select class="cp-guide-rule" aria-label="${t('guide.rule', 'Harmony rule')}"></select>
    <span class="cp-guide-chips" data-role="chips"></span>`
  const select = row.querySelector('select') as HTMLSelectElement
  const chips = row.querySelector('[data-role="chips"]') as HTMLElement

  select.append(
    new Option(t('guide.off', 'Off'), OFF),
    new Option(t('guide.shades', 'Shades & tints'), SHADES),
    ...HARMONIES.map((h) => new Option(h.label, h.id))
  )
  select.value = rule

  const colorsFor = (hex: string): string[] => {
    const rgb = parseOpaque('#' + hex)
    if (!rgb || !rule) return []
    return rule === SHADES ? shadesAndTints(rgb).map((c) => toHex(c)) : harmonyColors(rule, '#' + hex)
  }

  row.update = (hex: string): void => {
    lastHex = hex
    const list = colorsFor(hex)
    chips.replaceChildren(...list.map((color) => {
      const b = document.createElement('button')
      b.type = 'button'
      b.className = 'cp-guide-chip'
      b.style.background = color
      b.title = color
      b.setAttribute('aria-label', color)
      b.dataset.hex = color.slice(1)
      b.addEventListener('click', () => onPick(color.slice(1)))
      return b
    }))
    row.classList.toggle('is-on', list.length > 0)
  }

  select.addEventListener('change', () => {
    rule = select.value
    try { localStorage.setItem(STORAGE_KEY, rule) } catch { /* private mode */ }
    row.update(lastHex)
  })
  return row
}
