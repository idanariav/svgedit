import { describe, it, expect, beforeEach } from 'vitest'
import { wireDisclosures, resetDisclosures, syncDisclosure } from '../../src/editor/extensions/fxDisclosure.ts'

describe('fxDisclosure', () => {
  let root
  const section = (id) => root.querySelector(`#${id}`)
  const button = (id) => section(id).querySelector('.fx_disclosure')

  beforeEach(() => {
    document.body.innerHTML = `
      <div id="root" class="fx_section" data-off><button class="fx_disclosure"></button>
        <div id="a" class="fx_section" data-off><button class="fx_disclosure"></button></div>
        <div id="b" class="fx_section"><button class="fx_disclosure"></button></div>
      </div>`
    root = document.getElementById('root')
    wireDisclosures(root)
    root.querySelectorAll('.fx_section').forEach(syncDisclosure)
    syncDisclosure(root)
  })

  it('a section in use reads expanded, an unused one collapsed', () => {
    expect(button('a').ariaExpanded).toBe('false')
    expect(button('b').ariaExpanded).toBe('true')
  })

  it('a click opens and closes an unused section', () => {
    button('a').click()
    expect(section('a').hasAttribute('data-open')).toBe(true)
    expect(button('a').ariaExpanded).toBe('true')
    button('a').click()
    expect(section('a').hasAttribute('data-open')).toBe(false)
    expect(button('a').ariaExpanded).toBe('false')
  })

  it('a section in use does not collapse', () => {
    button('b').click()
    expect(section('b').hasAttribute('data-open')).toBe(false)
    expect(button('b').ariaExpanded).toBe('true')
  })

  it('a reset closes every opened section, the root included', () => {
    button('a').click()
    root.toggleAttribute('data-open', true)
    resetDisclosures(root)
    expect(section('a').hasAttribute('data-open')).toBe(false)
    expect(root.hasAttribute('data-open')).toBe(false)
    expect(button('a').ariaExpanded).toBe('false')
  })
})
