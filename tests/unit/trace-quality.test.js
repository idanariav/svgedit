// Image trace quality: pictures drawn from vector art (tests/unit/helpers/trace-quality.js) are traced and measured
// against the art, so a change to the tracer shows up as a number. `node scripts/trace-quality.mjs` prints the whole table.
import { describe, it, expect } from 'vitest'
import { trace, PRESETS } from '../../packages/svgcanvas/core/trace/trace.ts'
import { draw, measure, measureStrokes, SCENES } from './helpers/trace-quality.js'

// how many paths each picture's art is made of (the white paper is left out)
const PATHS = { disc: 1, badge: 3, polygons: 3, letter: 2, plate: 2 }

describe('trace quality: filled art', () => {
  for (const scene of Object.keys(PATHS)) {
    for (const variant of ['aa', 'aliased', 'noise', 'blur']) {
      it(`${scene}, ${variant}: the art's own colours and shapes, as few anchors, no gaps`, async () => {
        const img = draw(scene, variant)
        const result = await trace(img, PRESETS.auto)
        const m = measure(scene, img, result)
        expect(m.paths).toBeLessThanOrEqual(PATHS[scene])
        expect(m.oddColors).toBe(0)
        // the trace drawn again is the picture: mean colour difference (0-100) well under one level of noise
        expect(m.dE).toBeLessThan(variant === 'noise' || variant === 'blur' ? 1.6 : 0.5)
        // as economical as an artist's outline, within a small factor
        expect(m.xArt).toBeLessThan(3.5)
        // no hairline where two colours meet (blur moves the edge by more than a pixel, so it is not judged)
        if (variant !== 'blur') expect(m.gapPx).toBeLessThan(40)
      })
    }
  }

  it('the black-and-white style traces the letter as one path with its counter as a hole', async () => {
    const img = draw('letter', 'aa')
    const result = await trace(img, PRESETS.bw)
    expect(result.paths).toHaveLength(1)
    const m = measure('letter', img, result)
    expect(m.oddColors).toBe(0)
    expect(m.dE).toBeLessThan(0.5)
    expect((result.paths[0].d.match(/M/g) ?? []).length).toBe(2)
  })

  it('a bigger picture of the same art makes the same shapes with about as many anchors', async () => {
    const small = await trace(draw('badge', 'aa', 128), PRESETS.auto)
    const large = await trace(draw('badge', 'aa', 512), PRESETS.auto)
    expect(large.paths).toHaveLength(small.paths.length)
    expect(large.anchors).toBeLessThan(small.anchors * 2)
  })

  it('a trace of a 256 px picture takes well under a second', async () => {
    const img = draw('polygons', 'noise')
    const t = performance.now()
    await trace(img, PRESETS.auto)
    expect(performance.now() - t).toBeLessThan(1000)
  })
})

describe('trace quality: centerlines', () => {
  for (const variant of ['aa', 'aliased', 'noise']) {
    it(`lines, ${variant}: every line wider than a pixel is found at its centre and its width`, async () => {
      const result = await trace(draw('lines', variant), PRESETS.strokes)
      const found = measureStrokes('lines', result)
      SCENES.lines.lines.forEach(([, , , , width], i) => {
        if (width < 2) return
        expect(found[i].off).toBeLessThan(0.6)
        expect(found[i].widthOff).toBeLessThan(0.7)
      })
    })
  }

  for (const variant of ['aa', 'aliased', 'noise']) {
    it(`lines and a block, ${variant}: the block is one fill, the lines are strokes at their centre`, async () => {
      const img = draw('linesAndBlock', variant)
      const result = await trace(img, PRESETS.lines)
      expect(result.paths.filter((p) => p.stroke === undefined)).toHaveLength(1)
      expect(result.paths.filter((p) => p.stroke !== undefined)).toHaveLength(2)
      for (const f of measureStrokes('linesAndBlock', result)) {
        expect(f.off).toBeLessThan(0.6)
        expect(f.widthOff).toBeLessThan(0.7)
      }
      const m = measure('linesAndBlock', img, result)
      expect(m.dE).toBeLessThan(variant === 'noise' ? 2 : 1)
    })
  }
})
