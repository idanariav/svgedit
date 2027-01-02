// TabletShell.ts — Tablet mode shell: builds the touch command bar + contextual bottom sheet, binds directly to the `selected`/`changed`/`zoomed` `svgCanvas` events (`svgCanvas.bind` is backed by a native…
import tabletShellHTML from './TabletShell.html'
import { SHAPE_TOOLS, TOOL_CATALOG } from '../toolCatalog.ts'
import { fetchSvgEl } from '../components/svgIconLoader.ts'
import PaintBox from '../components/PaintBox.ts'
import { gradientToCss, type PaletteEntry } from '../components/sePalette.ts'
import { selectionStrokeWidth } from './BottomPanel.ts'

/** A swatch's paint: `css` draws it, `color` is what the palette calls it (`#rrggbb`, `'none'` or `'gradient'`). */
type SheetPaint = { css: string, color: string }

/** The value every selected shape has, or null when they differ. */
const shared = <T>(values: T[], same: (a: T, b: T) => boolean = Object.is): T | null =>
  values.every((v) => same(v, values[0])) ? values[0] : null

/** `[mode, iconFile, label]` */
export type ToolEntry = [string, string, string]

// Command-bar tools, in order. `null` is a tray separator. Each entry is
// [mode, iconFile, label]; every mode already exists on the canvas (built-in or
// provided by a default extension). The Shape library and the Shapes flyout follow,
// then Text.
const TOOLS: Array<ToolEntry | null> = [
  ['select', 'select.svg', 'Select'],
  ['ext-panning', 'panning.svg', 'Pan'],
  null,
  ['fhpath', 'pencil.svg', 'Draw'],
  ['brush', 'brush.svg', 'Brush'],
  ['path', 'pen.svg', 'Pen'],
  ['curvature', 'curvature.svg', 'Curvature'],
  null
]

const SHAPES: ToolEntry[] = SHAPE_TOOLS.map((t) => [t.mode, t.icon, t.tablet])
const SHAPE_MODES = new Set(SHAPES.map((s) => s[0]))

// The "More tools" flyout: the editing tools that have no button of their own on the bar (`toolCatalog.ts` `more`). A
// tool is listed only when its command exists, so a build without that extension just has a shorter menu. Tools with an
// options bar on the desktop (Blend, Magic Wand) run on their defaults here, and Shift / Alt (the wand's add / subtract)
// are not available on touch.
const MORE_TOOLS: ToolEntry[] = TOOL_CATALOG.flatMap((c) => c.slots.flat())
  .filter((t) => t.more)
  .sort((a, b) => (a.more?.rank ?? 0) - (b.more?.rank ?? 0))
  .map((t) => [t.mode as string, t.icon as string, t.more?.label as string])
const MORE_MODES = new Set(MORE_TOOLS.map((t) => t[0]))
// Modes whose command an extension registers, so it may be missing: every tool here but the editor's own shapes.
const EXTENSION_MODES = new Set([...SHAPE_TOOLS.filter((t) => t.hint).map((t) => t.mode), ...MORE_MODES])

/**
 * The touch-first tablet shell: a slim command bar + a contextual bottom sheet
 * layered over the same `#workarea`. Every control resolves to an existing
 * `svgCanvas.*` / `editor.*` call — no engine changes. Shown only while
 * `.svg_editor` carries the `ui-tablet` class (see uiMode.js).
 */
class TabletShell {
  editor: EditorInstance
  currentShape: string
  toolBtns: Record<string, HTMLElement>
  selectedElems: Element[]
  _pop: (HTMLElement & { _anchor?: Node | null }) | null
  _onDoc: ((e: PointerEvent) => void) | null

  // Built by `init()`.
  shell: HTMLElement
  sheet: HTMLElement
  sheetRow: HTMLElement
  shapesBtn: HTMLButtonElement
  moreBtn: HTMLButtonElement
  bUndo: HTMLButtonElement
  bRedo: HTMLButtonElement
  zLabel: HTMLElement
  shapeLib: HTMLElement
  _swatches: { fill: HTMLElement, stroke: HTMLElement } | undefined
  _swSlider: HTMLElement | undefined
  _opSlider: HTMLElement | undefined
  /** the undo step of the slider drag under way */
  _slide: { commit: () => unknown } | null = null

  /** @param editor svgedit handler */
  constructor (editor: EditorInstance) {
    this.editor = editor
    this.currentShape = 'rect'
    this.toolBtns = {}
    this.selectedElems = []
    /** the open popover */
    this._pop = null
    this._onDoc = null
  }

  get svgCanvas () { return this.editor.svgCanvas }
  get imgPath () { return this.editor.configObj.curConfig.imgPath }

  init (): void {
    const { $req } = this.editor // container-scoped lookups (see EditorStartup constructor)
    const tpl = document.createElement('template')
    tpl.innerHTML = tabletShellHTML
    this.editor.$svgEditor.append(tpl.content.cloneNode(true))

    this.shell = (this.editor.$svgEditor.querySelector('.tablet-shell') as HTMLElement)
    this.sheet = $req('ts_sheet')
    this.sheetRow = $req('ts_sheet_row')

    this.buildToolgroup()
    this.buildRightControls()

    // Sheet close
    const close = this.makeBtn('cancel.svg', { cls: 'sm', tap: () => this.svgCanvas.clearSelection() })
    $req('ts_sheet_close').append(close)

    this.bindEvents()
    this.paintStyleDot()
    this.syncTools(this.svgCanvas.getMode())
  }

  /* ─────────────────── small DOM helpers ─────────────────── */

  async setIcon (elem: HTMLElement, iconFile: string) {
    const svg = await fetchSvgEl(`${this.imgPath}/${iconFile}`)
    if (svg) { elem.replaceChildren(svg) }
  }

  el (tag: string, cls?: string | null | undefined, html?: string | null | undefined): HTMLElement {
    const e = document.createElement(tag)
    if (cls) e.className = cls
    if (html != null) e.innerHTML = html
    return e
  }

  makeBtn (iconFile: string, { cls, title, tap }: { cls?: string, title?: string, tap?: (b: HTMLButtonElement, e: Event) => void } = {}): HTMLButtonElement {
    const b = this.el('button', 'tbtn' + (cls ? ' ' + cls : '')) as HTMLButtonElement
    b.type = 'button'
    if (title) b.title = title
    if (iconFile) this.setIcon(b, iconFile)
    if (tap) b.addEventListener('click', (e) => { e.stopPropagation(); tap(b, e) })
    return b
  }

  /* ─────────────────── command bar ─────────────────── */

  buildToolgroup () {
    const { $req } = this.editor // container-scoped lookups (see EditorStartup constructor)
    const tg = $req('ts_toolgroup')
    const sep = () => tg.append(this.el('div', 'ts-sep'))

    TOOLS.forEach((t) => {
      if (!t) { sep(); return }
      const [mode, icon, label] = t
      const b = this.makeBtn(icon, { title: label, tap: () => this.selectTool(mode) })
      b.classList.add('ts-tool-' + mode)
      this.toolBtns[mode] = b
      tg.append(b)
    })

    // Shape library — reuse the real <se-shape-library> component. ext-shapes
    // handles its `shape-insert` event via a document-level listener (decoupled
    // from the desktop #tool_shapelib element), so this instance drives the same
    // insertion flow. Picking arms the 'shapelib' mode; the user then drags to
    // place the shape on the canvas, exactly like desktop.
    const extPath = this.editor.configObj.curConfig.extPath
    this.shapeLib = document.createElement('se-shape-library')
    this.shapeLib.setAttribute('title', 'Shape library')
    this.shapeLib.setAttribute('lib', `${extPath}/ext-shapes/shapelib/`)
    this.shapeLib.setAttribute('src', 'shapelib.svg')
    tg.append(this.shapeLib)

    // Combined shape selector (rect / square / ellipse / circle / star / polygon)
    this.shapesBtn = this.makeBtn(this.shapeIcon(), { title: 'Shapes' })
    this.shapesBtn.classList.add('has-caret')
    this.shapesBtn.addEventListener('click', (e: { stopPropagation: () => void; }) => {
      e.stopPropagation()
      const row = this.el('div', 'ts-grid')
      this.available(SHAPES).forEach(([mode, icon, label]) => {
        const b = this.makeBtn(icon, {
          title: label,
          tap: () => {
            this.currentShape = mode
            this.setIcon(this.shapesBtn, icon)
            this.svgCanvas.setMode(mode)
            this.closePop()
          }
        })
        if (this.svgCanvas.getMode() === mode) b.classList.add('is-active')
        row.append(b)
      })
      this.popover(this.shapesBtn, row, { title: 'Shapes', place: 'bottom' })
    })
    tg.append(this.shapesBtn)

    tg.append(this.makeBtn('text.svg', {
      title: 'Text', tap: () => this.svgCanvas.setMode('text')
    }))
    this.toolBtns.text = (tg.lastChild as HTMLElement)
    sep()
    const cut = this.makeBtn('cutter.svg', { title: 'Cutter', tap: () => this.svgCanvas.setMode('cutter') })
    this.toolBtns.cutter = cut
    tg.append(cut)

    // More tools: Shaper, Smooth, Width, Blend, Distort, Gradient, Corners, Measure, Magic Wand
    this.moreBtn = this.makeBtn('more_tools.svg', { title: 'More tools' })
    this.moreBtn.classList.add('has-caret')
    this.moreBtn.addEventListener('click', (e: { stopPropagation: () => void; }) => {
      e.stopPropagation()
      const mode = this.svgCanvas.getMode()
      const tools = this.available(MORE_TOOLS)
      const menu = this.menuList(tools.map(([m, icon, label]) => ([icon, label, () => this.editor.commands.tryRun(`tool_${m}`, {}, 'tablet')] as [string, string, () => void])))
      menu.classList.add('menu-2col')
      tools.forEach(([m], i) => menu.children[i].classList.toggle('is-active', m === mode))
      this.popover(this.moreBtn, menu, { title: 'More tools', place: 'bottom' })
    })
    tg.append(this.moreBtn)
  }

  /**
   * The entries whose `tool_<mode>` command exists (their extension is loaded).
 * @param list `[mode, iconFile, label]`
   */
  available (list: Array<[string, string, string]>): Array<[string, string, string]> {
    return list.filter(([mode]) => !EXTENSION_MODES.has(mode) || this.editor.commands.get(`tool_${mode}`))
  }

  // Activate a command-bar tool.
  selectTool (mode: string) {
    this.svgCanvas.setMode(mode)
  }

  shapeIcon () {
    return (SHAPES.find((s) => s[0] === this.currentShape) || SHAPES[0])[1]
  }

  buildRightControls () {
    const { $req } = this.editor // container-scoped lookups (see EditorStartup constructor)
    // Default-style chip — pick stroke/fill/width before drawing
    $req('ts_stylechip').addEventListener('click', (e: { stopPropagation: () => void; }) => {
      e.stopPropagation()
      const box = this.el('div')
      box.append(this.el('div', 'sec-label', 'Stroke'),
        this.swatchRow(this.svgCanvas.getColor('stroke'), (c) => { this.pick('stroke', c); this.paintStyleDot() }))
      const fill = this.el('div'); fill.style.marginTop = '14px'
      fill.append(this.el('div', 'sec-label', 'Fill'),
        this.swatchRow(this.svgCanvas.getColor('fill'), (c) => this.pick('fill', c)))
      const wd = this.el('div'); wd.style.marginTop = '16px'
      wd.append(this.slider('Width', 0, 24, Number(this.svgCanvas.getStrokeWidth() || 0), (n) => this.svgCanvas.setStrokeWidth(n)))
      box.append(fill, wd)
      this.popover($req('ts_stylechip'), box, { place: 'bottom' })
    })

    // Zoom − % +
    this.zLabel = this.el('span', 'ts-zlabel', '100%')
    $req('ts_zoom').append(
      this.makeBtn('', { cls: 'sm', title: 'Zoom out', tap: () => this.stepZoom(-25) }),
      this.zLabel,
      this.makeBtn('', { cls: 'sm', title: 'Zoom in', tap: () => this.stepZoom(25) })
    )
    ;($req('ts_zoom').firstChild as ChildNode).textContent = '−'
    ;($req('ts_zoom').lastChild as ChildNode).textContent = '+'
    this.syncZoom()

    // Undo / redo
    this.bUndo = this.makeBtn('undo.svg', { cls: 'sm', title: 'Undo', tap: () => this.run('tool_undo') })
    this.bRedo = this.makeBtn('redo.svg', { cls: 'sm', title: 'Redo', tap: () => this.run('tool_redo') })
    $req('ts_hist').append(this.bUndo, this.bRedo)
    this.syncHistory()

    // Done — clear selection (collapses sheet)
    $req('ts_done').addEventListener('click', () => this.svgCanvas.clearSelection())
  }

  stepZoom (delta: number) {
    const cur = Math.round(this.svgCanvas.getZoom() * 100)
    // stays within 10%–1000%, but a zoom already outside (a fit) is never stepped the wrong way
    const next = delta > 0 ? Math.max(cur, Math.min(1000, cur + delta)) : Math.min(cur, Math.max(10, cur + delta))
    this.editor.bottomPanel.changeZoom(next)
  }

  /** Run a registry command, then refresh the history buttons. */
  run (id: string) {
    this.editor.commands.tryRun(id, {}, 'tablet')
    this.syncHistory()
  }

  /* ─────────────────── color popovers ─────────────────── */

  /** @param css a colour, a CSS gradient or `'none'` */
  swatchEl (css: string) {
    const s = this.el('div', 'swatch')
    this.drawSwatch(s, css)
    return s
  }

  /** @param css as `swatchEl`, or null for a selection with no one paint to show */
  drawSwatch (s: HTMLElement, css: string | null) {
    s.classList.toggle('none', css === 'none')
    s.classList.toggle('mixed', css === null)
    s.style.background = css === null || css === 'none' ? '' : css
  }

  /** What `elem` is painted with, read from the element as the desktop pickers do. */
  paintOf (elem: Element, type: 'fill' | 'stroke'): SheetPaint | null {
    const paint = PaintBox.read(this.svgCanvas, elem, type)
    if (!paint) return null
    if (paint.type === 'linearGradient' || paint.type === 'radialGradient') {
      const css = gradientToCss(paint[paint.type] as Element)
      return css ? { css, color: 'gradient' } : null
    }
    if (paint.type === 'pattern') return null
    const color = paint.solidColor && paint.solidColor !== 'none' ? '#' + paint.solidColor : 'none'
    return { css: color, color }
  }

  /** The selection's own values (not the canvas's defaults for the next shape); null where its shapes differ. */
  sheetValues () {
    const elems = this.selectedElems
    const paint = (type: 'fill' | 'stroke') => shared(elems.map((e) => this.paintOf(e, type)), (a, b) => a?.css === b?.css)
    return {
      fill: paint('fill'),
      stroke: paint('stroke'),
      // '' is a group of mixed widths
      width: shared(elems.map(selectionStrokeWidth)) || null,
      opacity: shared(elems.map((e) => Math.round(this.svgCanvas.getDrawnOpacity(e) * 100)))
    }
  }

  /** Apply a swatch the way the bottom palette does (it also keeps the hidden Fill / Stroke pickers in step). */
  pick (type: 'fill' | 'stroke', entry: PaletteEntry) {
    this.editor.bottomPanel.applyPalettePick(type, entry.color, entry.paint, entry.slot)
  }

  /**
   * The user's palette (the bottom panel's `<se-palette>`, customised swatches included) + a "More…" entry that
   * opens the full seColorPicker.
 * @param type set to offer the "More…" entry
   */
  swatchRow (current: string, onPick: (entry: PaletteEntry) => void, type?: 'fill' | 'stroke'): HTMLElement {
    const { $req } = this.editor // container-scoped lookups (see EditorStartup constructor)
    const row = this.el('div', 'swrow')
    $req('palette').entries().forEach((entry) => {
      const s = this.swatchEl(entry.css)
      if (entry.color.toLowerCase() === current?.toLowerCase()) s.classList.add('is-on')
      s.addEventListener('click', () => {
        row.querySelectorAll('.swatch').forEach((x) => x.classList.remove('is-on'))
        s.classList.add('is-on')
        onPick(entry)
      })
      row.append(s)
    })
    if (type) {
      const more = this.el('button', 'menu-item') as HTMLButtonElement
      more.type = 'button'
      more.style.cssText = 'width:100%;justify-content:center;margin-top:8px'
      more.textContent = 'More…'
      more.addEventListener('click', (e: { stopPropagation: () => void; }) => {
        e.stopPropagation()
        // Reuse the existing (hidden) desktop picker — its `change` listener in
        // BottomPanel applies the paint to the selection. Dialog appends to body.
        $req(type === 'fill' ? 'fill_color' : 'stroke_color').openColorDialog()
        this.closePop()
      })
      const wrap = this.el('div')
      wrap.append(row, more)
      return wrap
    }
    return row
  }

  /* ─────────────────── slider ─────────────────── */

  slider (label: string, min: number, max: number, val: number, onInput: (value: number) => void, unit: string = ''): HTMLElement {
    const wrap = this.el('div', 'slider-row')
    const input = this.el('input', 'te-range') as HTMLInputElement
    input.type = 'range'; input.min = String(min); input.max = String(max); input.value = String(val)
    const v = this.el('span', 'val', val + unit)
    // The whole drag is one undo step, as a scrub of a desktop field is. `change` does not fire for a drag that ends on
    // the value it began with, so the release itself ends the step too.
    input.addEventListener('input', () => {
      this._slide ??= this.svgCanvas.beginTransaction('Change value', { onAbort: () => { this._slide = null } })
      v.textContent = input.value + unit
      onInput(+input.value)
    })
    ;['change', 'pointerup', 'pointercancel', 'blur'].forEach((type) => input.addEventListener(type, () => this.endSlide()))
    wrap.append(this.el('span', 'lab', label), input, v)
    return wrap
  }

  endSlide () {
    this._slide?.commit()
    this._slide = null
  }

  /* ─────────────────── bottom sheet ─────────────────── */

  col (label: string | null | undefined, body: string | Node) {
    const c = this.el('div', 'sheet-col')
    c.append(this.el('div', 'sec-label', label), body)
    return c
  }

  colorCol (label: string, type: 'fill' | 'stroke') {
    const sw = this.swatchEl('none')
    sw.style.cursor = 'pointer'
    sw.addEventListener('click', (e: { stopPropagation: () => void; }) => {
      e.stopPropagation()
      this.popover(sw, this.swatchRow(this.sheetValues()[type]?.color ?? '', (c) => {
        this.pick(type, c)
        this.syncSheetValues()
        this.closePop()
      }, type), { title: label, place: 'top' })
    })
    return { col: this.col(label, sw), sw }
  }

  buildSheet () {
    const { $req } = this.editor // container-scoped lookups (see EditorStartup constructor)
    const row = this.sheetRow
    row.replaceChildren()
    const elem = this.selectedElems[0]
    if (!elem) return
    $req('ts_sheet_kind').textContent = (elem.tagName || 'shape').toLowerCase()

    const fill = this.colorCol('Fill', 'fill')
    const stroke = this.colorCol('Stroke', 'stroke')
    this._swatches = { fill: fill.sw, stroke: stroke.sw }
    row.append(fill.col, stroke.col)
    row.append(this.el('div', 'sheet-sep'))

    const sliders = this.el('div')
    sliders.style.cssText = 'display:flex;flex-direction:column;gap:12px'
    const swS = this.slider('Width', 0, 24, 0, (n) => this.svgCanvas.setStrokeWidth(n)); swS.classList.add('slider-mini')
    const opS = this.slider('Opacity', 0, 100, 100, (n: number) => this.svgCanvas.setOpacity(n / 100), '%'); opS.classList.add('slider-mini')
    this._swSlider = swS; this._opSlider = opS
    sliders.append(swS, opS)
    row.append(this.col('Stroke & opacity', sliders))
    row.append(this.el('div', 'sheet-sep'))

    // Arrange: Align ▾ · Layer ▾ · Flip H/V
    const alignBtn = this.makeBtn('align_center.svg', { cls: 'sm', title: 'Align to page' })
    alignBtn.classList.add('has-caret')
    alignBtn.addEventListener('click', (e: { stopPropagation: () => void; }) => {
      e.stopPropagation()
      const g = this.el('div')
      g.style.cssText = 'display:grid;grid-template-columns:repeat(3,46px);gap:4px'
      ;[['align_left.svg', 'l'], ['align_center.svg', 'c'], ['align_right.svg', 'r'],
        ['align_top.svg', 't'], ['align_middle.svg', 'm'], ['align_bottom.svg', 'b']]
        .forEach(([icon, pos]) => g.append(this.makeBtn(icon, {
          cls: 'sm', tap: () => { this.svgCanvas.alignSelectedElements(pos, 'page'); this.closePop() }
        })))
      this.popover(alignBtn, g, { title: 'Align to page', place: 'top' })
    })

    const layerBtn = this.makeBtn('move_top.svg', { cls: 'sm', title: 'Layer order' })
    layerBtn.classList.add('has-caret')
    layerBtn.addEventListener('click', (e: { stopPropagation: () => void; }) => {
      e.stopPropagation()
      this.popover(layerBtn, this.menuList([
        ['move_top.svg', 'Bring to Front', () => this.svgCanvas.moveToTopSelectedElement()],
        ['move_forward.svg', 'Bring Forward', () => this.editor.moveUpDownSelected('Up')],
        ['move_backwards.svg', 'Send Backward', () => this.editor.moveUpDownSelected('Down')],
        ['move_bottom.svg', 'Send to Back', () => this.svgCanvas.moveToBottomSelectedElement()]
      ]), { title: 'Layer order', place: 'top' })
    })

    const arrange = this.el('div', 'ts-actions')
    arrange.append(alignBtn, layerBtn,
      this.makeBtn('flip_horizontal.svg', { cls: 'sm', title: 'Flip horizontal', tap: () => this.svgCanvas.flipSelectedElements(-1, 1) }),
      this.makeBtn('flip_vertical.svg', { cls: 'sm', title: 'Flip vertical', tap: () => this.svgCanvas.flipSelectedElements(1, -1) }))
    row.append(this.col('Arrange', arrange))
    row.append(this.el('div', 'sheet-sep'))

    // Object: Duplicate · Delete
    const acts = this.el('div', 'ts-actions')
    acts.append(
      this.makeBtn('clone.svg', { cls: 'sm', title: 'Duplicate', tap: () => this.editor.commands.tryRun('tool_clone', {}, 'tablet') }),
      this.makeBtn('delete.svg', { cls: 'sm', title: 'Delete', tap: () => this.editor.commands.tryRun('tool_delete', {}, 'tablet') }))
    row.append(this.col('Object', acts))
    this.syncSheetValues()
  }

  syncSheetValues () {
    if (!this.selectedElems.length || !this._swatches || !this._swSlider || !this._opSlider) return
    const { fill, stroke, width, opacity } = this.sheetValues()
    this.drawSwatch(this._swatches.fill, fill?.css ?? null)
    this.drawSwatch(this._swatches.stroke, stroke?.css ?? null)
    const show = (row: HTMLElement, value: string | number | null, max: number, unit: string = '') => {
      const input = row.querySelector('input') as HTMLInputElement
      // a width past the slider's usual end still shows where it is, and is not cut down by touching it
      input.max = String(Math.max(max, Number(value ?? 0)))
      input.value = String(value ?? 0)
      ;(row.querySelector('.val') as Element).textContent = value === null ? '–' : value + unit
    }
    show(this._swSlider, width, 24)
    show(this._opSlider, opacity, 100, '%')
  }

  /* ─────────────────── popover ─────────────────── */

  closePop () {
    this.endSlide()
    if (this._pop) { this._pop.remove(); this._pop = null }
    if (this._onDoc) { document.removeEventListener('pointerdown', this._onDoc, true); this._onDoc = null }
  }

  popover (anchor: Element, content: string | Node, opts: { title?: string, place?: 'top' | 'bottom' } = {}): HTMLElement | undefined {
    if (this._pop && this._pop._anchor === anchor) { this.closePop(); return }
    this.closePop()
    const p = this.el('div', 'ts-pop') as HTMLElement & { _anchor?: Node | null }
    p._anchor = anchor
    if (opts.title) p.append(this.el('div', 'sec-label', opts.title))
    p.append(content)
    this.shell.append(p)

    const shellRect = this.shell.getBoundingClientRect()
    const a = anchor.getBoundingClientRect()
    const pw = p.offsetWidth; const ph = p.offsetHeight
    const place = opts.place || 'top'
    let left = a.left - shellRect.left + a.width / 2 - pw / 2
    let top = place === 'bottom'
      ? a.bottom - shellRect.top + 12
      : a.top - shellRect.top - ph - 12
    left = Math.max(12, Math.min(left, shellRect.width - pw - 12))
    top = Math.max(12, Math.min(top, shellRect.height - ph - 12))
    p.style.left = left + 'px'; p.style.top = top + 'px'

    this._pop = p
    this._onDoc = (e) => {
      if (!p.contains((e.target as Node | null)) && e.target !== anchor && !anchor.contains((e.target as Node | null))) this.closePop()
    }
    setTimeout(() => { if (this._onDoc) document.addEventListener('pointerdown', this._onDoc, true) }, 0)
    return p
  }

  /** @param items `[iconFile, label, tap]` */
  menuList (items: Array<[string, string, () => void]>): HTMLElement {
    const m = this.el('div', 'menu')
    items.forEach(([icon, label, tap]) => {
      const row = this.el('button', 'menu-item') as HTMLButtonElement
      row.type = 'button'
      const ic = this.el('span', 'mi-ic')
      this.setIcon(ic, icon)
      row.append(ic, this.el('span', null, label))
      row.addEventListener('click', (e: { stopPropagation: () => void; }) => { e.stopPropagation(); tap(); this.closePop() })
      m.append(row)
    })
    return m
  }

  /* ─────────────────── canvas event wiring ─────────────────── */

  bindEvents () {
    this.svgCanvas.bind('selected', (_win, elems: Element[] | undefined) => {
      this.endSlide() // the sheet is rebuilt, and a slider under the finger goes with it
      // in Edit Nodes the event carries the node grips, which are not objects to restyle
      this.selectedElems = this.svgCanvas.getMode() === 'pathedit' ? [] : (elems || []).filter(Boolean)
      if (this.selectedElems.length) {
        this.buildSheet()
        this.sheet.classList.add('show')
      } else {
        this.sheet.classList.remove('show')
      }
      this.syncHistory()
    })
    this.svgCanvas.bind('changed', () => { this.syncSheetValues(); this.syncHistory() })
    this.svgCanvas.bind('zoomed', () => this.syncZoom())
    document.addEventListener('modeChange', () => {
      const mode = this.svgCanvas.getMode()
      this.syncTools(mode)
      this.paintStyleDot()
      // The shape-library button presses itself when armed; clear it once the
      // user switches away from the 'shapelib' mode.
      if (this.shapeLib && mode !== 'shapelib') this.shapeLib.removeAttribute('pressed')
    }, { signal: this.editor.listenerAbort.signal })
  }

  syncTools (mode: string) {
    Object.entries(this.toolBtns).forEach(([k, b]) => b.classList.toggle('is-active', k === mode))
    if (this.moreBtn) this.moreBtn.classList.toggle('is-active', MORE_MODES.has(mode))
    const inShapes = SHAPE_MODES.has(mode)
    if (this.shapesBtn) {
      this.shapesBtn.classList.toggle('is-active', inShapes)
      if (inShapes && mode !== this.currentShape) {
        this.currentShape = mode
        this.setIcon(this.shapesBtn, this.shapeIcon())
      }
    }
  }

  syncZoom () {
    if (this.zLabel) this.zLabel.textContent = Math.round(this.svgCanvas.getZoom() * 100) + '%'
  }

  syncHistory () {
    if (!this.bUndo) return
    this.bUndo.disabled = this.svgCanvas.undoMgr.getUndoStackSize() === 0
    this.bRedo.disabled = this.svgCanvas.undoMgr.getRedoStackSize() === 0
  }

  paintStyleDot () {
    const { $id } = this.editor // container-scoped lookups (see EditorStartup constructor)
    const dot = $id('ts_styledot')
    if (!dot) return
    const stroke = this.svgCanvas.getColor('stroke')
    dot.style.background = (!stroke || stroke === 'none') ? '#fff' : stroke
  }
}

export default TabletShell
