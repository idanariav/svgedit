import { describe, it, expect, afterEach } from 'vitest'
import { blurActiveField } from '../../../src/editor/components/fieldAutoBlur.ts'

describe('blurActiveField', () => {
  afterEach(() => { document.body.textContent = '' })

  /** A focused input inside a shadow root, as panel and dialog fields are. */
  const focused = (html) => {
    const host = document.createElement('div')
    document.body.append(host)
    const root = host.attachShadow({ mode: 'open' })
    root.innerHTML = html
    const input = root.querySelector('input')
    input.focus()
    expect(root.activeElement).toBe(input)
    return { root, input }
  }

  it('releases a panel field', () => {
    const { root } = focused('<input>')
    blurActiveField()
    expect(root.activeElement).toBeNull()
  })

  it('leaves a field of an open dialog to the dialog', () => {
    const { root, input } = focused('<dialog open><label><input></label></dialog>')
    blurActiveField()
    expect(root.activeElement).toBe(input)
  })
})
