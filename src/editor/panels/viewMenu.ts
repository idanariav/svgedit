/**
 * The top bar's View menu: one labelled "View ▾" button in place of a row of unlabelled view toggles. The toggles stay
 * the controls they were (`#editor_panel`'s children: frame, wireframe, grayscale, canvas settings, and what extensions
 * add there: grid, smart snapping, layer view), so their commands, pressed states and popovers are unchanged; the menu
 * lays each out as a row with its name and shortcut, and a click on the row presses the control.
 */
import { placeBelow } from '../components/popoverPlacement.ts'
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

  /** Give every control in the menu its row (extensions add theirs after start-up, so this runs on each open). */
  const buildRows = (): void => {
    for (const control of Array.from(menu.children)) {
      if (control.classList.contains('vm-row')) continue
      const row = document.createElement('div')
      row.className = 'vm-row'
      row.setAttribute('role', 'menuitem')
      menu.insertBefore(row, control)
      const { label, keys } = rowText(editor, control)
      const text = Object.assign(document.createElement('span'), { className: 'vm-label', textContent: label })
      row.append(control, text)
      if (keys) row.append(Object.assign(document.createElement('kbd'), { className: 'vm-keys', textContent: keys }))
    }
  }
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
  wrap.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && wrap.classList.contains('open')) {
      // closing the menu is all Escape does here: the canvas must not also leave the tool
      e.stopPropagation()
      toggle(false)
      button.focus()
    }
  })
  return { toggle }
}
