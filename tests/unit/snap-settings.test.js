import { describe, it, expect } from 'vitest'
import { ANGLE_SETS, isAngleSet, readSnapSettings, TOLERANCE_RANGE } from '../../packages/svgcanvas/core/snap-settings.ts'

describe('readSnapSettings', () => {
  it('has sensible defaults for a canvas that sets nothing', () => {
    expect(readSnapSettings({})).toEqual({
      enabled: true,
      tolerance: 8,
      points: true,
      edges: true,
      spacing: true,
      guides: true,
      paths: false,
      labels: true,
      angles: '90-45',
      lastLocation: false,
      pixel: { draw: false, move: false, scale: false },
      bounds: 'visual'
    })
    expect(readSnapSettings(null).tolerance).toBe(8)
  })

  it('the master switch is smartSnapping', () => {
    expect(readSnapSettings({ smartSnapping: false }).enabled).toBe(false)
  })

  it('clamps the tolerance and ignores junk', () => {
    expect(readSnapSettings({ snapTolerance: 1 }).tolerance).toBe(TOLERANCE_RANGE.min)
    expect(readSnapSettings({ snapTolerance: 500 }).tolerance).toBe(TOLERANCE_RANGE.max)
    expect(readSnapSettings({ snapTolerance: 'x' }).tolerance).toBe(TOLERANCE_RANGE.default)
    expect(readSnapSettings({ snapTolerance: 12 }).tolerance).toBe(12)
  })

  it('reads each per-kind switch', () => {
    const s = readSnapSettings({ snapPoints: false, snapEdges: false, snapSpacing: false, snapGuides: false, snapPaths: true, snapLabels: false, snapLastLocation: true })
    expect(s).toMatchObject({ points: false, edges: false, spacing: false, guides: false, paths: true, labels: false, lastLocation: true })
  })

  it('pixel snapping applies per operation, only while the master pixel switch is on', () => {
    expect(readSnapSettings({ pixelSnapMove: true }).pixel).toEqual({ draw: false, move: false, scale: false })
    expect(readSnapSettings({ pixelSnapping: true }).pixel).toEqual({ draw: true, move: true, scale: true })
    expect(readSnapSettings({ pixelSnapping: true, pixelSnapDraw: false, pixelSnapScale: false }).pixel).toEqual({ draw: false, move: true, scale: false })
  })

  it('falls back to the default angle set and bounds for unknown values', () => {
    expect(readSnapSettings({ snapAngles: 'bogus' }).angles).toBe('90-45')
    expect(readSnapSettings({ snapAngles: '30-60' }).angles).toBe('30-60')
    expect(readSnapSettings({ alignBounds: 'geometric' }).bounds).toBe('geometric')
    expect(readSnapSettings({ alignBounds: 'nope' }).bounds).toBe('visual')
  })
})

describe('angle sets', () => {
  it('recognises its names and nothing else (not Object.prototype keys)', () => {
    for (const k of Object.keys(ANGLE_SETS)) expect(isAngleSet(k)).toBe(true)
    expect(isAngleSet('toString')).toBe(false)
    expect(isAngleSet(45)).toBe(false)
  })
  it('lists the rays each set draws', () => {
    expect(ANGLE_SETS.off).toEqual([])
    expect(ANGLE_SETS['90-45']).toEqual([0, 45, 90, 135])
  })
})
