import { describe, it, expect, vi, afterEach } from 'vitest'
import { outlineText } from '../../src/editor/extensions/ext-fonts/textOutlines.ts'

/** A font whose every glyph is a 500-unit square, 600 units wide, on a 1000-unit em. */
const squareFont = () => ({
  unitsPerEm: 1000,
  layout: vi.fn((text) => ({
    glyphs: [...text].map((ch) => ({
      codePoints: [ch.codePointAt(0)],
      path: {
        commands: [
          { command: 'moveTo', args: [0, 0] }, { command: 'lineTo', args: [500, 0] }, { command: 'lineTo', args: [500, 500] }, { command: 'closePath', args: [] }
        ]
      }
    })),
    positions: [...text].map(() => ({ xAdvance: 600, yAdvance: 0, xOffset: 0, yOffset: 0 }))
  }))
})

const style = (over = {}) => ({
  fontSize: '10px',
  fontFamily: '"Test", serif',
  fontWeight: '400',
  fontStyle: 'normal',
  letterSpacing: 'normal',
  wordSpacing: 'normal',
  fontFeatureSettings: 'normal',
  fontVariationSettings: 'normal',
  fontVariantCaps: 'normal',
  textTransform: 'none',
  fill: 'rgb(255, 0, 0)',
  stroke: 'none',
  strokeWidth: '1px',
  fillOpacity: '1',
  strokeOpacity: '1',
  paintOrder: 'normal',
  ...over
})

const textEl = (inner) => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.innerHTML = `<text id="t" transform="translate(5 5)">${inner}</text>`
  const text = svg.firstChild
  text.getStartPositionOfChar = (i) => ({ x: 100 + i * 6, y: 50 })
  text.getRotationOfChar = () => 0
  return text
}

describe('outlineText', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('lays the glyphs out from the browser start position, scaled to the font size, keeping the text transform and id', () => {
    vi.stubGlobal('getComputedStyle', () => style())
    const result = outlineText(textEl('ab'), () => squareFont())
    expect(result.json.element).toBe('path')
    expect(result.json.attr.id).toBe('t')
    expect(result.json.attr.transform).toBe('translate(5 5)')
    expect(result.json.attr.fill).toBe('#ff0000')
    // one run: glyph a at 100,50 (square 5 units), glyph b one advance (6) later; the font's y axis is flipped
    expect(result.json.attr.d).toBe('M100,50L105,50L105,45ZM106,50L111,50L111,45Z')
  })

  it('adds letter and word spacing to the pen, and upper-cases for text-transform', () => {
    const font = squareFont()
    vi.stubGlobal('getComputedStyle', () => style({ letterSpacing: '2px', textTransform: 'uppercase' }))
    const result = outlineText(textEl('ab'), () => font)
    expect(font.layout.mock.calls[0][0]).toBe('AB')
    expect(result.json.attr.d).toContain('M108,50')
  })

  it('asks for the features CSS asks for', () => {
    const font = squareFont()
    vi.stubGlobal('getComputedStyle', () => style({ fontVariantCaps: 'small-caps', fontFeatureSettings: '"liga" 0, "ss01" 1' }))
    outlineText(textEl('ab'), () => font)
    expect(font.layout.mock.calls[0][1]).toEqual({ smcp: true, liga: false, ss01: true })
  })

  it('makes a path per distinct paint, in a group', () => {
    vi.stubGlobal('getComputedStyle', (el) => style(el.localName === 'tspan' ? { fill: 'rgb(0, 0, 255)' } : {}))
    const result = outlineText(textEl('a<tspan>b</tspan>'), () => squareFont())
    expect(result.json.element).toBe('g')
    expect(result.json.children.map((c) => c.attr.fill).sort()).toEqual(['#0000ff', '#ff0000'])
  })

  it('keeps the text\'s blend mode, which is in its style, on the path or the group that replaces it', () => {
    vi.stubGlobal('getComputedStyle', (el) => style(el.localName === 'tspan' ? { fill: 'rgb(0, 0, 255)' } : {}))
    for (const inner of ['ab', 'a<tspan>b</tspan>']) {
      const text = textEl(inner)
      text.setAttribute('style', 'mix-blend-mode: multiply')
      expect(outlineText(text, () => squareFont()).json.attr.style).toBe('mix-blend-mode: multiply')
    }
    expect(outlineText(textEl('ab'), () => squareFont()).json.attr).not.toHaveProperty('style')
  })

  it('says which font is missing, and refuses right-to-left text', () => {
    vi.stubGlobal('getComputedStyle', () => style())
    expect(outlineText(textEl('ab'), () => null).error).toContain('"Test"')
    expect(outlineText(textEl('אב'), () => squareFont()).error).toContain('Right-to-left')
  })
})
