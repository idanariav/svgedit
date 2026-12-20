import { describe, it, expect, afterEach, beforeEach } from 'vitest'
import { createContrastRow } from '../../../src/editor/components/colorPicker/panels/shared/ContrastRow.ts'

const t = (_key, fallback) => fallback

describe('createContrastRow', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => { document.body.innerHTML = '' })

  const mount = (bg = '#ffffff', onFix = () => {}) => {
    const row = createContrastRow(bg, t, onFix)
    document.body.append(row)
    return {
      row,
      ratio: () => row.querySelector('[data-role="ratio"]').textContent,
      aa: () => row.querySelector('[data-role="aa"]').textContent,
      aaa: () => row.querySelector('[data-role="aaa"]'),
      fix: () => row.querySelector('[data-role="fix"]')
    }
  }

  it('leaves the row out when there is no plain colour behind', () => {
    expect(createContrastRow(null, t, () => {})).toBeNull()
    expect(createContrastRow('url(#g)', t, () => {})).toBeNull()
  })

  it('shows the ratio and the AA / AAA result for normal text', () => {
    const m = mount()
    m.row.update('000000', 100)
    expect(m.ratio()).toBe('21:1')
    expect(m.aa()).toBe('AA ✓')
    expect(m.aaa().textContent).toBe('AAA ✓')
    expect(m.fix().hidden).toBe(true)
    m.row.update('777777', 100)
    expect(m.ratio()).toBe('4.47:1')
    expect(m.aa()).toBe('AA ✗')
  })

  it('offers the closest passing colour and applies it on click', () => {
    const fixes = []
    const m = mount('#ffffff', (h) => fixes.push(h))
    m.row.update('9999ff', 100)
    expect(m.fix().hidden).toBe(false)
    m.fix().click()
    expect(fixes).toHaveLength(1)
    expect(fixes[0]).toMatch(/^[0-9a-f]{6}$/)
  })

  it('judges a translucent colour by what it makes of the background', () => {
    const m = mount()
    m.row.update('000000', 100)
    expect(m.ratio()).toBe('21:1')
    m.row.update('000000', 10)
    expect(Number.parseFloat(m.ratio())).toBeLessThan(2)
  })

  it('changes the bar by category and remembers it; graphics have no AAA', () => {
    const m = mount()
    m.row.update('767676', 100)
    expect(m.aa()).toBe('AA ✓')
    const select = m.row.querySelector('select')
    select.value = 'graphics'
    select.dispatchEvent(new Event('change'))
    expect(m.aaa().hidden).toBe(true)
    expect(localStorage.getItem('svg-edit-contrast-category')).toBe('graphics')
    document.body.innerHTML = ''
    const again = mount()
    expect(again.row.querySelector('select').value).toBe('graphics')
  })

  it('works against a dark background', () => {
    const m = mount('#111111')
    m.row.update('ffffff', 100)
    expect(Number.parseFloat(m.ratio())).toBeGreaterThan(15)
    m.row.update('222222', 100)
    expect(m.aa()).toBe('AA ✗')
    expect(m.fix().hidden).toBe(false)
  })
})
