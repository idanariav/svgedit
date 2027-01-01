import { describe, it, expect, beforeAll } from 'vitest'
import i18next from 'i18next'
import { takeHostTitle } from '../../../src/editor/components/hostTitle.ts'

describe('takeHostTitle', () => {
  beforeAll(async () => {
    await i18next.init({ lng: 'en', resources: { en: { translation: { tools: { undo: 'Undo' } } } } })
  })

  it('replaces a locale key by its words, once', () => {
    const el = document.createElement('div')
    expect(takeHostTitle(el, 'tools.undo')).toBe(true)
    expect(el.getAttribute('title')).toBe('Undo')
    expect(takeHostTitle(el, el.getAttribute('title'))).toBe(false)
  })

  it('leaves words as they are', () => {
    const el = document.createElement('div')
    expect(takeHostTitle(el, 'Fonts')).toBe(false)
    expect(el.hasAttribute('title')).toBe(false)
  })

  it('draws nothing over what is shown while the title is held back', () => {
    const el = document.createElement('div')
    expect(takeHostTitle(el, '')).toBe(true)
    expect(takeHostTitle(el, null)).toBe(true)
  })
})
