/**
 * The top bar's View menu: one labelled "View ▾" button in place of a row of unlabelled view toggles. The toggles stay
 * the controls they were (`#editor_panel`'s children: frame, wireframe, grayscale, canvas settings, and what extensions
 * add there: grid, smart snapping, layer view), so their commands, pressed states and popovers are unchanged; the menu
 * lays each out as a row with its name and shortcut, and a click on the row presses the control.
 */
import { escapeCloses, placeBelow } from '../components/popoverPlacement.ts'
import { ownsInput } from '../domScope.ts'
import { formatCanonicalShortcut } from '../Hotkeys.ts'
import { t } from '../locale.ts'

/**
 * What a menu row says for a control: its `data-menu-label` (a locale key, for a command whose label is too long for a
 * menu) or its command's label, with the command's first key; else the control's own title.
 */
export const rowText = (editor: EditorInstance, control: Element): { label: string, keys: string } => {
  const id = control.getAttribute('command')
  const menuLabel = control.getAttribute('data-menu-label')
  const rec = id ? editor.commands.get(id) : undefined
  if (rec && id) {
    const [key] = editor.commands.keysOf(id)
    return { label: menuLabel ? t(menuLabel) : editor.commands.labelFor(rec), keys: key ? formatCanonicalShortcut(key) : '' }
  }
  const title = control.getAttribute('title') ?? control.id
  return { label: title.includes('.') ? t(title) : title, keys: '' }
}

/** The element a click on the row should press: a settings component's own trigger button, else the control. */
const pressTarget = (control: Element): HTMLElement =>
  (control.shadowRoot?.querySelector('.trigger') as HTMLElement | null) ?? (control as HTMLElement)

export interface ViewMenu {
  /** Open or close the menu; with no argument, toggle it. */
  toggle: (open?: boolean) => void
}

/**
 * Wire the View menu: `#view_menu_button` opens `#editor_panel` as a menu under it.
 * @param editor the editor
 */
export const initViewMenu = (editor: EditorInstance): ViewMenu => {
  const button = editor.$req('view_menu_button')
  const menu = editor.$req('editor_panel')
  const wrap = button.parentElement as HTMLElement

  /**
   * Give every control in the menu its row (extensions add theirs after start-up, so this runs on each open), and
   * write each row's name and key as they are now: the Hotkey Manager can change them.
   */
  const buildRows = (): void => {
    for (let row of Array.from(menu.children)) {
      if (!row.classList.contains('vm-row')) {
        const control = row
        row = document.createElement('div')
        row.className = 'vm-row'
        row.setAttribute('role', 'menuitem')
        menu.insertBefore(row, control)
        row.append(control, Object.assign(document.createElement('span'), { className: 'vm-label' }),
          Object.assign(document.createElement('kbd'), { className: 'vm-keys' }))
      }
      const [control, text, kbd] = row.children as unknown as HTMLElement[]
      const { label, keys } = rowText(editor, control)
      text.textContent = label
      kbd.textContent = keys
      kbd.hidden = !keys
    }
  }
  /** The settings popover open over the menu (`se-grid-settings`, `se-canvas-settings`), if one is. */
  const openPopover = (): (Element & { close: () => void }) | undefined =>
    Array.from(menu.querySelectorAll<HTMLElement & { isOpen?: boolean, close: () => void }>('.vm-row > :first-child'))
      .find((control) => control.isOpen)
  const toggle = (open?: boolean): void => {
    open ??= !wrap.classList.contains('open')
    if (open) buildRows()
    wrap.classList.toggle('open', open)
    button.setAttribute('aria-expanded', String(open))
    if (open) placeBelow(menu, button, editor.$svgEditor)
  }
  button.addEventListener('click', (e) => {
    e.stopPropagation()
    toggle()
  })
  menu.addEventListener('click', (e) => {
    const row = (e.target as Element).closest('.vm-row')
    // a press on the control itself is the control's own; on the rest of the row, press it
    if (!row || row.firstElementChild?.contains(e.target as Node)) return
    if (row.firstElementChild) pressTarget(row.firstElementChild).click()
  })
  const signal = editor.listenerAbort?.signal
  document.addEventListener('pointerdown', (e) => {
    const path = e.composedPath()
    // a colour dialog a control in the menu opened is part of using the menu: closing here would hide the popover it returns to
    const inside = path.includes(wrap) || path.some((n) => (n as Element).localName === 'se-color-dialog')
    if (wrap.classList.contains('open') && !inside) toggle(false)
  }, { capture: true, signal })
  const closeAndRefocus = escapeCloses(wrap, () => {
    toggle(false)
    button.focus()
  })
  // On the document: a press on a row leaves the focus on the editor, not in the menu. Escape closes one layer, the
  // popover over the menu before the menu, and the canvas must not also leave the tool.
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !wrap.classList.contains('open') || !ownsInput(editor, e.target)) return
    const popover = openPopover()
    if (!popover) return closeAndRefocus(e)
    e.preventDefault()
    e.stopPropagation()
    popover.close()
  }, { capture: true, signal })
  return { toggle }
}
