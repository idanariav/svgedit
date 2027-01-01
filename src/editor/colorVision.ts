/**
 * colorVision.ts — a view-only preview of how the drawing looks to a person with colour blindness (the command `view_color_vision`). An SVG
 * `feColorMatrix` filter (`core/color.ts` `VISION_MATRICES`) is applied to the drawing as a whole through the canvas's interaction sheet,
 * so nothing is written to the drawing: it is not saved, not exported, not in an undo step. The tools and the colour picker keep showing the
 * true colours.
 *
 * Inspired by VectorCraft (https://github.com/storytold/vectorcraft), `crates/ui-egui/src/panels/color_wheel.rs` (Show Color Vision Preview), MIT OR Apache-2.0.
 * @module colorVision
 */
import type { CommandRegistry } from './commands.ts'
import { VISION_MATRICES, VISION_MODES } from '@svgedit/svgcanvas/core/color.ts'
import type { VisionMode } from '@svgedit/svgcanvas/core/color.ts'

const NS = 'http://www.w3.org/2000/svg'
const MARK = 'color-vision'
const OFF = 'off'

// A filter's region is measured by default from the box of what it filters, which cuts wide strokes and shadows at the box
// and draws nothing for a box with no height (a level line). This one covers any drawing (one of 1e9 draws nothing in Chromium).
const REGION = { filterUnits: 'userSpaceOnUse', x: '-500000', y: '-500000', width: '1000000', height: '1000000' }

/** The mode each editor's canvas is showing */
const current = new WeakMap<object, VisionMode | typeof OFF>()
let filters = 0

/** The `<defs>` of vision filters in the canvas's svg root (outside the drawing), made once. */
const filterIds = (svgroot: SVGSVGElement): Record<VisionMode, string> => {
  let defs = svgroot.querySelector(':scope > defs[data-se-vision]')
  if (!defs) {
    defs = svgroot.ownerDocument.createElementNS(NS, 'defs')
    defs.setAttribute('data-se-vision', '')
    const n = ++filters
    for (const { id } of VISION_MODES) {
      const m = VISION_MATRICES[id]
      const f = svgroot.ownerDocument.createElementNS(NS, 'filter')
      f.setAttribute('id', `se-vision-${n}-${id}`)
      for (const [name, value] of Object.entries(REGION)) f.setAttribute(name, value)
      f.setAttribute('color-interpolation-filters', 'linearRGB')
      const fe = svgroot.ownerDocument.createElementNS(NS, 'feColorMatrix')
      fe.setAttribute('type', 'matrix')
      fe.setAttribute('values', [0, 1, 2].map((r) => `${m[r * 3]} ${m[r * 3 + 1]} ${m[r * 3 + 2]} 0 0`).join(' ') + ' 0 0 0 1 0')
      f.append(fe)
      defs.append(f)
    }
    svgroot.prepend(defs)
  }
  return Object.fromEntries([...defs.querySelectorAll('filter')].map((f, i) => [VISION_MODES[i].id, f.id])) as Record<VisionMode, string>
}

/** Show the drawing as `mode` sees it, or normally for `off`. */
export const setColorVision = (editor: EditorInstance, mode: VisionMode | typeof OFF): void => {
  const canvas = editor.svgCanvas
  if (mode === OFF) {
    canvas.interactionStyle.mark(MARK, () => [], '')
  } else {
    const ids = filterIds(canvas.getSvgRoot())
    // the content root, not each layer: a filtered group is isolated, so a Multiply object would stop blending with the layers
    // below it, and a layer's own filter would be replaced
    canvas.interactionStyle.mark(MARK, () => [canvas.getSvgContent()], `filter: url(#${ids[mode]})`)
  }
  current.set(editor, mode)
}

export const colorVisionOf = (editor: EditorInstance): VisionMode | typeof OFF => current.get(editor) ?? OFF

export const registerColorVisionCommands = (commands: CommandRegistry): void => {
  commands.register({
    id: 'view_color_vision',
    label: 'Colour vision preview',
    group: 'View',
    params: { mode: { type: 'enum', values: [OFF, ...VISION_MODES.map((m) => m.id)] } },
    // with no mode it steps through them: off → protanopia → … → off
    run: (editor, params: { mode?: VisionMode | typeof OFF }) => {
      const order: Array<VisionMode | typeof OFF> = [OFF, ...VISION_MODES.map((m) => m.id)]
      const next = params.mode ?? order[(order.indexOf(colorVisionOf(editor)) + 1) % order.length]
      setColorVision(editor, next)
      return next
    }
  })
}
