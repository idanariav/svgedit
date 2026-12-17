/**
 * The History tab of the right panel: every state the drawing has been through, oldest first, with the one showing marked and
 * the ones an undo took back dimmed after it. A click (or Enter) on a row goes to that state in one move (`history_jump`).
 *
 * Row 0 is the drawing as it was when the history began; row `i + 1` is the drawing after step `i` (`undoMgr.getHistory()`), so
 * a row's index is exactly what `undoMgr.jumpTo(index)` takes. Rows are keyed by the step's serial number, so a step that
 * lands adds one row and the others keep their DOM. Nothing is drawn while the tab is hidden: it catches up when shown.
 *
 * VectorCraft's History panel (`crates/ui-egui/src/panels/history.rs`: `rows`, `names`, `steps_to`), MIT OR Apache-2.0.
 * @module historyPanel
 * @license MIT
 */

import { stepName } from '../historyLabels.ts'
import type { HistoryEntry } from '@svgedit/svgcanvas/svgcanvas.ts'

/** One row of the list: what it shows, before it is turned into DOM (a pure function of the history, so it is testable). */
export interface HistoryRow {
  /** the state the row goes to (`undoMgr.jumpTo`) */
  index: number
  /** the step's serial; 0 for the starting state */
  serial: number
  name: string
  /** the state the drawing is showing */
  current: boolean
  /** a step an undo took back (it can be redone) */
  redo: boolean
}

type Translate = (key: string, options?: Record<string, unknown>) => string

/** The rows of a history: the start, then each step; `pointer` is how many steps are applied. */
export const historyRows = (steps: readonly HistoryEntry[], pointer: number, t: Translate): HistoryRow[] => {
  const rows: HistoryRow[] = [{ index: 0, serial: 0, name: t('history.start'), current: pointer === 0, redo: false }]
  steps.forEach((step, i) => {
    rows.push({ index: i + 1, serial: step.serial, name: stepName(step.label, t), current: i + 1 === pointer, redo: i + 1 > pointer })
  })
  return rows
}

/** "12 steps · 3.4 MB" under the list. */
export const historySummary = (steps: number, bytes: number, t: Translate): string => {
  const count = t('history.steps_count', { count: steps })
  const mb = bytes / (1 << 20)
  return `${count} · ${mb < 0.1 ? '<0.1' : mb.toFixed(1)} MB`
}

const NO_REVISION = ''

export class HistoryPanel {
  editor: EditorInstance
  private list: HTMLElement | null = null
  private meta: HTMLElement | null = null
  private rowsBySerial = new Map<number, HTMLElement>()
  private shown = NO_REVISION
  private scheduled = false

  constructor (editor: EditorInstance) {
    this.editor = editor
  }

  private get t (): Translate {
    return (key, options) => String(this.editor.i18next.t(key, options))
  }

  /** Wire the list (rows are drawn on demand) and follow the history. */
  init (): void {
    this.list = this.editor.$id('history_list') as HTMLElement | null
    this.meta = this.editor.$id('history_meta') as HTMLElement | null
    if (!this.list) return
    this.list.addEventListener('click', (e) => {
      const row = (e.target as Element | null)?.closest<HTMLElement>('.history_row')
      if (row) this.jump(Number(row.dataset.index))
    })
    this.list.addEventListener('keydown', (e) => this.onKey(e))
    this.editor.svgCanvas.bind('historyChanged', () => this.schedule())
  }

  /** Whether the tab is showing (nothing is drawn while it is not). */
  private get visible (): boolean {
    return this.editor.rightPanel?.activeTab === 'history'
  }

  /** Several changes in one task (a command that records a step and refreshes) are one redraw. */
  private schedule (): void {
    if (this.scheduled || !this.visible) return
    this.scheduled = true
    queueMicrotask(() => {
      this.scheduled = false
      this.refresh()
    })
  }

  private jump (index: number): void {
    if (Number.isInteger(index)) this.editor.commands.tryRun('history_jump', { index }, 'panel')
  }

  /**
   * Arrow keys move the focus along the rows (roving tabindex), Enter or Space goes to the focused row's state. A key handled
   * here does not reach the editor's shortcuts (the arrow keys nudge the selection there).
   */
  private onKey (e: KeyboardEvent): void {
    const rows = Array.from(this.list?.querySelectorAll<HTMLElement>('.history_row') ?? [])
    const at = rows.indexOf(document.activeElement as HTMLElement)
    const handled = () => { e.preventDefault(); e.stopPropagation() }
    const move = (to: number) => {
      handled()
      rows[Math.max(0, Math.min(rows.length - 1, to))]?.focus()
    }
    switch (e.key) {
      case 'ArrowDown': return move(at + 1)
      case 'ArrowUp': return move(at - 1)
      case 'Home': return move(0)
      case 'End': return move(rows.length - 1)
      case 'Enter':
      case ' ':
        if (at >= 0) { handled(); this.jump(Number(rows[at].dataset.index)) }
        break
    }
  }

  /** Draw the rows if the history changed since they were drawn (always when `force`). */
  refresh (force = false): void {
    const list = this.list
    if (!list || !this.visible) return
    const { undoMgr } = this.editor.svgCanvas
    const revision = undoMgr.revision()
    if (!force && revision === this.shown) return
    this.shown = revision
    const { steps, pointer } = undoMgr.getHistory()
    const rows = historyRows(steps, pointer, this.t)
    const hadFocus = list.contains(document.activeElement)
    const keep = new Map<number, HTMLElement>()
    const frag = document.createDocumentFragment()
    for (const row of rows) {
      const li = this.rowsBySerial.get(row.serial) ?? this.makeRow()
      this.fill(li, row)
      keep.set(row.serial, li)
      frag.append(li)
    }
    this.rowsBySerial = keep
    list.replaceChildren(frag)
    const current = list.querySelector<HTMLElement>('.history_row.current')
    current?.scrollIntoView?.({ block: 'nearest' })
    if (hadFocus) current?.focus()
    if (this.meta) this.meta.textContent = steps.length ? historySummary(steps.length, undoMgr.getHistoryBytes(), this.t) : this.t('history.empty')
  }

  private makeRow (): HTMLElement {
    const li = document.createElement('li')
    li.className = 'history_row'
    li.setAttribute('role', 'option')
    li.title = this.t('history.jump_to')
    const name = document.createElement('span')
    name.className = 'history_name'
    li.append(name)
    return li
  }

  private fill (li: HTMLElement, row: HistoryRow): void {
    li.dataset.index = String(row.index)
    li.classList.toggle('current', row.current)
    li.classList.toggle('redo', row.redo)
    li.setAttribute('aria-selected', String(row.current))
    li.tabIndex = row.current ? 0 : -1
    const name = li.firstElementChild as HTMLElement
    if (name.textContent !== row.name) name.textContent = row.name
  }
}
