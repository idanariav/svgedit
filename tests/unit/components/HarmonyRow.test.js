import { describe, it, expect, afterEach, beforeEach } from 'vitest'
import { createHarmonyRow } from '../../../src/editor/components/colorPicker/panels/shared/HarmonyRow.ts'
import { shadesAndTints, rgbToOklch, parseOpaque } from '../../../packages/svgcanvas/core/color.ts'

const t = (_k, fallback) => fallback

describe('shadesAndTints', () => {
  it('runs dark to light at one hue, with the colour itself in its place', () => {
    const base = [41, 98, 255]
    const list = shadesAndTints(base)
    expect(list).toHaveLength(7)
    const ls = list.map((c) => rgbToOklch(c).l)
    for (let i = 1; i < ls.length; i++) expect(ls[i]).toBeGreaterThan(ls[i - 1] - 0.005)
    expect(list.some((c) => c[0] === 41 && c[1] === 98 && c[2] === 255)).toBe(true)
    const hue = rgbToOklch(base).h
    for (const c of list) {
      const o = rgbToOklch(c)
      if (o.c > 0.03) expect(Math.abs(o.h - hue)).toBeLessThan(8)
    }
  })
})

describe('createHarmonyRow', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => { document.body.innerHTML = '' })

  const mount = (onPick = () => {}) => {
    const row = createHarmonyRow(t, onPick)
    document.body.append(row)
    const choose = (v) => {
      const sel = row.querySelector('select')
      sel.value = v
      sel.dispatchEvent(new Event('change'))
    }
    return { row, choose, chips: () => [...row.querySelectorAll('.cp-guide-chip')] }
  }

  it('is quiet by default: no chips until a rule is chosen', () => {
    const m = mount()
    m.row.update('2962ff')
    expect(m.chips()).toHaveLength(0)
    expect(m.row.classList.contains('is-on')).toBe(false)
  })

  it('shows the colours of a harmony rule, the colour itself first', () => {
    const m = mount()
    m.row.update('ff0000')
    m.choose('triad')
    expect(m.chips().map((c) => c.dataset.hex)[0]).toBe('ff0000')
    expect(m.chips()).toHaveLength(3)
    m.choose('tetrad')
    expect(m.chips()).toHaveLength(4)
  })

  it('shows shades and tints, and follows the colour as it changes', () => {
    const m = mount()
    m.choose('shades')
    m.row.update('2962ff')
    const first = m.chips().map((c) => c.dataset.hex)
    expect(first).toHaveLength(7)
    m.row.update('ff0000')
    expect(m.chips().map((c) => c.dataset.hex)).not.toEqual(first)
  })

  it('a chip applies its colour', () => {
    const picked = []
    const m = mount((h) => picked.push(h))
    m.row.update('ff0000')
    m.choose('complementary')
    m.chips()[1].click()
    expect(picked).toHaveLength(1)
    const [r, g, b] = parseOpaque('#' + picked[0])
    expect(r).toBeLessThan(g + b + 1) // the other side of the wheel from red
  })

  it('remembers the rule', () => {
    mount().choose('analogous')
    document.body.innerHTML = ''
    expect(mount().row.querySelector('select').value).toBe('analogous')
  })
})
