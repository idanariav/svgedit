/**
 * Styling the text: the characters selected while a text is edited, or the whole selected text; and the spacing and box
 * of a text (leading, paragraph spacing, indent, inset, columns, fitting the box).
 *
 * One entry point decides the target: `setTextStyle(patch)` styles the characters selected in the edit buffer as styled
 * runs (`text-runs.ts`) when there are any, and otherwise sets the property on every selected `<text>` and clears it from
 * their runs, so "make it all bold" really is all. Both write the drawing inside one undo transaction.
 * @module text-style
 * @license MIT
 */

import {
  getTextRuns, setTextRuns, relayoutText, getAreaBox, contentHeightOf, isAreaOverflowing, hasEditorRows
} from './text-rows.ts'
import {
  LEADING_ATTR, PARA_SPACE_ATTR, INDENT_ATTR, INSET_ATTR, COLUMNS_ATTR, GUTTER_ATTR, WRAP_HEIGHT_ATTR,
  isAreaText, getWrapHeight, getInset, getLeading, getParaSpace, getIndent, getColumns, getGutter, writeAreaAttrs, areaAttrsForBox,
  fontSizeOf, getSe
} from './text-frame.ts'
import { clearRunProp, propOver, readRunStyle, styleRange, writeRunStyle, RUN_PROPS } from './text-runs.ts'
import type { RunStyle } from './text-runs.ts'
import type SvgCanvas from '../svgcanvas.ts'

/** The spacing and box attributes `setTextSpacing` takes. */
export type SpacingName = 'leading' | 'para-space' | 'indent' | 'inset' | 'columns' | 'gutter'

const SPACING_ATTR: Record<SpacingName, string> = {
  leading: LEADING_ATTR,
  'para-space': PARA_SPACE_ATTR,
  indent: INDENT_ATTR,
  inset: INSET_ATTR,
  columns: COLUMNS_ATTR,
  gutter: GUTTER_ATTR
}

/** Spacing attributes that only an area text has. */
const AREA_ONLY: SpacingName[] = ['inset', 'columns', 'gutter']

/** Whether a font weight value reads as bold. */
export const isBoldWeight = (weight: string | null | undefined): boolean => {
  if (!weight) return false
  if (weight === 'bold' || weight === 'bolder') return true
  const n = parseInt(weight, 10)
  return Number.isFinite(n) && n >= 600
}

/** The members `text-style.ts` gives its canvas. */
/**
 * A named text style: a character style is a set of run properties applied to characters (the selected range, or the whole
 * text); a paragraph style also carries layout (`se:leading`, `se:para-space`, `se:indent`, `text-anchor`) and is applied to
 * whole texts. Applying one writes the values and a link (`data-text-style` / `data-para-style`); what the object changes
 * afterwards is an *override*: a value that no longer equals the style's.
 */
export interface TextStyleDef { name: string, kind: 'character' | 'paragraph', attrs: Record<string, string> }

export interface TextStyleApi {
  /** Apply a style to the selected characters (character style) or the selected texts (either kind). */
  applyTextStyle(def: TextStyleDef): void
  /** Unlink the selected texts from their paragraph style (their values stay). */
  removeParagraphStyleLink(): void
  /** The style `kind` the selection (its range, or its first text) was given, or `null`. */
  textStyleName(kind: TextStyleDef['kind']): string | null
  /** A style made of what the selection looks like now. */
  captureTextStyle(kind: TextStyleDef['kind'], name: string): TextStyleDef
  /** The properties of the selection that differ from `def` (what was changed after the style was applied). */
  textStyleOverrides(def: TextStyleDef): string[]
  /** Put the selection back to exactly `def` (drops its overrides). */
  clearTextStyleOverrides(def: TextStyleDef): void
  /** `def` was redefined: texts using it follow, except where they were overridden (a value equal to the old definition moves). */
  updateTextStyleUsers(before: TextStyleDef, after: TextStyleDef): number

  /**
   * Style the characters selected in the text being edited. Returns whether there was such a selection (the caller then
   * styles the whole text itself).
   */
  setTextRangeStyle(patch: Record<string, string | null> | ((style: RunStyle) => RunStyle), label?: string): boolean
  /** Add or remove one text decoration on the characters selected in the text being edited (false when none are selected). */
  setTextDecorationRange(value: string, on: boolean): boolean
  /** What the characters selected in the text being edited share for `prop`: `''` none, `null` they differ, `undefined` no selection. */
  getTextRangeValue(prop: string): string | null | undefined
  /** Style the selection's characters if a range is selected, otherwise every selected text. */
  setTextStyle(patch: Record<string, string | null>, label?: string): void
  /** The value `prop` has over the same target (`''` when none, `null` when the target differs within itself). */
  getTextStyle(prop: string): string | null
  setTextSpacing(name: SpacingName, value: number | null): void
  getTextSpacing(name: SpacingName): number
  /** Superscript or subscript the selected characters (smaller and shifted), or `null` to set them back on the baseline. */
  setTextScript(kind: 'super' | 'sub' | null): void
  /** Make the selected area texts' boxes exactly as tall as their rows. */
  fitTextBox(): void
  /** Let the selected area texts' boxes grow with their rows (`on`), or fix them at their current height. */
  setTextAutoSize(on: boolean): void
  isTextAutoSize(): boolean
  /** Whether rows run past the bottom of the fixed-height area text. */
  isAreaOverflowing(elem: Element): boolean
}

export const createTextStyle = (canvas: SvgCanvas): TextStyleApi => {
  const svgCanvas = canvas

  const selectedTexts = (): SVGTextElement[] =>
    svgCanvas.getSelectedElements().filter((el): el is SVGTextElement => el?.tagName === 'text')

  const fallbackSize = (): number => parseFloat(String(svgCanvas.getCurText('font_size'))) || 16

  const refreshEdit = (): void => {
    if (svgCanvas.getCurrentMode() === 'textedit') svgCanvas.textActions.init()
  }

  const rangeOf = (): { elem: SVGTextElement, start: number, end: number } | null => {
    if (svgCanvas.getCurrentMode() !== 'textedit') return null
    const sel = svgCanvas.textActions.getSelectionRange()
    return sel && sel.end > sel.start ? sel : null
  }

  const setTextRangeStyle: TextStyleApi['setTextRangeStyle'] = (patch, label = 'Style text') => {
    const sel = rangeOf()
    if (!sel) return false
    svgCanvas.transact(label, () => {
      setTextRuns(sel.elem, styleRange(getTextRuns(sel.elem), sel.start, sel.end, patch), fallbackSize())
    })
    svgCanvas.call('changed', [sel.elem])
    refreshEdit()
    return true
  }

  const setTextDecorationRange: TextStyleApi['setTextDecorationRange'] = (value, on) => {
    const sel = rangeOf()
    if (!sel) return false
    const own = readRunStyle(sel.elem)['text-decoration'] ?? ''
    return setTextRangeStyle((style) => {
      const tokens = (style['text-decoration'] ?? own).split(/\s+/).filter((t) => t && t !== 'none' && t !== value)
      if (on) tokens.push(value)
      const next = { ...style }
      if (tokens.length) next['text-decoration'] = tokens.join(' ')
      else if (own) next['text-decoration'] = 'none'
      else delete next['text-decoration']
      return next
    }, on ? 'Add text decoration' : 'Remove text decoration')
  }

  const getTextRangeValue: TextStyleApi['getTextRangeValue'] = (prop) => {
    const sel = rangeOf()
    if (!sel) return undefined
    const v = propOver(getTextRuns(sel.elem), sel.start, sel.end, prop)
    if (v === null) return null
    return v === '' ? (readRunStyle(sel.elem)[prop] ?? '') : v
  }

  const setWhole = (patch: Record<string, string | null>, label: string): void => {
    const texts = selectedTexts()
    if (!texts.length) return
    svgCanvas.transact(label, () => {
      for (const el of texts) {
        const merged = { ...readRunStyle(el) }
        for (const [k, v] of Object.entries(patch)) {
          if (v === null) delete merged[k]
          else merged[k] = v
        }
        writeRunStyle(el, merged)
        const runs = getTextRuns(el)
        // inline runs made elsewhere keep their places unless one of them holds its own value of what is being set
        const inline = !isAreaText(el) && !hasEditorRows(el) && el.querySelector('tspan')
        if (inline && !runs.some((r) => Object.keys(patch).some((k) => k in r.style))) continue
        setTextRuns(el, Object.keys(patch).reduce(clearRunProp, runs), fallbackSize())
      }
    })
    svgCanvas.call('changed', texts)
    refreshEdit()
  }

  const setTextStyle: TextStyleApi['setTextStyle'] = (patch, label = 'Style text') => {
    if (!setTextRangeStyle(patch, label)) setWhole(patch, label)
  }

  const getTextStyle: TextStyleApi['getTextStyle'] = (prop) => {
    const ranged = getTextRangeValue(prop)
    if (ranged !== undefined) return ranged
    const values = new Set(selectedTexts().map((el) => readRunStyle(el)[prop] ?? ''))
    return values.size > 1 ? null : [...values][0] ?? ''
  }

  const setTextScript: TextStyleApi['setTextScript'] = (kind) => {
    const shift = kind
    // a whole text is shifted, not shrunk: only a range is made smaller (the rest of the line keeps its size)
    if (!setTextRangeStyle({ 'baseline-shift': shift, 'font-size': kind ? '70%' : null }, 'Text position')) {
      setWhole({ 'baseline-shift': shift }, 'Text position')
    }
  }

  const setTextSpacing: TextStyleApi['setTextSpacing'] = (name, value) => {
    const attr = SPACING_ATTR[name]
    const texts = selectedTexts().filter((el) => !AREA_ONLY.includes(name) || isAreaText(el))
    if (!texts.length) return
    svgCanvas.transact('Text spacing', () => {
      for (const el of texts) {
        // The box stays where it is: x / y anchor the first row inside the inset and the first column.
        const area = isAreaText(el)
        const box = area ? getAreaBox(el) : null
        const height = area ? getWrapHeight(el) : 0
        const neutral = value === null || (name === 'columns' && value <= 1) || (name !== 'leading' && value <= 0)
        writeAreaAttrs(el, { [attr]: neutral ? null : value })
        if (area && box && AREA_ONLY.includes(name)) {
          writeAreaAttrs(el, areaAttrsForBox({ ...box, height }, el.getAttribute('text-anchor') ?? 'start', fontSizeOf(el), el))
        }
        relayoutText(el)
      }
    })
    svgCanvas.call('changed', texts)
    refreshEdit()
  }

  const getTextSpacing: TextStyleApi['getTextSpacing'] = (name) => {
    const el = selectedTexts()[0]
    if (!el) return 0
    switch (name) {
      case 'leading': return getLeading(el)
      case 'para-space': return getParaSpace(el)
      case 'indent': return getIndent(el)
      case 'inset': return getInset(el)
      case 'columns': return getColumns(el)
      default: return getGutter(el)
    }
  }

  const fitTextBox: TextStyleApi['fitTextBox'] = () => {
    const areas = selectedTexts().filter(isAreaText)
    if (!areas.length) return
    svgCanvas.transact('Fit box to text', () => {
      for (const el of areas) {
        writeAreaAttrs(el, { [WRAP_HEIGHT_ATTR]: Math.ceil(contentHeightOf(el) + 2 * getInset(el)) })
        relayoutText(el)
      }
    })
    svgCanvas.call('changed', areas)
    refreshEdit()
  }

  const setTextAutoSize: TextStyleApi['setTextAutoSize'] = (on) => {
    const areas = selectedTexts().filter(isAreaText)
    if (!areas.length) return
    svgCanvas.transact(on ? 'Auto-size text box' : 'Fix text box height', () => {
      for (const el of areas) {
        writeAreaAttrs(el, { [WRAP_HEIGHT_ATTR]: on ? null : Math.ceil(contentHeightOf(el) + 2 * getInset(el)) })
        if (on) writeAreaAttrs(el, { [COLUMNS_ATTR]: null })
        relayoutText(el)
      }
    })
    svgCanvas.call('changed', areas)
    refreshEdit()
  }

  const isTextAutoSize: TextStyleApi['isTextAutoSize'] = () => {
    const areas = selectedTexts().filter(isAreaText)
    return areas.length > 0 && areas.every((el) => getWrapHeight(el) === 0)
  }

  // ---- named styles ----------------------------------------------------------------------------------------------

  const PARA_KEYS = ['se:leading', 'se:para-space', 'se:indent', 'text-anchor']
  const LINK = { character: 'data-text-style', paragraph: 'data-para-style' } as const

  const readProp = (el: Element, key: string): string | undefined => {
    if (key.startsWith('se:')) return getSe(el, key.slice(3)) ?? undefined
    if (key === 'text-anchor') return el.getAttribute(key) ?? undefined
    return readRunStyle(el)[key]
  }

  /** Write `patch` on a text or a run (`null` removes the property). */
  const writeProps = (el: Element, patch: Record<string, string | null>): void => {
    const run: Record<string, string> = { ...readRunStyle(el) }
    const layout: Record<string, string | null> = {}
    for (const [k, v] of Object.entries(patch)) {
      if (PARA_KEYS.includes(k)) layout[k] = v
      else if (v === null) delete run[k]
      else run[k] = v
    }
    writeRunStyle(el, run)
    writeAreaAttrs(el, layout)
  }

  const applyTextStyle: TextStyleApi['applyTextStyle'] = (def) => {
    if (def.kind === 'character') {
      setTextStyle({ ...def.attrs, [LINK.character]: def.name }, 'Apply character style')
      return
    }
    const texts = selectedTexts()
    if (!texts.length) return
    svgCanvas.transact('Apply paragraph style', () => {
      for (const el of texts) {
        writeProps(el, def.attrs)
        writeAreaAttrs(el, { [LINK.paragraph]: def.name })
        let runs = getTextRuns(el)
        for (const k of Object.keys(def.attrs)) if (!PARA_KEYS.includes(k)) runs = clearRunProp(runs, k)
        setTextRuns(el, runs, fallbackSize())
        relayoutText(el)
      }
    })
    svgCanvas.call('changed', texts)
    refreshEdit()
  }

  const removeParagraphStyleLink: TextStyleApi['removeParagraphStyleLink'] = () => {
    const texts = selectedTexts()
    if (!texts.length) return
    svgCanvas.transact('Remove paragraph style', () => { for (const el of texts) writeAreaAttrs(el, { [LINK.paragraph]: null }) })
    svgCanvas.call('changed', texts)
  }

  const textStyleName: TextStyleApi['textStyleName'] = (kind) => {
    if (kind === 'character') {
      const v = getTextStyle(LINK.character)
      return v || null
    }
    const el = selectedTexts()[0]
    return el?.getAttribute(LINK.paragraph) ?? null
  }

  const currentValue = (def: TextStyleDef, key: string): string | undefined => {
    if (def.kind === 'character') return getTextStyle(key) || undefined
    const el = selectedTexts()[0]
    return el ? readProp(el, key) : undefined
  }

  const captureTextStyle: TextStyleApi['captureTextStyle'] = (kind, name) => {
    const attrs: Record<string, string> = {}
    const keys = kind === 'paragraph' ? [...RUN_PROPS, ...PARA_KEYS] : RUN_PROPS
    for (const k of keys) {
      if (k === LINK.character) continue
      const v = currentValue({ name, kind, attrs }, k)
      if (v) attrs[k] = v
    }
    return { name, kind, attrs }
  }

  const textStyleOverrides: TextStyleApi['textStyleOverrides'] = (def) =>
    Object.entries(def.attrs).filter(([k, v]) => currentValue(def, k) !== v).map(([k]) => k)

  const clearTextStyleOverrides: TextStyleApi['clearTextStyleOverrides'] = (def) => applyTextStyle(def)

  const updateTextStyleUsers: TextStyleApi['updateTextStyleUsers'] = (before, after) => {
    const link = LINK[after.kind]
    const users = [...svgCanvas.getSvgContent().querySelectorAll(`[${link}]`)].filter((el) => el.getAttribute(link) === after.name)
    if (!users.length) return 0
    svgCanvas.transact('Update text style', () => {
      const owners = new Set<Element>()
      for (const el of users) {
        const patch: Record<string, string | null> = {}
        for (const k of new Set([...Object.keys(before.attrs), ...Object.keys(after.attrs)])) {
          if (readProp(el, k) === before.attrs[k]) patch[k] = after.attrs[k] ?? null
        }
        writeProps(el, patch)
        const owner = el.closest('text')
        if (owner) owners.add(owner)
      }
      for (const text of owners) relayoutText(text)
    })
    svgCanvas.call('changed', users)
    return users.length
  }

  return {
    applyTextStyle,
    removeParagraphStyleLink,
    textStyleName,
    captureTextStyle,
    textStyleOverrides,
    clearTextStyleOverrides,
    updateTextStyleUsers,
    setTextRangeStyle,
    setTextDecorationRange,
    getTextRangeValue,
    setTextStyle,
    getTextStyle,
    setTextScript,
    setTextSpacing,
    getTextSpacing,
    fitTextBox,
    setTextAutoSize,
    isTextAutoSize,
    isAreaOverflowing
  }
}
