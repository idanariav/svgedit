// seClassSelect.ts — `<se-class-select>` — Class/style-preset picker for `#elem_class`: scope-filtered dropdown of saved classes + "+"/trash buttons + save/update popover (name, scope, attribute checklist, "Default for…
import { t } from '../locale.ts'
import { fetchSvgEl } from './svgIconLoader.ts'
import {
  getClass,
  getClassesForScope,
  saveClass,
  deleteClass,
  elementScope,
  attrCatalog,
  nextClassString,
  getDefaultClassForTag,
  setDefaultClassForTag
} from '../classLibrary.ts'
import { ownerEditor, requireOwnerEditor } from '../domScope.ts'

/**
 * Replacement for the old free-text class input. Presents the saved class
 * library as a dropdown (filtered to the selected element's scope), plus
 * buttons to save/update a class from the current object and to delete a class.
 * Picking a class stamps its captured attributes onto the selection
 * (`applyClass`) as a single undo step.
 */

const template = document.createElement('template')
template.innerHTML = `
<style>
:host { display: flex; flex-direction: column; min-width: 0; }
.top-label {
  display: none;
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: var(--muted, #6B7280);
  margin: 0 0 5px 2px;
  white-space: nowrap;
}
:host([label]) .top-label { display: block; }
.row { display: flex; align-items: center; gap: 6px; }
.field {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  height: 34px;
  background: var(--field-bg, #F7F8FA);
  border: 1px solid var(--field-border, #E2E5EA);
  border-radius: 8px;
  overflow: hidden;
  transition: border-color .12s, box-shadow .12s, background .12s;
}
.field:focus-within {
  border-color: var(--accent, #2962FF);
  background: var(--chrome-bg, #FFFFFF);
  box-shadow: 0 0 0 3px var(--accent-ring, rgba(41,98,255,0.16));
}
select {
  flex: 1;
  min-width: 0;
  background: transparent;
  color: var(--fg, #1B1F24);
  border: none;
  height: 32px;
  padding: 0 8px;
  font-size: 13px;
  font-weight: 500;
  font-family: var(--ui-font, inherit);
  appearance: none;
  outline: none;
  cursor: pointer;
}
.chev {
  width: 22px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--faint, #99A0AC);
  pointer-events: none;
}
.chev svg { width: 12px; height: 12px; display: block; }
.iconbtn {
  width: 34px;
  height: 34px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 1px solid var(--field-border, #E2E5EA);
  border-radius: 8px;
  background: var(--field-bg, #F7F8FA);
  color: var(--icon, #4B5563);
  cursor: pointer;
  transition: background .12s, border-color .12s, color .12s;
}
.iconbtn:hover {
  border-color: var(--accent-border, #C7D7FF);
  background: var(--icon-hover-bg, #EEF1F5);
  color: var(--icon-hover, #0F172A);
}
.iconbtn:disabled { opacity: 0.4; cursor: default; }
.iconbtn:disabled:hover {
  border-color: var(--field-border, #E2E5EA);
  background: var(--field-bg, #F7F8FA);
  color: var(--icon, #4B5563);
}
.iconbtn .ic { width: 16px; height: 16px; display: flex; align-items: center; justify-content: center; }
.iconbtn .ic svg, .iconbtn .ic img { width: 16px; height: 16px; display: block; }

.popover {
  position: fixed;
  flex-direction: column;
  gap: 10px;
  width: 250px;
  padding: 12px;
  background: var(--chrome-bg, #FFFFFF);
  border: 1px solid var(--chrome-border, #E6E8EC);
  border-radius: 10px;
  box-shadow: 0 4px 16px -2px rgba(0,0,0,0.12);
  z-index: 100;
}
.pop-title { font-size: 12px; font-weight: 700; color: var(--fg, #1B1F24); }
.lbl {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: var(--muted, #6B7280);
}
.lbl input, .lbl select {
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  text-transform: none;
  letter-spacing: 0;
  color: var(--fg, #1B1F24);
  background: var(--field-bg, #F7F8FA);
  border: 1px solid var(--field-border, #E2E5EA);
  border-radius: 7px;
  height: 30px;
  padding: 0 8px;
  outline: none;
}
.lbl input:focus, .lbl select:focus { border-color: var(--accent, #2962FF); }
.checklist {
  display: flex;
  flex-direction: column;
  gap: 2px;
  max-height: 200px;
  overflow: auto;
  border: 1px solid var(--field-border, #E2E5EA);
  border-radius: 7px;
  padding: 6px;
}
.checkrow {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--fg, #1B1F24);
  cursor: pointer;
  padding: 1px 2px;
}
.checkrow input { margin: 0; flex-shrink: 0; }
.checkrow .val {
  margin-left: auto;
  color: var(--muted, #6B7280);
  font-variant-numeric: tabular-nums;
  max-width: 95px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.actions { display: flex; gap: 6px; }
.actions button {
  flex: 1;
  padding: 7px 0;
  border-radius: 8px;
  font: inherit;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  transition: background .12s, border-color .12s, color .12s;
}
.cancel {
  border: 1px solid var(--field-border, #E2E5EA);
  background: var(--field-bg, #F7F8FA);
  color: var(--fg, #1B1F24);
}
.cancel:hover { background: var(--icon-hover-bg, #EEF1F5); }
.save {
  border: 1px solid var(--accent-border, #C7D7FF);
  background: var(--accent-soft, #E8EFFF);
  color: var(--accent, #2962FF);
}
.save:hover { border-color: var(--accent, #2962FF); }
</style>
<label class="top-label"></label>
<div class="row">
  <div class="field">
    <select></select>
    <span class="chev" aria-hidden="true">
      <svg viewBox="0 0 12 12" fill="none"><path d="M3 4.5 6 7.5 9 4.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
    </span>
  </div>
  <button class="iconbtn add" type="button" title="Save class from object"><span class="ic ic-add"></span></button>
  <button class="iconbtn del" type="button" title="Delete class" disabled><span class="ic ic-del"></span></button>
</div>
<div class="popover" role="dialog" aria-label="Save class" style="display:none">
  <div class="pop-title">Save class</div>
  <label class="lbl">Name<input class="cl-name" type="text" placeholder="e.g. title"></label>
  <label class="lbl">Scope
    <select class="cl-scope">
      <option value="text">Text</option>
      <option value="shape">Shape</option>
      <option value="any">Any</option>
    </select>
  </label>
  <div class="lbl">Attributes</div>
  <div class="checklist"></div>
  <label class="checkrow default-row">
    <input class="cl-default" type="checkbox">
    <span class="default-text"></span>
  </label>
  <div class="actions">
    <button class="cancel" type="button">Cancel</button>
    <button class="save" type="button">Save</button>
  </div>
</div>
`

/**
 * Set an attribute only if the new value differs from the current one,
 * recording the previous value into `oldAttrs` for undo. `value === null`
 * removes the attribute. Mirrors the helper used by ext-color-shift.
 */
const setAttrIfChanged = (elem: Element, attr: string, value: string | null, oldAttrs: Record<string, string>): void => {
  const current = elem.getAttribute(attr)
  const next = value === null ? null : String(value)
  if (current === next) return
  oldAttrs[attr] = current ?? ''
  if (next === null) elem.removeAttribute(attr)
  else elem.setAttribute(attr, next)
}

/** The user-facing (library) class token currently on an element. */
const currentUserClass = (elem: Element) =>
  (elem.getAttribute('class') || '')
    .split(/\s+/)
    .filter((tk: string) => tk && !tk.startsWith('se_'))
    .join(' ')

class SeClassSelect extends HTMLElement {
  _shadowRoot: ShadowRoot
  $label: HTMLLabelElement
  $add: HTMLButtonElement
  $del: HTMLButtonElement
  $row: HTMLDivElement
  $popover: HTMLDivElement
  $name: HTMLInputElement
  $scope: HTMLSelectElement
  $checklist: HTMLDivElement
  $default: HTMLInputElement
  $defaultText: HTMLSpanElement

  $select: HTMLSelectElement
  /** the selected element the control describes */ _elem: Element | null
  /** the preset the popover is editing */ _editingPreset: import('../classLibrary.ts').ClassPreset | null
  /** lowercase tag the "default for new objects" toggle refers to */ _defaultTag: string | null
  _globalAbort: AbortController | undefined

  constructor () {
    super()
    this.handleClose = this.handleClose.bind(this)
    this.handleKeyDown = this.handleKeyDown.bind(this)

    this._shadowRoot = this.attachShadow({ mode: 'open' })
    this._shadowRoot.append(template.content.cloneNode(true))

    this.$label = (this._shadowRoot.querySelector('.top-label') as HTMLLabelElement)
    this.$select = (this._shadowRoot.querySelector('.field select') as HTMLSelectElement)
    this.$add = (this._shadowRoot.querySelector('.add') as HTMLButtonElement)
    this.$del = (this._shadowRoot.querySelector('.del') as HTMLButtonElement)
    this.$row = (this._shadowRoot.querySelector('.row') as HTMLDivElement)
    this.$popover = (this._shadowRoot.querySelector('.popover') as HTMLDivElement)
    this.$name = (this._shadowRoot.querySelector('.cl-name') as HTMLInputElement)
    this.$scope = (this._shadowRoot.querySelector('.cl-scope') as HTMLSelectElement)
    this.$checklist = (this._shadowRoot.querySelector('.checklist') as HTMLDivElement)
    this.$default = (this._shadowRoot.querySelector('.cl-default') as HTMLInputElement)
    this.$defaultText = (this._shadowRoot.querySelector('.default-text') as HTMLSpanElement)
    this._elem = null
    this._editingPreset = null
    this._defaultTag = null

    this.$select.addEventListener('change', () => this.applyClass(this.$select.value))
    this.$add.addEventListener('click', e => {
      e.stopPropagation()
      this.openSave()
    })
    this.$del.addEventListener('click', e => {
      e.stopPropagation()
      this.deleteCurrent()
    })
    this.$scope.addEventListener('change', () =>
      this._renderChecklist(this.$scope.value, this._editingPreset)
    )
    ;(this._shadowRoot.querySelector('.cancel') as HTMLButtonElement).addEventListener('click', () => this.closeSave())
    ;(this._shadowRoot.querySelector('.save') as HTMLButtonElement).addEventListener('click', () => this.save())

    this.addEventListener('keydown', this.handleKeyDown)
  }

  disconnectedCallback () {
    this._globalAbort?.abort()
  }

  connectedCallback () {
    this._globalAbort = new AbortController()
    document.addEventListener('click', this.handleClose, { signal: this._globalAbort.signal })
    const label = this.getAttribute('label')
    if (label) this.$label.textContent = t(label)
    const title = this.getAttribute('title')
    if (title) this.$select.setAttribute('title', t(title))
    this._loadIcons()
  }

  async _loadIcons () {
    const imgPath = ownerEditor(this)?.configObj?.curConfig?.imgPath
    if (!imgPath) return
    const set = async (host: { replaceChildren: (arg0: SVGElement) => void; }, src: string) => {
      const svgEl = await fetchSvgEl(`${imgPath}/${src}`)
      if (svgEl) {
        svgEl.style.cssText = 'width:16px;height:16px;display:block;'
        host.replaceChildren(svgEl)
      }
    }
    set((this._shadowRoot.querySelector('.ic-add') as HTMLSpanElement), 'new.svg')
    set((this._shadowRoot.querySelector('.ic-del') as HTMLSpanElement), 'delete.svg')
  }

  /**
   * Rebuild the dropdown for the given element, filtered by its scope, and
   * select the element's current library class.
   */
  refresh (elem: Element | null): void {
    this._elem = elem?.parentNode ? elem : null
    if (!this._elem) return
    const scope = elementScope(this._elem)
    const presets = getClassesForScope(scope)
    const userClass = currentUserClass(this._elem)

    this.$select.replaceChildren()
    this.$select.append(this._option('', t('properties.class_none') || '(none)'))
    presets.forEach(p => this.$select.append(this._option(p.name, p.name)))
    if (userClass && !presets.some(p => p.name === userClass)) {
      this.$select.append(this._option(userClass, `(custom: ${userClass})`))
    }
    this.$select.value = userClass || ''
    this._updateDelState()
  }

  _option (value: string, text: string | null) {
    const opt = document.createElement('option')
    opt.value = value
    opt.textContent = text
    return opt
  }

  _updateDelState () {
    const name = this.$select.value
    this.$del.disabled = !(name && getClass(name))
  }

  /**
   * Stamp the named class (and its captured attributes) onto every selected
   * element as a single undo step. An empty name removes the library class
   * token without reverting any attributes.
   */
  applyClass (name: string): void {
    const svgCanvas = requireOwnerEditor(this).svgCanvas
    const elems = svgCanvas.getSelectedElements().filter(Boolean)
    if (!elems.length) return
    const preset = name ? getClass(name) : null
    const { BatchCommand, ChangeElementCommand } = svgCanvas.history
    const batch = new BatchCommand('Apply class')
    elems.forEach(elem => {
      const oldAttrs: Record<string, string> = {}
      setAttrIfChanged(elem, 'class', nextClassString(elem, name), oldAttrs)
      if (preset) {
        Object.entries(preset.attrs).forEach(([k, v]) =>
          setAttrIfChanged(elem, k, v, oldAttrs)
        )
        // Mirror the normal stroke-width path: paint the stroke beneath the
        // fill so it grows outward rather than inward (matters for text).
        if ('stroke-width' in preset.attrs) {
          setAttrIfChanged(elem, 'paint-order', 'stroke', oldAttrs)
        }
      }
      if (Object.keys(oldAttrs).length) {
        batch.addSubCommand(new ChangeElementCommand(elem, oldAttrs))
      }
      // A captured drop shadow / outline / glow can't be stamped as a flat attribute —
      // rebuild the per-element effect filter via the extension APIs, adding the
      // undo subcommands to this same batch. Both share one filter (fx-filter),
      // so order doesn't matter; each preserves the others' slices.
      const shadowApi = requireOwnerEditor(this).shadowApi
      if (preset?.shadow && shadowApi) {
        shadowApi.apply(elem, preset.shadow, batch)
      }
      const outlineApi = requireOwnerEditor(this).outlineApi
      if (preset?.outline && outlineApi) {
        outlineApi.apply(elem, preset.outline, batch)
      }
      const glowApi = requireOwnerEditor(this).glowApi
      if (preset?.glow && glowApi) {
        glowApi.apply(elem, preset.glow, batch)
      }
    })
    if (!batch.isEmpty()) svgCanvas.addCommandToHistory(batch)
    // A paint stack is rebuilt on one object at a time (its own undo step, after the attributes above).
    if (preset?.appearance && elems.length === 1) svgCanvas.paintLayers.applyAppearance(preset.appearance)
    // Refresh the panels so the stamped fill/size/etc. are reflected. These
    // also re-run refresh() on this control, keeping the dropdown in sync.
    requireOwnerEditor(this).topPanel.update()
    requireOwnerEditor(this).topPanel.updateContextPanel()
  }

  /* ── Save / update popover ─────────────────────────────────────── */

  get isOpen () {
    return this.$popover.style.display === 'flex'
  }

  openSave () {
    if (!this._elem) return
    const current = this.$select.value
    const editing = current ? getClass(current) : null
    this._editingPreset = editing ?? null
    const scope = editing?.scope ?? elementScope(this._elem)
    this.$name.value = editing?.name ?? currentUserClass(this._elem)
    this.$scope.value = scope
    this._renderChecklist(scope, editing)
    this._defaultTag = this._elem.tagName.toLowerCase()
    this.$defaultText.textContent = `Default for new ${this._defaultTag} objects`
    this.$default.checked = !!editing && getDefaultClassForTag(this._defaultTag) === editing.name
    this.$popover.style.display = 'flex'
    this.positionPopup()
    this.$name.focus()
  }

  closeSave () {
    this.$popover.style.display = 'none'
  }

  _renderChecklist (scope: string, editing: import('../classLibrary.ts').ClassPreset | null | undefined) {
    const elem = this._elem
    if (!elem) return
    this.$checklist.replaceChildren()
    attrCatalog((scope as 'text' | 'shape' | 'any')).forEach(attr => {
      const elemVal = elem.getAttribute(attr)
      const presetVal = editing?.attrs?.[attr]
      const hasVal = elemVal != null || presetVal != null
      const row = document.createElement('label')
      row.className = 'checkrow'
      const cb = document.createElement('input') as HTMLInputElement
      cb.type = 'checkbox'
      cb.dataset.attr = attr
      cb.checked = hasVal
      const nameEl = document.createElement('span')
      nameEl.textContent = attr
      const valEl = document.createElement('span')
      valEl.className = 'val'
      valEl.textContent = elemVal ?? presetVal ?? '—'
      row.append(cb, nameEl, valEl)
      this.$checklist.append(row)
    })

    // Drop shadow is captured as structured params, not a flat attribute, so it
    // gets a dedicated row — shown only when there is a shadow to capture (on
    // the element or already on the preset being edited).
    const shadowApi = requireOwnerEditor(this).shadowApi
    const elemShadow = shadowApi?.read(elem)
    const presetShadow = editing?.shadow
    const shadow = elemShadow || presetShadow
    if (shadow) {
      const row = document.createElement('label')
      row.className = 'checkrow'
      const cb = document.createElement('input') as HTMLInputElement
      cb.type = 'checkbox'
      cb.dataset.shadow = 'true'
      cb.checked = true
      const nameEl = document.createElement('span')
      nameEl.textContent = 'shadow'
      const valEl = document.createElement('span')
      valEl.className = 'val'
      valEl.textContent = `∠${shadow.angle} L${shadow.length}`
      row.append(cb, nameEl, valEl)
      this.$checklist.append(row)
    }

    // Outline is likewise captured as structured params, not a flat attribute.
    const outline = requireOwnerEditor(this).outlineApi?.read(elem) || editing?.outline
    if (outline) {
      const row = document.createElement('label')
      row.className = 'checkrow'
      const cb = document.createElement('input') as HTMLInputElement
      cb.type = 'checkbox'
      cb.dataset.outline = 'true'
      cb.checked = true
      const nameEl = document.createElement('span')
      nameEl.textContent = 'outline'
      const valEl = document.createElement('span')
      valEl.className = 'val'
      valEl.textContent = `O${outline.width}`
      row.append(cb, nameEl, valEl)
      this.$checklist.append(row)
    }

    // A paint stack (a second stroke, a halo, an aligned stroke) is captured whole: a graphic style.
    const appearance = requireOwnerEditor(this).svgCanvas.paintLayers.capture() || editing?.appearance
    if (appearance) {
      const row = document.createElement('label')
      row.className = 'checkrow'
      const cb = document.createElement('input') as HTMLInputElement
      cb.type = 'checkbox'
      cb.dataset.appearance = 'true'
      cb.checked = true
      const nameEl = document.createElement('span')
      nameEl.textContent = 'paint layers'
      const valEl = document.createElement('span')
      valEl.className = 'val'
      valEl.textContent = `${appearance.layers.length} + ${appearance.base.align}`
      row.append(cb, nameEl, valEl)
      this.$checklist.append(row)
    }

    // Glow (outer / inner) and feather are captured as structured params too.
    const glow = requireOwnerEditor(this).glowApi?.read(elem) || editing?.glow
    if (glow) {
      const row = document.createElement('label')
      row.className = 'checkrow'
      const cb = document.createElement('input') as HTMLInputElement
      cb.type = 'checkbox'
      cb.dataset.glow = 'true'
      cb.checked = true
      const nameEl = document.createElement('span')
      nameEl.textContent = 'glow'
      const valEl = document.createElement('span')
      valEl.className = 'val'
      valEl.textContent = [glow.outer && `out ${glow.outer.blur}`, glow.inner && `in ${glow.inner.blur}`, glow.feather && `feather ${glow.feather.radius}`].filter(Boolean).join(' · ')
      row.append(cb, nameEl, valEl)
      this.$checklist.append(row)
    }
  }

  save () {
    const name = this.$name.value.trim()
    if (!name) {
      this.$name.focus()
      return
    }
    const scope = this.$scope.value
    const elem = this._elem
    if (!elem) return
    const attrs: Record<string, string> = {}
    ;(this.$checklist.querySelectorAll('input[type=checkbox]') as NodeListOf<HTMLInputElement>).forEach(cb => {
      if (!cb.checked) return
      const attr = cb.dataset.attr
      if (!attr) return
      const v = elem.getAttribute(attr) ?? this._editingPreset?.attrs?.[attr]
      if (v != null) attrs[attr] = v
    })
    // Capture the drop shadow (structured params) when its row is checked,
    // reading live values off the element or falling back to the edited preset.
    const shadowCb = this.$checklist.querySelector('input[data-shadow]') as HTMLInputElement | null
    const shadow = shadowCb?.checked
      ? (requireOwnerEditor(this).shadowApi?.read(elem) || this._editingPreset?.shadow)
      : undefined
    // Capture the outline (structured params) when its row is checked.
    const outlineCb = this.$checklist.querySelector('input[data-outline]') as HTMLInputElement | null
    const outline = outlineCb?.checked
      ? (requireOwnerEditor(this).outlineApi?.read(elem) || this._editingPreset?.outline)
      : undefined
    // Capture the glow (structured params) when its row is checked.
    const glowCb = this.$checklist.querySelector('input[data-glow]') as HTMLInputElement | null
    const glow = glowCb?.checked
      ? (requireOwnerEditor(this).glowApi?.read(elem) || this._editingPreset?.glow)
      : undefined
    const appearanceCb = this.$checklist.querySelector('input[data-appearance]') as HTMLInputElement | null
    const appearance = appearanceCb?.checked
      ? (requireOwnerEditor(this).svgCanvas.paintLayers.capture() || this._editingPreset?.appearance)
      : undefined
    const existing = getClass(name)
    if (existing && this._editingPreset?.name !== name) {
      if (!window.confirm(`A class named "${name}" already exists. Overwrite it?`)) {
        return
      }
    }
    const preset: import('../classLibrary.ts').ClassPreset = { name, scope, attrs }
    if (shadow) preset.shadow = shadow
    if (outline) preset.outline = outline
    if (glow) preset.glow = glow
    if (appearance) preset.appearance = appearance
    saveClass(preset)
    // Persist the "default for new <tag> objects" toggle. Only clear the
    // existing default when it pointed at *this* preset (by its old name) —
    // otherwise leave an unrelated tag's default alone.
    const defaultTag = this._defaultTag
    const wasDefault = defaultTag && this._editingPreset &&
      getDefaultClassForTag(defaultTag) === this._editingPreset.name
    if (defaultTag && this.$default.checked) {
      setDefaultClassForTag(defaultTag, name)
    } else if (defaultTag && wasDefault) {
      setDefaultClassForTag(defaultTag, null)
    }
    this.closeSave()
    // Tag the source object with the new class (a no-op on its attributes) so
    // the dropdown reflects it and panels refresh.
    this.applyClass(name)
  }

  deleteCurrent () {
    const name = this.$select.value
    if (!name || !getClass(name)) return
    if (!window.confirm(`Delete class "${name}"?`)) return
    deleteClass(name)
    this.refresh(this._elem)
  }

  positionPopup () {
    const anchor = this.$row.getBoundingClientRect()
    const pop = this.$popover.getBoundingClientRect()
    const gap = 6
    let left = anchor.left
    if (left + pop.width > window.innerWidth - 8) {
      left = Math.max(8, window.innerWidth - pop.width - 8)
    }
    let top = anchor.bottom + gap
    if (top + pop.height > window.innerHeight - 8) {
      top = Math.max(8, anchor.top - pop.height - gap)
    }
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
      this.$popover.style.left = `${styleLeft}px`
      this.$popover.style.top = `${styleTop}px`
      const after = this.$popover.getBoundingClientRect()
      const dx = left - after.left
      const dy = top - after.top
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) break
      styleLeft += dx
      styleTop += dy
    }
  }

  handleClose (e: Event) {
    // Clicks anywhere inside this component retarget to the host (=== this).
    if (this.isOpen && e.target !== this) {
      this.closeSave()
    }
  }

  handleKeyDown (e: { key: string; }) {
    if (e.key === 'Escape' && this.isOpen) {
      this.closeSave()
    }
  }
}

customElements.define('se-class-select', SeClassSelect)

export default SeClassSelect
