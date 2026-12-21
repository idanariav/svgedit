import { describe, it, expect } from 'vitest'
import { colorizePaths, keyColorOf } from '../../packages/svgcanvas/core/brush-colorize.ts'

const art = (fill, extra = {}) => [{ d: 'M0,0 L10,0 L10,4 L0,4 Z', attrs: { fill, ...extra } }]
const fillOf = (paths) => paths[0].attrs.fill

describe('brush colorization', () => {
  it('none, and a stroke that is not a plain colour, leave the art alone', () => {
    const paths = art('#336699')
    expect(colorizePaths(paths, 'none', '#ff0000')).toBe(paths)
    for (const stroke of ['none', 'url(#g)', '', null, undefined, 'currentColor']) expect(colorizePaths(paths, 'tints', stroke)).toBe(paths)
  })

  it('tints: the art\'s black is the stroke colour, white stays white, lightness picks the tint between', () => {
    expect(fillOf(colorizePaths(art('#000000'), 'tints', '#ff0000'))).toBe('#ff0000')
    expect(fillOf(colorizePaths(art('#ffffff'), 'tints', '#ff0000'))).toBe('#ffffff')
    const grey = fillOf(colorizePaths(art('#808080'), 'tints', '#ff0000'))
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(grey.slice(i, i + 2), 16))
    expect(r).toBe(255)
    expect(g).toBe(b)
    expect(g).toBeGreaterThan(100)
    expect(g).toBeLessThan(160)
  })

  it('tints and shades: mid grey is the stroke colour, black shades to black, white tints to white', () => {
    const key = '#3366cc'
    expect(fillOf(colorizePaths(art('#000000'), 'tintsShades', key))).toBe('#000000')
    expect(fillOf(colorizePaths(art('#ffffff'), 'tintsShades', key))).toBe('#ffffff')
    const mid = fillOf(colorizePaths(art('#808080'), 'tintsShades', key))
    for (const [i, want] of [[1, 0x33], [3, 0x66], [5, 0xcc]]) expect(Math.abs(parseInt(mid.slice(i, i + 2), 16) - want)).toBeLessThanOrEqual(3)
  })

  it('hue shift: the art turns by the difference of hues; the key colour itself becomes the stroke colour', () => {
    const paths = [{ d: 'M0,0 L1,0 L1,1 Z', attrs: { fill: '#ff0000' } }, { d: 'M0,0 L1,0 L1,1 Z', attrs: { fill: '#00ff00' } }]
    const out = colorizePaths(paths, 'hueShift', '#0000ff')
    expect(out[0].attrs.fill).toBe('#0000ff') // the first colour is the key by default: it becomes the stroke colour
    expect(out[1].attrs.fill).toBe('#ff0000') // green turned by blue − red = 240°: red
    const keyed = colorizePaths(paths, 'hueShift', '#0000ff', '#00ff00')
    expect(keyed[1].attrs.fill).toBe('#0000ff')
    expect(keyed[0].attrs.fill).toBe('#00ff00') // red turned by blue − green = 120°: green
  })

  it('maps fill and stroke, and leaves gradients, none and unset paints alone', () => {
    const paths = [{ d: 'M0,0 L1,0 L1,1 Z', attrs: { fill: 'url(#g)', stroke: '#000000', 'stroke-width': '2' } }, { d: 'M0,0 L1,0 Z' }, { d: 'M0,0 L1,0 Z', attrs: { fill: 'none' } }]
    const out = colorizePaths(paths, 'tints', '#00ff00')
    expect(out[0].attrs).toEqual({ fill: 'url(#g)', stroke: '#00ff00', 'stroke-width': '2' })
    expect(out[1]).toBe(paths[1])
    expect(out[2].attrs.fill).toBe('none')
  })

  it('does not change the input', () => {
    const paths = art('#000000')
    colorizePaths(paths, 'tints', '#ff0000')
    expect(fillOf(paths)).toBe('#000000')
  })

  it('keyColorOf is the first plain colour of the art', () => {
    expect(keyColorOf([{ d: '', attrs: { fill: 'none', stroke: '#112233' } }])).toEqual([0x11, 0x22, 0x33])
    expect(keyColorOf([{ d: '' }])).toBeNull()
  })
})
