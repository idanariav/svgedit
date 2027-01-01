import { describe, it, expect, beforeEach } from 'vitest'
import { simulateVision, VISION_MATRICES, VISION_MODES, contrastRatio } from '../../packages/svgcanvas/core/color.ts'
import { createInteractionStyle } from '../../packages/svgcanvas/core/interaction-style.ts'
import { CommandRegistry } from '../../src/editor/commands.ts'
import { registerColorVisionCommands, colorVisionOf, setColorVision } from '../../src/editor/colorVision.ts'

const NS = 'http://www.w3.org/2000/svg'

describe('simulateVision', () => {
  it('leaves black, white and grays alone in every mode', () => {
    for (const { id } of VISION_MODES) {
      for (const v of [0, 128, 255]) {
        const out = simulateVision([v, v, v], id)
        out.forEach((x) => expect(Math.abs(x - v)).toBeLessThanOrEqual(1))
      }
    }
  })
  it('each row of a dichromacy matrix sums to 1, so white stays white', () => {
    for (const id of ['protanopia', 'deuteranopia', 'tritanopia']) {
      const m = VISION_MATRICES[id]
      for (let r = 0; r < 3; r++) expect(m[r * 3] + m[r * 3 + 1] + m[r * 3 + 2]).toBeCloseTo(1, 3)
    }
  })
  it('red and green, apart for most people, come close together for a red-green deficiency', () => {
    const red = [200, 40, 40]
    const green = [40, 160, 40]
    const apart = Math.abs(simulateVision(red, 'protanopia')[1] - simulateVision(green, 'protanopia')[1])
    const between = Math.abs(red[1] - green[1])
    expect(apart).toBeLessThan(between)
    // and a tritan deficiency leaves them apart
    expect(contrastRatio(simulateVision(red, 'tritanopia'), simulateVision(green, 'tritanopia'))).toBeGreaterThan(1.05)
  })
  it('achromatopsia gives a gray of the same luminance', () => {
    const [r, g, b] = simulateVision([255, 0, 0], 'achromatopsia')
    expect(r).toBe(g)
    expect(g).toBe(b)
    expect(r).toBeGreaterThan(100)
    expect(r).toBeLessThan(140)
  })
})

describe('view_color_vision', () => {
  let editor
  let svgroot
  let content
  beforeEach(() => {
    svgroot = document.createElementNS(NS, 'svg')
    content = document.createElementNS(NS, 'svg')
    content.id = 'svgcontent'
    content.innerHTML = '<g class="layer"><rect id="a"/></g><g class="layer"><rect id="b"/></g>'
    svgroot.append(content)
    document.body.append(svgroot)
    const interactionStyle = createInteractionStyle(svgroot, () => content)
    editor = { svgCanvas: { interactionStyle, getSvgRoot: () => svgroot, getSvgContent: () => content } }
    editor.commands = new CommandRegistry(editor)
    registerColorVisionCommands(editor.commands)
  })

  it('applies one filter to the whole drawing through the interaction sheet, and writes nothing to the drawing', () => {
    const before = content.outerHTML
    editor.commands.run('view_color_vision', { mode: 'deuteranopia' })
    expect(colorVisionOf(editor)).toBe('deuteranopia')
    const css = editor.svgCanvas.interactionStyle.text()
    expect(css).toMatch(/filter: url\(#se-vision-\d+-deuteranopia\)/)
    // the root, not the layers: a filtered layer is isolated from the ones below it, and loses a filter of its own
    expect(css).toMatch(/> #svgcontent \{ filter:/)
    expect(css).not.toContain('nth-child')
    // the region covers the drawing, whatever the box of what is drawn (a level line's has no height)
    for (const f of svgroot.querySelectorAll('defs[data-se-vision] filter')) {
      expect(f.getAttribute('filterUnits')).toBe('userSpaceOnUse')
      expect(Number(f.getAttribute('width'))).toBeGreaterThanOrEqual(1e6)
    }
    expect(content.outerHTML).toBe(before)
    // the filter lives beside the drawing, not in it, and holds a matrix
    expect(content.querySelector('filter')).toBeNull()
    const fe = svgroot.querySelector(':scope > defs[data-se-vision] filter[id$="deuteranopia"] feColorMatrix')
    expect(fe.getAttribute('values').split(' ')).toHaveLength(20)
  })

  it('off takes it away; with no mode the command steps through them and back to off', () => {
    editor.commands.run('view_color_vision', { mode: 'tritanopia' })
    editor.commands.run('view_color_vision', { mode: 'off' })
    expect(colorVisionOf(editor)).toBe('off')
    expect(editor.svgCanvas.interactionStyle.text()).not.toContain('filter')
    const seen = []
    for (let i = 0; i < 5; i++) seen.push(editor.commands.run('view_color_vision'))
    expect(seen).toEqual(['protanopia', 'deuteranopia', 'tritanopia', 'achromatopsia', 'off'])
  })

  it('makes its filters once per canvas', () => {
    setColorVision(editor, 'protanopia')
    setColorVision(editor, 'tritanopia')
    expect(svgroot.querySelectorAll('defs[data-se-vision]').length).toBe(1)
    expect(svgroot.querySelectorAll('defs[data-se-vision] filter').length).toBe(4)
  })
})
