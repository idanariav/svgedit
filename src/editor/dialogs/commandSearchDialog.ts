// commandSearchDialog.ts — `<se-command-search-dialog>` — command search: type to find a command by name or key and run it
import { buildCommandSearchCatalog, filterCommandCatalog, activateCommandSearchResult, FEATURE_PREFIX } from '../commandSearch.ts'
import { featureDocsUrl, openFeatureDocs } from '../featureHelp.ts'
import { formatHotkey } from '../Hotkeys.ts'
import commandSearchDialogHTML from './commandSearchDialog.html'
import { requireOwnerEditor } from '../domScope.ts'
import { syncDialogTheme } from '../themeUtil.ts'

const template = document.createElement('template')
template.innerHTML = commandSearchDialogHTML

const escapeHtml = (s: string) => String(s).replace(/[&<>"']/g, (c) => (
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as Record<string, string>)[c]
))

/**
 * Command Search popup. Live-filters every searchable action/setting
 * (`commandSearch.js`) by label; Enter/click activates the highlighted
 * result — running the action in place, or revealing the setting (switching
 * the Right Panel tab and/or opening its picker) when it's a value control.
 * A feature row shows where the feature lives; its "?" (or Shift+Enter)
 * opens the feature's docs page instead.
 * Opened via `open()` (bound to Ctrl/Cmd+K, see `Editor.js`, and to the
 * "Command search" Main Menu item).
 * @class SeCommandSearchDialog
 */
export class SeCommandSearchDialog extends HTMLElement {
  _shadowRoot: ShadowRoot
  $dialog: HTMLDialogElement
  $search: HTMLInputElement
  $list: HTMLDivElement
  $hint: HTMLSpanElement
  _flatIds: string[]
  _selectedIndex: number
  _query: string

  constructor () {
    super()
    this._shadowRoot = this.attachShadow({ mode: 'open' })
    this._shadowRoot.append(template.content.cloneNode(true))
    this.$dialog = (this._shadowRoot.querySelector('#cs_dialog') as HTMLDialogElement)
    this.$search = (this._shadowRoot.querySelector('#cs_search') as HTMLInputElement)
    this.$list = (this._shadowRoot.querySelector('#cs_list') as HTMLDivElement)
    this.$hint = (this._shadowRoot.querySelector('#cs_hint') as HTMLSpanElement)
    // Flat, in-render-order list of result ids, kept in sync with `_render()`
    // so arrow-key navigation can move a single index into it.
    this._flatIds = []
    this._selectedIndex = 0
    this._query = ''
  }

  init (i18next: import('i18next').i18n): void {
    this.$search.setAttribute('placeholder', i18next.t('command_search.search'))
    this.$dialog.setAttribute('aria-label', i18next.t('command_search.title'))
    this.$hint.textContent = i18next.t('command_search.hint')
  }

  connectedCallback () {
    this.$search.addEventListener('input', () => {
      this._query = this.$search.value
      this._selectedIndex = 0
      this._render()
    })
    this.$search.addEventListener('keydown', (e) => this._onKeyDown(e))
    this.$list.addEventListener('click', (e) => this._onListClick(e))
    // Native <dialog> closes on Escape by itself but not on a backdrop click.
    this.$dialog.addEventListener('click', (e) => {
      if (e.target === this.$dialog) this.close()
    })
  }

  /** Open the popup: reset query/selection, render, and focus the search field. */
  open () {
    this._query = ''
    this._selectedIndex = 0
    this.$search.value = ''
    this._render()
    syncDialogTheme(this)
    this.$dialog.showModal()
    requestAnimationFrame(() => this.$search.focus())
  }

  /** Close the popup. */
  close () {
    if (this.$dialog.open) this.$dialog.close()
  }

  _onKeyDown (e: KeyboardEvent) {
    if (!this._flatIds.length) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      this._selectedIndex = (this._selectedIndex + 1) % this._flatIds.length
      this._render()
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      this._selectedIndex = (this._selectedIndex - 1 + this._flatIds.length) % this._flatIds.length
      this._render()
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const id = this._flatIds[this._selectedIndex]
      if (e.shiftKey && id.startsWith(FEATURE_PREFIX)) this._openDocs(id)
      else this._activate(id)
    }
  }

  _onListClick (e: MouseEvent) {
    const row = (e.target as Element).closest('[data-id]')
    if (!row) return
    if ((e.target as Element).closest('.cs-docs')) {
      this._openDocs((row as HTMLElement).dataset.id ?? '')
      return
    }
    this._activate((row as HTMLElement).dataset.id ?? '')
  }

  _activate (id: string) {
    if (!id) return
    activateCommandSearchResult(requireOwnerEditor(this), id)
    this.close()
  }

  _openDocs (id: string) {
    if (openFeatureDocs(requireOwnerEditor(this), id.slice(FEATURE_PREFIX.length))) this.close()
  }

  /** Build the grouped, filtered result list and keep `_flatIds` in sync. */
  _render () {
    if (!requireOwnerEditor(this)) return
    const groups = filterCommandCatalog(buildCommandSearchCatalog(requireOwnerEditor(this)), this._query)

    this._flatIds = groups.flatMap((g) => g.actions.map((a) => a.id))
    if (this._selectedIndex >= this._flatIds.length) this._selectedIndex = 0

    if (!groups.length) {
      this.$list.innerHTML = `<div class="cs-empty">${escapeHtml(requireOwnerEditor(this).i18next.t('command_search.no_results'))}</div>`
      return
    }

    let flatIndex = 0
    this.$list.innerHTML = groups.map((g) => {
      const rows = g.actions.map((a) => {
        const row = this._rowHtml(a, flatIndex === this._selectedIndex)
        flatIndex += 1
        return row
      }).join('')
      return `<div class="cs-group-title">${escapeHtml(g.group)}</div>${rows}`
    }).join('')

    this.$list.querySelector('.cs-row.selected')?.scrollIntoView({ block: 'nearest' })
  }

  _rowHtml (a: { id: string, label: string }, selected: boolean): string {
    const editor = requireOwnerEditor(this)
    const key = editor.hotkeys?.effectiveKeys(a.id)?.[0]
    const docs = a.id.startsWith(FEATURE_PREFIX) && featureDocsUrl(editor, a.id.slice(FEATURE_PREFIX.length))
    const docsTitle = escapeHtml(editor.i18next.t('feature_help.docs_for', { name: a.label }))
    return `<div class="cs-row${selected ? ' selected' : ''}" data-id="${escapeHtml(a.id)}">` +
      `<span class="cs-label">${escapeHtml(a.label)}</span>` +
      (key ? `<span class="cs-shortcut">${escapeHtml(formatHotkey(key))}</span>` : '') +
      (docs ? `<button type="button" class="cs-docs" title="${docsTitle}" aria-label="${docsTitle}">?</button>` : '') +
      '</div>'
  }
}

// Register
customElements.define('se-command-search-dialog', SeCommandSearchDialog)
