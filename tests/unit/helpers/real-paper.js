// The real paper.js for geometry tests. vitest aliases `paper/dist/paper-core.js` to a stub (jsdom has no 2D canvas
// context, and paper builds a scope at import time); importing it by a relative path skips the alias, and a
// context stub is all paper asks of the canvas at load.
const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => ({})), set: (t, k, v) => { t[k] = v; return true } })
HTMLCanvasElement.prototype.getContext = () => ctx

const { default: paper } = await import('../../../node_modules/paper/dist/paper-core.js')

export const scope = new paper.PaperScope()
scope.setup(new scope.Size(100, 100))

/** a detached closed/open path or compound path from path data */
export const item = (d, rule = 'nonzero') => {
  const it = (d.match(/M/g) || []).length > 1
    ? new scope.CompoundPath({ pathData: d, fillRule: rule, insert: false })
    : new scope.Path({ pathData: d, insert: false })
  return it
}
/** a map shape of one part */
export const shape = (d, rule = 'nonzero') => ({ parts: [{ item: item(d, rule), rule }] })
/** unsigned area of path data under the nonzero rule (outer contours positive, holes subtract by orientation) */
export const areaOf = (d) => Math.abs(new scope.CompoundPath({ pathData: d, insert: false }).area)
