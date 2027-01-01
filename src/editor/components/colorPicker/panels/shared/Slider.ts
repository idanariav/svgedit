/**
 * Slider.ts — reusable horizontal slider factory (not a custom element).
 * Returns a <div class="cp-slider"> element with getValue/setValue methods.
 */

import { dragPointer } from './dragPointer.ts'

export function createSlider ({ label, min, max, value, unit = '', step = 1 }: { label: string, min: number, max: number, value: number, unit?: string, step?: number }): HTMLDivElement & { getValue():number, setValue(n:number):void } {
  // the value as it was given: a loaded paint may hold one off the bar's range or step, and the readout says it
  let current = value

  const el = document.createElement('div') as HTMLDivElement & { getValue():number, setValue(n:number):void }
  el.className = 'cp-slider'
  el.innerHTML = `
    <span class="cp-slider-label">${label}</span>
    <div class="cp-slider-track">
      <div class="cp-slider-fill"></div>
      <div class="cp-slider-thumb"></div>
    </div>
    <span class="cp-slider-readout"></span>
  `

  const track = el.querySelector('.cp-slider-track') as HTMLDivElement
  const fill = el.querySelector('.cp-slider-fill') as HTMLDivElement
  const thumb = el.querySelector('.cp-slider-thumb') as HTMLDivElement
  const readout = el.querySelector('.cp-slider-readout') as HTMLSpanElement

  function updateVisuals () {
    const pct = Math.min(100, Math.max(0, (current - min) / (max - min) * 100))
    fill.style.width = `${pct}%`
    thumb.style.left = `${pct}%`
    readout.textContent = `${Math.round(current * 100) / 100}${unit}`
  }

  function setFromPointer (e: MouseEvent) {
    const rect = track.getBoundingClientRect()
    const raw = (e.clientX - rect.left) / rect.width
    const clamped = Math.min(1, Math.max(0, raw))
    const newVal = Math.round((min + clamped * (max - min)) / step) * step
    if (newVal !== current) {
      current = newVal
      updateVisuals()
      el.dispatchEvent(new CustomEvent('change', { detail: { value: current }, bubbles: true }))
    }
  }

  // a press on the bar goes there; one on the thumb takes hold of it where it is. Either is dragged from there.
  dragPointer(track, (down) => {
    if (down.target !== thumb) setFromPointer(down)
    return { move: setFromPointer }
  })

  updateVisuals()

  /** @type {function():number} */
  el.getValue = () => current

  /** @type {function(number):void} */
  el.setValue = (n) => {
    current = n
    updateVisuals()
  }

  return el
}
