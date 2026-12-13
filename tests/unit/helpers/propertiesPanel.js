// A bare Properties tab for extension tests: `#tab_properties` with one empty slot per panelSections.ts SLOTS, where an
// extension's placeSection puts its section. `inSlots` adds built-in sections first: { effects: '<div …></div>' }.
import { SLOTS } from '../../../src/editor/panels/panelSections.ts'

export const propertiesPanel = (inSlots = {}) => {
  const tab = document.createElement('div')
  tab.id = 'tab_properties'
  for (const slot of SLOTS) {
    const host = document.createElement('div')
    host.className = 'props_slot'
    host.dataset.slot = slot
    host.innerHTML = inSlots[slot] ?? ''
    tab.append(host)
  }
  return tab
}
