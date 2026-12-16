import { describe, it, expect } from 'vitest'
import { resolvePressTarget, PRESS_RULES } from '../../packages/svgcanvas/core/press-target.ts'

// Roadmap R10: the press rules, tested together. Two of them interacting was the 2026-11-24 selection bug (34a8b370), so
// the table below presses through each pair of situations, not each rule on its own.
const el = (name) => {
  const node = document.createElementNS('http://www.w3.org/2000/svg', 'g')
  node.id = name
  return node
}
const root = el('root')
const grips = el('grips')
const red = el('red') // a filled shape on top
const blue = el('blue') // a shape under it
const line = el('line') // a fill-less line
const text = el('text') // an area text
const rotateGrip = el('rotateGrip') // the selection's rotate handle

/** A press: what the native hit test found, what is selected, and what the probes would answer. */
const press = ({ hit = root, selected = [], shift = false, alt = false, stack = [], rightClick = false, mode = 'select', under = [], near = null, areaText = null, inBox = false, openPath = [], inRotateZone = false } = {}) =>
  resolvePressTarget({
    mode,
    hit,
    root,
    grips,
    selected,
    shift,
    alt,
    rightClick,
    probes: {
      stackAt: () => stack,
      elementsAt: () => under,
      strokeNear: () => near,
      areaTextAt: () => areaText,
      inSelectionBox: () => inBox,
      rotateGripAt: () => (inRotateZone ? rotateGrip : null),
      isOpenPath: (e) => openPath.includes(e)
    }
  })

const pick = (r) => ({ target: r.target.id, clickSelect: r.clickSelect?.id ?? null, rule: r.rule, ...(r.grip ? { grip: r.grip.id } : {}) })

describe('press target rules', () => {
  it('are ranked: prefer-selected, stroke-near, rotate-zone, area-text, selection-box, select-behind', () => {
    expect(PRESS_RULES.map((r) => r.name)).toEqual(['prefer-selected', 'stroke-near', 'rotate-zone', 'area-text', 'selection-box', 'select-behind'])
  })

  it.each([
    ['a plain press takes the native hit', {}, { hit: red }, { target: 'red', clickSelect: null, rule: 'hit' }],
    ['a press over a shape covering the selection takes the selection; a click selects the shape pressed',
      { hit: red, selected: [blue], under: [red, blue] }, {}, { target: 'blue', clickSelect: 'red', rule: 'prefer-selected' }],
    ['a press on empty canvas over the selection takes it, and a click selects nothing else',
      { hit: root, selected: [blue], under: [blue] }, {}, { target: 'blue', clickSelect: null, rule: 'prefer-selected' }],
    ['Shift adds: the covering shape is taken, not the selection',
      { hit: red, selected: [blue], under: [red, blue], shift: true }, {}, { target: 'red', clickSelect: null, rule: 'hit' }],
    ['a press on one member of a multi-selection keeps it for a drag, and a click selects that member',
      { hit: red, selected: [red, blue] }, {}, { target: 'red', clickSelect: 'red', rule: 'prefer-selected' }],
    ['a line within reach wins over the filled shape pressed',
      { hit: red, near: line }, {}, { target: 'line', clickSelect: null, rule: 'stroke-near' }],
    ['a line within reach wins over a preferred selection, and the click no longer selects the covering shape',
      { hit: red, selected: [blue], under: [red, blue], near: line }, {}, { target: 'line', clickSelect: null, rule: 'stroke-near' }],
    ['a press right on the selected shape keeps it for a drag; a click picks the line within reach',
      { hit: red, selected: [red], near: line }, {}, { target: 'red', clickSelect: 'line', rule: 'stroke-near' }],
    ['a press on one member of a multi-selection keeps it for a drag; a click picks the line within reach',
      { hit: red, selected: [red, blue], near: line }, {}, { target: 'red', clickSelect: 'line', rule: 'stroke-near' }],
    ['an area text\'s empty box is the text', { hit: root, areaText: text }, {}, { target: 'text', clickSelect: null, rule: 'area-text' }],
    ['an area text under the selection box is the text, not the selection',
      { hit: root, areaText: text, selected: [blue], inBox: true }, {}, { target: 'text', clickSelect: null, rule: 'area-text' }],
    ['empty canvas inside the selection box takes the selection',
      { hit: root, selected: [blue], inBox: true }, {}, { target: 'blue', clickSelect: null, rule: 'selection-box' }],
    ['the box of one open line alone is not a handle',
      { hit: root, selected: [line], inBox: true, openPath: [line] }, {}, { target: 'root', clickSelect: null, rule: 'hit' }],
    ['the box of a line among others is a handle',
      { hit: root, selected: [line, blue], inBox: true, openPath: [line] }, {}, { target: 'line', clickSelect: null, rule: 'selection-box' }],
    ['Shift on empty canvas inside the box starts a marquee', { hit: root, selected: [blue], inBox: true, shift: true }, {}, { target: 'root', clickSelect: null, rule: 'hit' }],
    ['a grip is a grip, whatever is near it', { hit: grips, selected: [blue], near: line, under: [blue] }, {}, { target: 'grips', clickSelect: null, rule: 'hit' }],
    ['a right-click keeps what was hit (the context menu acts on the selection)',
      { hit: red, selected: [blue], under: [red, blue], near: line, rightClick: true }, {}, { target: 'red', clickSelect: null, rule: 'hit' }],
    ['an Alt-click with nothing selected there selects the topmost',
      { hit: red, alt: true, stack: [red, blue] }, {}, { target: 'red', clickSelect: 'red', rule: 'select-behind' }],
    ['an Alt-click on the selected top shape selects the one under it',
      { hit: red, selected: [red], alt: true, stack: [red, blue, line] }, {}, { target: 'red', clickSelect: 'blue', rule: 'select-behind' }],
    ['an Alt-click over a covered selection keeps it for a drag (Alt-drag duplicates it) and selects the next one down',
      { hit: red, selected: [blue], under: [red, blue, line], alt: true, stack: [red, blue, line] }, {}, { target: 'blue', clickSelect: 'line', rule: 'select-behind' }],
    ['an Alt-click on the bottom of the stack goes back to the top',
      { hit: red, selected: [line], under: [red, blue, line], alt: true, stack: [red, blue, line] }, {}, { target: 'line', clickSelect: 'red', rule: 'select-behind' }],
    ['a line within reach does not take an Alt-click from the stack',
      { hit: red, selected: [red], near: line, alt: true, stack: [red, blue] }, {}, { target: 'red', clickSelect: 'blue', rule: 'select-behind' }],
    ['an Alt-click on one object alone is a plain press', { hit: red, alt: true, stack: [red] }, {}, { target: 'red', clickSelect: null, rule: 'hit' }],
    ['Shift+Alt adds, it does not walk the stack', { hit: red, selected: [blue], alt: true, shift: true, stack: [red, blue] }, {}, { target: 'red', clickSelect: null, rule: 'hit' }],
    ['an Alt-press on a grip is a grip (Alt-drag stretches)', { hit: grips, selected: [blue], alt: true, stack: [red, blue] }, {}, { target: 'grips', clickSelect: null, rule: 'hit' }],
    ['a press just outside a corner grip takes the rotate grip',
      { hit: root, selected: [blue], inRotateZone: true }, {}, { target: 'grips', clickSelect: null, rule: 'rotate-zone', grip: 'rotateGrip' }],
    ['the rotate zone takes the press before the selection box does',
      { hit: root, selected: [blue], inRotateZone: true, inBox: true }, {}, { target: 'grips', clickSelect: null, rule: 'rotate-zone', grip: 'rotateGrip' }],
    ['the rotate zone does not take a press on a shape, nor a Shift press, nor one with nothing selected',
      { hit: red, selected: [blue], inRotateZone: true }, {}, { target: 'red', clickSelect: null, rule: 'hit' }],
    ['Shift in the rotate zone starts a marquee that adds', { hit: root, selected: [blue], inRotateZone: true, shift: true }, {}, { target: 'root', clickSelect: null, rule: 'hit' }],
    ['no selection, no rotate zone', { hit: root, inRotateZone: true }, {}, { target: 'root', clickSelect: null, rule: 'hit' }],
    ['an Alt press in the rotate zone is a grip press, not a walk down the stack',
      { hit: root, selected: [blue], inRotateZone: true, alt: true, stack: [red, blue] }, {}, { target: 'grips', clickSelect: null, rule: 'rotate-zone', grip: 'rotateGrip' }],
    ['outside select mode no rule applies', { hit: red, near: line, mode: 'rect' }, {}, { target: 'red', clickSelect: null, rule: 'hit' }]
  ])('%s', (_name, situation, extra, expected) => {
    expect(pick(press({ ...situation, ...extra }))).toEqual(expected)
  })
})
