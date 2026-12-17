import { describe, it, expect } from 'vitest'
import '../../../src/editor/dialogs/cmenuLayersDialog.ts'

describe('se-cmenu-layers', () => {
  it('init() translates every item, with no raw placeholder left', () => {
    const el = document.createElement('se-cmenu-layers')
    el.init({ t: (key) => `T:${key}` })
    const root = el.shadowRoot
    expect(root.innerHTML).not.toContain('#{')
    expect(root.querySelector('[data-command="layer_flatten"]').textContent).toBe('T:layers.flatten')
    expect(root.querySelector('[data-command="layer_unlock_all"]').textContent).toBe('T:layers.unlock_all')
    expect(root.querySelector('.swatch.none').title).toBe('T:layers.color_none')
    expect(root.querySelector('#se-merge-all').textContent).toBe('T:layers.merge_all')
  })
})
