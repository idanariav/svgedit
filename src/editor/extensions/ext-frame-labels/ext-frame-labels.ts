/**
 * @file ext-frame-labels.ts
 *
 * Draws a small name label above every frame (`<rect data-frame>`) on the
 * canvas. Double-clicking a label renames the frame in place (Enter/blur
 * commits, Escape cancels); a single click selects the frame. A hidden frame
 * (itself, its group or its layer) has no label. The name is the
 * frame's `<title>` child, i.e. the same value the right panel's "Frame name"
 * field edits, so both stay in sync.
 *
 * Labels are an HTML overlay (`#frameLabels`) inside `#svgcanvas` — never saved
 * into the drawing. They are positioned from each frame's client rect, so zoom,
 * scroll and transforms are handled by the browser; a MutationObserver on the
 * SVG root (plus zoom/selection hooks) schedules a repaint.
 *
 * @license Apache-2.0
 */

import { defineFeature } from '../defineFeature.ts'
import { isObjectHidden } from '@svgedit/svgcanvas/core/object-state.ts'

const name = 'frame-labels'

export default defineFeature({
  name,
  async init (svgEditor) {
    const { svgCanvas } = svgEditor
    const { $id } = svgCanvas
    const host = $id('svgcanvas')
    const svgroot = $id('svgroot')
    if (!host || !svgroot) return { name }

    const overlay = host.ownerDocument.createElement('div')
    overlay.id = 'frameLabels'
    host.appendChild(overlay)

    /** frame rect -> its label */
    const labels: Map<Element, HTMLElement> = new Map()
    let editing: Element | null = null // the frame whose label is currently an <input>
    let raf = 0

    const frameName = (frame: Element, index: number) =>
      frame.querySelector(':scope > title')?.textContent?.trim() || `Frame ${index + 1}`

    // the frame itself, or a group or layer above it
    const isHidden = (frame: Element) => {
      for (let el: Element | null = frame; el && el !== svgCanvas.getSvgContent(); el = el.parentElement) {
        if (isObjectHidden(el)) return true
      }
      return false
    }

    const paint = () => {
      raf = 0
      const frames = [...(svgCanvas.getSvgContent()?.querySelectorAll('[data-frame]') ?? [])]
        .filter((f) => f.tagName === 'rect' && !isHidden(f))
      const selected = new Set(svgCanvas.getSelectedElements())
      const origin = host.getBoundingClientRect()

      for (const [frame, label] of labels) {
        if (!frames.includes(frame)) {
          label.remove()
          labels.delete(frame)
          if (editing === frame) editing = null
        }
      }

      frames.forEach((frame, i) => {
        let label = labels.get(frame)
        if (!label) {
          label = host.ownerDocument.createElement('div')
          label.className = 'frame-label'
          labels.set(frame, label)
          overlay.appendChild(label)
          wire(label, frame)
        }
        const r = frame.getBoundingClientRect()
        label.style.left = `${r.left - origin.left}px`
        label.style.top = `${r.top - origin.top}px`
        label.style.maxWidth = `${Math.max(r.width, 60)}px`
        label.classList.toggle('selected', selected.has(frame))
        if (editing !== frame) label.textContent = frameName(frame, i)
      })
    }

    const schedule = () => { if (!raf) raf = requestAnimationFrame(paint) }

    // Names the frame itself, whatever is selected by now (a locked one cannot be).
    const commit = (frame: Element, value: string) => {
      if (!frame.isConnected) return // the drawing was replaced under the field
      svgCanvas.setGroupTitle(value.trim(), frame)
      const panelField = $id('frame_name')
      if (panelField && svgCanvas.getSelectedElements()[0] === frame) panelField.value = value.trim()
    }

    const select = (frame: Element) => {
      svgCanvas.leaveContextIfOutside([frame])
      svgCanvas.selectOnly([frame], true)
    }

    const startEdit = (frame: Element, label: HTMLElement) => {
      if (editing) return
      editing = frame
      const input = host.ownerDocument.createElement('input')
      input.type = 'text'
      input.className = 'frame-label-input'
      const opened = frame.querySelector(':scope > title')?.textContent?.trim() ?? label.textContent ?? ''
      input.value = opened
      label.replaceChildren(input)
      input.focus()
      input.select()
      let done = false
      const finish = (save: boolean) => {
        if (done) return
        done = true
        editing = null
        // an untouched field writes nothing: "Frame N" of an unnamed frame is not its name
        if (save && input.value !== opened) commit(frame, input.value)
        schedule()
      }
      input.addEventListener('keydown', (e) => {
        e.stopPropagation() // keep editor hotkeys (Delete, shortcuts) out of the field
        if (e.key === 'Enter') finish(true)
        else if (e.key === 'Escape') finish(false)
      })
      input.addEventListener('blur', () => finish(true))
    }

    const wire = (label: HTMLElement, frame: Element) => {
      // Keep canvas-level handlers (rubber-band, panning) from seeing label events.
      for (const type of ['mousedown', 'mouseup', 'click', 'contextmenu']) {
        label.addEventListener(type, (e) => e.stopPropagation())
      }
      label.addEventListener('mousedown', () => {
        if (editing !== frame) select(frame)
      })
      label.addEventListener('dblclick', (e: { stopPropagation: () => void; }) => {
        e.stopPropagation()
        if (svgCanvas.getMode() === 'select') startEdit(frame, label)
      })
    }

    // Labels only take pointer events in select mode, so they never get in the
    // way of drawing tools.
    const setInteractive = () => {
      overlay.classList.toggle('interactive', svgCanvas.getMode() === 'select')
    }
    host.ownerDocument.addEventListener('modeChange', () => { setInteractive(); schedule() },
      { signal: svgEditor.listenerAbort?.signal })
    setInteractive()

    new MutationObserver(schedule).observe(svgroot, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true
    })
    schedule()

    svgCanvas.bind('zoomChanged', () => schedule())

    svgCanvas.bind('selectedChanged', () => schedule())

    return {
      name,
    }
  }
})
