// LeftPanel.ts — Drawing tool button handlers; mode switching
import SvgCanvas from '@svgedit/svgcanvas'
import leftPanelHTML from './LeftPanel.html'
import { insertImageFromHref, insertSvgElements } from '../dialogs/insertImage.ts'
import { loadToolOrder, saveToolOrder, planToolOrder, markToolGroups, groupDrawer } from '../toolOrder.ts'
import { buildToolSlots } from '../toolCategories.ts'
import { t } from '../locale.ts'
import { initToolDragReorder } from '../toolDragReorder.ts'
import { initToolAutoFold, withoutFold } from '../toolAutoFold.ts'
import { registerModeCommand } from '../panelCommands.ts'
import { SHAPE_TOOLS, toolInfo, type ToolInfo } from '../toolCatalog.ts'

const { $click } = SvgCanvas

// Tools that support the lock gesture (double-click, or Shift+Enter from the
// keyboard — see the `keydown` listener wired in finalizeToolOrder()).
// Plain buttons lock themselves; shape groups lock via the flyout host, which
// locks whatever variant is currently active.
const LOCKABLE_TOOL_IDS = ['tool_fhpath', 'tool_line', 'tool_path', 'tool_text', 'tools_shapes']
const LOCKABLE_SELECTOR = LOCKABLE_TOOL_IDS.map((id) => `#${id}`).join(',')
// A tool's key pressed twice within this many ms locks it, like a double-click on its button.
export const DOUBLE_PRESS_MS = 400

/**
 * The element that shows a tool locked: a lockable tool's own button, or the category slot it sits in (the slot's
 * face is what the user sees); null for a tool that does not lock.
 * @param el a lockable tool, or a category slot whose face is one
 */
const lockFace = (el: Element | null | undefined): Element | null => {
  if (!el) return null
  const slot = el.closest('[data-tool-slot]')
  if (el === slot) {
    const face = (el as unknown as { activeSlot?: Element }).activeSlot
    return face && LOCKABLE_TOOL_IDS.includes(face.id) ? el : null
  }
  const tool = el.closest(LOCKABLE_SELECTOR)
  return tool ? (slot ?? tool) : null
}

/*
 * register actions for left panel
 */
class LeftPanel {
  editor: EditorInstance

  /** @param editor svgedit handler */
  constructor (editor: EditorInstance) {
    this.editor = editor
  }

  /**
   * This is a common function used when a tool has been clicked (chosen).
   * It does several common things:
   * - Removes the pressed button from whatever tool currently has it.
   * - Adds the the pressed button  to the button passed in.
   * @function this.updateLeftPanel
 * @param button The id of the toolbar button
 * @returns `true` (kept as a boolean for the callers that branch on it)
   */
  updateLeftPanel (button: string): boolean {
    const { $req, $qa } = this.editor // container-scoped lookups (see EditorStartup constructor)
    // switching tools exits lock mode (see lockTool / double-click gesture)
    this.editor.svgCanvas.setToolLocked(false)
    $qa('#tools_left *[locked]').forEach((b: { removeAttribute: (arg0: string) => void; }) => {
      b.removeAttribute('locked')
    })
    // remove the pressed state on other(s) button(s)
    $qa('#tools_left *[pressed]').forEach((b) => {
      (b as unknown as { pressed: boolean }).pressed = false
    })
    // pressed state for the clicked button
    ;($req(button) as unknown as { pressed: boolean }).pressed = true
    return true
  }

  /**
   * Lock the currently-selected drawing tool (double-click, or Shift+Enter
   * from the keyboard — see the `keydown` listener wired in
   * finalizeToolOrder()). A locked tool stays active after each object is
   * created instead of reverting to select; switching to another tool clears
   * the lock (see updateLeftPanel).
   * @function this.lockTool
 * @param visibleEl The toolbar element to mark locked (an se-button,
or the se-flyingbutton host for a shape variant)
   */
  lockTool (visibleEl: Element): void {
    // A disabled button blocks its click but not the double-click (or Shift+Enter) that follows: it armed nothing,
    // and locking would lock whichever tool is still armed.
    const face = (visibleEl as { activeSlot?: Element }).activeSlot
    if (visibleEl.hasAttribute('disabled') || face?.hasAttribute('disabled')) return
    this.editor.svgCanvas.setToolLocked(true)
    visibleEl.setAttribute('locked', 'true')
    // close the flyout menu that a double-click may have opened
    if (visibleEl.tagName === 'SE-FLYINGBUTTON') (visibleEl as unknown as { opened: boolean }).opened = false
  }

  /**
   * Unless the select toolbar button is disabled, sets the button
   * and sets the select mode and cursor styles.
   * @function module:SVGEditor.clickSelect
   */
  clickSelect (): void {
    if (this.updateLeftPanel('tool_select')) {
      // this.editor.workarea.style.cursor = 'auto'
      this.editor.svgCanvas.setMode('select')
    }
  }

  clickFHPath (): void {
    if (this.updateLeftPanel('tool_fhpath')) {
      this.editor.svgCanvas.setMode('fhpath')
    }
  }

  clickLine (): void {
    if (this.updateLeftPanel('tool_line')) {
      this.editor.svgCanvas.setMode('line')
    }
  }

  clickRect (): void {
    if (this.updateLeftPanel('tool_rect')) {
      this.editor.svgCanvas.setMode('rect')
    }
  }

  clickEllipse (): void {
    if (this.updateLeftPanel('tool_ellipse')) {
      this.editor.svgCanvas.setMode('ellipse')
    }
  }

  clickImage (): void {
    // Open the import dialog instead of entering a draw mode; selection tool
    // stays active and the image is inserted centered on the canvas.
    this.editor.$req('se-image-import-dialog').setAttribute('dialog', 'open')
  }

  /** Handles the `change` event dispatched by the image import dialog. */
  handleImageImport (e: CustomEvent): void {
    if (e?.detail?.trigger !== 'ok' || !e?.detail?.href) return
    // An editable (unlocked) whole-drawing import inserts real SVG elements;
    // everything else (locked embeds, raster images, frame crops) stays <image>.
    if (e.detail.editableSvg) {
      insertSvgElements(this.editor, e.detail.editableSvg, { vaultLink: e.detail.vaultLink, asPaths: e.detail.asPaths })
      return
    }
    insertImageFromHref(this.editor, e.detail.href, { vaultLink: e.detail.vaultLink, locked: e.detail.locked, external: e.detail.external })
  }

  clickText (): void {
    if (this.updateLeftPanel('tool_text')) {
      this.editor.svgCanvas.setMode('text')
    }
  }

  clickPath (): void {
    if (this.updateLeftPanel('tool_path')) {
      this.editor.svgCanvas.setMode('path')
    }
  }

  /**
   * Register the command of a drawing-tool button (see `registerModeCommand`).
 * @param id the button's id (a persisted command id: never rename)
 * @param mode the canvas mode the tool uses
   */
  addModeCommand (id: string, mode: string, opts?: { label?: string, group?: string, onEnter?: () => void, enabled?: (editor: EditorInstance) => true | string, hint?: string }): void {
    registerModeCommand(this.editor, id, mode, opts)
  }

  /**
   * Add the button of a tool the catalog declares (`toolCatalog.ts`): a shape into the Shapes flyout, any other into the
   * column, which `finalizeToolOrder` then sorts into its category. The caller registers the command of the same id.
   * @param title the button's locale key or text
   */
  addToolButton (id: string, title: string): void {
    const info = toolInfo(id)
    if (!info?.icon) throw new Error(`addToolButton: "${id}" is not a tool of the catalog`)
    const container = this.editor.$req(SHAPE_TOOLS.some((t) => t.id === id) ? 'tools_shapes' : 'tools_left')
    const button = container.ownerDocument.createElement('se-button')
    for (const [name, value] of Object.entries({ id, command: id, title, src: info.icon, shortcut: info.keys })) {
      if (value) button.setAttribute(name, value)
    }
    container.append(button)
  }

  /**
   * A drawing tool of the catalog: its button, and the command that arms its mode (with the catalog's hint).
   * @param title the button's locale key or text, and the command's label
   */
  addTool (id: string, { title, onEnter, enabled }: { title: string, onEnter?: () => void, enabled?: (editor: EditorInstance) => true | string }): void {
    this.addToolButton(id, title)
    const { mode, hint } = toolInfo(id) as ToolInfo
    this.addModeCommand(id, mode as string, { label: title, hint, onEnter, enabled })
  }

  add (id: string, handler: () => void) {
    const { $req } = this.editor // container-scoped lookups (see EditorStartup constructor)
    $click($req(id), () => {
      if (this.updateLeftPanel(id)) {
        handler()
      }
    })
  }

  /**
   * Group the tools into their category slots, build the "Additional tools" overflow bucket, apply the user's saved
   * left-panel tool order (reconciled against whatever tools/extensions
   * actually exist right now), and wire up drag-to-reorder. Runs once, after
   * every built-in/user extension has finished inserting its own button
   * (bound to the canvas `extensions_added` event in init()) — by then
   * `#tools_left`'s direct children are the final, complete tool set, so the
   * bucket can simply be appended as the new last child without needing to
   * touch any extension's own hardcoded `insertChildAtIndex` position.
   */
  finalizeToolOrder (): void {
    const { $req } = this.editor
    const container = $req('tools_left')
    // the category slots: several tools of one slot become one flyout (toolCategories.ts)
    buildToolSlots(container, (key) => t(`tools.categories.${key}`))
    const currentIds = Array.from(container.children).map((el) => el.id).filter(Boolean)
    const { main, overflow } = planToolOrder(currentIds, loadToolOrder())

    const overflowEl = document.createElement('se-tool-overflow')
    overflowEl.id = 'tools_overflow'
    overflowEl.setAttribute('title', 'tools.additional_tools')
    overflowEl.setAttribute('src', 'more_tools.svg')
    container.appendChild(overflowEl)

    main.forEach((id) => container.insertBefore($req(id), overflowEl))
    overflow.forEach((id) => overflowEl.appendChild($req(id)))
    saveToolOrder({ main, overflow })
    markToolGroups(container)

    // In a short pane the last tools fold into "Additional tools" for as long as it stays short; the saved
    // order never records that (`withoutFold`).
    const autoFold = initToolAutoFold({ container, overflowHost: overflowEl, onFold: () => groupDrawer(overflowEl) })
    initToolDragReorder({
      container,
      overflowHost: overflowEl,
      onPlaced: (el) => autoFold.release(el),
      onChange: (order) => {
        saveToolOrder(withoutFold(order, autoFold.folded()))
        markToolGroups(container)
        autoFold.fit()
      }
    })

    // Keyboard equivalent of the double-click lock gesture (see lockTool):
    // Shift+Enter on a focused lockable tool locks it. Registered after
    // initToolDragReorder's own `keydown` listener above (both bubble from the
    // same target to this shared `container`, and same-element listeners run
    // in registration order) so its unconditional `el.click()` on plain Enter
    // — which selects the tool and, via updateLeftPanel, clears any existing
    // lock — has already run by the time this locks it, mirroring how a mouse
    // double-click's two `click` events fire before the trailing `dblclick`.
    container.addEventListener('keydown', (evt: KeyboardEvent) => {
      if (evt.key !== 'Enter' || !evt.shiftKey) return
      const face = evt.target instanceof Element ? lockFace(evt.target) : null
      if (!face) return
      evt.preventDefault()
      this.lockTool(face)
    })
    // a double-click on a slot's face locks the tool it shows
    container.querySelectorAll('[data-tool-slot]').forEach((slot) => {
      slot.addEventListener('dblclick', () => {
        const face = lockFace(slot)
        if (face) this.lockTool(face)
      })
    })
  }

  init () {
    const { $req } = this.editor // container-scoped lookups (see EditorStartup constructor)
    // add Left panel
    const template = document.createElement('template')
    template.innerHTML = leftPanelHTML
    this.editor.$svgEditor.append(template.content.cloneNode(true))
    this.editor.svgCanvas.bind('extensions_added', () => this.finalizeToolOrder())
    // the tool buttons are views of registry commands (`command=` in LeftPanel.html, panelCommands.js)
    $req('se-image-import-dialog').addEventListener('change', ((this.handleImageImport.bind(this) as unknown) as EventListener))

    // flyout

    // double-click a drawing tool to lock it (stays selected after each object).
    // Plain buttons bind on themselves; shape groups bind on the flyout host
    // (the variant buttons live in a menu that's hidden when collapsed), which
    // locks whatever variant is currently active.
    LOCKABLE_TOOL_IDS.forEach((id) => {
      const el = $req(id)
      el.addEventListener('dblclick', () => {
        // inside a category slot the slot shows the lock (its own dblclick listener does it)
        if (el.closest('[data-tool-slot]')) return
        this.lockTool(el)
      })
    })

    // The key equivalent: the second press has already run the command (clearing any lock), as a double-click's
    // second click has, so locking now leaves the tool armed and locked. A shape variant locks its flyout.
    let last = { id: '', at: 0 }
    this.editor.commands.onRun((entry) => {
      if (entry.source !== 'hotkey' || entry.outcome !== 'ran' || entry.depth !== 0) return
      const now = performance.now()
      const twice = entry.id === last.id && now - last.at < DOUBLE_PRESS_MS
      last = twice ? { id: '', at: 0 } : { id: entry.id, at: now }
      const target = twice ? lockFace(this.editor.$id(entry.id)) : null
      if (target) this.lockTool(target)
    })
  }
}

export default LeftPanel
