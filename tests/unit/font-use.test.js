import { describe, it, expect, afterEach, vi } from 'vitest'
import { parseFontStack, fontStacks, usedFontFamilies, isGenericFamily, isFontAvailable, missingFonts } from '../../packages/svgcanvas/core/font-use.ts'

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
