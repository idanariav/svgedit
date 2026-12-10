/**
 * @file ext-layer_view.ts
 *
 * Layer mode. Toggling the toolbar button shows an on-canvas badge: a switch
 * between two sub-modes whose first segment is the current layer's name, with a
 * caret beside it that drops a list of the layers to switch to:
 *   - "Layer" (default): Focus mode — isolates the current layer to make
 *     working on it easier:
 *       1. every other layer is locked (new/pasted objects can only land on
 *          the focused layer — same lock semantics as the per-layer padlock);
 *       2. every other layer is dimmed so the focused layer stands out;
 *       3. layer-navigation hotkeys are enabled:
 *            [ / ]              switch the focused layer down / up the stack
 *            PageUp / PageDown  move the selection to the adjacent layer and follow it
 *   - "All": All Layers mode — every layer becomes simultaneously selectable
 *     (via `svgCanvas.setAllLayersMode`), with no dimming/locking, so
 *     elements that live on different layers can be selected together (e.g.
 *     to group/save a compound shape) without merging layers. New content
 *     still lands on the current layer as usual.
 * The two sub-modes are mutually exclusive.
 *
 * All of this is a transient view state: the mode snapshots each layer's lock
 * state on entry and restores it on exit, and the dim is a mark on the canvas's
 * interaction sheet (`core/interaction-style.ts`, roadmap R11), never on the
 * layer groups, so it is not saved into the document. (It was an inline style
 * on each layer, which a save during Layer mode wrote into the drawing.)
 *
 * @license MIT
 */

import { isActiveEditor } from '../../domScope.ts'
import { defineFeature, addFeatureLocale } from '../defineFeature.ts'

const name = 'layer_view'
// How much to fade the non-focused layers (`!important`, so it wins over the
// attribute-based hover highlight in the layers panel).
const DIM_OPACITY = 0.35

export default defineFeature({
  name,
  async init (svgEditor) {
    const { svgCanvas } = svgEditor
    const { $id, $req } = svgCanvas
    addFeatureLocale(svgEditor, name, import.meta.glob('./locale/*.js', { eager: true }) as Record<string, { default: object }>)

    // Lock state of every layer captured when focus mode is enabled, so exiting
    // restores exactly what the user had rather than blanket-unlocking.
    let savedLocks: Record<string, boolean> | null = null
    // The document keydown listener installed only while the mode is active.
    let keyHandler: ((e: KeyboardEvent) => void) | null = null
    // The on-canvas "current layer" badge (created lazily, reused thereafter).
    let badge: HTMLDivElement | null = null
    // Which badge sub-mode is active: 'current' (Focus, default) or 'all'
    // (All Layers). Reset to 'current' every time the mode is (re-)entered.
    let subMode = 'current'

    const isPressed = () => $id('tool_layerView')?.pressed === true

    // Run fn(layerName, drawing) for every non-comment layer in the drawing.
    // Comment layers sit outside Focus/All-Layers mode entirely — their
    // lock/dim/selectability state is managed solely via the layers panel,
    // not swept up by this extension's bulk operations.
    const eachLayer = (fn: (lname: string, drawing: ReturnType<typeof svgCanvas.getCurrentDrawing>) => void) => {
      const drawing = svgCanvas.getCurrentDrawing()
      let i = drawing.getNumLayers()
      while (i--) {
        const lname = drawing.getLayerName(i)
        if (drawing.getLayerComment(lname)) continue
        fn(lname, drawing)
      }
    }

    /* --------------------------------------------------------- name badge */

    // The badge is one segmented switch: the current layer's name (Focus mode), a caret that drops a list of the
    // layers to switch to, and "All" (All Layers mode). The name is the label, so it never needs a "Layer:" prefix.
    let menu: HTMLDivElement | null = null
    let pick: HTMLButtonElement | null = null

    const closeMenu = () => {
      if (!menu) return
      menu.hidden = true
      if (pick) pick.ariaExpanded = 'false'
    }

    // the layers to offer, top of the stack first (the order of the layers panel), comment layers left out
    const layerChoices = () => {
      const names: string[] = []
      eachLayer((lname) => { names.push(lname) })
      return names
    }

    const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

    const openMenu = () => {
      if (!menu) return
      const cur = svgCanvas.getCurrentDrawing().getCurrentLayerName()
      menu.innerHTML = layerChoices().map((lname) => {
        const on = lname === cur
        return `<button type="button" role="menuitemradio" aria-checked="${on}" class="${on ? 'active' : ''}" data-layer="${escapeHtml(lname)}">${escapeHtml(lname)}</button>`
      }).join('')
      menu.hidden = false
      if (pick) pick.ariaExpanded = 'true'
    }

    const ensureBadge = () => {
      if (badge) return badge
      const t = (key: string) => escapeHtml(svgEditor.i18next.t(`${name}:all.${key}`))
      const template = document.createElement('template')
      template.innerHTML = `<div id="layer_focus_badge">
        <span id="layer_focus_badge_switch">
          <button type="button" id="layer_focus_badge_name" data-mode="current" title="${t('switchCurrentTitle')}"></button>
          <button type="button" id="layer_focus_badge_pick" title="${t('pickTitle')}" aria-haspopup="menu" aria-expanded="false"><svg viewBox="0 0 10 10" width="8" height="8" aria-hidden="true"><path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
          <button type="button" data-mode="all" title="${t('switchAllTitle')}">${t('switchAll')}</button>
        </span>
        <div id="layer_focus_badge_menu" role="menu" hidden></div>
      </div>`
      badge = template.content.firstElementChild as HTMLDivElement
      pick = badge.querySelector('#layer_focus_badge_pick') as HTMLButtonElement
      menu = badge.querySelector('#layer_focus_badge_menu') as HTMLDivElement

      ;(badge.querySelector('#layer_focus_badge_switch') as HTMLElement).addEventListener('click', (e) => {
        const target = e.target as Element
        if (target.closest('#layer_focus_badge_pick')) {
          if (menu?.hidden === false) closeMenu()
          else openMenu()
          return
        }
        const btn = target.closest('button[data-mode]') as HTMLElement | null
        if (btn) setSubMode(btn.dataset.mode ?? '')
      })
      menu.addEventListener('click', (e) => {
        const item = (e.target as Element).closest('button[data-layer]') as HTMLElement | null
        if (!item) return
        closeMenu()
        focusLayer(item.dataset.layer ?? '')
      })
      // a press anywhere else, or Escape, closes the list
      document.addEventListener('pointerdown', (e) => {
        if (menu?.hidden === false && !badge?.contains(e.target as Node)) closeMenu()
      }, { signal: svgEditor.listenerAbort?.signal })
      menu.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { closeMenu(); e.stopPropagation() }
      })

      svgEditor.$svgEditor.append(badge)
      return badge
    }

    const updateBadge = () => {
      const el = ensureBadge()
      const cur = svgCanvas.getCurrentDrawing().getCurrentLayerName()
      const nameBtn = el.querySelector('#layer_focus_badge_name') as HTMLElement
      nameBtn.textContent = cur
      el.querySelectorAll('#layer_focus_badge_switch button[data-mode]').forEach((btn) => {
        btn.classList.toggle('active', (btn as HTMLElement).dataset.mode === subMode)
      })
      el.classList.toggle('visible', isPressed())
      if (!isPressed()) closeMenu()
    }

    // Switch the badge's sub-mode ('current' Focus vs. 'all' All Layers).
    // applyFocus() below is the single place that reflects whichever
    // sub-mode is active, so switching just re-runs it.
    // the layers Layer mode fades, by name (the groups are looked up on each refresh: a load or an undo replaces them)
    let dimmed: string[] = []
    svgCanvas.interactionStyle.mark('layer-view-dim', () => {
      const drawing = svgCanvas.getCurrentDrawing()
      return dimmed.map((n) => drawing.getLayerByName(n)).filter((g): g is SVGGElement => !!g)
    }, `opacity: ${DIM_OPACITY} !important`)

    const setSubMode = (mode: string) => {
      if (subMode === mode) return
      subMode = mode
      applyFocus()
    }

    /* ------------------------------------------------------- focus visuals */

    // Reflect the active sub-mode onto every layer. Idempotent, so it can be
    // re-run on every layer switch / layers change / sub-mode switch.
    //   'current' (Focus): dim + lock everything but the current layer.
    //   'all' (All Layers): no dim, real lock state restored (nothing forced),
    //     and every layer becomes selectable via setAllLayersMode.
    const applyFocus = () => {
      if (subMode === 'all') {
        dimmed = []
        eachLayer((lname) => {
          svgCanvas.setLayerLocked(lname, savedLocks?.[lname] ?? false)
        })
        svgCanvas.interactionStyle.refresh()
        svgCanvas.setAllLayersMode(true)
        updateBadge()
        return
      }
      svgCanvas.setAllLayersMode(false)
      const cur = svgCanvas.getCurrentDrawing().getCurrentLayerName()
      dimmed = []
      eachLayer((lname) => {
        const isCur = lname === cur
        if (!isCur) dimmed.push(lname)
        // Focused layer stays unlocked so new objects land on it; others locked.
        svgCanvas.setLayerLocked(lname, !isCur)
      })
      svgCanvas.interactionStyle.refresh()
      updateBadge()
    }

    const enterFocus = () => {
      subMode = 'current'
      const locks = {} as Record<string, boolean>
      savedLocks = locks
      eachLayer((lname, drawing) => { locks[lname] = drawing.getLayerLocked(lname) })
      applyFocus()
      addKeys()
    }

    const exitFocus = () => {
      dimmed = []
      eachLayer((lname) => {
        svgCanvas.setLayerLocked(lname, savedLocks?.[lname] ?? false)
      })
      svgCanvas.interactionStyle.refresh()
      svgCanvas.setAllLayersMode(false)
      savedLocks = null
      subMode = 'current'
      updateBadge()
      removeKeys()
    }

    const clickLayerView = () => {
      const btn = $req('tool_layerView')
      btn.pressed = !btn.pressed
      if (btn.pressed) enterFocus()
      else exitFocus()
    }

    /* ------------------------------------------------- layer-nav hotkeys */

    // Highlight the current layer's row in the panel without repopulating it
    // (repopulating would clear the selection).
    const syncPanelHighlight = () => {
      const cur = svgCanvas.getCurrentDrawing().getCurrentLayerName()
      $id('layerlist')?.querySelectorAll('tr.layer').forEach((tr) => {
        const nm = tr.querySelector('td.layername')?.textContent
        tr.classList.toggle('layersel', nm === cur)
      })
    }

    // Make `lname` the current layer and re-derive the focus visuals (the badge's layer list and `[` / `]`).
    function focusLayer (lname: string) {
      if (!svgCanvas.getCurrentDrawing().hasLayer(lname)) return
      svgCanvas.setCurrentLayer(lname)
      applyFocus()
      syncPanelHighlight()
    }

    // Switch the focused layer by a z-order delta (+1 = up toward the top).
    const switchLayer = (delta: number) => {
      const drawing = svgCanvas.getCurrentDrawing()
      const target = svgCanvas.indexCurrentLayer() + delta
      if (target < 0 || target >= drawing.getNumLayers()) return
      focusLayer(drawing.getLayerName(target))
    }

    // Move the current selection to the adjacent layer, then follow the focus
    // there so the moved objects stay lit and editable.
    const moveSelection = (delta: number) => {
      const drawing = svgCanvas.getCurrentDrawing()
      const target = svgCanvas.indexCurrentLayer() + delta
      if (target < 0 || target >= drawing.getNumLayers()) return
      const sel = svgCanvas.getSelectedElements().filter(Boolean)
      if (!sel.length) return
      const targetName = drawing.getLayerName(target)
      svgCanvas.moveSelectedToLayer(targetName)
      svgCanvas.setCurrentLayer(targetName)
      applyFocus()
      svgCanvas.selectOnly(sel) // refresh the selector box at the new position
      syncPanelHighlight()
    }

    // The deepest focused element (piercing shadow roots) is a text field, so
    // navigation keys belong to the field, not to us.
    const isTyping = () => {
      let el = document.activeElement
      while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement
      const tag = el?.nodeName
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (el as HTMLElement | null)?.isContentEditable === true
    }

    const onKey = (e: KeyboardEvent) => {
      // Focused-layer navigation doesn't apply in All Layers mode — there's
      // no single focused layer to switch away from.
      if (!isActiveEditor(svgEditor) || isTyping() || subMode === 'all') return
      if (e.metaKey || e.ctrlKey || e.altKey) return
      switch (e.key) {
        case ']': switchLayer(1); break
        case '[': switchLayer(-1); break
        case 'PageUp': moveSelection(1); break
        case 'PageDown': moveSelection(-1); break
        default: return
      }
      e.preventDefault()
    }

    const addKeys = () => {
      if (keyHandler) return
      keyHandler = onKey
      document.addEventListener('keydown', keyHandler, { signal: svgEditor.listenerAbort?.signal })
    }

    const removeKeys = () => {
      if (!keyHandler) return
      document.removeEventListener('keydown', keyHandler)
      keyHandler = null
    }

    svgCanvas.bind('layersChanged', (_win: Window) => {
      // Honour a host config that asks the editor to start in focus mode.
      if (svgEditor.configObj.curConfig.layerView && !isPressed()) {
        svgEditor.configObj.curConfig.layerView = false
        $req('tool_layerView').pressed = true
        enterFocus()
        return
      }
      // Re-derive the focus visuals after layers are added/removed/reordered.
      if (isPressed()) applyFocus()
    })

    svgCanvas.bind('layerVisChanged', (_win: Window) => {
      // Manually toggling a layer's visibility means the user is taking control
      // of what's shown, so drop out of focus mode.
      if (isPressed()) {
        $req('tool_layerView').pressed = false
        exitFocus()
      }
    })

    return {
      name: svgEditor.i18next.t(`${name}:name`),
      callback () {
        const buttonTemplate = document.createElement('template')
        const title = `${name}:buttons.0.title`
        const key = `${name}:buttons.0.key`
        buttonTemplate.innerHTML = `
      <se-button id="tool_layerView" command="tool_layerView" title="${title}" shortcut="${key}" src="layer_view.svg"></se-button>`
        $req('editor_panel').append(buttonTemplate.content.cloneNode(true))
        svgEditor.commands.register({
          id: 'tool_layerView',
          label: title,
          group: 'Tools',
          pd: true,
          run: clickLayerView
        })
      }
    }
  }
})
