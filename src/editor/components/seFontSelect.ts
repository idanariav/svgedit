// seFontSelect.ts — `<se-font-select>` — Google-style font-family picker: themed popover with a search box and per-font previews (each option rendered in its own typeface)
import { closestRoot, ownerEditor } from '../domScope.ts'
/**
 * SeFontSelect — <se-font-select> web component.
 *
 * A Google-Fonts-style replacement for the plain font-family <se-select>. The
 * trigger shows the active font rendered in its own typeface; clicking it opens
 * a themed popover with a search box and a scrollable list where every font is
 * previewed in its own face, so you can see how it looks before choosing it.
 *
 * Drop-in compatible with the old <se-select> font dropdown:
 *   - `src`     attribute → toolbar icon (loaded via svgIconLoader)
 *   - `options` attribute → comma-separated locale keys (labels)
 *   - `values`  attribute → "::"-separated font-family values
 *   - `value`   get/set    → currently selected font-family
 *   - `addOption(value, text)` → inject a downloaded/custom font
 *   - `change` event { detail: { value } } → fired on pick
 *
 * @license MIT
 */

import { t } from '../locale.ts'
import { escapeCloses } from './popoverPlacement.ts'
import { fetchSvgEl } from './svgIconLoader.ts'
import { takeHostTitle } from './hostTitle.ts'

const SEARCH_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" width="13" height="13"><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-3.5-3.5"/></svg>'
const CHEVRON_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" width="12" height="12"><path d="M6 9l6 6 6-6"/></svg>'
const CHECK_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="14" height="14"><path d="M20 6L9 17l-5-5"/></svg>'

const CSS = `
:host { display: inline-flex; align-items: center; }

.wrap {
  display: inline-flex; align-items: center; gap: 5px;
  height: 36px; padding: 0 6px 0 8px;
  background: var(--group-bg, #F6F7F9);
  border: 1px solid var(--group-border, #E6E8EC);
  border-radius: 10px;
}
.icon-wrap {
  width: 18px; height: 18px; flex-shrink: 0;
  display: flex; align-items: center; justify-content: center;
  color: var(--icon, #4B5563);
}
.icon-wrap svg, .icon-wrap img { width: 18px; height: 18px; display: block; }

.trigger {
  appearance: none; cursor: pointer; font-family: var(--ui-font, inherit);
  display: inline-flex; align-items: center; gap: 6px;
  height: 26px; min-width: 124px; max-width: 168px; padding: 0 6px 0 9px;
  background: var(--field-bg, #FFFFFF);
  color: var(--fg, #1B1F24);
  border: 1px solid var(--field-border, #DDE1E7);
  border-radius: 7px;
  transition: border-color .12s, box-shadow .12s;
}
.trigger:hover { border-color: var(--accent-border, #C7D7FF); }
.trigger.is-open {
  border-color: var(--accent, #2962FF);
  box-shadow: 0 0 0 3px var(--cp-focus-ring, rgba(41,98,255,.18));
}
.trigger-label {
  flex: 1; min-width: 0; text-align: left;
  font-size: 13px; font-weight: 500; line-height: 1;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.trigger-chevron { color: var(--muted, #6B7280); display: flex; flex-shrink: 0; }

.fl-popover {
  position: fixed; z-index: 9999;
  width: 268px; max-height: 380px; box-sizing: border-box;
  background: var(--chrome-bg, #FFF);
  border: 1px solid var(--chrome-border, #E6E8EC);
  border-radius: 14px;
  box-shadow: 0 1px 2px rgba(0,0,0,.06), 0 20px 50px -10px rgba(0,0,0,.22);
  display: flex; flex-direction: column; overflow: hidden;
  font-family: var(--ui-font, system-ui, sans-serif);
}
.fl-head {
  display: flex; align-items: center;
  padding: 10px 12px;
  border-bottom: 1px solid var(--chrome-border, #E6E8EC);
  flex-shrink: 0;
}
.fl-search {
  flex: 1; display: inline-flex; align-items: center; gap: 6px;
  height: 30px; padding: 0 10px;
  background: var(--field-bg, #FFF); border: 1px solid var(--field-border, #DDE1E7);
  border-radius: 8px;
}
.fl-search-icon { color: var(--muted, #6B7280); display: flex; flex-shrink: 0; }
.fl-search input {
  flex: 1; border: none; background: transparent; outline: none;
  font-size: 12.5px; color: var(--fg, #1B1F24); font-family: inherit;
}
.fl-search input::placeholder { color: var(--muted, #6B7280); }

.fl-list { overflow-y: auto; padding: 6px; flex: 1; }
.fl-item {
  appearance: none; width: 100%; text-align: left; cursor: pointer;
  display: flex; align-items: center; gap: 10px;
  padding: 8px 10px; border: 1px solid transparent; border-radius: 9px;
  background: transparent; color: var(--fg, #1B1F24); font-family: inherit;
}
.fl-item:hover { background: var(--icon-hover-bg, #EEF1F5); }
.fl-item.is-active {
  background: var(--accent-soft, #E8EFFF);
  border-color: var(--accent-border, #C7D7FF);
}
.fl-item-preview {
  flex: 1; min-width: 0; font-size: 18px; line-height: 1.3;
  color: var(--fg, #1B1F24);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.fl-check { color: var(--accent, #2962FF); display: flex; flex-shrink: 0; visibility: hidden; }
.fl-item.is-active .fl-check { visibility: visible; }

.fl-empty { padding: 28px 16px; text-align: center; font-size: 12.5px; color: var(--muted, #6B7280); }
.trigger:focus-visible, .fl-item:focus-visible {
  outline: none; box-shadow: 0 0 0 3px var(--cp-focus-ring, rgba(41,98,255,.18));
}
`

export class SeFontSelect extends HTMLElement {
  _shadow: ShadowRoot
  _options: { value: string, label: string }[]
  _value: string
  _open: boolean
  _query: string
  _searchTimer: number | undefined

  _trigger: HTMLButtonElement
  _iconWrap: HTMLSpanElement
  _popover: HTMLDivElement
  _labels: string[] | undefined
  _values: string[] | undefined
  imgPath: string | undefined
  _outsideClick: ((e: Event) => void) | null = null
  _keyHandler: ((e: KeyboardEvent) => void) | null = null

  constructor () {
    super()
    this._shadow = this.attachShadow({ mode: 'open' })
    this._options = []
    this._value = ''
    this._open = false
    this._query = ''
  }

  static get observedAttributes () { return ['src', 'title', 'options', 'values'] }

  attributeChangedCallback (name: string, oldVal: string | null, newVal: string) {
    if (oldVal === newVal) return
    switch (name) {
      case 'src':
        this._loadIcon(newVal)
        break
      case 'title':
        if (!takeHostTitle(this, newVal)) this._trigger?.setAttribute('title', t(newVal))
        break
      case 'options':
        this._labels = newVal === '' ? [] : newVal.split(',').map((o: string) => t(o))
        this._rebuildOptions()
        break
      case 'values':
        this._values = newVal === '' ? [] : newVal.split('::')
        this._rebuildOptions()
        break
    }
  }

  connectedCallback () {
    // once: a move keeps the control as it is (a re-render would drop its state and leave listeners behind)
    if (this._trigger) return
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(CSS)
    this._shadow.adoptedStyleSheets = [sheet]
    this._shadow.innerHTML = `
      <div class="wrap">
        <span class="icon-wrap" aria-hidden="true"></span>
        <button class="trigger" type="button" aria-haspopup="listbox" aria-expanded="false">
          <span class="trigger-label"></span>
          <span class="trigger-chevron">${CHEVRON_ICON}</span>
        </button>
      </div>
      <div class="fl-popover" style="display:none" role="listbox" aria-label="Fonts"></div>
    `
    this._trigger = (this._shadow.querySelector('.trigger') as HTMLButtonElement)
    this._iconWrap = (this._shadow.querySelector('.icon-wrap') as HTMLSpanElement)
    this._popover = (this._shadow.querySelector('.fl-popover') as HTMLDivElement)
    this._trigger.addEventListener('click', e => { e.stopPropagation(); this._toggle() })

    if (this.getAttribute('src') && !this._iconWrap.firstChild) this._loadIcon(this.getAttribute('src'))
    if (this.getAttribute('title')) this._trigger.setAttribute('title', t((this.getAttribute('title') as string)))
    this._renderTrigger()
  }

  disconnectedCallback () { if (this._open) this._close() }

  /** Build the option list from parsed labels + values (paired by index). */
  _rebuildOptions () {
    if (!this._values) return
    this._options = this._values.map((value: string, i: number) => ({
      value,
      label: (this._labels && this._labels[i]) || value
    }))
    if (!this._value && this._options.length) this._value = this._options[0].value
    this._renderTrigger()
  }

  /** Append a custom font option if not already present. */
  addOption (value: string, text: string = value) {
    if (this._options.some(o => o.value === value)) return
    this._options.push({ value, label: text })
    if (this._open) this._renderItems()
  }

  get value () { return this._value }
  set value (v) {
    this._value = v == null ? '' : v
    this._renderTrigger()
    if (this._open) this._renderItems()
  }

  _labelFor (value: string) {
    return this._options.find(o => o.value === value)?.label || value || '—'
  }

  _renderTrigger () {
    if (!this._trigger) return
    const label = this._shadow.querySelector('.trigger-label') as HTMLSpanElement
    label.textContent = this._labelFor(this._value)
    label.style.fontFamily = this._value ? `'${this._value.replace(/'/g, '')}', sans-serif` : 'inherit'
  }

  _toggle () { this._open ? this._close() : this._openPopover() }

  _openPopover () {
    this._open = true
    this._query = ''
    this._syncTheme()
    this._trigger.classList.add('is-open')
    this._trigger.setAttribute('aria-expanded', 'true')
    this._renderList()
    this._popover.style.display = ''
    this._position()
    this._attachListeners()
    requestAnimationFrame(() => (this._shadow.querySelector('.fl-search input') as HTMLInputElement | null)?.focus())
  }

  _close () {
    this._open = false
    clearTimeout(this._searchTimer)
    this._trigger.classList.remove('is-open')
    this._trigger.setAttribute('aria-expanded', 'false')
    // Chromium keeps a field that was just hidden focused until the next frame: the next key would be typed into it
    const focused = this._shadow.activeElement as HTMLElement | null
    if (focused && this._popover.contains(focused)) focused.blur()
    this._popover.style.display = 'none'
    this._removeListeners()
  }

  _syncTheme () {
    const isDark = closestRoot(this).querySelector('.svg_editor')?.classList.contains('theme-dark')
    this.classList.toggle('theme-dark', !!isDark)
    this.classList.toggle('theme-light', !isDark)
  }

  _position () {
    const btn = this.getBoundingClientRect()
    const gap = 8
    // no taller than the roomier side of the trigger, so that the list never covers the button that opened it
    this._popover.style.maxHeight = ''
    const room = Math.max(window.innerHeight - btn.bottom, btn.top) - 2 * gap
    if (room > 0 && this._popover.getBoundingClientRect().height > room) this._popover.style.maxHeight = `${room}px`
    const rect = this._popover.getBoundingClientRect()
    let left = btn.left
    if (left + rect.width > window.innerWidth - gap) left = Math.max(gap, window.innerWidth - gap - rect.width)
    let top = btn.bottom + gap
    if (top + rect.height > window.innerHeight - gap) top = Math.max(gap, btn.top - gap - rect.height)
    top = Math.max(gap, top)
    // `left`/`top` are viewport coordinates, but a `position: fixed` element is
    // resolved against the nearest ancestor that establishes a containing block
    // (any transform/filter/contain/perspective/will-change). Embedders such as
    // Obsidian — or their themes — routinely set those on a pane, which would
    // otherwise fling this popover far off the trigger. Re-measure and correct by
    // the delta so it lands under the trigger regardless of the containing block.
    //
    // A single correction is exact when the containing block is only translated,
    // but a scaled ancestor (UI zoom, a `scale()` pane transform) makes one delta
    // over/undershoot. Iterate: the residual shrinks each pass and converges in a
    // couple of rounds, so cap the loop and bail once it's within a pixel.
    let styleLeft = left
    let styleTop = top
    for (let i = 0; i < 4; i++) {
      this._popover.style.left = `${styleLeft}px`
      this._popover.style.top = `${styleTop}px`
      const after = this._popover.getBoundingClientRect()
      const dx = left - after.left
      const dy = top - after.top
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) break
      styleLeft += dx
      styleTop += dy
    }
  }

  _visibleOptions () {
    const q = this._query.trim().toLowerCase()
    if (!q) return this._options
    return this._options.filter(o => o.label.toLowerCase().includes(q) || o.value.toLowerCase().includes(q))
  }

  /** Render the popover chrome (search box + list container) once on open. */
  _renderList () {
    this._popover.innerHTML = `
      <div class="fl-head">
        <div class="fl-search">
          <span class="fl-search-icon">${SEARCH_ICON}</span>
          <input type="text" placeholder="Search fonts…" value="${this._escAttr(this._query)}"
                 autocomplete="off" spellcheck="false" aria-label="Search fonts">
        </div>
      </div>
      <div class="fl-list" role="presentation"></div>
    `
    this._renderItems()

    const input = this._popover.querySelector('.fl-search input') as HTMLInputElement
    input?.addEventListener('input', () => {
      clearTimeout(this._searchTimer)
      this._searchTimer = setTimeout(() => {
        // Update only the list — re-rendering the whole popover would rebuild
        // the search input and reset the caret, reversing typed characters.
        this._query = input.value
        this._renderItems()
      }, 150)
    })
  }

  /** Build the filtered font list and bind its item clicks, leaving the search
   *  input untouched so typing isn't disrupted. */
  _renderItems () {
    const list = this._popover.querySelector('.fl-list')
    if (!list) return
    const opts = this._visibleOptions()
    list.innerHTML = opts.length
      ? opts.map(o => `
        <button class="fl-item${o.value === this._value ? ' is-active' : ''}" role="option"
                aria-selected="${o.value === this._value}" data-value="${this._escAttr(o.value)}">
          <span class="fl-item-preview" style="font-family:'${this._escAttr(o.value)}', sans-serif">${this._esc(o.label)}</span>
          <span class="fl-check">${CHECK_ICON}</span>
        </button>`).join('')
      : '<div class="fl-empty">No fonts found</div>'

    list.querySelectorAll('.fl-item[data-value]').forEach(btn => {
      btn.addEventListener('click', () => this._pick((btn as HTMLElement).dataset.value ?? ''))
    })
  }

  _pick (value: string) {
    this.value = value
    this.dispatchEvent(new CustomEvent('change', { detail: { value } }))
    this._close()
  }

  _attachListeners () {
    this._outsideClick = (e: Event) => {
      const path = e.composedPath()
      if (!path.includes(this)) this._close()
    }
    setTimeout(() => { if (this._outsideClick) document.addEventListener('click', this._outsideClick, true) }, 0)
    this._keyHandler = escapeCloses(this, () => this._close())
    document.addEventListener('keydown', this._keyHandler, true)
  }

  _removeListeners () {
    if (this._outsideClick) { document.removeEventListener('click', this._outsideClick, true); this._outsideClick = null }
    if (this._keyHandler) { document.removeEventListener('keydown', this._keyHandler, true); this._keyHandler = null }
  }

  async _loadIcon (src: string | null) {
    if (!src || !this._iconWrap) return
    this.imgPath = this.imgPath || ownerEditor(this)?.configObj?.curConfig?.imgPath
    if (!this.imgPath) return
    const url = `${this.imgPath}/${src}`
    const svgEl = await fetchSvgEl(url)
    if (svgEl) {
      this._iconWrap.replaceChildren(svgEl)
    } else {
      const img = document.createElement('img')
      img.src = url
      img.alt = 'icon'
      this._iconWrap.replaceChildren(img)
    }
  }

  _esc (s: string) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') }
  _escAttr (s: string) { return String(s).replace(/"/g, '&quot;').replace(/'/g, '&#39;') }
}

if (!customElements.get('se-font-select')) {
  customElements.define('se-font-select', SeFontSelect)
}
