import { describe, it, expect, vi } from 'vitest'
import Rulers from '../../src/editor/Rulers.ts'

// The arithmetic of the strips: where a tick goes and what it reads. jsdom lays nothing out, so the boxes are given;
// tests/e2e/rulers.spec.js measures the real thing.
const setup = ({ zoom, originAt, baseUnit = 'px', length = 400 }) => {
  const host = document.createElement('div')
  const svgRoot = { getBoundingClientRect: () => ({ left: originAt, top: originAt }) }
  const editor = {
    $svgEditor: host,
    $req: (id) => host.querySelector('#' + id),
    listenerAbort: new AbortController(),
    configObj: { curConfig: { baseUnit, showRulers: true } },
    svgCanvas: {
      getZoom: () => zoom,
      getSvgRoot: () => svgRoot,
      getSvgContent: () => ({ getAttribute: () => '0' })
    }
  }
  vi.stubGlobal('ResizeObserver', class { observe () {} disconnect () {} })
  const rulers = new Rulers(editor)
  const labels = []
  const ctx = { fillText: (s, x) => labels.push([s, x]), moveTo: () => {}, lineTo: () => {}, stroke: () => {} }
  for (const canvas of host.querySelectorAll('canvas')) canvas.getContext = () => ctx
  Object.defineProperty(rulers.rulerX, 'clientWidth', { value: length })
  rulers.updateRulers()
  return labels
}

describe('Rulers', () => {
  it('labels each tick with the document position at its place on the strip', () => {
    const labels = setup({ zoom: 2, originAt: 130 })
    expect(labels).toContainEqual(['0', 132]) // 2px right of the tick
    expect(labels).toContainEqual(['-50', 32])
    expect(labels).toContainEqual(['100', 332])
  })

  it('reads 0, not 0K, when the step has decimals', () => {
    const labels = setup({ zoom: 100, originAt: 100 }).map(([s]) => s)
    expect(labels).toContain('0.0')
    expect(labels).toContain('0.5')
    expect(labels.filter((s) => s.includes('K') || s.startsWith('-0.0'))).toEqual([])
  })

  it('shortens thousands, except 1000 itself', () => {
    const labels = setup({ zoom: 0.1, originAt: 100 }).map(([s]) => s)
    expect(labels).toEqual(expect.arrayContaining(['0', '500', '1000', '2K', '-1K']))
  })
})
