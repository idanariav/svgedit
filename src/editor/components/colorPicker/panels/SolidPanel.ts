/**
 * SolidPanel.ts — solid-color tab panel. Factory function.
 */

import { createHsvBox } from './shared/HsvBox.ts'
import { paintToState } from '../PaintModel.ts'
import { createHarmonyRow } from './shared/HarmonyRow.ts'

/**
 * @param t translates a key (falling back to English) for the colour guide
 */
export function createSolidPanel (paint: import('@svgedit/svgcanvas/core/paint.ts').default | null, t: (key: string, fallback: string) => string = (_k, fallback) => fallback): import('../PaintModel.ts').PaintPanel {
  const state = paintToState(paint)
  const hex = state.tab === 'solid' ? (state.hex || '2962ff') : '2962ff'
  const alpha = state.tab === 'solid' ? (state.alpha ?? 100) : 100
  // "Current" shows the paint as it is: no paint is nothing, not the colour the picker starts from
  const none = paint?.type === 'none' || paint?.solidColor === 'none'

  const hsvBox = createHsvBox(hex, alpha, hex, none ? 0 : alpha)

  const panel = document.createElement('div') as import('../PaintModel.ts').PaintPanel
  panel.className = 'cp-body cp-body-solid'
  panel.appendChild(hsvBox)

  // the colour guide: harmony rules and shades, under the picker (the popover leaves it out: it has no room)
  const guide = createHarmonyRow(t, (h) => hsvBox.setHex(h))
  panel.classList.add('has-contrast')
  panel.appendChild(guide)
  guide.update(hsvBox.hex)

  // Forward color-change events
  hsvBox.addEventListener('color-change', (e) => {
    guide.update(hsvBox.hex)
    panel.dispatchEvent(new CustomEvent('color-change', { detail: (e as CustomEvent).detail, bubbles: true }))
  })

  panel.getPaintState = () => ({
    tab: 'solid',
    solidColor: hsvBox.hex,
    alpha: hsvBox.alpha
  })

  panel.setFromPaint = (p: import('@svgedit/svgcanvas/core/paint.ts').default) => {
    const s = paintToState(p)
    if (s.hex) hsvBox.setHex(s.hex)
    if (s.alpha !== undefined) hsvBox.setAlpha(s.alpha)
  }

  panel.setFromHex = (hex: string) => {
    hsvBox.setHex(hex.replace('#', ''))
  }

  return panel
}
