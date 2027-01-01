import { describe, it, expect } from 'vitest'
import { crumbTrail } from '../../src/editor/contextBreadcrumb.ts'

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
  el('title', {}, layer).textContent = 'Layer 1'
  const avatar = el('g', { id: 'g1', 'data-name': 'Avatar' }, layer)
  const arm = el('g', { id: 'g2' }, avatar)
  return { layer, avatar, arm }
}

describe('the group breadcrumb trail', () => {
  it('is empty outside a group', () => {
    expect(crumbTrail(null)).toEqual([])
  })

  it('starts at the layer the group is on and names each group by its name, else its id', () => {
    const { avatar, arm } = tree()
    expect(crumbTrail(avatar)).toEqual([{ el: null, label: 'Layer 1' }, { el: avatar, label: 'Avatar' }])
    expect(crumbTrail(arm)).toEqual([
      { el: null, label: 'Layer 1' }, { el: avatar, label: 'Avatar' }, { el: arm, label: 'g2' }
    ])
  })
})
