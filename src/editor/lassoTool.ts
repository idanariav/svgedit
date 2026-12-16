/**
 * The Lasso (select by path): drag a freehand trail and every object it touches is selected, live, while the trail is drawn
 * (Shift adds to the selection, Alt takes away, and the options bar has the same as a Click choice for touch). The trail
 * crosses an object's outline or runs over its fill (the *Outline only* option leaves fills out, so a trail can pass over a
 * large background shape without taking it). The geometry is `svgCanvas.getTrailIntersectionList` (core/hit.ts); this file is
 * the tool: its trail overlay, its options bar and its button. VectorCraft's Select by Path tool is the model.
 */
import { t } from './locale.ts'
import { combineSelection, selectionOpFor } from '@svgedit/svgcanvas/core/select-same.ts'

const MODE = 'lasso'
/** The trail's colour: the same orange VectorCraft's Select by Path draws, high contrast on any drawing. */
const TRAIL_COLOR = '#ff7a00'
/** The most points one trail keeps; a longer drag keeps drawing but stops adding points to the test. */
const MAX_POINTS = 4000

interface Pt { x: number, y: number }

/** Register the Lasso tool, its command and its options bar. */
export const initLassoTool = (editor: EditorInstance): void => {
  const { svgCanvas } = editor
  let trail: Pt[] = []
  let base: Element[] = []
  let ignoreFill = false
  let clickMode = 'replace'

  const sameSet = (a: Element[], b: Element[]): boolean => a.length === b.length && a.every((el) => b.includes(el))
  const selection = (): Element[] => svgCanvas.getSelectedElements().filter((el): el is Element => Boolean(el))

  const draw = (ctx: { clearOverlays: () => void, addOverlay: (el: Element) => void }): void => {
    ctx.clearOverlays()
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'polyline')
    line.setAttribute('points', trail.map((p) => `${p.x},${p.y}`).join(' '))
    line.setAttribute('fill', 'none')
    line.setAttribute('stroke', TRAIL_COLOR)
    line.setAttribute('stroke-width', '2')
    line.setAttribute('stroke-linecap', 'round')
    line.setAttribute('stroke-linejoin', 'round')
    line.setAttribute('vector-effect', 'non-scaling-stroke')
    ctx.addOverlay(line)
  }

  const reset = (): void => {
    trail = []
    base = []
    svgCanvas.setCurBBoxes([]) // the candidates were boxed for this trail
  }

  /** The selection the trail leaves now: what it touches, combined with what was selected at the press. */
  const apply = (mods: { shift: boolean, alt: boolean }): void => {
    const op = selectionOpFor(mods, clickMode)
    const found = svgCanvas.getTrailIntersectionList(trail, { ignoreFill })
    const next = combineSelection(op, base, found)
    if (sameSet(next, selection())) return
    if (next.length) svgCanvas.selectOnly(next, true)
    else svgCanvas.clearSelection()
  }

  svgCanvas.registerTool({
    id: MODE,
    undoLabel: 'Select',
    cursor: 'crosshair',

    pointerDown (ctx, ev) {
      reset()
      base = selection()
      trail = [ctx.toDocument({ x: ev.rawX, y: ev.rawY })]
    },

    pointerMove (ctx, ev) {
      const at = ctx.toDocument({ x: ev.rawX, y: ev.rawY })
      const last = trail[trail.length - 1]
      // a point a screen pixel from the last adds nothing to the test
      if (last && Math.hypot(at.x - last.x, at.y - last.y) * ctx.zoom < 1) return
      if (trail.length < MAX_POINTS) trail.push(at)
      draw(ctx)
      if (ev.dragging) apply(ev.mods)
    },

    pointerUp (ctx, ev) {
      // a click that never became a drag: empty canvas clears, unless the user is building a selection with a modifier
      if (!ev.dragging && selectionOpFor(ev.mods, clickMode) === 'replace' && selection().length) svgCanvas.clearSelection()
      reset()
    },

    cancel () {
      reset()
    },

    deactivate () {
      reset()
    },

    options: () => [
      {
        id: 'click',
        type: 'select',
        label: t('lassoTool.click'),
        title: t('lassoTool.click_title'),
        value: clickMode,
        choices: ['replace', 'add', 'subtract'].map((value) => ({ value, label: t(`lassoTool.click_${value}`) })),
        rank: 4
      },
      {
        id: 'ignoreFill',
        type: 'checkbox',
        label: t('lassoTool.outline_only'),
        title: t('lassoTool.outline_only_title'),
        value: ignoreFill,
        rank: 6
      }
    ],
    setOption: (id, value) => {
      if (id === 'click') clickMode = selectionOpFor({}, String(value))
      else if (id === 'ignoreFill') ignoreFill = Boolean(value)
    }
  })

  editor.leftPanel.addModeCommand('tool_lasso', MODE, { label: 'tools.mode_lasso', hint: 'hints.lasso' })
}
