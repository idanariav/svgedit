import { describe, it, expect } from 'vitest'
import { resolveWarpableShapes, computeCommitPatch } from '../../src/editor/extensions/ext-puppet-warp/ext-puppet-warp.ts'

const NS_SVG = 'http://www.w3.org/2000/svg'
const el = (tag) => document.createElementNS(NS_SVG, tag)

/**
 * `resolveWarpableShapes` (selection→target filtering, extracted from
 * `startSession`) and `computeCommitPatch` (which rig attributes
 * `commit` writes) are DOM-light/pure respectively, so
 * they're unit-testable without a svgCanvas/undo-history mock.
 */
describe('ext-puppet-warp session-lifecycle helpers', () => {
  describe('resolveWarpableShapes', () => {
    it('keeps a warpable primitive as-is', () => {
      const rect = el('rect')
      expect(resolveWarpableShapes([rect])).toEqual([rect])
    })

    it('drops a non-warpable element (e.g. text)', () => {
      expect(resolveWarpableShapes([el('text')])).toEqual([])
    })

    it('expands a group into its warpable descendants, not itself', () => {
      const g = el('g')
      const rect = el('rect')
      const circle = el('circle')
      g.append(rect, circle)
      expect(resolveWarpableShapes([g])).toEqual([rect, circle])
    })

    it('drops non-warpable descendants of a group', () => {
      const g = el('g')
      const rect = el('rect')
      const text = el('text')
      g.append(rect, text)
      expect(resolveWarpableShapes([g])).toEqual([rect])
    })

    it('recurses into nested groups', () => {
      const outer = el('g')
      const inner = el('g')
      const path = el('path')
      inner.append(path)
      outer.append(inner)
      expect(resolveWarpableShapes([outer])).toEqual([path])
    })

    it('handles a mixed selection of groups and primitives', () => {
      const g = el('g')
      const gChild = el('ellipse')
      g.append(gChild)
      const line = el('line')
      expect(resolveWarpableShapes([g, line])).toEqual([gChild, line])
    })

    it('returns an empty array for an empty selection', () => {
      expect(resolveWarpableShapes([])).toEqual([])
    })
  })

  describe('computeCommitPatch', () => {
    const base = {
      origD: 'M0,0 L10,10',
      newD: 'M0,0 L12,12',
      held: false,
      oldPinsJson: null,
      newPinsJson: '[]',
      persistRig: false
    }

    it('writes nothing for a non-persisted (multi-target) session', () => {
      expect(computeCommitPatch({ ...base, newPinsJson: '[[1,1,2,2]]' })).toEqual({ newRestD: null, newPins: null, newResultD: null })
    })

    it('takes the path as found for the rest pose when no rig holds, and records what it left', () => {
      expect(computeCommitPatch({ ...base, persistRig: true, newPinsJson: '[[0,0,5,5]]' }))
        .toEqual({ newRestD: base.origD, newPins: '[[0,0,5,5]]', newResultD: base.newD })
    })

    it('keeps the rest pose of a rig that holds', () => {
      expect(computeCommitPatch({ ...base, persistRig: true, held: true }).newRestD).toBeNull()
    })

    it('skips pins when unchanged', () => {
      expect(computeCommitPatch({ ...base, persistRig: true, oldPinsJson: '[]' }).newPins).toBeNull()
    })
  })
})
