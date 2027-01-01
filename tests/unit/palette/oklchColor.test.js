import { describe, expect, it } from 'vitest'
import {
  maxChromaAt,
  toRgbHex,
  toOklchString,
  contrastAgainst,
  oklchToCartesian,
  oklchDistance
} from '../../../src/editor/palette/oklchColor.ts'
import { parse } from 'culori'

describe('maxChromaAt', () => {
  it('returns an sRGB-displayable color at the exact requested L,h', () => {
    for (const l of [0.1, 0.3, 0.5, 0.7, 0.9]) {
      const color = maxChromaAt(l, 29)
      expect(color.mode).toBe('oklch')
      expect(color.l).toBeCloseTo(l, 5)
      expect(color.h).toBe(29)
      const hex = toRgbHex(color)
      expect(hex).toMatch(/^#[0-9a-f]{6}$/)
    }
  })

  it('never returns negative or unbounded chroma', () => {
    for (const l of [0.05, 0.5, 0.95]) {
      const color = maxChromaAt(l, 195)
      expect(color.c).toBeGreaterThanOrEqual(0)
      expect(color.c).toBeLessThanOrEqual(0.4)
    }
  })
})

describe('contrastAgainst', () => {
  it('matches known WCAG contrast values', () => {
    const black = maxChromaAt(0, 0, 0)
    const white = maxChromaAt(1, 0, 0)
    expect(contrastAgainst(black, '#ffffff')).toBeCloseTo(21, 0)
    expect(contrastAgainst(white, '#ffffff')).toBeCloseTo(1, 0)
  })
})

describe('toOklchString', () => {
  it('formats a valid CSS Color 4 oklch() string', () => {
    expect(toOklchString(toRgbHex(maxChromaAt(0.5, 258)))).toMatch(/^oklch\(0\.\d+ 0\.\d+ 25[78]\.\d+\)$/)
  })

  it('reads back as the hex it was written from', () => {
    for (const hex of ['#000000', '#ffffff', '#eb0004', '#020000', '#0c8000', '#9d007e', '#808080']) {
      expect(toRgbHex(parse(toOklchString(hex)))).toBe(hex)
    }
  })
})

describe('oklchToCartesian / oklchDistance', () => {
  it('is a true metric: distance from a color to itself is zero', () => {
    const color = maxChromaAt(0.6, 100)
    expect(oklchDistance(color, color)).toBe(0)
  })

  it('increases with hue separation at equal L/C', () => {
    const a = { l: 0.6, c: 0.15, h: 0 }
    const near = { l: 0.6, c: 0.15, h: 10 }
    const far = { l: 0.6, c: 0.15, h: 170 }
    expect(oklchDistance(a, far)).toBeGreaterThan(oklchDistance(a, near))
  })

  it('projects to Cartesian coordinates consistent with polar (l, c, h)', () => {
    const [l, x, y] = oklchToCartesian({ l: 0.5, c: 0.2, h: 90 })
    expect(l).toBe(0.5)
    expect(x).toBeCloseTo(0, 5) // cos(90deg) ~ 0
    expect(y).toBeCloseTo(0.2, 5) // sin(90deg) = 1
  })
})
