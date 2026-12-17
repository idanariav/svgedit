import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it, expect } from 'vitest'
import { SLOTS } from '../../src/editor/panels/panelSections.ts'

const html = readFileSync(join(__dirname, '../../src/editor/panels/RightPanel.html'), 'utf8')
const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html')
const props = doc.querySelector('#tab_properties')

describe('right panel layout', () => {
  it('has three tabs, Properties, Layers and History', () => {
    expect([...doc.querySelectorAll('.sidepanel_tab')].map((b) => b.dataset.tab)).toEqual(['properties', 'layers', 'history'])
    expect([...doc.querySelectorAll('.sidepanel_tabpanel')].map((p) => p.id)).toEqual(['tab_properties', 'tab_layers', 'tab_history'])
  })

  it('the Properties tab is a header, then one slot per panelSections SLOTS, in that order', () => {
    expect(props.firstElementChild.id).toBe('props_header')
    expect([...props.querySelectorAll(':scope > .props_slot')].map((s) => s.dataset.slot)).toEqual([...SLOTS])
  })

  it('every section sits in a slot, in data-order, and folds under its own key', () => {
    const keys = new Set()
    for (const slot of props.querySelectorAll('.props_slot')) {
      const orders = [...slot.children].map((s) => Number(s.dataset.order))
      expect(orders.every((o) => o > 0), slot.dataset.slot).toBe(true)
      expect(orders, slot.dataset.slot).toEqual([...orders].sort((a, b) => a - b))
      for (const section of slot.children) {
        expect(section.classList.contains('sidepanel_section')).toBe(true)
        const key = section.dataset.fold
        expect(key, section.outerHTML.slice(0, 80)).toBeTruthy()
        expect(keys.has(key), key).toBe(false)
        keys.add(key)
      }
    }
  })

  it('Transform holds X / Y / Rotate; Identity holds ID and Class', () => {
    const transform = props.querySelector('[data-slot="transform"] #sidepanel_transform')
    for (const id of ['selected_x', 'selected_y', 'angle']) expect(transform.querySelector('#' + id), id).toBeTruthy()
    const identity = props.querySelector('[data-slot="identity"] #sidepanel_identity')
    for (const id of ['elem_id', 'elem_class']) expect(identity.querySelector('#' + id), id).toBeTruthy()
  })

  it('what were the Text and Effects tabs are sections of the Properties tab', () => {
    expect(props.querySelector('[data-slot="shape"] .text_panel #tool_font_family')).toBeTruthy()
    expect(props.querySelector('[data-slot="shape"] #sidepanel_text')).toBeTruthy()
    expect(props.querySelector('[data-slot="effects"] #blur')).toBeTruthy()
    expect(props.querySelector('[data-slot="effects"] #clipmask_panel')).toBeTruthy()
    expect(props.querySelector('[data-slot="document"] #doc_width')).toBeTruthy()
  })
})
