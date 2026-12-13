import { describe, it, expect } from 'vitest'
import { readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { FEATURES, featureBySlug, docsUrl } from '../../src/editor/features.ts'

const DOCS_DIR = resolve(process.cwd(), 'docs/user-tutorials')
/** Pages describing a feature the editor no longer has; rewrite or remove them, then drop them from here. */
const STALE_PAGES = ['overview-minimap']

const pages = readdirSync(DOCS_DIR).filter((f) => f.endsWith('.md') && f !== 'README.md').map((f) => f.replace(/\.md$/, ''))

describe('feature index', () => {
  it('every feature has a docs page', () => {
    expect(FEATURES.map((f) => f.slug).filter((s) => !pages.includes(s))).toEqual([])
  })
  it('every docs page has a feature (or is known to be stale)', () => {
    expect(pages.filter((p) => !featureBySlug(p) && !STALE_PAGES.includes(p))).toEqual([])
  })
  it('slugs are unique', () => {
    expect(new Set(FEATURES.map((f) => f.slug)).size).toBe(FEATURES.length)
  })
})

describe('docsUrl', () => {
  it('joins the base and the page, with or without a trailing slash', () => {
    expect(docsUrl('https://x.io/svgedit/', 'blur')).toBe('https://x.io/svgedit/blur')
    expect(docsUrl('https://x.io/svgedit', 'blur')).toBe('https://x.io/svgedit/blur')
  })
  it('is null when docs links are off', () => {
    expect(docsUrl('', 'blur')).toBeNull()
  })
})
