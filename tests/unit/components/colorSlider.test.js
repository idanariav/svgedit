import { describe, it, expect } from 'vitest'
import { createSlider } from '../../../src/editor/components/colorPicker/panels/shared/Slider.ts'

const readout = (s) => s.querySelector('.cp-slider-readout').textContent
const thumb = (s) => s.querySelector('.cp-slider-thumb').style.left

describe('colour dialog slider', () => {
  it('reads a loaded fraction as a short number', () => {
    const s = createSlider({ label: 'Opacity', min: 0, max: 100, value: 0.57 * 100, unit: '%' })
    expect(readout(s)).toBe('57%')
  })

  it('says the value it was given, off its step or past its range, with the thumb on the bar', () => {
    const s = createSlider({ label: 'Angle', min: -180, max: 180, value: 0, unit: '°', step: 5 })
    s.setValue(33)
    expect([s.getValue(), readout(s)]).toEqual([33, '33°'])
    s.setValue(270)
    expect([s.getValue(), readout(s), thumb(s)]).toEqual([270, '270°', '100%'])
  })
})
