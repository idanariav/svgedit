import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { buildTraceParams } from '../../../src/editor/dialogs/traceImage.ts'
import { shownPicture } from '../../../packages/svgcanvas/core/image-crop.ts'
import { PRESETS } from '../../../packages/svgcanvas/core/trace/trace.ts'

describe('buildTraceParams', () => {
  it('a dialog style is its preset', () => {
    expect(buildTraceParams('lines')).toEqual(PRESETS.lines)
    expect(buildTraceParams('strokes')).toEqual(expect.objectContaining({ mode: 'bw', fills: false, strokes: true }))
  })

  it('the dialog\'s own values win over the style\'s, and leave the rest of it alone', () => {
    const p = buildTraceParams('color', { colors: 4, noise: 30, ignoreWhite: false })
    expect(p).toEqual({ ...PRESETS.color, colors: 4, noise: 30, ignoreWhite: false })
    expect(p.mode).toBe('color')
  })

  it('falls back to Auto color for an unknown style', () => {
    expect(buildTraceParams('bogus')).toEqual(PRESETS.auto)
  })

  it('every style the dialog offers is a preset', () => {
    const html = readFileSync(resolve(process.cwd(), 'src/editor/dialogs/seTraceDialog.html'), 'utf8')
    const values = [...html.matchAll(/<option value="(\w+)"/g)].map((m) => m[1])
    expect(values.length).toBeGreaterThan(3)
    for (const v of values) expect(PRESETS[v]).toBeDefined()
  })
})

describe('shownPicture', () => {
  const box = { x: 10, y: 20, width: 200, height: 200 }
  const whole = { x: 0, y: 0, width: 100, height: 50 }

  it('letterboxes the whole picture by default, where the alignment says', () => {
    expect(shownPicture(box, 100, 50)).toEqual({ source: whole, rect: { x: 10, y: 70, width: 200, height: 100 } })
    expect(shownPicture(box, 100, 50, 'xMidYMax meet').rect).toEqual({ x: 10, y: 120, width: 200, height: 100 })
  })

  it('stretches with none', () => {
    expect(shownPicture(box, 100, 50, 'none')).toEqual({ source: whole, rect: box })
  })

  it('cuts the picture to the box with slice', () => {
    expect(shownPicture(box, 100, 50, 'xMidYMid slice')).toEqual({ source: { x: 25, y: 0, width: 50, height: 50 }, rect: box })
    expect(shownPicture(box, 100, 50, 'xMaxYMid slice').source.x).toBe(50)
  })
})
