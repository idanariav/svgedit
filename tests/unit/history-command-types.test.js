import { describe, it, expect } from 'vitest'
import * as history from '../../packages/svgcanvas/core/history.js'

// The debug log reports a command by `command.type()`, which is `constructor.name`, which a minifier renames,
// so the class names are pinned in history.js.
describe('Command#type()', () => {
  it.each([
    'MoveElementCommand', 'InsertElementCommand', 'RemoveElementCommand', 'ChangeElementCommand',
    'BatchCommand', 'StepCommand'
  ])('%s reports its own name', (name) => {
    expect(history[name].name).toBe(name)
    expect(Object.getOwnPropertyDescriptor(history[name], 'name').value).toBe(name)
  })

  it('an instance reports the class name', () => {
    expect(new history.BatchCommand('x').type()).toBe('BatchCommand')
    expect(new history.StepCommand('x').type()).toBe('StepCommand')
  })

  it('a StepCommand is a name, and says which elements it changed only when asked', () => {
    const el = document.createElement('div')
    const step = new history.StepCommand('Corner radius', () => [el])
    expect(step.getText()).toBe('Corner radius')
    expect(step.elements()).toEqual([el])
    expect(step.isEmpty()).toBe(false)
    expect(new history.StepCommand('plain').elements()).toEqual([])
  })

  it('UndoManager#record pushes a step under its label', () => {
    const mgr = new history.UndoManager()
    mgr.record('Make mask')
    expect(mgr.getUndoStackSize()).toBe(1)
    expect(mgr.getNextUndoCommandText()).toBe('Make mask')
    expect(mgr.topCommand()).toBeInstanceOf(history.StepCommand)
  })
})
