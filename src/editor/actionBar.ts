/**
 * The action bar: a pill under the selection with its next likely steps (Group and Unite for two shapes, Ungroup for a
 * group, Edit points for a path…), so an action is found where the user is looking rather than in a panel section.
 * Every button runs a command. Its "…" menu adjusts it: which defaults show for this kind of selection, whether the
 * user's favorites (the right-click menu's actions) join them, and hiding the bar (`action_bar_toggle` brings it back).
 * What it offers is `actionBarModel.ts`; this file draws it, places it and keeps it current.
 */
import { t } from './locale.ts'
import { loadFavorites } from './favorites.ts'
import { getFavoriteMeta, isValueControl } from './favoriteActions.ts'
import { fetchSvgEl } from './components/svgIconLoader.ts'
import { formatCanonicalShortcut } from './Hotkeys.ts'
import {
  DEFAULT_ACTIONS, barItems, isHidden, parseSettings, placeBar, selectionKind, serializeSettings, withHidden,
  type ActionBarSettings, type Box, type SelectionKind
} from './actionBarModel.ts'

const PREF = 'action_bar'

/** The short label a default action shows on the bar (its command's label when the locale has none). */
const shortLabel = (editor: EditorInstance, id: string): string => {
  const key = `action_bar.labels.${id}`
  const label = t(key)
  if (label && label !== key) return label
  const rec = editor.commands.get(id)
  return rec ? editor.commands.labelFor(rec) : id
}

/**
 * The screen box of the selected elements and their selection handles (their union), or null when no element is
 * rendered. The handles count so the bar never covers one: a flipped selection has its rotate handle below it.
 */
const selectionBox = (elems: Element[], root: Element): Box | null => {
  if (!elems.some((el) => { const r = el.getBoundingClientRect(); return r.width || r.height })) return null
  const grips = [...root.querySelectorAll('[id^="selectorGrip_"]')]
  let box: Box | null = null
  for (const el of [...elems, ...grips]) {
    const r = el.getBoundingClientRect()
    if (!r.width && !r.height) continue
    box = box
      ? { left: Math.min(box.left, r.left), top: Math.min(box.top, r.top), right: Math.max(box.right, r.right), bottom: Math.max(box.bottom, r.bottom) }
      : { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
  }
  return box
}

/**
 * The part of the canvas the user sees: the workarea less the shell chrome that floats over it (an element marked
 * `data-canvas-overlay="top"` or `"bottom"`, such as the tablet shell's sheet and options strip) while it shows there.
 */
const visibleCanvas = (editor: EditorInstance): Box => {
  const r = editor.workarea.getBoundingClientRect()
  const view: Box = { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
  for (const o of editor.$svgEditor.querySelectorAll<HTMLElement>('[data-canvas-overlay]')) {
    const b = o.getBoundingClientRect()
    if (!b.width || !b.height || b.bottom <= view.top || b.top >= view.bottom || getComputedStyle(o).display === 'none') continue
    if (o.dataset.canvasOverlay === 'bottom') view.bottom = Math.min(view.bottom, b.top)
    else view.top = Math.max(view.top, b.bottom)
  }
  return view
}

export interface ActionBar {
  /** draw and place the bar for the current selection (on the next frame) */
  update (): void
  /** hide it until the next update (a gesture under way) */
  hide (): void
  readonly element: HTMLElement
}

/**
 * Build the bar in the editor root and keep it in step with the selection, the mode, the zoom and the scroll.
 * Called once, when every extension has registered its commands.
 */
export const initActionBar = (editor: EditorInstance): ActionBar => {
  const { svgCanvas } = editor
  const signal = editor.listenerAbort.signal
  const el = document.createElement('div')
  el.className = 'action_bar'
  el.setAttribute('role', 'toolbar')
  el.setAttribute('aria-label', t('action_bar.name'))
  const row = document.createElement('div')
  row.className = 'ab-row'
  const more = document.createElement('button')
  more.type = 'button'
  more.className = 'ab-more'
  more.title = t('action_bar.more')
  more.setAttribute('aria-haspopup', 'menu')
  more.textContent = '⋯'
  const menu = document.createElement('div')
  menu.className = 'ab-menu'
  menu.setAttribute('role', 'menu')
  el.append(row, more, menu)
  editor.$svgEditor.append(el)

  const settings = (): ActionBarSettings => parseSettings(editor.configObj.pref(PREF))
  const save = (s: ActionBarSettings): void => {
    editor.configObj.pref(PREF, serializeSettings(s), true)
    schedule()
  }

  const enabled = (id: string): boolean => {
    // the bar runs commands; a value control (a colour picker, stroke width) is a right-click-menu widget only
    if (isValueControl(id) || !editor.commands.get(id)) return false
    return editor.commands.isEnabled(id) === true
  }

  let kind: SelectionKind | null = null
  let shownKey = ''

  const icon = (host: HTMLElement, src: string | null): void => {
    if (!src) return
    fetchSvgEl(`${editor.configObj.curConfig.imgPath}/${src}`).then((svg) => { if (svg) host.replaceChildren(svg) }).catch(() => {})
  }

  const button = (id: string, withLabel: boolean): HTMLButtonElement => {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = withLabel ? 'ab-item' : 'ab-item ab-fav'
    b.dataset.command = id
    const meta = getFavoriteMeta(editor, id)
    const label = withLabel ? shortLabel(editor, id) : (meta?.label ?? id)
    const key = editor.hotkeys.effectiveKeys(id)[0]
    b.title = key ? `${label} (${formatCanonicalShortcut(key)})` : label
    const ic = document.createElement('span')
    ic.className = 'ab-icon'
    icon(ic, meta?.src ?? null)
    b.append(ic)
    if (withLabel) {
      const text = document.createElement('span')
      text.className = 'ab-label'
      text.textContent = label
      b.append(text)
    } else {
      b.setAttribute('aria-label', label)
    }
    return b
  }

  const closeMenu = (): void => {
    menu.classList.remove('open')
    more.setAttribute('aria-expanded', 'false')
  }

  /** The "…" menu for the current kind: its defaults as checkboxes, favorites on / off, edit favorites, reset, hide. */
  const buildMenu = (): void => {
    menu.replaceChildren()
    const s = settings()
    const heading = (text: string): void => {
      const h = document.createElement('div')
      h.className = 'ab-menu-heading'
      h.textContent = text
      menu.append(h)
    }
    const check = (label: string, on: boolean, change: (on: boolean) => void): void => {
      const l = document.createElement('label')
      l.className = 'ab-menu-check'
      l.setAttribute('role', 'menuitemcheckbox')
      l.setAttribute('aria-checked', String(on))
      const input = document.createElement('input')
      input.type = 'checkbox'
      input.checked = on
      input.addEventListener('change', () => { change(input.checked); buildMenu() })
      l.append(input, document.createTextNode(` ${label}`))
      menu.append(l)
    }
    const action = (label: string, run: () => void, title = ''): void => {
      const b = document.createElement('button')
      b.type = 'button'
      b.className = 'ab-menu-item'
      if (title) b.title = title
      b.setAttribute('role', 'menuitem')
      b.textContent = label
      b.addEventListener('click', () => { closeMenu(); run() })
      menu.append(b)
    }
    if (kind) {
      heading(t(`action_bar.kinds.${kind}`))
      for (const id of DEFAULT_ACTIONS[kind]) {
        if (!editor.commands.get(id)) continue
        check(shortLabel(editor, id), !isHidden(s, kind, id), (on) => save(withHidden(settings(), kind as SelectionKind, id, !on)))
      }
      menu.append(Object.assign(document.createElement('div'), { className: 'ab-menu-sep' }))
    }
    check(t('action_bar.show_favorites'), s.favorites, (on) => save({ ...settings(), favorites: on }))
    action(t('action_bar.edit_favorites'), () => editor.commands.tryRun('tool_favorites', {}, 'action_bar'))
    if (s.hidden.length) action(t('action_bar.reset'), () => save({ ...settings(), hidden: [] }))
    action(t('action_bar.hide'), () => editor.commands.tryRun('action_bar_toggle', {}, 'action_bar'), t('action_bar.hide_title'))
  }

  more.addEventListener('click', () => {
    const open = !menu.classList.contains('open')
    if (open) buildMenu()
    menu.classList.toggle('open', open)
    more.setAttribute('aria-expanded', String(open))
    // open towards the room: under the bar, or over it near the bottom of the view
    menu.classList.toggle('above', el.getBoundingClientRect().bottom + 260 > visibleCanvas(editor).bottom)
  })
  row.addEventListener('click', (e) => {
    const b = (e.target as Element).closest('button[data-command]') as HTMLButtonElement | null
    if (!b?.dataset.command) return
    editor.commands.tryRun(b.dataset.command, {}, 'action_bar')
    schedule()
  })
  document.addEventListener('pointerdown', (e) => {
    if (menu.classList.contains('open') && !el.contains(e.target as Node)) closeMenu()
  }, { signal, capture: true })
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { closeMenu(); more.focus() }
  })

  const hide = (): void => {
    el.classList.remove('visible')
    closeMenu()
    shownKey = ''
  }

  const render = (): void => {
    const s = settings()
    const elems = svgCanvas.getSelectedElements().filter((x): x is Element => !!x && !!x.parentNode)
    kind = selectionKind(elems)
    const mode = svgCanvas.getMode()
    if (!s.on || !kind || mode !== 'select' || editor.viewOnly || editor.$svgEditor.classList.contains('ui-mobile')) {
      hide()
      return
    }
    const items = barItems(kind, s, loadFavorites(), enabled)
    const key = `${kind}|${items.map((i) => i.source[0] + i.id).join(',')}`
    if (key !== shownKey) {
      const defaults = items.filter((i) => i.source === 'default').map((i) => button(i.id, true))
      const favs = items.filter((i) => i.source === 'favorite').map((i) => button(i.id, false))
      row.replaceChildren(...defaults)
      if (defaults.length && favs.length) row.append(Object.assign(document.createElement('span'), { className: 'ab-sep' }))
      row.append(...favs)
      shownKey = key
    }
    const box = selectionBox(elems, editor.workarea)
    if (!box) { hide(); return }
    el.classList.add('visible')
    const place = placeBar(box, visibleCanvas(editor), el.offsetWidth, el.offsetHeight)
    if (!place) { hide(); return }
    const { x, y } = place
    // the bar is a grid child pinned to the workarea cell's top-left: move it from there
    const cell = editor.workarea.getBoundingClientRect()
    el.style.transform = `translate(${Math.round(x - cell.left)}px, ${Math.round(y - cell.top)}px)`
  }

  let frame = 0
  const schedule = (): void => {
    if (frame) return
    frame = requestAnimationFrame(() => { frame = 0; render() })
  }

  svgCanvas.bind('selectedChanged', schedule)
  svgCanvas.bind('changed', schedule)
  svgCanvas.bind('documentChanged', schedule)
  svgCanvas.bind('zoomed', schedule)
  // a move, resize or rotate under way: out of the way until it ends (its `changed` brings the bar back)
  svgCanvas.bind('transition', hide)
  editor.commands.onRun(schedule)
  // another tool is armed: out of the way at once, or its first press can land on a button before the next frame
  document.addEventListener('modeChange', () => {
    if (svgCanvas.getMode() !== 'select') hide()
    schedule()
  }, { signal })
  editor.workarea.addEventListener('scroll', schedule, { signal, passive: true })
  editor.workarea.addEventListener('pointerdown', () => hide(), { signal })
  editor.workarea.addEventListener('pointerup', schedule, { signal })
  window.addEventListener('resize', schedule, { signal })
  // shell chrome over the canvas (the tablet sheet) slides in and out: place the bar again once it has moved
  editor.$svgEditor.addEventListener('transitionend', (e) => {
    if ((e.target as Element).closest?.('[data-canvas-overlay]')) schedule()
  }, { signal })

  editor.commands.register({
    id: 'action_bar_toggle',
    label: 'action_bar.toggle',
    group: 'View',
    run: () => save({ ...settings(), on: !settings().on })
  })

  schedule()
  return { update: schedule, hide, element: el }
}
