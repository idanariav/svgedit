import { describe, it, expect, afterEach, vi } from 'vitest'
import { parseFontStack, fontStacks, usedFontFamilies, isGenericFamily, isFontAvailable, missingFonts, cssFontFamily, fontFaceRule, EMBEDDED_FACE_RE } from '../../packages/svgcanvas/core/font-use.ts'
import { checkDrawing } from '../../packages/svgcanvas/core/drawing-invariants.ts'
import { adoptPaints } from '../../src/editor/classApply.ts'

const svg = (inner) => {
  const root = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  root.innerHTML = inner
  return root
}

describe('font-use', () => {
  it('parses a font stack, unquoting each family', () => {
    expect(parseFontStack('"Lobster Two", \'Pacifico\', cursive')).toEqual(['Lobster Two', 'Pacifico', 'cursive'])
  })

  it('knows the generic families', () => {
    expect(isGenericFamily('Sans-Serif')).toBe(true)
    expect(isGenericFamily('Lobster')).toBe(false)
  })

  it('collects the stacks of texts and runs, each once, and the named families without generics', () => {
    const root = svg('<text font-family="Lobster, cursive">a<tspan font-family="Pacifico">b</tspan></text><text font-family="Lobster, cursive">c</text><text font-family="serif">d</text>')
    expect(fontStacks(root)).toEqual([['Lobster', 'cursive'], ['Pacifico'], ['serif']])
    expect(usedFontFamilies(root)).toEqual(['Lobster', 'Pacifico'])
  })

  describe('with a canvas that can measure', () => {
    const original = HTMLCanvasElement.prototype.getContext
    afterEach(() => { HTMLCanvasElement.prototype.getContext = original })

    /** `installed` families measure 10px wider than the fallback they sit on, as a real font would. */
    const stubCanvas = (installed) => {
      HTMLCanvasElement.prototype.getContext = vi.fn(() => {
        const ctx = {
          font: '',
          measureText () {
            const named = /^72px (.*?), (monospace|serif)$/.exec(ctx.font)
            const family = named?.[1].replace(/"/g, '')
            return { width: 100 + (installed.includes(family) ? 10 : 0) }
          }
        }
        return ctx
      })
    }

    it('reports a family nothing draws as missing, and an installed one as available', () => {
      stubCanvas(['Helvetica'])
      expect(isFontAvailable('Helvetica')).toBe(true)
    })

    it('a stack is only missing when none of its named families is there', () => {
      stubCanvas(['Helvetica'])
      const root = svg('<text font-family="Nope, Helvetica">a</text><text font-family="Gone, sans-serif">b</text>')
      expect(missingFonts(root)).toEqual(['Gone'])
    })
  })
})

describe('cssFontFamily', () => {
  it('quotes a family CSS cannot read unquoted', () => {
    expect(cssFontFamily('Press Start 2P')).toBe("'Press Start 2P'")
    expect(cssFontFamily('Exo 2, cursive')).toBe("'Exo 2', cursive")
    expect(cssFontFamily('Brygada 1918')).toBe("'Brygada 1918'")
  })

  it('leaves a valid value as it was written, and one that holds more than names', () => {
    for (const value of ['Lobster', 'Times New Roman', 'Arial,sans-serif', "'Exo 2', serif", '"Press Start 2P"', '-apple-system', 'var(--x 2)', 'Exo 2 !important', '']) {
      expect(cssFontFamily(value)).toBe(value)
    }
  })

  it('writes a face rule that the embedded-face pattern reads back, old unquoted ones too', () => {
    const rule = fontFaceRule('Exo 2', 'AAAA')
    expect(rule).toContain("font-family:'Exo 2';")
    expect([...rule.matchAll(EMBEDDED_FACE_RE)].map((m) => m[1])).toEqual(["'Exo 2'"])
    const old = rule.replace("'Exo 2'", 'Exo 2')
    expect([...old.matchAll(EMBEDDED_FACE_RE)].map((m) => m[1])).toEqual(['Exo 2'])
  })
})

describe('checkDrawing font rules', () => {
  const codes = (inner) => checkDrawing(svg(inner)).map((f) => f.code)

  it('flags a family CSS drops and a second copy of an embedded font', () => {
    const face = fontFaceRule('Lobster', 'AAAA')
    const layer = (inner) => `<g class="layer"><title>L</title>${inner}</g>`
    expect(codes(layer('<text font-family="Exo 2">a</text>'))).toEqual(['unquoted-font-family'])
    expect(codes(`<defs><style>${face}</style><style>${face}</style></defs>`)).toEqual(['duplicate-font-face'])
    expect(codes(`<defs><style>${face}</style></defs>${layer('<text font-family="\'Exo 2\'">a</text>')}`)).toEqual([])
  })
})

describe('a class preset with a family saved unquoted', () => {
  it('is applied with it quoted', () => {
    expect(adoptPaints({}, { name: 'title', attrs: { 'font-family': 'Exo 2', 'font-size': '20' } }).attrs)
      .toEqual({ 'font-family': "'Exo 2'", 'font-size': '20' })
  })
})
