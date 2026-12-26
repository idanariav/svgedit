import { describe, expect, it } from 'vitest'
import { cloneDrawn } from '../../packages/svgcanvas/core/preview-stand-in.ts'

describe('cloneDrawn', () => {
  it('clones a subtree without the ephemeral nodes in it, leaving the source as it was', () => {
    const svg = (tag) => document.createElementNS('http://www.w3.org/2000/svg', tag)
    const group = svg('g')
    const inner = svg('g')
    const standIn = svg('path')
    standIn.setAttribute('data-se-ephemeral', '')
    inner.append(svg('path'), standIn)
    group.append(inner)

    const copy = cloneDrawn(group)

    expect(copy.querySelectorAll('path')).toHaveLength(1)
    expect(group.querySelectorAll('path')).toHaveLength(2)
  })
})
