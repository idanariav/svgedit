import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { init as initTouch } from '../../packages/svgcanvas/core/touch.ts'

const createSvgRoot = () => {
  const listeners = {}
  return {
    listeners,
    addEventListener (type, handler) { listeners[type] = handler },
    dispatch (type, event) { listeners[type]?.(event) }
  }
}

const OriginalMouseEvent = global.MouseEvent

beforeAll(() => {
  // JSDOM's MouseEvent requires a real Window; a lightweight stub keeps the adapter logic testable.
  global.MouseEvent = class extends Event {
    constructor (type, init = {}) {
      super(type, init)
      this.clientX = init.clientX
      this.clientY = init.clientY
      this.screenX = init.screenX
      this.screenY = init.screenY
      this.button = init.button ?? 0
      this.relatedTarget = init.relatedTarget ?? null
    }
  }
})

afterAll(() => {
  global.MouseEvent = OriginalMouseEvent
})

describe('touch adapter', () => {
  it('translates single touch to mouse event on target', () => {
    const svgroot = createSvgRoot()
    const svgCanvas = { svgroot }
    initTouch(svgCanvas)

    const target = document.createElement('div')
    const received = []
    target.addEventListener('mousedown', (ev) => {
      received.push({
        type: ev.type,
        clientX: ev.clientX,
        clientY: ev.clientY,
        screenX: ev.screenX,
        screenY: ev.screenY
      })
    })

    const preventDefault = vi.fn()
    svgroot.dispatch('touchstart', {
      type: 'touchstart',
      changedTouches: [{
        target,
        clientX: 12,
        clientY: 34,
        screenX: 56,
        screenY: 78
      }],
      preventDefault
    })

    expect(preventDefault).toHaveBeenCalled()
    expect(received).toEqual([{
      type: 'mousedown',
      clientX: 12,
      clientY: 34,
      screenX: 56,
      screenY: 78
    }])
  })

  it('maps move events and ignores multi-touch gestures', () => {
    const svgroot = createSvgRoot()
    initTouch({ svgroot })

    const target = document.createElement('div')
    let mouseDown = 0
    let mouseMove = 0
    target.addEventListener('mousedown', () => { mouseDown++ })
    target.addEventListener('mousemove', () => { mouseMove++ })

    svgroot.dispatch('touchstart', {
      type: 'touchstart',
      changedTouches: [
        { target, clientX: 1, clientY: 2, screenX: 3, screenY: 4 },
        { target, clientX: 5, clientY: 6, screenX: 7, screenY: 8 }
      ],
      preventDefault: vi.fn()
    })

    expect(mouseDown).toBe(0)

    // one finger presses and moves; a contact that never pressed moves nothing
    svgroot.dispatch('touchstart', {
      type: 'touchstart',
      touches: [{ identifier: 3 }],
      changedTouches: [{ target, identifier: 3, clientX: 1, clientY: 2 }],
      preventDefault: vi.fn()
    })
    svgroot.dispatch('touchmove', {
      type: 'touchmove',
      changedTouches: [{ target, identifier: 4, clientX: 9, clientY: 10 }],
      preventDefault: vi.fn()
    })
    expect(mouseMove).toBe(0)
    svgroot.dispatch('touchmove', {
      type: 'touchmove',
      changedTouches: [
        { target, identifier: 3, clientX: 9, clientY: 10, screenX: 11, screenY: 12 }
      ],
      preventDefault: vi.fn()
    })

    expect(mouseMove).toBe(1)
  })

  it('returns early on unknown event types', () => {
    const svgroot = createSvgRoot()
    initTouch({ svgroot })
    const target = document.createElement('div')
    let mouseCount = 0
    target.addEventListener('mousedown', () => { mouseCount++ })

    const preventDefault = vi.fn()
    svgroot.dispatch('touchcancel', {
      type: 'touchcancel',
      changedTouches: [{ target, clientX: 0, clientY: 0, screenX: 0, screenY: 0 }],
      preventDefault
    })

    expect(preventDefault).toHaveBeenCalled()
    expect(mouseCount).toBe(0)
  })

  it('keeps pinch state per canvas', () => {
    const tabletRoot = createSvgRoot()
    tabletRoot.closest = () => ({ classList: { contains: () => true } })
    initTouch({ svgroot: tabletRoot, getZoom: () => 1, zoomAtPoint: vi.fn() })
    const otherRoot = createSvgRoot()
    initTouch({ svgroot: otherRoot })

    const target = document.createElement('div')
    target.addEventListener('mouseup', () => {})
    const pt = { target, clientX: 0, clientY: 0, screenX: 0, screenY: 0 }

    // Canvas A starts a two-finger pinch and is left mid-gesture.
    tabletRoot.dispatch('touchstart', {
      type: 'touchstart',
      touches: [pt, { ...pt, clientX: 10 }],
      changedTouches: [pt],
      preventDefault: vi.fn()
    })

    // Canvas B must still translate an ordinary single touch.
    let mouseMove = 0
    target.addEventListener('mousemove', () => { mouseMove++ })
    otherRoot.dispatch('touchstart', { type: 'touchstart', touches: [pt], changedTouches: [pt], preventDefault: vi.fn() })
    otherRoot.dispatch('touchmove', {
      type: 'touchmove',
      touches: [pt],
      changedTouches: [pt],
      preventDefault: vi.fn()
    })
    expect(mouseMove).toBe(1)
  })

  it('pans the workarea with the fingers while pinching, and zooms about their midpoint', () => {
    const root = createSvgRoot()
    root.closest = () => ({ classList: { contains: (c) => c === 'ui-mobile' } })
    const workarea = { scrollLeft: 100, scrollTop: 100 }
    const zoomAtPoint = vi.fn()
    initTouch({ svgroot: root, getZoom: () => 1, zoomAtPoint, $id: () => workarea })
    const raf = vi.spyOn(global, 'requestAnimationFrame').mockImplementation((fn) => { fn(0); return 0 })

    const target = document.createElement('div')
    const t = (x, y) => ({ target, clientX: x, clientY: y, screenX: x, screenY: y })
    root.dispatch('touchstart', { type: 'touchstart', touches: [t(0, 0), t(100, 0)], changedTouches: [t(100, 0)], preventDefault: vi.fn() })
    // Both fingers move 20px right and 10px down, the distance unchanged: a pure pan.
    root.dispatch('touchmove', { type: 'touchmove', touches: [t(20, 10), t(120, 10)], changedTouches: [t(20, 10)], preventDefault: vi.fn() })

    expect(workarea.scrollLeft).toBe(80)
    expect(workarea.scrollTop).toBe(90)
    expect(zoomAtPoint).toHaveBeenCalledWith(1, 70, 10)
    raf.mockRestore()
  })

  const finger = (target, identifier, x, extra) => ({ target, identifier, clientX: x, clientY: 0, screenX: x, screenY: 0, ...extra })
  const setup = (shell) => {
    const root = createSvgRoot()
    const target = document.createElement('div')
    root.closest = () => ({ classList: { contains: () => shell } })
    root.dispatchEvent = (e) => target.dispatchEvent(e)
    const abandonPress = vi.fn()
    initTouch({ svgroot: root, abandonPress, getZoom: () => 1, zoomAtPoint: vi.fn() })
    const seen = []
    for (const type of ['mousedown', 'mousemove', 'mouseup']) target.addEventListener(type, (e) => seen.push(`${type} ${e.clientX}`))
    const send = (type, changed, touches) => root.dispatch(type, { type, changedTouches: changed, touches, preventDefault: vi.fn() })
    return { target, send, seen, abandonPress }
  }

  it('lets a stylus take over from a resting palm, and ignores the palm while it presses', () => {
    const { target, send, seen, abandonPress } = setup(true)
    const palm = finger(target, 1, 900)
    const stylus = finger(target, 2, 10, { touchType: 'stylus' })
    send('touchstart', [palm], [palm])
    send('touchstart', [stylus], [palm, stylus])
    expect(abandonPress).toHaveBeenCalledWith('stylus landed')
    send('touchmove', [finger(target, 1, 901)], [palm, stylus])
    send('touchmove', [finger(target, 2, 20, { touchType: 'stylus' })], [palm, stylus])
    send('touchend', [stylus], [palm])
    expect(seen).toEqual(['mousedown 900', 'mouseup 900', 'mousedown 10', 'mousemove 20', 'mouseup 10'])
  })

  it('takes a new press when the last one never ended', () => {
    const { target, send, seen } = setup(false)
    send('touchstart', [finger(target, 1, 1)], [finger(target, 1, 1)])
    send('touchstart', [finger(target, 2, 5)], [finger(target, 2, 5)])
    expect(seen).toEqual(['mousedown 1', 'mousedown 5'])
  })
})
