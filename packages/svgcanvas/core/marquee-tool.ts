/**
 * The registered tool of mode `multiselect`, the rubber band's own mode: the keys of a marquee under way (E swaps the rule it
 * takes by, touching or enclosed). A press never reaches it (the rubber band begins in Select, `event-select.ts`), so it
 * has no `pointerDown`.
 * @module marquee-tool
 * @license MIT
 */
import type SvgCanvas from '../svgcanvas.ts'

export const registerMarqueeTool = (svgCanvas: SvgCanvas): void => {
  svgCanvas.registerTool({
    id: 'multiselect',
    keyDown: (_ctx, ev) => ev.key.toLowerCase() === 'e' && !ev.metaKey && !ev.ctrlKey && !ev.altKey && svgCanvas.invertMarquee()
  })
}
