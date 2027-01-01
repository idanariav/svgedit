import { describe, expect, it } from 'vitest'
import { readPalette, writePalette, dedupe, MAX_PALETTE_COLORS } from '../../packages/svgcanvas/core/palette-io.ts'

const FILE = { name: 'Brand', colors: [{ hex: '#ff0000', name: 'Signal red' }, { hex: '#00ff88' }, { hex: '#000000', name: 'Ink' }] }

describe('palette files round-trip', () => {
  for (const format of ['gpl', 'hex', 'json']) {
    it(`${format}: write then read gives the same colours`, () => {
      const back = readPalette(writePalette(FILE, format), `brand.${format}`)
      expect(back.colors.map((c) => c.hex)).toEqual(['#ff0000', '#00ff88', '#000000'])
    })
  }
  it('gpl and json keep names and the palette name; hex has none to keep', () => {
    for (const format of ['gpl', 'json']) {
      const back = readPalette(writePalette(FILE, format))
      expect(back.name).toBe('Brand')
      expect(back.colors[0].name).toBe('Signal red')
      expect(back.colors[1].name).toBeUndefined()
    }
    expect(readPalette(writePalette(FILE, 'hex'), 'brand.hex').name).toBe('brand')
  })
  it('writes a GIMP palette other tools open', () => {
    const text = writePalette(FILE, 'gpl')
    expect(text.split('\n').slice(0, 4)).toEqual(['GIMP Palette', 'Name: Brand', 'Columns: 0', '#'])
    expect(text).toContain('255   0   0\tSignal red')
    expect(text).toContain('  0 255 136\t#00ff88')
  })
})

describe('readPalette', () => {
  it('reads a hex list with or without #, comments and blank lines', () => {
    const p = readPalette('# my colours\n\nff0000\n#00ff00\n// skip\n0000FF\n')
    expect(p.colors.map((c) => c.hex)).toEqual(['#ff0000', '#00ff00', '#0000ff'])
  })
  it('reads a Paint.NET palette, the .txt Lospec downloads: AARRGGBB, opaque ones only', () => {
    const p = readPalette(';paint.net Palette File\r\n;Palette Name: Two\r\n;Colors: 3\r\nFF1a1c2c\r\n80ff0000\r\nff5D275D\r\n', 'two.txt')
    expect(p).toEqual({ name: 'two', colors: [{ hex: '#1a1c2c' }, { hex: '#5d275d' }] })
  })
  it('a "# " comment line adds no colour, whatever words it holds', () => {
    expect(readPalette('# Sunset gold and tan\n#\nff0000\n').colors).toEqual([{ hex: '#ff0000' }])
  })
  it('reads colours separated by commas or spaces, and any CSS syntax', () => {
    const p = readPalette('#f00, rgb(0 255 0) rebeccapurple\nhsl(240 100% 50%)')
    expect(p.colors.map((c) => c.hex)).toEqual(['#ff0000', '#00ff00', '#663399', '#0000ff'])
  })
  it('reads a GIMP palette with a header, comments and names with spaces', () => {
    const p = readPalette('GIMP Palette\nName: Sky\nColumns: 4\n# a comment\n 10  20  30\tDeep sea\n255 255 255 White\n300 0 0 bad\n')
    expect(p.name).toBe('Sky')
    expect(p.colors).toEqual([{ hex: '#0a141e', name: 'Deep sea' }, { hex: '#ffffff', name: 'White' }])
  })
  it('reads JSON as an array of strings, an array of objects, or { colors }', () => {
    expect(readPalette('["#f00", "00f"]').colors.map((c) => c.hex)).toEqual(['#ff0000', '#0000ff'])
    expect(readPalette('[{"hex":"#f00","name":"R"},{"color":"blue"}]').colors).toEqual([{ hex: '#ff0000', name: 'R' }, { hex: '#0000ff' }])
    expect(readPalette('{"name":"X","colors":["#123456"]}').name).toBe('X')
  })
  it('skips what is not an opaque colour', () => {
    const p = readPalette('ff0000\nnone\nurl(#a)\nrgba(0,0,0,0.5)\nfoo\n')
    expect(p.colors.map((c) => c.hex)).toEqual(['#ff0000'])
  })
  it('keeps each colour once, in order', () => {
    expect(readPalette('f00\n#FF0000\n0f0\nf00').colors.map((c) => c.hex)).toEqual(['#ff0000', '#00ff00'])
    expect(dedupe([{ hex: '#111111', name: 'a' }, { hex: '#111111', name: 'b' }])).toEqual([{ hex: '#111111', name: 'a' }])
  })
  it('refuses a file with no colours, bad JSON and an oversized file, with a message', () => {
    expect(() => readPalette('hello world')).toThrow(/No colours/)
    expect(() => readPalette('GIMP Palette\nName: x\n#\n')).toThrow(/No colours/)
    expect(() => readPalette('{"colors": 3}')).toThrow(/expected an array/)
    expect(() => readPalette('[1,')).toThrow()
    expect(() => readPalette('f00 '.repeat(300000))).toThrow(/too large/)
  })
  it('caps the number of colours', () => {
    const many = Array.from({ length: MAX_PALETTE_COLORS + 50 }, (_, i) => '#' + (i + 1).toString(16).padStart(6, '0')).join('\n')
    expect(readPalette(many).colors).toHaveLength(MAX_PALETTE_COLORS)
  })
  it('takes a BOM and CRLF line ends', () => {
    expect(readPalette('﻿GIMP Palette\r\nName: W\r\n#\r\n1 2 3 x\r\n').colors).toEqual([{ hex: '#010203', name: 'x' }])
  })
})
