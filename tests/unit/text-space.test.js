import { describe, expect, it } from 'vitest'
import { isLayoutSpace, normalizeTextSpace } from '../../packages/svgcanvas/core/text-space.ts'
import { checkDrawing } from '../../packages/svgcanvas/core/drawing-invariants.ts'
import { parseSvg, serializeSvg } from '../../packages/svgcanvas/core/model/index.ts'
import { repairSvg, REPAIRS } from '../../scripts/repair-drawings.mjs'

const NS = 'http://www.w3.org/2000/svg'
const textOf = (markup) => new DOMParser()
  .parseFromString(`<svg xmlns="${NS}">${markup}</svg>`, 'image/svg+xml').querySelector('text')
const normalized = (markup) => {
  const text = textOf(markup)
  normalizeTextSpace(text)
  return text.innerHTML.replace(/ xmlns="[^"]*"/g, '')
}
const runs = '<text xml:space="preserve"><tspan x="0" y="0">one <tspan font-weight="bold">two</tspan> <tspan font-style="italic">three</tspan> </tspan></text>'

describe('text-space', () => {
  it('takes only white space with a line break for layout', () => {
    expect(isLayoutSpace('\n  ')).toBe(true)
    expect(isLayoutSpace('   ')).toBe(false)
    expect(isLayoutSpace('a\n')).toBe(false)
  })

  it('keeps every space of a preserved text: between runs, leading and trailing', () => {
    expect(normalized(runs)).toBe('<tspan x="0" y="0">one <tspan font-weight="bold">two</tspan> <tspan font-style="italic">three</tspan> </tspan>')
    expect(normalized('<text xml:space="preserve">  indented  </text>')).toBe('  indented  ')
  })

  it('drops the indentation of a preserved text', () => {
    expect(normalized('<text xml:space="preserve">\n  <tspan x="0">a </tspan>\n  <tspan x="0">b</tspan>\n</text>'))
      .toBe('<tspan x="0">a </tspan><tspan x="0">b</tspan>')
    expect(normalized('<text xml:space="preserve">\n   Hello\n </text>')).toBe('Hello')
  })

  it('collapses white space across the runs of a text that does not preserve it', () => {
    expect(normalized('<text>\n  Hello   <tspan fill="red">big</tspan>\n  <tspan>world</tspan>\n</text>'))
      .toBe('Hello <tspan fill="red">big</tspan> <tspan>world</tspan>')
    expect(normalized('<text>\n  <tspan x="0" y="0">a</tspan>\n  <tspan x="0" y="20">b</tspan>\n</text>'))
      .toBe('<tspan x="0" y="0">a</tspan><tspan x="0" y="20">b</tspan>')
    expect(normalized('<text>\n  <textPath href="#p">\n    on a path\n  </textPath>\n</text>'))
      .toBe('<textPath href="#p">on a path</textPath>')
  })

  it('a space between two runs is not layout to checkDrawing, the repair script or the model', () => {
    const svg = `<svg xmlns="${NS}"><text id="t" xml:space="preserve"><tspan><tspan>a</tspan> <tspan>b</tspan></tspan></text></svg>`
    const root = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement
    expect(checkDrawing(root).filter((p) => p.code === 'text-whitespace')).toEqual([])
    expect(repairSvg(svg, REPAIRS.filter((r) => r.name === 'text-whitespace')).source).toBe(svg)
    expect(serializeSvg(parseSvg(svg), { format: 'indent' })).toContain('<tspan>a</tspan> <tspan>b</tspan>')
  })
})
