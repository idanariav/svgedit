import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { SE_ATTRS } from '../../packages/svgcanvas/core/se-attrs.ts'

const sources = (dir) => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name)
  if (statSync(path).isDirectory()) return name === 'dist' || name === 'locale' ? [] : sources(path)
  return /\.ts$/.test(name) && !name.endsWith('.d.ts') && name !== 'se-attrs.ts' ? [path] : []
})

const files = [...sources('packages/svgcanvas/core'), ...sources('src/editor')]
// comments name attributes in prose; only the code's own literals count
const code = files.map((path) => [path, readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '')])

describe('se: attribute table', () => {
  it('has a row for every se: name the code writes or reads', () => {
    const missing = new Set()
    for (const [path, text] of code) {
      for (const [, name] of text.matchAll(/['"`](se:[a-z][a-z0-9-]*[a-z0-9])['"`=\]]/g)) {
        if (!SE_ATTRS[name]) missing.add(`${name} (${path})`)
      }
    }
    expect([...missing]).toEqual([])
  })

  it('names an owner that exists', () => {
    const missing = Object.entries(SE_ATTRS).filter(([, { owner }]) => !files.some((f) => f.includes(`/${owner}`)))
    expect(missing).toEqual([])
  })

  it('marks as source geometry exactly what a live feature keeps its source in', async () => {
    const { ARROW_D_ATTR } = await import('../../packages/svgcanvas/core/arrow-align.ts')
    const { CORNER_SOURCE_ATTR } = await import('../../packages/svgcanvas/core/corner-radius.ts')
    const { TAPER_SOURCE_ATTR } = await import('../../packages/svgcanvas/core/width-profile.ts')
    const { FX_SOURCE_ATTR } = await import('../../packages/svgcanvas/core/live-effects.ts')
    const marked = Object.keys(SE_ATTRS).filter((name) => SE_ATTRS[name].source)
    expect(marked.sort()).toEqual([ARROW_D_ATTR, CORNER_SOURCE_ATTR, FX_SOURCE_ATTR, TAPER_SOURCE_ATTR].sort())
  })
})
