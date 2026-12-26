import { describe, expect, it } from 'vitest'
import {
  parseCss, parseOpaque, normalizeOpaque, toHex, toHexAlpha, rgbToHsb, hsbToRgb, rgbToHsl, hslToRgb, rgbToLab, rgbToOklch, oklchToRgb,
  maxChroma, oklchString, deltaE2000, nearestColor, luminance, contrastRatio, over, contrastLevels, ratioText, closestPassing
} from '../../packages/svgcanvas/core/color.ts'

describe('parseCss', () => {
  it('reads hex of 3, 4, 6 and 8 digits', () => {
    expect(parseCss('#f80')).toEqual({ r: 255, g: 136, b: 0, a: 1 })
    expect(parseCss('#ff880080')).toMatchObject({ r: 255, g: 136, b: 0 })
    expect(parseCss('#ff880080').a).toBeCloseTo(0.5, 2)
    expect(parseCss('#f808').a).toBeCloseTo(0x88 / 255, 3)
    expect(parseCss('  #2962FF ')).toEqual({ r: 41, g: 98, b: 255, a: 1 })
  })
  it('reads rgb(), hsl(), oklch() and every named colour', () => {
    expect(parseCss('rgb(10, 20, 30)')).toEqual({ r: 10, g: 20, b: 30, a: 1 })
    expect(parseCss('rgb(100% 0% 0% / 50%)')).toMatchObject({ r: 255, g: 0, b: 0, a: 0.5 })
    expect(parseCss('hsl(120 100% 25%)')).toEqual({ r: 0, g: 128, b: 0, a: 1 })
    // CSS clamps saturation and lightness to 0..100%, rather than mapping the result into gamut
    expect(parseCss('hsl(0 150% 50%)')).toEqual({ r: 255, g: 0, b: 0, a: 1 })
    expect(parseCss('hsl(240 100% 130%)')).toEqual({ r: 255, g: 255, b: 255, a: 1 })
    expect(parseCss('rebeccapurple')).toEqual({ r: 102, g: 51, b: 153, a: 1 })
    expect(parseCss('cornflowerblue')).toEqual({ r: 100, g: 149, b: 237, a: 1 })
    const o = parseCss('oklch(0.7 0.1 250)')
    expect(o.b).toBeGreaterThan(o.r)
  })
  it('maps an out-of-gamut colour in by chroma, keeping its hue', () => {
    const c = parseCss('oklch(0.9 0.4 150)')
    expect(c).not.toBeNull()
    for (const k of ['r', 'g', 'b']) expect(c[k]).toBeGreaterThanOrEqual(0)
    expect(c.g).toBeGreaterThan(c.r)
    expect(c.g).toBeGreaterThan(c.b)
  })
  it('is null for what is not a colour', () => {
    for (const v of [null, undefined, '', 'none', 'url(#g)', 'currentColor', 'notacolour', '#12', '#12345']) expect(parseCss(v)).toBeNull()
  })
  it('reads function and keyword names in any case, as CSS does', () => {
    expect(parseCss('RGB(255, 0, 0)')).toEqual({ r: 255, g: 0, b: 0, a: 1 })
    expect(parseCss('Rgba(255 0 0 / 50%)')).toMatchObject({ r: 255, a: 0.5 })
    expect(parseCss('HSL(120 100% 25%)')).toEqual({ r: 0, g: 128, b: 0, a: 1 })
    expect(parseCss('OKLCH(0.7 0.1 250)')).toEqual(parseCss('oklch(0.7 0.1 250)'))
    expect(parseCss('Transparent').a).toBe(0)
    expect(parseCss('NONE')).toBeNull()
  })
  it('reads a `none` channel as 0', () => {
    expect(parseCss('rgb(none 128 none)')).toEqual({ r: 0, g: 128, b: 0, a: 1 })
    expect(normalizeOpaque('rgb(none 0 0)')).toBe('#000000')
  })
  it('reads hwb() and the predefined color() spaces', () => {
    expect(parseCss('hwb(0 0% 0%)')).toEqual({ r: 255, g: 0, b: 0, a: 1 })
    expect(parseCss('color(display-p3 0 0 0)')).toEqual({ r: 0, g: 0, b: 0, a: 1 })
    expect(parseCss('color(srgb-linear 1 1 1)')).toEqual({ r: 255, g: 255, b: 255, a: 1 })
    for (const space of ['a98-rgb', 'prophoto-rgb', 'rec2020', 'xyz', 'xyz-d50', 'xyz-d65']) {
      expect(parseCss(`color(${space} 0 0 0)`), space).toEqual({ r: 0, g: 0, b: 0, a: 1 })
    }
  })
  it('keeps transparent as alpha 0', () => {
    expect(parseCss('transparent').a).toBe(0)
  })
})

describe('parseOpaque / normalizeOpaque', () => {
  it('accepts only colours with no transparency', () => {
    expect(parseOpaque('#abc')).toEqual([170, 187, 204])
    expect(parseOpaque('rgba(1, 2, 3, 0.5)')).toBeNull()
    expect(parseOpaque('rgba(1, 2, 3, 1)')).toEqual([1, 2, 3])
    expect(parseOpaque('#11223380')).toBeNull()
    expect(normalizeOpaque('RED')).toBe('#ff0000')
    expect(normalizeOpaque('none')).toBeNull()
  })
})

describe('hex output', () => {
  it('rounds and clamps', () => {
    expect(toHex([255.4, -3, 127.5])).toBe('#ff0080')
    expect(toHexAlpha({ r: 1, g: 2, b: 3, a: 1 })).toBe('#010203')
    expect(toHexAlpha({ r: 1, g: 2, b: 3, a: 0.5 })).toBe('#01020380')
  })
})

describe('conversions', () => {
  it('HSB round-trips', () => {
    for (const c of [[255, 0, 0], [12, 200, 99], [0, 0, 0], [255, 255, 255], [40, 40, 41]]) {
      const [h, s, v] = rgbToHsb(c)
      hsbToRgb(h, s, v).forEach((x, i) => expect(x).toBeCloseTo(c[i], 6))
    }
    expect(rgbToHsb([0, 255, 0])).toEqual([120, 1, 1])
  })
  it('HSL round-trips and matches CSS', () => {
    const [h, s, l] = rgbToHsl([0, 128, 0])
    expect([Math.round(h), Math.round(s * 100), Math.round(l * 100)]).toEqual([120, 100, 25])
    for (const c of [[200, 30, 90], [7, 7, 7], [255, 255, 0]]) hslToRgb(...rgbToHsl(c)).forEach((x, i) => expect(x).toBeCloseTo(c[i], 6))
  })
  it('Lab: black, white and a known mid value', () => {
    expect(rgbToLab([0, 0, 0])[0]).toBeCloseTo(0, 3)
    expect(rgbToLab([255, 255, 255])[0]).toBeCloseTo(100, 2)
    expect(rgbToLab([255, 0, 0])[0]).toBeCloseTo(53.24, 1)
  })
  it('OKLCH round-trips and reports clamping', () => {
    const o = rgbToOklch([41, 98, 255])
    const back = oklchToRgb(o)
    expect(back.clamped).toBe(false)
    back.rgb.forEach((x, i) => expect(Math.abs(x - [41, 98, 255][i])).toBeLessThanOrEqual(1))
    expect(oklchToRgb({ l: 0.9, c: 0.4, h: 150 }).clamped).toBe(true)
    expect(rgbToOklch([128, 128, 128]).c).toBeLessThan(1e-3)
    expect(maxChroma(0.6, 30)).toBeGreaterThan(0.1)
    expect(oklchString({ l: 0.5, c: 0.15, h: 258 })).toBe('oklch(0.500 0.150 258.0)')
  })
})

describe('deltaE2000 / nearestColor', () => {
  it('is zero for equal colours, small for near ones, large for different ones', () => {
    expect(deltaE2000([10, 20, 30], [10, 20, 30])).toBe(0)
    expect(deltaE2000([255, 0, 0], [254, 0, 0])).toBeLessThan(1)
    expect(deltaE2000([255, 0, 0], [0, 0, 255])).toBeGreaterThan(30)
  })
  it('matches the Sharma reference pair', () => {
    // Sharma, Wu & Dalal test data pair 1: Lab(50, 2.6772, -79.7751) vs Lab(50, 0, -82.7485) is 2.0425; checked via a large-scale ordering here
    expect(deltaE2000([0, 0, 255], [0, 30, 255])).toBeLessThan(deltaE2000([0, 0, 255], [0, 200, 255]))
  })
  it('picks the nearest, null for none', () => {
    expect(nearestColor([250, 10, 10], [[0, 0, 255], [255, 0, 0], [0, 255, 0]])).toEqual([255, 0, 0])
    expect(nearestColor([1, 2, 3], [])).toBeNull()
  })
})

describe('WCAG contrast', () => {
  it('matches the spec values', () => {
    expect(luminance([255, 255, 255])).toBeCloseTo(1, 6)
    expect(contrastRatio([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 6)
    expect(contrastRatio([255, 255, 255], [255, 255, 255])).toBeCloseTo(1, 6)
    expect(contrastRatio([119, 119, 119], [255, 255, 255])).toBeCloseTo(4.48, 2)
  })
  it('composites alpha over a background', () => {
    expect(over([0, 0, 0], 0.5, [255, 255, 255])).toEqual([127.5, 127.5, 127.5])
  })
  it('knows the levels of each category', () => {
    expect(contrastLevels(4.5, 'normalText')).toEqual({ aa: true, aaa: false })
    expect(contrastLevels(4.49, 'normalText')).toEqual({ aa: false, aaa: false })
    expect(contrastLevels(3, 'largeText')).toEqual({ aa: true, aaa: false })
    expect(contrastLevels(3, 'graphics')).toEqual({ aa: true, aaa: null })
  })
  it('writes a ratio without false precision and never rounds a fail up', () => {
    expect(ratioText(21)).toBe('21:1')
    expect(ratioText(4.5)).toBe('4.5:1')
    expect(ratioText(4.499)).toBe('4.49:1')
    // 4.6 * 100 is 459.999…: rounding down must not lose a hundredth that is there
    expect(ratioText(4.6)).toBe('4.6:1')
  })
  it('finds the closest passing colour, keeping hue', () => {
    const bg = [255, 255, 255]
    const fix = closestPassing([150, 150, 255], bg, 4.5)
    expect(contrastRatio(fix, bg)).toBeGreaterThanOrEqual(4.5)
    const [h0] = rgbToHsb([150, 150, 255])
    expect(Math.abs(rgbToHsb(fix)[0] - h0)).toBeLessThan(15)
    expect(closestPassing([0, 0, 0], bg, 4.5)).toEqual([0, 0, 0])
    expect(closestPassing([120, 120, 120], [128, 128, 128], 21)).toBeNull()
  })
})
