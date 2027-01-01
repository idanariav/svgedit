import { describe, expect, it } from 'vitest'
import { createPenInput } from '../../packages/svgcanvas/core/pen-input.ts'

// A stroke's samples are one pointer's (core/pen-input.ts): what another contact reports while it is down is not part of it.
const pointer = (type, init) => Object.assign(new Event(type), { pointerId: 1, pointerType: 'touch', isPrimary: false, buttons: 1, pressure: 0.5, clientX: 0, clientY: 0, ...init })

const input = () => {
  const target = new EventTarget()
  const pen = createPenInput(target)
  const send = (type, init) => target.dispatchEvent(pointer(type, init))
  const xs = () => pen.take().samples.map((s) => s.clientX)
  return { pen, send, xs }
}

describe('pen input with more than one contact', () => {
  it('leaves a second finger out of the stroke', () => {
    const { send, xs } = input()
    send('pointerdown', { clientX: 1, isPrimary: true })
    send('pointerdown', { pointerId: 2, clientX: 900 })
    send('pointermove', { pointerId: 2, clientX: 901 })
    send('pointermove', { clientX: 2 })
    expect(xs()).toEqual([1, 2])
  })

  it('lets a pen take over from a resting palm, and keeps the palm out', () => {
    const { pen, send, xs } = input()
    send('pointerdown', { clientX: 900, isPrimary: true })
    send('pointerdown', { pointerId: 2, pointerType: 'pen', isPrimary: true, clientX: 1 })
    send('pointermove', { clientX: 901 })
    send('pointermove', { pointerId: 2, pointerType: 'pen', clientX: 2 })
    expect(pen.peek().pointerType).toBe('pen')
    expect(xs()).toEqual([1, 2])
  })

  it('takes the next press once the first is lifted', () => {
    const { send, xs } = input()
    send('pointerdown', { clientX: 1 })
    send('pointerup', {})
    send('pointerdown', { pointerId: 2, clientX: 5 })
    expect(xs()).toEqual([5])
  })

  it('takes a new primary press when the last release never arrived', () => {
    const { send, xs } = input()
    send('pointerdown', { clientX: 1, isPrimary: true })
    send('pointerdown', { pointerId: 2, clientX: 5, isPrimary: true })
    expect(xs()).toEqual([5])
  })
})
