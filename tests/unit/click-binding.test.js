import { describe, it, expect, vi } from 'vitest'
import { $click } from '../../packages/svgcanvas/core/dom-utils.ts'

describe('$click', () => {
  it('runs its handler once for a tap, which a browser reports as touchend and then click', () => {
    const el = document.createElement('button')
    const handler = vi.fn()
    $click(el, handler)
    el.dispatchEvent(new Event('touchend', { bubbles: true }))
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(handler).toHaveBeenCalledTimes(1)
  })
})
