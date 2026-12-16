import { describe, it, expect } from 'vitest'
import { createKeyObject } from '../../packages/svgcanvas/core/key-object.ts'

// A canvas with just what the key object reads: the selection and the selectors' parent group.
const makeCanvas = () => {
  const parent = document.createElement('div')
  const rects = new Map()
  const canvas = {
    selected: [],
    getSelectedElements: () => canvas.selected,
    selectorManager: {
      selectorParentGroup: parent,
      requestSelector: (el) => {
        if (!rects.has(el)) {
          const rect = document.createElement('div')
          parent.append(rect)
          rects.set(el, rect)
        }
        return { selectorRect: rects.get(el) }
      }
    }
  }
  const el = (id) => { const e = document.createElement('div'); e.id = id; document.body.append(e); return e }
  return { canvas, rects, el, parent }
}

describe('key object', () => {
  it('is a member of a selection of two or more, and marks its selection box', () => {
    const { canvas, rects, el } = makeCanvas()
    const [a, b] = [el('a'), el('b')]
    canvas.selected = [a, b]
    const key = createKeyObject(canvas)
    expect(key.toggle(a)).toBe(true)
    expect(key.get()).toBe(a)
    expect(rects.get(a).hasAttribute('data-key')).toBe(true)
    expect(rects.has(b)).toBe(false)
  })

  it('moves to another object, and goes when the same one is toggled again', () => {
    const { canvas, rects, el } = makeCanvas()
    const [a, b] = [el('a'), el('b')]
    canvas.selected = [a, b]
    const key = createKeyObject(canvas)
    key.toggle(a)
    expect(key.toggle(b)).toBe(true)
    expect(rects.get(a).hasAttribute('data-key')).toBe(false)
    expect(rects.get(b).hasAttribute('data-key')).toBe(true)
    expect(key.toggle(b)).toBe(false)
    expect(key.get()).toBeNull()
    expect(rects.get(b).hasAttribute('data-key')).toBe(false)
  })

  it('cannot be one object alone or an object that is not selected', () => {
    const { canvas, el } = makeCanvas()
    const [a, b, c] = [el('a'), el('b'), el('c')]
    const key = createKeyObject(canvas)
    canvas.selected = [a]
    expect(key.toggle(a)).toBe(false)
    canvas.selected = [a, b]
    expect(key.toggle(c)).toBe(false)
    expect(key.get()).toBeNull()
  })

  it('ends with the selection that made it one: fewer than two objects, or the key leaving', () => {
    const { canvas, rects, el } = makeCanvas()
    const [a, b, c] = [el('a'), el('b'), el('c')]
    canvas.selected = [a, b, c]
    const key = createKeyObject(canvas)
    key.toggle(b)
    canvas.selected = [a, b]
    key.sync()
    expect(key.get()).toBe(b) // another object leaving does not matter
    canvas.selected = [a, c]
    key.sync()
    expect(key.get()).toBeNull()
    expect(rects.get(b).hasAttribute('data-key')).toBe(false)
    canvas.selected = [a, b]
    expect(key.get()).toBeNull() // gone for good: reselecting it does not bring it back
    key.toggle(a)
    canvas.selected = [a]
    expect(key.get()).toBeNull()
  })

  it('goes when its element leaves the drawing', () => {
    const { canvas, el } = makeCanvas()
    const [a, b] = [el('a'), el('b')]
    canvas.selected = [a, b]
    const key = createKeyObject(canvas)
    key.toggle(a)
    a.remove()
    expect(key.get()).toBeNull()
  })

  it('clear drops it', () => {
    const { canvas, el } = makeCanvas()
    const [a, b] = [el('a'), el('b')]
    canvas.selected = [a, b]
    const key = createKeyObject(canvas)
    key.toggle(a)
    key.clear()
    expect(key.get()).toBeNull()
  })
})
