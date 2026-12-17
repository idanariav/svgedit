import { describe, it, expect } from 'vitest'
import lang from '../../src/editor/locale/lang.en.js'
import { historyRows, historySummary } from '../../src/editor/panels/historyPanel.ts'

/** i18next's answer over the English locale: a plural form by the count, `{{name}}` filled in, the key itself when missing. */
const t = (key, options = {}) => {
  const at = (k) => k.split('.').reduce((o, name) => o?.[name], lang)
  const plural = options.count === undefined ? undefined : at(`${key}_${options.count === 1 ? 'one' : 'other'}`)
  const value = typeof plural === 'string' ? plural : at(key)
  return typeof value === 'string' ? value.replace(/\{\{(\w+)\}\}/g, (_, n) => String(options[n])) : key
}
const step = (serial, label) => ({ serial, label })

describe('historyRows', () => {
  it('starts with the drawing as it was, then lists each step; row i is what jumpTo(i) shows', () => {
    const rows = historyRows([step(4, 'Corner radius'), step(9, 'Delete Elements')], 2, t)
    expect(rows.map((r) => r.index)).toEqual([0, 1, 2])
    expect(rows.map((r) => r.name)).toEqual(['Start', 'Corner radius', 'Delete Elements'])
    expect(rows.map((r) => r.serial)).toEqual([0, 4, 9])
  })

  it('marks the state showing, and dims the steps an undo took back', () => {
    const steps = [step(1, 'a'), step(2, 'b'), step(3, 'c')]
    expect(historyRows(steps, 3, t).map((r) => r.current)).toEqual([false, false, false, true])
    const rows = historyRows(steps, 1, t)
    expect(rows.map((r) => r.current)).toEqual([false, true, false, false])
    expect(rows.map((r) => r.redo)).toEqual([false, false, true, true])
    expect(historyRows(steps, 0, t)[0].current).toBe(true)
  })

  it('names a step in the interface language', () => {
    const fr = (key) => key === 'history.steps.corner_radius' ? 'Rayon des coins' : t(key)
    expect(historyRows([step(1, 'Corner radius')], 1, fr)[1].name).toBe('Rayon des coins')
  })

  it('has one row for an empty history', () => {
    const rows = historyRows([], 0, t)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ index: 0, current: true, redo: false })
  })
})

describe('historySummary', () => {
  it('says how many steps and about how much memory', () => {
    expect(historySummary(12, 3.4 * (1 << 20), t)).toBe('12 steps · 3.4 MB')
    expect(historySummary(1, 10, t)).toBe('1 step · <0.1 MB')
  })
})
