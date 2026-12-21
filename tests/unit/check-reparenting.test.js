import { describe, it, expect } from 'vitest'
import { findReparentingViolations, findRawReparentingViolations } from '../../scripts/check-reparenting.mjs'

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
  it('flags a raw DOM insertion into a drawing parent in an extension', () => {
    expect(findRawReparentingViolations('e.ts', 'layer?.appendChild(el)\nel.parentNode.append(x)\ncanv.getCurrentGroup().insertBefore(a, b)')).toHaveLength(3)
  })
  it('ignores UI appends and comments in an extension', () => {
    expect(findRawReparentingViolations('e.ts', "host.appendChild(menu)\n// layer.append(x)\n$id('tab').append(node)")).toEqual([])
  })
  it('follows a name that holds a drawing parent (a rename does not dodge it)', () => {
    const src = [
      'const host = layer',
      'host.append(obj)',
      'const p = el.parentNode as Element',
      'p.insertBefore(obj, ref)',
      'const g = canvas.getCurrentGroup() || canvas.getCurrentDrawing().getCurrentLayer()',
      'g.appendChild(obj)'
    ].join('\n')
    expect(findRawReparentingViolations('e.ts', src).map((v) => v.split(':')[1])).toEqual(['2', '4', '6'])
  })
  it('does not treat a container found through the toolbar DOM as a drawing parent', () => {
    const src = "const combine = $id('tool_clip_set')?.parentElement\ncombine.append(btn)\nconst row = document.querySelector('.x').parentNode\nrow.append(b)\nconst box = other\nbox.append(x)"
    expect(findRawReparentingViolations('e.ts', src)).toEqual([])
  })
})
