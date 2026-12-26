import { describe, it, expect } from 'vitest'
import {
  parseProfile, formatProfile, validateProfile, isProfile, profileAt, profileAround, presetId, presetPoints, PRESETS,
  withPoint, withoutPoint, movedPoint, endPercents, editPoint, adjustAdjoining, parseTaperDash, formatTaperDash, validateTaperDash, taperStyleOf, taperProfile
} from '../../packages/svgcanvas/core/width-profile.ts'

describe('profile text', () => {
  it('round-trips', () => {
    const p = [[0, 0, 0], [0.25, 1, 0.5], [1, 0.2, 0.2]]
    expect(formatProfile(p)).toBe('0:0:0;0.25:1:0.5;1:0.2:0.2')
    expect(parseProfile(formatProfile(p))).toEqual(p)
  })

  it('refuses what is not a profile', () => {
    for (const bad of [null, '', '0:1:1', '0:1;1:1', '0:1:1;x:1:1', '1:1:1;0:1:1', '0:1:1;2:1:1', '0:-1:1;1:1:1', '0:1:1;1:NaN:1']) {
      expect(parseProfile(bad), String(bad)).toBeNull()
    }
    expect(validateProfile('0:1:1;1:1:1')).toBe(true)
    expect(typeof validateProfile('nonsense')).toBe('string')
  })

  it('a discontinuous point (two at one t) is a profile', () => {
    expect(isProfile([[0, 1, 1], [0.5, 1, 1], [0.5, 2, 2], [1, 2, 2]])).toBe(true)
  })

  it('every preset is a profile and is recognised by its id', () => {
    for (const { id, points } of PRESETS) {
      expect(isProfile(points), id).toBe(true)
      expect(presetId(presetPoints(id))).toBe(id)
    }
    expect(presetId(null)).toBe('uniform')
    expect(presetId([[0, 1, 1], [0.3, 0.1, 0.9], [1, 1, 1]])).toBe('custom')
  })
})

describe('reading a profile', () => {
  const lens = presetPoints('lens')

  it('is linear between points and clamped outside them', () => {
    expect(profileAt(lens, 0)).toEqual([0, 0])
    expect(profileAt(lens, 0.25)).toEqual([0.5, 0.5])
    expect(profileAt(lens, 0.5)).toEqual([1, 1])
    expect(profileAt(lens, 1)).toEqual([0, 0])
    expect(profileAt(lens, -1)).toEqual([0, 0])
    expect(profileAt(lens, 2)).toEqual([0, 0])
  })

  it('the two sides differ independently', () => {
    expect(profileAt([[0, 1, 0], [1, 0, 1]], 0.5)).toEqual([0.5, 0.5])
    expect(profileAt([[0, 1, 0], [1, 1, 1]], 0.5)).toEqual([1, 0.5])
  })

  it('around a continuous point both sides agree, around a discontinuous one they differ', () => {
    expect(profileAround(lens, 0.5)).toEqual([[1, 1], [1, 1]])
    const step = [[0, 1, 1], [0.5, 1, 1], [0.5, 2, 3], [1, 2, 3]]
    expect(profileAround(step, 0.5)).toEqual([[1, 1], [2, 3]])
    expect(profileAround(step, 0.25)).toEqual([[1, 1], [1, 1]])
  })

  it('summarises its ends as a taper (percent of the full width)', () => {
    expect(endPercents(lens)).toEqual([0, 0])
    expect(endPercents([[0, 1, 0.5], [1, 0.2, 0.2]])).toEqual([75, 20])
  })
})

describe('editing a profile', () => {
  const base = [[0, 1, 1], [1, 1, 1]]

  it('adds a point in order, or changes the one that is there', () => {
    const a = withPoint(base, 0.5, 2, 0.5)
    expect(a).toEqual([[0, 1, 1], [0.5, 2, 0.5], [1, 1, 1]])
    expect(withPoint(a, 0.5, 3, 3)).toEqual([[0, 1, 1], [0.5, 3, 3], [1, 1, 1]])
    expect(withPoint(a, 0.25, 0, 0).map((p) => p[0])).toEqual([0, 0.25, 0.5, 1])
    expect(base).toEqual([[0, 1, 1], [1, 1, 1]]) // the input is not touched
  })

  it('never makes a width negative', () => {
    expect(withPoint(base, 0.5, -3, 2)[1]).toEqual([0.5, 0, 2])
  })

  it('removes a point but keeps two', () => {
    const three = withPoint(base, 0.5, 2, 2)
    expect(withoutPoint(three, 1)).toEqual(base)
    expect(withoutPoint(base, 0)).toEqual(base)
  })

  it('moves a point between its neighbours', () => {
    const three = withPoint(base, 0.5, 2, 2)
    expect(movedPoint(three, 1, 0.3)[1][0]).toBeCloseTo(0.3, 9)
    expect(movedPoint(three, 1, 5)[1][0]).toBeLessThan(1)
    expect(movedPoint(three, 1, -5)[1][0]).toBeGreaterThan(0)
    expect(movedPoint(three, 0, 0.7)[0][0]).toBeLessThan(0.5)
  })
})

describe('editing a width point numerically', () => {
  const three = () => [[0, 1, 1], [0.5, 1, 1], [1, 1, 1]]

  it('a side replaces that side; linked, both', () => {
    expect(editPoint(three(), 1, { left: 3 })).toEqual([[0, 1, 1], [0.5, 3, 1], [1, 1, 1]])
    expect(editPoint(three(), 1, { right: 2 }, { linked: true })).toEqual([[0, 1, 1], [0.5, 2, 2], [1, 1, 1]])
  })

  it('a total scales the sides in proportion, or splits it from nothing', () => {
    expect(editPoint([[0, 1, 1], [0.5, 1, 3], [1, 1, 1]], 1, { total: 8 })).toEqual([[0, 1, 1], [0.5, 2, 6], [1, 1, 1]])
    expect(editPoint([[0, 1, 1], [0.5, 0, 0], [1, 1, 1]], 1, { total: 2 })[1]).toEqual([0.5, 1, 1])
  })

  it('a place moves the point but keeps it between its neighbours', () => {
    expect(editPoint(three(), 1, { t: 0.25 })[1][0]).toBe(0.25)
    const far = editPoint(three(), 1, { t: 5 })
    expect(far[1][0]).toBeLessThan(1)
    expect(far[1][0]).toBeGreaterThan(0.99)
    expect(editPoint(three(), 1, { t: -2 })[1][0]).toBeGreaterThan(0)
  })

  it('widths never go below nothing, and a bad index or number changes nothing', () => {
    expect(editPoint(three(), 1, { left: -4 })[1]).toEqual([0.5, 0, 1])
    expect(editPoint(three(), 9, { left: 4 })).toEqual(three())
    expect(editPoint(three(), 1, { left: Number.NaN })).toEqual(three())
  })

  it('the original is not touched', () => {
    const p = three()
    editPoint(p, 1, { left: 4 }, { adjoining: true })
    expect(p).toEqual(three())
  })

  it('adjusting adjoining scales the nearest points once each, in proportion', () => {
    // doubling the middle point's left side doubles the end points' left sides (VectorCraft: adjust_adjoining_scales_the_neighbours)
    expect(editPoint(three(), 1, { left: 2 }, { adjoining: true })).toEqual([[0, 2, 1], [0.5, 2, 1], [1, 2, 1]])
    // not the points beyond the nearest
    const five = [[0, 1, 1], [0.25, 1, 1], [0.5, 1, 1], [0.75, 1, 1], [1, 1, 1]]
    expect(editPoint(five, 2, { left: 3, right: 3 }, { adjoining: true }).map((p) => p[1])).toEqual([1, 3, 3, 3, 1])
  })

  it('a point that was at nothing cannot give a proportion: its neighbours grow by the same amount', () => {
    expect(editPoint([[0, 1, 1], [0.5, 0, 1], [1, 1, 1]], 1, { left: 2 }, { adjoining: true })).toEqual([[0, 3, 1], [0.5, 2, 1], [1, 3, 1]])
  })

  it('a neighbour at nothing stays there when the point changes in proportion', () => {
    expect(editPoint([[0, 0, 0], [0.5, 1, 1], [1, 1, 1]], 1, { left: 3 }, { adjoining: true })[0]).toEqual([0, 0, 0])
  })

  it('the other half of a discontinuous point is not a neighbour', () => {
    const step = [[0, 1, 1], [0.5, 1, 1], [0.5, 2, 2], [1, 1, 1]]
    const out = editPoint(step, 1, { left: 4 }, { adjoining: true })
    expect(out[0][1]).toBe(4) // the point before
    expect(out[2]).toEqual([0.5, 2, 2]) // its other half stays
    expect(out[3]).toEqual([1, 4, 1]) // the nearest point past the pair, not the pair's other half
  })
})

describe('adjustAdjoining', () => {
  it('does nothing for an index that is not a point', () => {
    expect(adjustAdjoining([[0, 1, 1], [1, 1, 1]], 5, [0, 1, 1], [0, 2, 2])).toEqual([[0, 1, 1], [1, 1, 1]])
  })
})

describe('se:taper-dash', () => {
  it('round-trips a dash list and its offset', () => {
    expect(formatTaperDash({ array: [5, 5], offset: 0 })).toBe('5,5|0')
    expect(parseTaperDash('5,5|2.5')).toEqual({ array: [5, 5], offset: 2.5 })
    expect(parseTaperDash(formatTaperDash({ array: [3, 1.123456789], offset: -2 }))).toEqual({ array: [3, 1.12346], offset: -2 })
  })

  it('refuses what is not a dash list: nothing, no length, a negative or missing part', () => {
    for (const bad of [null, undefined, '', '5,5', '|1', '5,5|', '0,0|0', '-1,2|0', 'a,2|0', '5,,5|0', '5,5|x']) expect(parseTaperDash(bad)).toBeNull()
    expect(validateTaperDash('5,5|0')).toBe(true)
    expect(validateTaperDash('oops')).toMatch(/is not/)
  })
})

describe('taperStyleOf', () => {
  const el = (attrs) => ({ getAttribute: (n) => attrs[n] ?? null })
  it('takes the paint the outline is filled with, over the recorded one', () => {
    expect(taperStyleOf(el({ 'se:taper-style': '6|#000000', fill: '#ff0000' }))).toEqual({ width: 6, paint: '#ff0000' })
  })
  it('falls back to the recorded paint without a fill, and is null without a style', () => {
    expect(taperStyleOf(el({ 'se:taper-style': '6|#000000', fill: 'none' }))).toEqual({ width: 6, paint: '#000000' })
    expect(taperStyleOf(el({ fill: '#ff0000' }))).toBeNull()
  })
  it('reads the opacity the outline is painted with', () => {
    const style = { 'se:taper-style': '6|#000000', fill: '#000000', stroke: 'none' }
    expect(taperStyleOf(el({ ...style, 'fill-opacity': '0.3' })).opacity).toBe('0.3')
    // a stroke tapered before the opacity moved with it still has it on stroke-opacity
    expect(taperStyleOf(el({ ...style, 'stroke-opacity': '0.4' })).opacity).toBe('0.4')
    // but a border added to the outline owns its stroke-opacity
    expect(taperStyleOf(el({ ...style, stroke: '#ff0000', 'stroke-opacity': '0.4' })).opacity).toBeUndefined()
  })
})

describe('a three-point taper as width points', () => {
  it('follows the taper curve from tip to tip', () => {
    expect(taperProfile({ start: 100, end: 0 })).toEqual([[0, 1, 1], [0.25, 0.9375, 0.9375], [0.5, 0.75, 0.75], [0.75, 0.4375, 0.4375], [1, 0, 0]])
    expect(taperProfile({ start: 0, end: 0 }).map((p) => p[1])).toEqual([0, 0.375, 0.5, 0.375, 0])
    expect(isProfile(taperProfile({ start: 250, end: -5 }))).toBe(true)
    expect(taperProfile(null)).toBeNull()
  })
})
