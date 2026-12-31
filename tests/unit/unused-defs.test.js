import { describe, it, expect } from 'vitest'
import { KEPT_DEFS_ATTR, unusedDefs, purgeUnusedDefs } from '../../packages/svgcanvas/core/svg-defs.ts'
import { cleanupElement } from '../../packages/svgcanvas/core/dom-utils.ts'

const svg = (inner) => new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg">${inner}</svg>`, 'image/svg+xml').documentElement
const ids = (root) => Array.from(root.querySelectorAll('[id]'), el => el.id)

describe('unused defs', () => {
  const doc = () => svg('<defs><linearGradient id="base"/><linearGradient id="child" href="#base"/>' +
    '<linearGradient id="used"/><symbol id="spare"/></defs><rect fill="url(#used)"/>')

  it('finds what nothing refers to', () => {
    expect(unusedDefs(doc()).map(el => el.id)).toEqual(['child', 'spare'])
  })

  it('purges leftovers, and then what only they referred to', () => {
    const root = doc()
    purgeUnusedDefs(root)
    expect(ids(root)).toEqual(['used'])
  })

  it('keeps what only a style sheet paints with', () => {
    const root = svg('<defs><style>.s{fill:url(#css)}</style><linearGradient id="css"/></defs><rect class="s"/>')
    purgeUnusedDefs(root)
    expect(ids(root)).toEqual(['css'])
  })

  it('keeps what the file itself held unused, and what that inherits from', () => {
    const root = doc()
    root.setAttribute(KEPT_DEFS_ATTR, 'child spare')
    purgeUnusedDefs(root)
    expect(ids(root)).toEqual(['base', 'child', 'used', 'spare'])
  })
})

describe('unused patterns', () => {
  const doc = () => svg('<defs><pattern id="mine" xmlns:se="http://svg-edit.googlecode.com" se:pattern-params="{}"/><pattern id="theirs"/></defs><rect/>')

  it('drops the one the colour dialog made, even if the file held it unused, and leaves another program\'s', () => {
    const root = doc()
    root.setAttribute(KEPT_DEFS_ATTR, 'mine theirs')
    expect(unusedDefs(root).map(el => el.id)).toEqual(['mine'])
    purgeUnusedDefs(root)
    expect(ids(root)).toEqual(['theirs'])
  })
})

describe('cleanupElement and inheritance', () => {
  const clean = (markup) => {
    const el = svg(markup).querySelector('#t')
    cleanupElement(el)
    return Array.from(el.attributes, a => a.name).filter(n => n !== 'id')
  }

  it('drops a default that nothing above overrides', () => {
    expect(clean('<g><rect id="t" stroke="none" stroke-width="1" opacity="1"/></g>')).toEqual([])
  })

  it('keeps a default that overrides what a parent sets', () => {
    expect(clean('<g stroke="red" stroke-width="4" opacity="0.5"><rect id="t" stroke="none" stroke-width="1" opacity="1"/></g>'))
      .toEqual(['stroke', 'stroke-width'])
  })

  it('keeps rx="0" beside an ry, which would otherwise be copied to it', () => {
    expect(clean('<rect id="t" rx="0" ry="5"/>')).toEqual(['rx', 'ry'])
  })
})
