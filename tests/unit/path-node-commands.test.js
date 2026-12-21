import '../../packages/svgcanvas/core/path-seg-shim.js'
import { describe, it, expect, vi } from 'vitest'
import { createNodeCommands } from '../../packages/svgcanvas/core/path-node-commands.ts'
import { createConvertPath } from '../../packages/svgcanvas/core/path-convert.ts'
import { getUnits } from '../../packages/svgcanvas/core/units.ts'
import { attachUnits } from './unitsMock.js'
import { NS } from '../../packages/svgcanvas/core/namespaces.ts'

// A path object that is only what the commands read: segments, the selection and the undo bracket.
const fakePath = (selected = [1]) => {
  const segs = [0, 1, 2].map((index) => ({ index, type: index === 0 ? 2 : 4, item: { x: index * 10, y: index * 5 }, move: vi.fn() }))
  return { elem: document.createElementNS(NS.SVG, 'path'), segs, selected_pts: selected, storeD: vi.fn(), endChanges: vi.fn() }
}
const sessionOf = (path) => ({
  current: () => path,
  require: () => { if (!path) throw new Error('no path is being edited'); return path }
})

describe('createNodeCommands', () => {
  it('reads the selected node, or the second one when none is selected', () => {
    const cmds = createNodeCommands({}, sessionOf(fakePath([2])))
    expect(cmds.getNodePoint()).toEqual({ x: 20, y: 10, type: 4 })
    expect(createNodeCommands({}, sessionOf(fakePath([]))).getNodePoint()).toEqual({ x: 10, y: 5, type: 4 })
  })

  it('moves the first selected node by the difference to the new value, as one undo step', () => {
    const path = fakePath([1])
    createNodeCommands({}, sessionOf(path)).moveNode('x', 25)
    expect(path.storeD).toHaveBeenCalledTimes(1)
    expect(path.segs[1].move).toHaveBeenCalledWith(15, 0)
    expect(path.endChanges).toHaveBeenCalledWith('Move path point', { index: 1, attr: 'x', newValue: 25 })
  })

  it('does nothing for a command that needs a selection the path does not have', () => {
    const path = fakePath([])
    const cmds = createNodeCommands({}, sessionOf(path))
    cmds.moveNode('x', 5)
    cmds.averageSelectedNodes()
    cmds.alignSelectedNodes('left', 'selection')
    expect(path.storeD).not.toHaveBeenCalled()
    expect(path.endChanges).not.toHaveBeenCalled()
  })

  it('without an edit session, the soft commands do nothing and the others throw', () => {
    const canvas = { getCurrentMode: () => 'select' }
    const cmds = createNodeCommands(canvas, sessionOf(null))
    expect(cmds.selectedNodeCount()).toBe(0)
    expect(() => cmds.averageSelectedNodes()).not.toThrow()
    expect(() => cmds.addAnchorPoints()).not.toThrow()
    expect(() => cmds.getNodePoint()).toThrow(/no path is being edited/)
    expect(() => cmds.moveNode('x', 1)).toThrow(/no path is being edited/)
    expect(() => cmds.clonePathNode()).toThrow(/no path is being edited/)
    expect(() => cmds.opencloseSubPath()).toThrow(/no path is being edited/)
  })

  it('counts the selected nodes only in node edit mode', () => {
    const path = fakePath([0, 2])
    expect(createNodeCommands({ getCurrentMode: () => 'pathedit' }, sessionOf(path)).selectedNodeCount()).toBe(2)
    expect(createNodeCommands({ getCurrentMode: () => 'select' }, sessionOf(path)).selectedNodeCount()).toBe(0)
  })
})

describe('createConvertPath', () => {
  const canvas = {}
  attachUnits(canvas)
  const convertPath = createConvertPath(getUnits(canvas).shortFloat)

  it('writes a path relative and back to the same absolute one', () => {
    const path = document.createElementNS(NS.SVG, 'path')
    path.setAttribute('d', 'M10,10 L50,50 L90,10 z')
    const rel = convertPath(path, true)
    expect(rel).toBe('m10,10l40,40l40,-40z')
    path.setAttribute('d', rel)
    expect(convertPath(path, false)).toBe('M10,10L50,50L90,10z')
  })
})
