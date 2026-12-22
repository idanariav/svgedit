/**
 * toolHints.ts — the hint line: one quiet line at the bottom left of the canvas that says how the current tool is used
 * ("**Click** for a corner point · **Drag** for a smooth point …"), the keys and gestures in bold.
 *
 * The idea is VectorCraft's help bar (`crates/ui-egui/src/chrome/hints.rs`, MIT OR Apache-2.0). A hint belongs to a
 * canvas **mode**: a tool says how it is used when it registers its command (`registerModeCommand(…, { hint })`,
 * `leftPanel.addModeCommand`), or with `editor.toolHints.set(mode, hint)`; the editor's own modes are in
 * `BUILTIN_HINTS`. A hint is a locale key or plain text; `**…**` marks a key or gesture, and a chord in it
 * (`**Alt+Drag**`) names its modifiers as the menus do (⌥ on a Mac). A mode with no hint shows how to search every
 * command. The line hides while a tool shows its own hint pill (toolHint.ts), in the touch shells, and when the
 * `tool_hints` pref is off (the View menu's `view_tool_hints`).
 *
 * @module toolHints
 */
import { formatCanonicalShortcut } from './Hotkeys.ts'
import { t } from './locale.ts'

/** The editor's own modes; a tool added by an extension brings its hint with its command. */
export const BUILTIN_HINTS: Record<string, string> = {
  select: 'hints.select',
  fhpath: 'hints.fhpath',
  line: 'hints.line',
  path: 'hints.path',
  rect: 'hints.rect',
  square: 'hints.rect',
  ellipse: 'hints.ellipse',
  circle: 'hints.ellipse',
  text: 'hints.text',
  textedit: 'hints.textedit',
  pathedit: 'hints.pathedit',
  frame: 'hints.frame'
}

export interface HintSegment { text: string, key: boolean }

const MODIFIERS = new Set(['shift', 'alt', 'ctrl', 'meta', 'mod'])

/** A gesture as the menus name keys: the modifiers of a chord formatted for the platform, the action word kept. */
export const formatGesture = (gesture: string): string => {
  const parts = gesture.split('+')
  // a modifier on its own ("**Shift** makes a square") is named as in a chord
  if (parts.length < 2) return MODIFIERS.has(gesture.trim().toLowerCase()) ? formatCanonicalShortcut(gesture.trim().toLowerCase()) : gesture
  const action = parts.pop() as string
  const mods = formatCanonicalShortcut(parts.map((p) => p.trim().toLowerCase()).join('+'))
  // a Mac writes modifiers as glyphs with no separator ("⌥⇧"), so a space sets the action apart
  return /[⌘⌥⇧⌃]$/.test(mods) ? `${mods} ${action}` : `${mods}+${action}`
}

/** A hint's text cut at its `**` marks: every other segment is a key or gesture. */
export const hintSegments = (text: string): HintSegment[] =>
  text.split('**').map((s, i) => ({ text: i % 2 ? formatGesture(s) : s, key: i % 2 === 1 })).filter((s) => s.text !== '')

/** The hint line is on: the `tool_hints` pref, true unless set to 'false'. */
export const hintsOn = (editor: EditorInstance): boolean => String(editor.configObj.pref('tool_hints')) !== 'false'

export interface ToolHints {
  /** Give a mode its hint (a locale key or text). */
  set (mode: string, hint: string): void
  /** The hint of a mode, or undefined. */
  get (mode: string): string | undefined
  /** Draw the line for the current mode. */
  refresh (): void
  /** Say something on the line for a few seconds, whatever the `tool_hints` pref; the hint comes back after. */
  notice (text: string, ms?: number): void
  /** Show or hide the line (the `tool_hints` pref); the View menu's toggle follows. */
  toggle (on?: boolean): void
}

/**
 * Create the hint line in the editor root and keep it on the current mode.
 * @param editor the owning editor
 */
export const initToolHints = (editor: EditorInstance): ToolHints => {
  const hints = new Map<string, string>(Object.entries(BUILTIN_HINTS))
  const line = document.createElement('div')
  line.className = 'hint_line'
  line.setAttribute('role', 'status')
  line.setAttribute('data-canvas-overlay', 'bottom')
  editor.$svgEditor.append(line)

  const fallback = (): string => {
    const key = editor.hotkeys?.effectiveKeys('tool_command_search')[0]
    return key ? t('hints.search').replace('{{key}}', formatCanonicalShortcut(key)) : t('hints.search_menu')
  }
  let shownMode: string | null = null
  let noticeText: string | null = null
  let noticeTimer: ReturnType<typeof setTimeout> | undefined
  const refresh = (): void => {
    shownMode = editor.svgCanvas.getMode()
    if (noticeText !== null) {
      line.hidden = false
      line.textContent = noticeText
      return
    }
    const on = hintsOn(editor)
    const button = editor.$id('tool_hints_view') as (HTMLElement & { pressed?: boolean }) | null
    if (button) button.pressed = on
    line.hidden = !on
    if (!on) return
    const hint = hints.get(editor.svgCanvas.getMode())
    const text = hint ? t(hint) : fallback()
    line.replaceChildren(...hintSegments(text).map((seg) => {
      if (!seg.key) return document.createTextNode(seg.text)
      const b = document.createElement('b')
      b.textContent = seg.text
      return b
    }))
  }
  const { signal } = editor.listenerAbort
  document.addEventListener('modeChange', refresh, { signal })
  // node and text editing are entered without a modeChange (svgCanvas.setCurrentMode): look again, once a frame, after
  // what can start or end them, and draw only when the mode changed
  let frame = 0
  const check = (): void => {
    if (frame) return
    frame = requestAnimationFrame(() => {
      frame = 0
      if (editor.svgCanvas.getMode() !== shownMode) refresh()
    })
  }
  editor.svgCanvas.bind('selectedChanged', check)
  editor.commands.onRun(check)
  editor.$svgEditor.addEventListener('pointerup', check, { signal })
  editor.$svgEditor.addEventListener('keyup', check, { signal })
  const toggle = (on = !hintsOn(editor)): void => {
    editor.configObj.pref('tool_hints', on ? 'true' : 'false', true)
    refresh()
  }
  editor.commands.register({
    id: 'view_tool_hints',
    label: 'tools.tool_hints',
    group: 'View',
    pd: true,
    run: () => toggle()
  })
  return {
    toggle,
    set (mode, hint) {
      hints.set(mode, hint)
      if (editor.svgCanvas?.getMode() === mode) refresh()
    },
    get: (mode) => hints.get(mode),
    notice (text, ms = 8000) {
      clearTimeout(noticeTimer)
      noticeText = text
      refresh()
      noticeTimer = setTimeout(() => { noticeText = null; refresh() }, ms)
    },
    refresh
  }
}
