import { describe, it, expect } from 'vitest'
import { findReparentingViolations } from '../../scripts/check-reparenting.mjs'

describe('check-reparenting', () => {
  it('flags a bare reparenting edit', () => {
    const src = "import { appendIdsTo } from './model/edit.ts'\nsnapshotHistory.edit('x', (root) => appendIdsTo(root, 'a', ['b']))"
    expect(findReparentingViolations('core/x.ts', src)).toEqual(["core/x.ts:2: snapshotHistory.edit('x', (root) => appendIdsTo(root, 'a', ['b']))"])
  })
  it('accepts one that runs through reparentEdit', () => {
    const src = "reparentEdit(svgCanvas, 'x', pairs, (root) => mergeInto(root, 'a', 'b'))"
    expect(findReparentingViolations('core/x.ts', src)).toEqual([])
  })
  it('ignores comments and imports', () => {
    const src = "import { wrapIds } from './model/edit.ts'\n// wrapIds(root)\n/* mergeInto(a) */\n * appendIdsTo(x)"
    expect(findReparentingViolations('core/x.ts', src)).toEqual([])
  })
})
