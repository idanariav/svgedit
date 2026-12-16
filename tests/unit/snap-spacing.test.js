import { describe, it, expect } from 'vitest'
import { snapSpacing } from '../../packages/svgcanvas/core/snap-spacing.ts'

const box = (x, y, width, height) => ({ x, y, width, height })

describe('snapSpacing', () => {
  it('lands halfway between two neighbours', () => {
    const others = [box(0, 0, 10, 10), box(100, 0, 10, 10)]
    // gap between the neighbours is 90; a 20-wide box centred leaves 35 each side: starts at 45
    const hit = snapSpacing(others, box(42, 0, 20, 10), true, 8)
    expect(hit.delta).toBeCloseTo(3)
    expect(hit.gap).toBeCloseTo(35)
    expect(hit.marks.length).toBeGreaterThanOrEqual(2)
  })

  it('repeats an existing gap, and marks every equal gap in the row', () => {
    const others = [box(0, 0, 10, 10), box(30, 0, 10, 10)] // an existing gap of 20
    const hit = snapSpacing(others, box(58, 0, 10, 10), true, 8) // would sit 18 from the second: 2 short of 20
    expect(hit.delta).toBeCloseTo(2)
    expect(hit.gap).toBeCloseTo(20)
    expect(hit.marks.length).toBe(2) // the existing gap and the new one
  })

  it('only counts objects that overlap the box across the axis (its row)', () => {
    const others = [box(0, 200, 10, 10), box(30, 200, 10, 10)] // a different row
    expect(snapSpacing(others, box(58, 0, 10, 10), true, 8)).toBeNull()
  })

  it('works along y', () => {
    const others = [box(0, 0, 10, 10), box(0, 30, 10, 10)]
    const hit = snapSpacing(others, box(0, 58, 10, 10), false, 8)
    expect(hit.delta).toBeCloseTo(2)
  })

  it('does nothing beyond the tolerance or with nothing beside it', () => {
    const others = [box(0, 0, 10, 10), box(30, 0, 10, 10)]
    expect(snapSpacing(others, box(80, 0, 10, 10), true, 8)).toBeNull()
    expect(snapSpacing([], box(0, 0, 10, 10), true, 8)).toBeNull()
  })
})
