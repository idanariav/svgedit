import { describe, it, expect } from 'vitest'
import { crumbTrail, parentContext } from '../../src/editor/contextBreadcrumb.ts'

const NS = 'http://www.w3.org/2000/svg'
const el = (tag, attrs = {}, parent) => {
  const e = document.createElementNS(NS, tag)
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v)
  parent?.append(e)
  return e
}
const tree = () => {
  const content = el('svg', { id: 'svgcontent' })
  const layer = el('g', { class: 'layer', id: 'layer1' }, content)
  const avatar = el('g', { id: 'g1', 'data-name': 'Avatar' }, layer)
  const arm = el('g', { id: 'g2' }, avatar)
  return { layer, avatar, arm }
}

describe('the group breadcrumb trail', () => {
  it('is empty outside a group', () => {
    expect(crumbTrail(null, tree().layer, 'Layer 1')).toEqual([])
  })

  it('starts at the layer and names each group by its name, else its id', () => {
    const { layer, avatar, arm } = tree()
    expect(crumbTrail(avatar, layer, 'Layer 1')).toEqual([{ el: null, label: 'Layer 1' }, { el: avatar, label: 'Avatar' }])
    expect(crumbTrail(arm, layer, 'Layer 1')).toEqual([
      { el: null, label: 'Layer 1' }, { el: avatar, label: 'Avatar' }, { el: arm, label: 'g2' }
    ])
  })

  it('goes up one group at a time and stops at the layer', () => {
    const { layer, avatar, arm } = tree()
    expect(parentContext(arm, layer)).toBe(avatar)
    expect(parentContext(avatar, layer)).toBeNull()
  })
})
