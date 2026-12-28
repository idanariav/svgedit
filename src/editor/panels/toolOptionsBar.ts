/**
 * The options bar of the current tool: a tray in the top panel (and, in tablet mode, a strip in the shell) drawn from the tool's `options()` descriptors
 * (`ToolDef.options` / `setOption`, core/tool-registry.js). A tool never builds UI of its own for these.
 *
 * The controls are kept while the set of visible options stays the same (so a field being typed in keeps its
 * focus); every refresh paints what the option says now onto the kept control (`paintControl`). A change goes to
 * `svgCanvas.setToolOption`, then the bar is read again, because one option may show or hide another.
 *
 * The bar never clips a control: a `detail` option always lives in the tray's "⋯" popover, and when the bar is too
 * narrow the controls move there by `rank`, lowest first (`foldOrder`). The top panel decides when its bar is too narrow
 * (`TopPanel` fits the whole bar, then calls `fitToolOptions`); the tablet strip measures itself.
 */
import { placeBelow } from '../components/popoverPlacement.ts'
import { t } from '../locale.ts'

type ToolOption = import('@svgedit/svgcanvas').ToolOption

/** The desktop top panel's tray, and the tablet shell's strip under its command bar. Each one that exists is filled. */
const TRAYS = ['tool_options_panel', 'ts_tool_options']

const DEFAULT_RANK = 5

/** The order in which the bar's controls move into the "⋯" popover as it narrows: lowest rank first, of equal ranks the later one. Details are not in it (they are always there). */
export const foldOrder = (options: ToolOption[]): string[] => options
  .map((o, i) => ({ id: o.id, rank: o.rank ?? DEFAULT_RANK, i, detail: o.detail }))
  .filter((o) => !o.detail)
  .sort((a, b) => a.rank - b.rank || b.i - a.i)
  .map((o) => o.id)

export const refreshToolOptions = (editor: EditorInstance): void => {
  const { $id, svgCanvas } = editor
  const options = svgCanvas.getToolOptions().filter((o) => !o.hidden)
  const signature = `${svgCanvas.getMode()}|${options.map((o) => `${o.id}:${o.type}:${o.type === 'button' ? o.label : ''}:${(o.choices ?? []).map((c) => c.value).join('/')}`).join(',')}`
  for (const id of TRAYS) {
    const tray = $id(id)
    if (tray && fillTray(editor, tray, options, signature)) {
      // rebuilt: lay it out again for its width
      if (id === 'tool_options_panel') editor.topPanel?.fitTopBar?.()
      else fitToolOptions(tray, () => tray.scrollWidth > tray.clientWidth + 1)
    }
  }
}

/** The tray's "⋯" button and its popover (made once per tray). */
const parts = (tray: HTMLElement): { more: HTMLButtonElement | null, pop: HTMLDivElement | null } => ({
  more: tray.querySelector(':scope > .tool-options-more'),
  pop: tray.querySelector(':scope > .tool-options-pop')
})

/** The tray's controls in their bar order, wherever they are now (inline or in the popover). */
const controlsOf = (tray: HTMLElement): HTMLElement[] => (Array.from(tray.querySelectorAll('[data-order]')) as HTMLElement[])
  .sort((a, b) => Number(a.dataset.order) - Number(b.dataset.order))

/** Put a control into `parent` at its place in bar order (before `end` when it is the last). */
const putInOrder = (parent: HTMLElement, c: HTMLElement, end: HTMLElement | null): void => {
  const after = Array.from(parent.children).find((el) => Number((el as HTMLElement).dataset.order) > Number(c.dataset.order))
  parent.insertBefore(c, after ?? end)
}

/**
 * Lay the tray out for its width: every control inline but the details, then, while `overflows()`, the next one in
 * `foldOrder` into the popover. The "⋯" button shows while the popover holds anything.
 * A control that has the focus stays where it is: moving a node takes the focus, and with it the keys being typed.
 */
export const fitToolOptions = (tray: HTMLElement, overflows: () => boolean): void => {
  const { more, pop } = parts(tray)
  if (!more || !pop) return
  const controls = controlsOf(tray).filter((c) => !c.contains(document.activeElement))
  for (const c of controls) putInOrder(c.dataset.detail ? pop : tray, c, c.dataset.detail ? null : more)
  more.hidden = !pop.childElementCount
  for (const id of (tray.dataset.foldOrder ?? '').split(',').filter(Boolean)) {
    if (!overflows()) break
    const c = controls.find((el) => el.dataset.option === id)
    if (!c) continue
    putInOrder(pop, c, null)
    more.hidden = false
  }
  if (more.hidden) setOpen(tray, false)
  else if (tray.classList.contains('options-open')) placeBelow(pop, more, tray.closest('.svg_editor'))
}

/** Every control back on the bar but the details (before the whole bar is measured again). */
export const unfoldToolOptions = (tray: HTMLElement): void => fitToolOptions(tray, () => false)

const setOpen = (tray: HTMLElement, open: boolean): void => {
  const { more, pop } = parts(tray)
  tray.classList.toggle('options-open', open)
  more?.setAttribute('aria-expanded', String(open))
  if (open && pop && more) placeBelow(pop, more, tray.closest('.svg_editor'))
}

/** The "⋯" button and popover, once per tray; outside presses and Escape close the popover. */
const ensureParts = (tray: HTMLElement): void => {
  if (parts(tray).more) return
  const more = document.createElement('button')
  more.type = 'button'
  more.className = 'tool-options-more'
  more.title = t('tools.more_options')
  more.setAttribute('aria-haspopup', 'true')
  // a rebuild makes new parts while the popover may be open
  more.setAttribute('aria-expanded', String(tray.classList.contains('options-open')))
  more.textContent = '⋯'
  more.hidden = true
  const pop = document.createElement('div')
  pop.className = 'tool-options-pop'
  more.addEventListener('click', () => setOpen(tray, !tray.classList.contains('options-open')))
  tray.append(more, pop)
  if (tray.dataset.escape) return // the tray outlives its parts
  tray.dataset.escape = '1'
  tray.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !tray.classList.contains('options-open')) return
    // the popover's own Escape: the editor's would leave the tool as well
    e.preventDefault()
    e.stopPropagation()
    setOpen(tray, false)
    parts(tray).more?.focus()
  })
}

/** Close a tray's popover on a press anywhere else (once per editor). */
const closeOnOutsidePress = (editor: EditorInstance): void => {
  const flag = editor as unknown as { toolOptionsOutside?: boolean }
  if (flag.toolOptionsOutside) return
  flag.toolOptionsOutside = true
  document.addEventListener('pointerdown', (e) => {
    for (const id of TRAYS) {
      const tray = editor.$id(id)
      if (tray?.classList.contains('options-open') && !e.composedPath().includes(tray)) setOpen(tray, false)
    }
  }, { signal: editor.listenerAbort?.signal, capture: true })
}

/**
 * @param options the visible options
 * @param signature changes when the set of controls has to be rebuilt
 * @returns whether the controls were rebuilt
 */
const fillTray = (editor: EditorInstance, tray: HTMLElement, options: ToolOption[], signature: string): boolean => {
  if (!options.length) {
    tray.style.display = 'none'
    tray.replaceChildren()
    tray.classList.remove('options-open')
    tray.dataset.signature = ''
    return false
  }
  let rebuilt = false
  if (tray.dataset.signature !== signature) {
    tray.replaceChildren(...options.map((o, i) => {
      const c = buildControl(editor, o)
      c.dataset.order = String(i)
      if (o.detail) c.dataset.detail = '1'
      return c
    }))
    ensureParts(tray)
    closeOnOutsidePress(editor)
    tray.dataset.foldOrder = foldOrder(options).join(',')
    tray.dataset.signature = signature
    rebuilt = true
  }
  tray.style.display = ''
  for (const o of options) {
    const control = tray.querySelector(`[data-option="${o.id}"]`) as HTMLInputElement | null
    if (control) paintControl(control, o)
  }
  if (rebuilt) unfoldToolOptions(tray) // details into the popover; the width is fitted by the caller
  return rebuilt
}

/** What the option says now, on its (possibly kept) control. */
const paintControl = (control: HTMLInputElement, o: ToolOption): void => {
  if (o.type === 'buttons') {
    o.choices?.forEach((c, i) => paintChoice((control.children[i] as HTMLButtonElement), c))
    return
  }
  if (o.title) control.setAttribute('title', o.title)
  if (o.type === 'button') return
  if (o.type === 'checkbox') {
    (control.querySelector('input') as HTMLInputElement).checked = Boolean(o.value)
    return
  }
  const value = String(o.value)
  const known = control.dataset.value
  control.dataset.value = value
  const focused = document.activeElement === control
  // Under the user's own edit, or with nothing changed, a focused field keeps its text (it may be half typed).
  if (focused && (control.dataset.sending || known === value)) return
  if (String(control.value) !== value) control.value = value
  // Changed from outside (another point picked on the canvas): this visit to the field is over, so that the next key
  // is the drawing's and the next edit its own undo step.
  if (focused) ((control.shadowRoot?.activeElement ?? control) as HTMLElement).blur()
}

const SVG_NS = 'http://www.w3.org/2000/svg'

/** A preset button: its preview (when it has one) and its label. */
const paintChoice = (btn: HTMLButtonElement, c: NonNullable<ToolOption['choices']>[number]): void => {
  const content: Node[] = []
  if (c.preview) {
    const svg = document.createElementNS(SVG_NS, 'svg')
    svg.setAttribute('viewBox', c.preview.viewBox)
    svg.setAttribute('class', 'tool-option-preview')
    svg.setAttribute('aria-hidden', 'true')
    const path = document.createElementNS(SVG_NS, 'path')
    path.setAttribute('d', c.preview.d)
    path.setAttribute('fill', 'currentColor')
    if (c.preview.opacity !== undefined) path.setAttribute('fill-opacity', String(c.preview.opacity))
    svg.append(path)
    content.push(svg)
  }
  if (c.label) {
    const text = document.createElement('span')
    text.className = 'tool-option-choice-label'
    text.textContent = c.label
    content.push(text)
  }
  btn.replaceChildren(...content)
  btn.classList.toggle('has-preview', Boolean(c.preview))
  btn.title = c.title ?? ''
  btn.dataset.state = c.state ?? ''
  btn.setAttribute('aria-pressed', String(c.state === 'active'))
  if (c.label) btn.removeAttribute('aria-label')
  else if (c.title) btn.setAttribute('aria-label', c.title)
}

const buildControl = (editor: EditorInstance, o: ToolOption): HTMLElement => {
  const { svgCanvas } = editor
  const send = (value: number | string | boolean, from?: HTMLElement) => {
    if (from) from.dataset.sending = '1'
    try {
      svgCanvas.setToolOption(o.id, value)
      refreshToolOptions(editor)
    } finally {
      delete from?.dataset.sending
    }
  }
  if (o.type === 'button') {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'tool-option-action'
    btn.dataset.option = o.id
    btn.textContent = o.label
    if (o.title) btn.title = o.title
    btn.addEventListener('click', () => send(true))
    return btn
  }
  if (o.type === 'buttons') {
    const row = document.createElement('div')
    row.className = 'tool-option-buttons'
    row.dataset.option = o.id
    row.setAttribute('role', 'group')
    row.setAttribute('aria-label', o.label)
    for (const c of o.choices ?? []) {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'tool-option-choice'
      paintChoice(btn, c)
      btn.addEventListener('click', () => send(c.value))
      btn.addEventListener('dblclick', () => send(`dblclick:${c.value}`))
      row.append(btn)
    }
    return row
  }
  if (o.type === 'checkbox') {
    const label = document.createElement('label')
    label.className = 'tool-option-check'
    label.dataset.option = o.id
    const input = document.createElement('input')
    input.type = 'checkbox'
    input.addEventListener('change', () => send(input.checked))
    label.append(input, ` ${o.label}`)
    if (o.title) label.title = o.title
    return label
  }
  if (o.type === 'select') {
    const select = document.createElement('se-select')
    select.dataset.option = o.id
    select.setAttribute('label', o.label)
    if (o.title) select.setAttribute('title', o.title)
    // Options go in once the element is upgraded, which is on insertion.
    queueMicrotask(() => {
      for (const c of o.choices ?? []) select.addOption(c.value, c.label)
      select.value = String(o.value)
    })
    select.addEventListener('change', (e) => send((e.target as HTMLInputElement).value, select))
    return select
  }
  const spin = document.createElement('se-spin-input')
  spin.dataset.option = o.id
  if (o.length) spin.setAttribute('length', '')
  spin.setAttribute('label', o.label)
  if (o.title) spin.setAttribute('title', o.title)
  for (const [attr, v] of ([['min', o.min], ['max', o.max], ['step', o.step], ['value', o.value]] as Array<[string, unknown]>)) {
    if (v !== undefined) spin.setAttribute(attr, String(v))
  }
  spin.addEventListener('change', (e) => {
    const n = parseFloat((e.target as HTMLInputElement).value)
    if (Number.isFinite(n)) send(n, spin)
  })
  // Left: what the tool took, not what was typed (it clamps a number to the option's limits).
  spin.addEventListener('focusout', () => {
    const now = svgCanvas.getToolOptions().find((x) => x.id === o.id)
    if (now) (spin as unknown as HTMLInputElement).value = String(now.value)
  })
  return spin
}
