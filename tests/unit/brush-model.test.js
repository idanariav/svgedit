import { describe, it, expect } from 'vitest'
import {
  DEFAULT_BRUSH, toSpec, paramsOf, formatBrushSpec, parseBrushSpec, formatControls, parseControls, validateBrushSpec,
  sizeFactor, angleAt, noise01, buildScatter, buildBristles, brushOutline, controlsOf, taperProfile
} from '../../packages/svgcanvas/core/brush-model.ts'
import { buildBrushOutline } from '../../packages/svgcanvas/core/brush-stroke.ts'

const line = Array.from({ length: 20 }, (_, i) => ({ x: i * 5, y: Math.sin(i / 3) * 10 }))

describe('brush spec', () => {
  it('round-trips through its attribute', () => {
    const spec = { ...DEFAULT_BRUSH, kind: 'bristle', size: 14, sizeVar: { mode: 'tilt', amount: 40 } }
    expect(parseBrushSpec(formatBrushSpec(spec))).toEqual(spec)
  })
  it('rejects text that is not a brush', () => {
    expect(parseBrushSpec('nonsense')).toBeNull()
    expect(validateBrushSpec('nonsense')).not.toBe(true)
  })
  it('flat tool params <-> spec, with defaults for what an old slot lacks', () => {
    expect(toSpec({ thickness: 9, angle: 10 })).toMatchObject({ size: 9, angle: 10, kind: 'calligraphic', roundness: DEFAULT_BRUSH.roundness })
    expect(toSpec(paramsOf({ ...DEFAULT_BRUSH, size: 21, kind: 'scatter' }))).toMatchObject({ size: 21, kind: 'scatter' })
    expect(toSpec({ kind: 'bogus', sizeMode: 'bogus' }).kind).toBe('calligraphic')
  })
  it('controls round-trip', () => {
    const c = [{ t: 0, pressure: 0.2 }, { t: 1, pressure: 0.9, tilt: 0.5, bearing: 30 }]
    expect(parseControls(formatControls(c))).toEqual(c)
    expect(parseControls('x')).toBeNull()
  })
})

describe('variations', () => {
  it('fixed ignores the pen; pressure scales the size; random is seeded and deterministic', () => {
    const fixed = { ...DEFAULT_BRUSH, sizeVar: { mode: 'fixed', amount: 100 } }
    expect(sizeFactor(fixed, { pressure: 0.1 }, 0)).toBe(1)
    const pressure = { ...DEFAULT_BRUSH, sizeVar: { mode: 'pressure', amount: 100 } }
    expect(sizeFactor(pressure, { pressure: 0.2 }, 0)).toBeLessThan(sizeFactor(pressure, { pressure: 1 }, 0))
    expect(noise01(7, 3.3)).toBe(noise01(7, 3.3))
    expect(noise01(7, 3.3)).toBeGreaterThanOrEqual(0)
    const rnd = { ...DEFAULT_BRUSH, angleVar: { mode: 'random', amount: 90 } }
    expect(angleAt(rnd, {}, 2)).toBe(angleAt(rnd, {}, 2))
  })
  it('taper profile is 1 mid-stroke and the end values at the ends', () => {
    expect(taperProfile(0, 0, 0)).toBe(0)
    expect(taperProfile(0.5, 0, 0)).toBeCloseTo(0.5)
    expect(taperProfile(1, 1, 1)).toBe(1)
  })
})

describe('outlines', () => {
  it('calligraphic outline reacts to per-point pressure', () => {
    const spec = { ...DEFAULT_BRUSH, size: 12, taperStart: 0, taperEnd: 0, sizeVar: { mode: 'pressure', amount: 100 } }
    const light = buildBrushOutline(line.map((p) => ({ ...p, pressure: 0.1 })), spec)
    const heavy = buildBrushOutline(line.map((p) => ({ ...p, pressure: 1 })), spec)
    expect(light).toMatch(/^M/)
    expect(light).not.toBe(heavy)
  })
  it('scatter and bristle are deterministic for a seed and differ between seeds', () => {
    const a = { ...DEFAULT_BRUSH, kind: 'scatter', size: 8, seed: 1 }
    expect(buildScatter(line, a)).toBe(buildScatter(line, a))
    expect(buildScatter(line, a)).not.toBe(buildScatter(line, { ...a, seed: 2 }))
    const b = { ...DEFAULT_BRUSH, kind: 'bristle', size: 12, seed: 1 }
    expect(buildBristles(line, b)).toBe(buildBristles(line, b))
    expect(buildBristles(line, b)).toMatch(/^M/)
  })
  it('brushOutline follows a centerline and is null for none', () => {
    expect(brushOutline('M0,0 L100,0', DEFAULT_BRUSH, null, buildBrushOutline)).toMatch(/^M/)
    expect(brushOutline('', DEFAULT_BRUSH, null, buildBrushOutline)).toBeNull()
  })
  it('controlsOf is null when the pen gave nothing', () => {
    expect(controlsOf(line)).toBeNull()
    expect(controlsOf(line.map((p) => ({ ...p, pressure: 0.5 })))).not.toBeNull()
  })
})
