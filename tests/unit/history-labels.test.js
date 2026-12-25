import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import lang from '../../src/editor/locale/lang.en.js'
import { stepName, stepSlug } from '../../src/editor/historyLabels.ts'

/** A translator over the English locale, as i18next answers: the key itself when there is no such entry. */
const t = (key, options = {}) => {
  const value = key.split('.').reduce((o, k) => o?.[k], lang)
  if (typeof value !== 'string') return key
  return value.replace(/\{\{(\w+)\}\}/g, (_, name) => String(options[name]))
}

describe('stepSlug', () => {
  it('lower-cases and joins runs of other characters with one underscore', () => {
    expect(stepSlug('Corner radius')).toBe('corner_radius')
    expect(stepSlug('Segment shape (lines)')).toBe('segment_shape_lines')
    expect(stepSlug('3D rotate')).toBe('3d_rotate')
    expect(stepSlug('  ')).toBe('')
  })
})

describe('stepName', () => {
  it('looks a canvas label up in the locale', () => {
    expect(stepName('Corner radius', t)).toBe('Corner radius')
  })

  it('keeps the verb of a step named after a shape or an attribute, and the rest as written', () => {
    expect(stepName('Change rect x', t)).toBe('Change rect x')
    expect(stepName('Create ellipse', t)).toBe('Create ellipse')
    const swapped = (key, options) => key === 'history.templates.change' ? `Modifier ${options?.what}` : key
    expect(stepName('Change rect x', swapped)).toBe('Modifier rect x')
  })

  it('shows a label nobody knows as written', () => {
    expect(stepName('Quantum reticulation', t)).toBe('Quantum reticulation')
    expect(stepName('', t)).toBe('')
  })

  it('prefers a translation of the whole label over the verb template', () => {
    const fr = (key, options) => key === 'history.steps.move' ? 'Déplacer' : key === 'history.templates.move' ? `Déplacer ${options?.what}` : key
    expect(stepName('Move', fr)).toBe('Déplacer')
    expect(stepName('Move rect', fr)).toBe('Déplacer rect')
  })
})

describe('the locale names every step the code can record', () => {
  const roots = ['packages/svgcanvas/core', 'src/editor']
  const files = (dir) => readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return name === 'locale' ? [] : files(path)
    return /\.(ts|js)$/.test(name) && !/\.test\./.test(name) ? [path] : []
  })
  const LITERAL = /(?:transact|beginTransaction|snapshotHistory\.edit|\.edit|\.record|undoLabel)(?:\?\.)?\(\s*['"]([^'"]+)['"]/g
  const labels = new Set()
  for (const root of roots) {
    for (const file of files(root)) {
      for (const m of readFileSync(file, 'utf8').matchAll(LITERAL)) if (!m[1].includes('${')) labels.add(m[1]) // (a template names the step at run time)
    }
  }

  it('has an entry in history.steps for every literal step label (a new label is added to the locale)', () => {
    expect(labels.size).toBeGreaterThan(50)
    const missing = [...labels].filter((label) => !lang.history.steps[stepSlug(label)])
    expect(missing).toEqual([])
  })

  it('names each step as it is written, in English (a label written in lower case is shown capitalised)', () => {
    for (const label of labels) expect(stepName(label, t).toLowerCase()).toBe(label.toLowerCase())
  })
})
