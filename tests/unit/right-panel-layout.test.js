import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it, expect } from 'vitest'
import {
  SLOTS, PANELS, PANEL_IDS, SLOT_PANEL, panelOf, tabOf, panelFromName, applicablePanels, settlePanel, placeSection
} from '../../src/editor/panels/panelSections.ts'

const html = readFileSync(join(__dirname, '../../src/editor/panels/RightPanel.html'), 'utf8')
const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html')
const props = doc.querySelector('#tab_properties')

describe('right panel layout', () => {
  it('has a rail for the panels, over three tab panels: Properties, Layers and History', () => {
    expect(doc.querySelector('#sidepanels > #sidepanel_rail')).toBeTruthy()
    expect(doc.querySelector('#sidepanel_handle, #sidepanel_tabs')).toBeNull()
    expect([...doc.querySelectorAll('.sidepanel_tabpanel')].map((p) => p.id)).toEqual(['tab_properties', 'tab_layers', 'tab_history'])
  })

  it('the rail lists Properties, Appearance, Effects, Align, Arrange, Combine, Layers, History, in groups', () => {
    expect(PANEL_IDS).toEqual(['properties', 'appearance', 'effects', 'align', 'arrange', 'combine', 'layers', 'history'])
    expect(PANELS.map((p) => p.group)).toEqual([0, 0, 0, 1, 1, 1, 2, 2])
    for (const { icon } of PANELS) expect(existsSync(join(__dirname, '../../src/editor/images', icon)), icon).toBe(true)
  })

  it('every built-in section resolves to a panel, and Align and Combine are sections of their own', () => {
    for (const section of props.querySelectorAll('.props_slot > *')) {
      expect(PANEL_IDS, section.id || section.className).toContain(panelOf(section))
    }
    expect(panelOf(props.querySelector('#sidepanel_align'))).toBe('align')
    expect(panelOf(props.querySelector('#sidepanel_arrange'))).toBe('arrange')
    expect(panelOf(props.querySelector('.multiselected_panel'))).toBe('combine')
    expect(panelOf(props.querySelector('#sidepanel_stroke'))).toBe('appearance')
    expect(panelOf(props.querySelector('#clipmask_panel'))).toBe('effects')
    for (const id of ['align_left_btn', 'distribute_h_btn', 'tool_align_relative']) {
      expect(props.querySelector(`#sidepanel_align #${id}`), id).toBeTruthy()
      expect(props.querySelector(`#sidepanel_arrange #${id}`), id).toBeNull()
    }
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

describe('panel model', () => {
  const tab = () => {
    const el = document.createElement('div')
    for (const slot of SLOTS) {
      const host = document.createElement('div')
      host.className = 'props_slot'
      host.dataset.slot = slot
      el.append(host)
    }
    return el
  }

  it('a section belongs to its slot\'s panel unless it names another', () => {
    const el = tab()
    const named = document.createElement('div')
    named.dataset.panel = 'align'
    el.querySelector('[data-slot="actions"]').append(named)
    const plain = document.createElement('div')
    el.querySelector('[data-slot="actions"]').append(plain)
    expect(panelOf(named)).toBe('align')
    expect(panelOf(plain)).toBe(SLOT_PANEL.actions)
    expect(panelOf(document.createElement('div'))).toBe('properties')
  })

  it('placeSection stamps the slot\'s panel on an extension section, so the flyout filter knows it', () => {
    const el = tab()
    const section = document.createElement('div')
    placeSection(el, section, 'effects', 30)
    expect(section.dataset.panel).toBe('effects')
    const own = document.createElement('div')
    own.dataset.panel = 'combine'
    placeSection(el, own, 'actions', 30)
    expect(own.dataset.panel).toBe('combine')
  })

  it('names map to panels; the old tab names open Properties', () => {
    for (const name of ['design', 'text', 'effects', 'nonsense']) expect(panelFromName(name)).toBe(name === 'effects' ? 'effects' : 'properties')
    expect(panelFromName('layers')).toBe('layers')
    expect(tabOf('align')).toBe('properties')
    expect(tabOf('layers')).toBe('layers')
    expect(tabOf('history')).toBe('history')
  })

  it('Properties, Layers and History always apply; an open panel with nothing to show gives way to Properties', () => {
    const none = applicablePanels(new Set())
    expect([...none].sort()).toEqual(['history', 'layers', 'properties'])
    expect(settlePanel('align', none)).toBe('properties')
    expect(settlePanel('align', applicablePanels(new Set(['align'])))).toBe('align')
    expect(settlePanel('layers', none)).toBe('layers')
  })
})
