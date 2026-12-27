/**
 * StopBar.ts — gradient stop bar + detail list factory.
 * Not a custom element — returns a container div with API methods.
 */

import { interpolateStopColor, alphaToHex, reverseStops, distributeStops } from '../../PaintModel.ts'

const TRASH_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" width="15" height="15">
  <path d="M4 7h16"/><path d="M9 7V5a1 1 0 011-1h4a1 1 0 011 1v2"/>
  <path d="M6 7l1 12a2 2 0 002 2h6a2 2 0 002-2l1-12"/>
</svg>`

const PLUS_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" width="14" height="14">
  <path d="M12 5v14M5 12h14"/>
</svg>`

export function createStopBar (initialStops: import('../../PaintModel.ts').GradientStop[], initialMode: 'two' | 'mono' | 'multi' = 'two'): import('../../PaintModel.ts').StopBarElement {
  let stops = initialStops.map(s => ({ ...s }))
  let mode = initialMode
  let selectedIndex = 0

  const container = document.createElement('div') as import('../../PaintModel.ts').StopBarElement
  container.className = 'cp-stopbar-wrap'
  container.innerHTML = `
    <div class="cp-stopbar">
      <div class="cp-stopbar-stops"></div>
      <div class="cp-stopbar-track">
        <div class="cp-stopbar-track-chk"></div>
        <div class="cp-stopbar-track-fill" style="position:absolute;inset:0;"></div>
      </div>
      <button type="button" class="cp-stopbar-add" aria-label="Add stop" title="Add stop">${PLUS_SVG}</button>
    </div>
    <div class="cp-stop-tools">
      <button type="button" class="cp-stop-tool" data-act="reverse" title="Reverse the stops" aria-label="Reverse the stops">⇄ Reverse</button>
      <button type="button" class="cp-stop-tool" data-act="distribute" title="Space the stops evenly" aria-label="Space the stops evenly">↔ Distribute</button>
    </div>
    <div class="cp-stop-list"></div>
  `

  const stopsContainer = container.querySelector('.cp-stopbar-stops') as HTMLDivElement
  const trackFill = container.querySelector('.cp-stopbar-track-fill') as HTMLDivElement
  const addBtn = container.querySelector('.cp-stopbar-add') as HTMLButtonElement
  const stopList = container.querySelector('.cp-stop-list') as HTMLDivElement

  function _gradientCSS () {
    if (!stops.length) return 'transparent'
    const sorted = [...stops].sort((a, b) => a.position - b.position)
    return 'linear-gradient(to right, ' +
      sorted.map(s => `#${s.color}${alphaToHex(s.alpha)} ${s.position}%`).join(', ') + ')'
  }

  function _emitChange () {
    container.dispatchEvent(new CustomEvent('stops-change', {
      detail: { stops: stops.map(s => ({ ...s })) },
      bubbles: true
    }))
  }

  function _emitSelect (index: number) {
    container.dispatchEvent(new CustomEvent('stop-select', {
      detail: { index },
      bubbles: true
    }))
  }

  function _selectStop (idx: number) {
    selectedIndex = idx
    _render()
    _emitSelect(idx)
  }

  function _render () {
    // Update track gradient
    trackFill.style.background = _gradientCSS()

    // Render chips above the bar
    stopsContainer.innerHTML = ''
    const visibleStops = mode === 'mono' ? stops.slice(0, 1) : stops
    visibleStops.forEach((stop, idx) => {
      const chip = document.createElement('button')
      chip.type = 'button'
      chip.className = 'cp-stop' + (idx === selectedIndex ? ' is-selected' : '')
      chip.style.left = `${stop.position}%`
      chip.setAttribute('aria-label', `Stop ${idx + 1}: #${stop.color}`)
      chip.innerHTML = `<div class="cp-stop-chip" style="background:#${stop.color}"></div>`
      chip.addEventListener('click', (e) => {
        e.stopPropagation()
        _selectStop(idx)
      })

      // Drag to reposition
      chip.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return
        e.preventDefault()
        chip.setPointerCapture(e.pointerId)
        const bar = stopsContainer.parentElement as HTMLElement
        const rect = bar.getBoundingClientRect()
        const padding = 8 // matches CSS padding: 0 8px on .cp-stopbar
        let dragged = false
        const move = (me: PointerEvent) => {
          const raw = (me.clientX - rect.left - padding) / (rect.width - padding * 2)
          const pos = Math.round(Math.min(100, Math.max(0, raw * 100)))
          if (!dragged && pos === Math.round(stop.position)) return
          dragged = true
          stop.position = pos
          chip.style.left = `${pos}%`
          trackFill.style.background = _gradientCSS()
        }
        chip.addEventListener('pointermove', move)
        // released or taken away; a press that moved nothing is left to the chip's click
        chip.addEventListener('lostpointercapture', () => {
          chip.removeEventListener('pointermove', move)
          if (!dragged) return
          stops.sort((a, b) => a.position - b.position)
          selectedIndex = stops.indexOf(stop)
          _render()
          _emitChange()
          _emitSelect(selectedIndex)
        }, { once: true })
      })

      stopsContainer.appendChild(chip)
    })

    // Add button visibility
    addBtn.style.display = mode === 'multi' ? '' : 'none'

    // Stop detail list
    stopList.innerHTML = ''
    const listStops = mode === 'mono' ? stops.slice(0, 1) : stops
    listStops.forEach((stop, idx) => {
      const row = document.createElement('div')
      row.className = 'cp-stop-row' + (idx === selectedIndex ? ' is-selected' : '')
      row.innerHTML = `
        <span class="cp-stop-idx">${idx + 1}</span>
        <button type="button" class="cp-stop-chipbig" style="background:#${stop.color}" title="Edit color" aria-label="Edit stop ${idx + 1} color"></button>
        <span class="cp-stop-hex">#${stop.color}</span>
        <span class="cp-stop-pos">
          <span class="cp-stop-pos-label">position</span>
          <span class="cp-stop-pos-val">${stop.position}%</span>
        </span>
        <button type="button" class="cp-stop-del" aria-label="Delete stop ${idx + 1}">${TRASH_SVG}</button>
      `

      row.addEventListener('click', (e) => {
        if ((e.target as Element).closest('.cp-stop-del')) return
        _selectStop(idx)
      })

      const chipBtn = row.querySelector('.cp-stop-chipbig') as HTMLButtonElement
      chipBtn.addEventListener('click', (e) => {
        e.stopPropagation()
        _selectStop(idx)
        container.dispatchEvent(new CustomEvent('stop-edit', {
          detail: { index: idx },
          bubbles: true
        }))
      })

      const delBtn = row.querySelector('.cp-stop-del') as HTMLButtonElement
      delBtn.addEventListener('click', (e) => {
        e.stopPropagation()
        const minStops = mode === 'mono' ? 1 : 2
        if (stops.length <= minStops) return
        stops.splice(idx, 1)
        if (idx < selectedIndex) selectedIndex--
        if (selectedIndex >= stops.length) selectedIndex = stops.length - 1
        _render()
        _emitChange()
        _emitSelect(selectedIndex)
      })

      stopList.appendChild(row)
    })
  }

  // Reverse / distribute: the same stops, moved; the selected stop stays selected
  container.querySelectorAll('.cp-stop-tool').forEach((btn) => btn.addEventListener('click', () => {
    if (stops.length < 2) return
    const selected = stops[selectedIndex]
    const moved = (btn as HTMLElement).dataset.act === 'reverse' ? reverseStops(stops) : distributeStops(stops)
    // the stops come back as copies in position order: find the selected one by its colour and place
    const next = moved.map((s) => ({ ...s }))
    const was = [...stops].sort((a, b) => a.position - b.position)
    const sortedIdx = was.indexOf(selected)
    stops = next
    selectedIndex = (btn as HTMLElement).dataset.act === 'reverse' ? stops.length - 1 - sortedIdx : sortedIdx
    _render()
    _emitChange()
    _emitSelect(selectedIndex)
  }))

  // Add stop handler
  addBtn.addEventListener('click', () => {
    if (stops.length < 2) {
      stops.push({ color: 'ffffff', position: 100, alpha: 100 })
      _selectStop(stops.length - 1)
      _emitChange()
      return
    }
    // Find midpoint of largest gap
    const sorted = [...stops].sort((a, b) => a.position - b.position)
    let maxGap = 0; let gapIdx = 0
    for (let i = 0; i < sorted.length - 1; i++) {
      const gap = sorted[i + 1].position - sorted[i].position
      if (gap > maxGap) { maxGap = gap; gapIdx = i }
    }
    const newPos = Math.round((sorted[gapIdx].position + sorted[gapIdx + 1].position) / 2)
    const newColor = interpolateStopColor(sorted, newPos)
    const [before, after] = [sorted[gapIdx], sorted[gapIdx + 1]]
    const t = maxGap > 0 ? (newPos - before.position) / maxGap : 0
    const newStop = { color: newColor, position: newPos, alpha: Math.round(before.alpha + (after.alpha - before.alpha) * t) }
    stops.push(newStop)
    stops.sort((a, b) => a.position - b.position)
    selectedIndex = stops.findIndex(s => s === newStop)
    _render()
    _emitChange()
    _emitSelect(selectedIndex)
  })

  // ── Public API ─────────────────────────────────────────────────────────────
  container.getStops = () => stops.map(s => ({ ...s }))

  container.setStops = (newStops) => {
    stops = newStops.map(s => ({ ...s }))
    _render()
  }

  container.setSelectedStop = (idx: number, colorHex: string, alpha: number | undefined) => {
    if (idx >= 0 && idx < stops.length) {
      stops[idx].color = colorHex
      if (alpha !== undefined) stops[idx].alpha = alpha
      selectedIndex = idx
      _render()
    }
  }

  container.getSelectedIndex = () => selectedIndex

  container.setMode = (newMode) => {
    mode = newMode
    // mono edits the first stop alone, so that is the one selected
    const hidden = mode === 'mono' && selectedIndex !== 0
    if (hidden) selectedIndex = 0
    _render()
    if (hidden) _emitSelect(0)
  }

  // Initial render
  _render()
  return container
}
