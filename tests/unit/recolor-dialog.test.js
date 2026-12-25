import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import '../../src/editor/dialogs/seRecolorDialog.ts'

const LABELS = Object.fromEntries(['title', 'method', 'harmony', 'harmonyNone', 'reduce', 'hue', 'keepWhite', 'keepBlack', 'keepGrays', 'newColor',
  'empty', 'cancel', 'ok', 'limit', 'noPalette', 'pickPalette', 'shuffle', 'randomize'].map((k) => [k, k]))
const USES = [{ hex: '#ff0000', count: 3 }, { hex: '#00ff00', count: 2 }, { hex: '#0000ff', count: 1 }]

describe('se-recolor-dialog: palette and randomizers', () => {
  let dialog
  let plans
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', '') }
    HTMLDialogElement.prototype.close = function () { this.removeAttribute('open') }
    dialog = document.createElement('se-recolor-dialog')
    document.body.append(dialog)
    plans = []
  })
  afterEach(() => { document.body.innerHTML = '' })

  const open = (palette) => dialog.open({ uses: USES, labels: LABELS, palette, onChange: (p) => plans.push(p), onOk: () => {}, onCancel: () => {} })
  const root = () => dialog.shadowRoot
  const targets = () => [...root().querySelectorAll('.rc_to')].map((i) => i.value)

  it('offers Limit to palette only when there is a palette', () => {
    open([])
    expect(root().getElementById('rc_limit').disabled).toBe(true)
    open(['#112233'])
    expect(root().getElementById('rc_limit').disabled).toBe(false)
    expect(root().getElementById('rc_limit').checked).toBe(false)
  })

  it('snaps each row\'s new colour to the nearest palette colour when it is on, and back when off', () => {
    open(['#aa0000', '#00aa00', '#0000aa'])
    expect(targets()).toEqual(['#ff0000', '#00ff00', '#0000ff'])
    const limit = root().getElementById('rc_limit')
    limit.checked = true
    limit.dispatchEvent(new Event('change'))
    expect(targets()).toEqual(['#aa0000', '#00aa00', '#0000aa'])
    expect(plans.at(-1).get('#ff0000')).toBe('#aa0000')
    limit.checked = false
    limit.dispatchEvent(new Event('change'))
    expect(targets()).toEqual(['#ff0000', '#00ff00', '#0000ff'])
  })

  it('picks a row\'s colour from the palette', () => {
    open(['#123456', '#abcdef'])
    const row = root().querySelector('.rc_row')
    const pal = row.querySelector('.rc_pal')
    expect(pal.hidden).toBe(true)
    row.querySelector('.rc_pick').click()
    expect(pal.hidden).toBe(false)
    pal.querySelectorAll('button')[1].click()
    expect(pal.hidden).toBe(true)
    expect(targets()[0]).toBe('#abcdef')
    expect(plans.at(-1).get('#ff0000')).toBe('#abcdef')
  })

  it('has no pick button without a palette', () => {
    open([])
    expect(root().querySelector('.rc_pick')).toBeNull()
  })

  it('shuffles the new colours among the rows, keeping the same set', () => {
    open([])
    dialog._seed = () => 4
    const before = targets()
    root().getElementById('rc_shuffle').click()
    expect([...targets()].sort()).toEqual([...before].sort())
    expect(targets()).not.toEqual(before)
    expect(plans.length).toBeGreaterThan(1)
  })

  it('gives random saturation and brightness, keeping each hue', () => {
    open([])
    dialog._seed = () => 9
    const before = targets()
    root().getElementById('rc_random').click()
    const after = targets()
    expect(after).not.toEqual(before)
    const red = Number.parseInt(after[0].slice(1, 3), 16)
    const green = Number.parseInt(after[0].slice(3, 5), 16)
    expect(red).toBeGreaterThan(green) // still a red
  })

  it('a new open starts with the limit off', () => {
    open(['#112233'])
    const limit = root().getElementById('rc_limit')
    limit.checked = true
    limit.dispatchEvent(new Event('change'))
    open(['#112233'])
    expect(limit.checked).toBe(false)
  })
})

describe('se-recolor-dialog: colours the user chose', () => {
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', '') }
    HTMLDialogElement.prototype.close = function () { this.removeAttribute('open') }
  })
  afterEach(() => { document.body.innerHTML = '' })

  it('survive a change of options, until a harmony rule or a reopen assigns them again', () => {
    const dialog = document.createElement('se-recolor-dialog')
    document.body.append(dialog)
    const root = dialog.shadowRoot
    const open = () => dialog.open({ uses: USES, labels: LABELS, onChange: () => {}, onOk: () => {}, onCancel: () => {} })
    const targets = () => [...root.querySelectorAll('.rc_to')].map((i) => i.value)
    const change = (id, set) => {
      const el = root.getElementById(id)
      set(el)
      el.dispatchEvent(new Event('change'))
    }
    open()
    const input = root.querySelectorAll('.rc_to')[1]
    input.value = '#654321'
    input.dispatchEvent(new Event('input'))
    change('rc_black', (el) => { el.checked = false })
    change('rc_method', (el) => { el.value = 'scaleTints' })
    expect(targets()).toEqual(['#ff0000', '#654321', '#0000ff'])
    change('rc_harmony', (el) => { el.value = 'complementary' })
    expect(targets()[1]).toBe('#00ffff')
    open()
    expect(targets()[1]).toBe('#00ff00')
  })
})
