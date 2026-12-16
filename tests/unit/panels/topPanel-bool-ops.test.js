import { describe, expect, it, vi } from 'vitest'

// See topPanel-image-panel.test.js for why @svgedit/svgcanvas is mocked here.
vi.mock('@svgedit/svgcanvas', () => ({
  default: {
    $click: () => {},
    isValidUnit: () => true,
    getTypeMap: () => ({}),
    convertUnit: (v) => v
  }
}))

const { default: TopPanel } = await import('../../../src/editor/panels/TopPanel.ts')

const makeTopPanel = () => {
  const ok = () => vi.fn(() => ({ ok: true }))
  const editor = {
    i18next: { t: (key) => key },
    svgCanvas: {
      booleanOps: {
        union: ok(),
        intersect: ok(),
        subtract: ok(),
        exclude: ok(),
        divide: ok(),
        trim: ok(),
        merge: ok(),
        crop: ok(),
        minusBack: ok()
      }
    }
  }
  return { topPanel: new TopPanel(editor), editor }
}

// The `tool_bool_ops` right-panel dropdown (RightPanel.html) replaced five
// separate se-buttons with one se-list; `clickBoolOps` routes its `change`
// event's `detail.value` to the matching boolean-op call.
describe('TopPanel: boolean ops dropdown dispatch', () => {
  it.each([
    ['union', 'union'],
    ['intersect', 'intersect'],
    ['subtract', 'subtract'],
    ['exclude', 'exclude'],
    ['divide', 'divide'],
    ['trim', 'trim'],
    ['merge', 'merge'],
    ['crop', 'crop'],
    ['minus_back', 'minusBack']
  ])('routes "%s" to svgCanvas.booleanOps.%s', (value, method) => {
    const { topPanel, editor } = makeTopPanel()
    topPanel.clickBoolOps({ detail: { value } })
    expect(editor.svgCanvas.booleanOps[method]).toHaveBeenCalledTimes(1)
  })

  it('ignores an unrecognized value', () => {
    const { topPanel, editor } = makeTopPanel()
    topPanel.clickBoolOps({ detail: { value: 'nope' } })
    Object.values(editor.svgCanvas.booleanOps).forEach((fn) => expect(fn).not.toHaveBeenCalled())
  })

  it('says why when an operation does nothing', () => {
    const { topPanel, editor } = makeTopPanel()
    editor.svgCanvas.booleanOps.intersect.mockReturnValue({ ok: false, reason: 'too-complex' })
    window.seAlert = vi.fn()
    topPanel.clickBoolOps({ detail: { value: 'intersect' } })
    expect(window.seAlert).toHaveBeenCalledWith('notification.pathfinder_too_complex')
  })
})
