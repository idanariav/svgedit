import { describe, it, expect, afterEach } from 'vitest'
import { createStopBar } from '../../../src/editor/components/colorPicker/panels/shared/StopBar.ts'
import { reverseStops, distributeStops } from '../../../src/editor/components/colorPicker/PaintModel.ts'

const STOPS = [
  { color: 'ff0000', position: 0, alpha: 100 },
  { color: '00ff00', position: 20, alpha: 50 },
  { color: '0000ff', position: 100, alpha: 100 }
]

describe('reverseStops / distributeStops', () => {
  it('mirrors positions and order, colours and alpha stay with their stop, and the input is not changed', () => {
    const out = reverseStops(STOPS)
    expect(out.map((s) => [s.color, s.position, s.alpha])).toEqual([['0000ff', 0, 100], ['00ff00', 80, 50], ['ff0000', 100, 100]])
    expect(STOPS[0].position).toBe(0)
    expect(reverseStops(out).map((s) => s.color)).toEqual(['ff0000', '00ff00', '0000ff'])
  })
  it('spaces the stops evenly in their order along the bar', () => {
    expect(distributeStops(STOPS).map((s) => [s.color, s.position])).toEqual([['ff0000', 0], ['00ff00', 50], ['0000ff', 100]])
    const four = distributeStops([...STOPS, { color: '000000', position: 100, alpha: 100 }])
    expect(four.map((s) => s.position)).toEqual([0, 33.3, 66.7, 100])
    expect(distributeStops([{ color: 'ffffff', position: 40, alpha: 100 }])[0].position).toBe(0)
  })
})

describe('StopBar reverse / distribute buttons', () => {
  afterEach(() => { document.body.innerHTML = '' })
  const mount = () => {
    const bar = createStopBar(STOPS, 'multi')
    document.body.append(bar)
    const changes = []
    bar.addEventListener('stops-change', (e) => changes.push(e.detail.stops))
    return { bar, changes, click: (act) => bar.querySelector(`[data-act="${act}"]`).click() }
  }

  it('reverse flips the bar, announces it once, and the selected stop stays the same stop', () => {
    const { bar, changes, click } = mount()
    bar.setSelectedStop(0, 'ff0000', 100)
    click('reverse')
    expect(bar.getStops().map((s) => s.color)).toEqual(['0000ff', '00ff00', 'ff0000'])
    expect(changes).toHaveLength(1)
    expect(bar.getSelectedIndex()).toBe(2)
    expect(bar.getStops()[2].color).toBe('ff0000')
  })

  it('distribute spaces the stops and keeps the selected stop selected', () => {
    const { bar, changes, click } = mount()
    bar.setSelectedStop(1, '00ff00', 50)
    click('distribute')
    expect(bar.getStops().map((s) => s.position)).toEqual([0, 50, 100])
    expect(bar.getSelectedIndex()).toBe(1)
    expect(changes).toHaveLength(1)
  })
})
