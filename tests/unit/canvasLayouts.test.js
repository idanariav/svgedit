import { describe, it, expect, afterEach, vi } from 'vitest'
import { applyLayout, captureCurrentLayout, loadLayouts, saveLayouts } from '../../src/editor/canvasLayouts.ts'

// What applying a layout does to a drawing (one undo step, layers, comment layers, groups) needs the real canvas and is in
// tests/e2e/canvas-layouts.spec.js.
describe('canvasLayouts', () => {
  afterEach(() => localStorage.clear())

  it('changes nothing for a layout that cannot be read', () => {
    const svgCanvas = { setResolution: vi.fn(), transact: vi.fn(), leaveContext: vi.fn() }
    const editor = { svgCanvas, setBackground: vi.fn() }
    applyLayout(editor, { name: 'Broken', w: 200, h: 150, bg: '#ff0000', svg: '<svg><g></svg>' })
    expect(svgCanvas.transact).not.toHaveBeenCalled()
    expect(editor.setBackground).not.toHaveBeenCalled()
  })

  it('keeps a gradient background with the layout it captures and stores', () => {
    const prefs = { bkgd_color: 'gradient', bkgd_gradient: '<linearGradient/>' }
    const editor = {
      svgCanvas: { getResolution: () => ({ w: 10, h: 20 }), getSvgString: () => '<svg/>' },
      configObj: { pref: (key) => prefs[key] }
    }
    saveLayouts([captureCurrentLayout(editor, 'G')])
    expect(loadLayouts()[0].bgGradient).toBe('<linearGradient/>')
  })
})
