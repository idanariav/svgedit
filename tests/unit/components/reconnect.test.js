import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { installMockSvgEditor, uninstallMockSvgEditor } from './testUtils.js'
import '../../../src/editor/components/index.ts'

vi.mock('../../../src/editor/locale.ts', () => ({ t: (key) => key }))

// The toolbars move their controls (the column's sorting, drag and auto-fold; the top bar's and options bar's "⋯"), so
// every move disconnects and reconnects the element. A listener added again on each connect runs its action once per
// move: an arrow click stepping a shape's X eighteen times.

const TAGS = ['se-button', 'se-flyingbutton', 'se-explorerbutton', 'se-tool-overflow', 'se-input', 'se-spin-input',
  'se-select', 'se-list', 'se-zoom', 'se-colorpicker', 'se-menu', 'se-menu-item', 'se-text', 'se-palette',
  'se-font-select', 'se-font-library', 'se-shape-library', 'se-class-select']

/** The listeners alive now, as the DOM counts them: one per target, type, function and capture. */
function trackListeners () {
  const live = []
  const { addEventListener: add, removeEventListener: remove } = EventTarget.prototype
  const capture = (o) => Boolean(typeof o === 'boolean' ? o : o?.capture)
  const find = (t, type, fn, o) => live.findIndex((l) => l.t === t && l.type === type && l.fn === fn && l.capture === capture(o))
  vi.spyOn(EventTarget.prototype, 'addEventListener').mockImplementation(function (type, fn, o) {
    const at = find(this, type, fn, o)
    if (at >= 0 && live[at].signal?.aborted) live.splice(at, 1) // an aborted listener is gone: this adds it anew
    // the editor's own only: jsdom's selector engine listens on every document it makes
    const ours = /\/src\/editor\//.test(new Error().stack)
    if (ours && find(this, type, fn, o) < 0) live.push({ t: this, type, fn, capture: capture(o), signal: o?.signal })
    add.call(this, type, fn, o)
  })
  vi.spyOn(EventTarget.prototype, 'removeEventListener').mockImplementation(function (type, fn, o) {
    const i = find(this, type, fn, o)
    if (i >= 0) live.splice(i, 1)
    remove.call(this, type, fn, o)
  })
  return () => live.filter((l) => !l.signal?.aborted).map((l) => `${l.t.nodeName ?? 'window'}:${l.type}`).sort()
}

describe.each(TAGS)('%s moved in the document', (tag) => {
  beforeEach(() => installMockSvgEditor())
  afterEach(() => {
    vi.restoreAllMocks()
    uninstallMockSvgEditor()
    document.body.innerHTML = ''
  })

  it('has as many listeners after three moves as after one', () => {
    const listeners = trackListeners()
    const host = document.createElement('div')
    // a list reads its items as it is built
    host.innerHTML = tag === 'se-list' ? '<se-list><se-list-item value="a"></se-list-item></se-list>' : `<${tag}></${tag}>`
    const el = host.firstElementChild
    const [a, b] = [document.createElement('div'), document.createElement('div')]
    document.body.append(a, b)
    a.append(el)
    b.append(el)
    const once = listeners()
    a.append(el)
    b.append(el)
    expect(listeners()).toEqual(once)
  })
})
