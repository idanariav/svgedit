// displayUnits.ts — The unit the length fields show and read (Editor Preferences › Base unit): the drawing is in pixels, and every panel field converts here, on the way out and on the way back
import SvgCanvas from '@svgedit/svgcanvas'

const { getTypeMap } = SvgCanvas

/** Pixels per display unit. */
const pxPer = (unit: string | undefined): number => (!unit || unit === 'px' ? 1 : getTypeMap()[unit])

/**
 * What a length field shows for `px`: to 1 decimal in pixels, and to 3 in a larger unit, where a tenth is several
 * pixels (VectorCraft's `Unit::decimals`).
 */
export const showLength = (unit: string | undefined, px: number): number => {
  const per = pxPer(unit)
  return Number((px / per).toFixed(per === 1 ? 1 : 3))
}

/** The pixels a length field's value stands for. */
export const readLength = (unit: string | undefined, value: number | string): number => Number(value) * pxPer(unit)
