/**
 * Every `se:` attribute the editor writes, declared once: the module that owns its grammar and what the rest of the
 * editor has to know about it without asking that module.
 *
 * A new attribute gets a row here (`tests/unit/se-attrs.test.js` fails on a name without one). Parsers, validators
 * (`registerAttrValidator`), geometry remaps (`registerGeometryRemap`) and live stages stay with the owner, which needs a
 * DOM; this file needs none. An attribute that is not listed (another application's) is kept as it is.
 * @module se-attrs
 * @license MIT
 */

export interface SeAttr {
  /** the source file (or extension folder) that reads and writes it */
  readonly owner: string
  /** the value names other elements, so a copy has to follow (`id-refs.ts`) */
  readonly ref?: 'id' | 'id-list'
  /** the source geometry of a live feature: a path carrying it is not plain path data */
  readonly source?: true
  /** a group carrying it generates or holds its children in place: features that wrap a shape leave them alone */
  readonly holds?: true
  /** such a group whose children are generated from a source: one row in the Layers panel, not expandable */
  readonly leaf?: true
  /** part of how the object looks, not of its geometry: shapes that take its place keep it */
  readonly look?: true
}

export const SE_ATTRS: Readonly<Record<string, SeAttr>> = {
  'se:align-box': { owner: 'align-box.ts' },
  'se:arrow-align': { owner: 'arrow-align.ts' },
  'se:arrow-d': { owner: 'arrow-align.ts', source: true },
  'se:arrow-pts': { owner: 'arrow-align.ts' },
  'se:arrow-trim': { owner: 'arrow-align.ts' },
  'se:art-brush': { owner: 'art-brush-canvas.ts', holds: true, leaf: true },
  'se:art-opacity': { owner: 'art-brush-canvas.ts' },
  'se:art-out': { owner: 'art-brush-canvas.ts' },
  'se:art-spine': { owner: 'art-brush-canvas.ts' },
  'se:art-src': { owner: 'art-brush-canvas.ts' },
  'se:bind-end': { owner: 'ext-connector', ref: 'id' },
  'se:bind-start': { owner: 'ext-connector', ref: 'id' },
  'se:blend': { owner: 'blend-canvas.ts', holds: true, leaf: true },
  'se:blend-align': { owner: 'blend-canvas.ts' },
  'se:blend-key': { owner: 'blend-canvas.ts' },
  'se:blend-pins': { owner: 'blend-canvas.ts' },
  'se:blend-spine': { owner: 'blend-canvas.ts' },
  'se:blend-steps': { owner: 'blend-canvas.ts' },
  'se:brush': { owner: 'art-brush-canvas.ts' },
  'se:brush-from': { owner: 'art-brush-canvas.ts', ref: 'id' },
  'se:brush-name': { owner: 'art-brush-canvas.ts' },
  'se:brush-part': { owner: 'art-brush-canvas.ts' },
  'se:clip-for': { owner: 'paint-layers.ts', ref: 'id' },
  'se:color': { owner: 'layer.ts' },
  'se:columns': { owner: 'text-frame.ts' },
  'se:comment': { owner: 'layer.ts' },
  'se:connector': { owner: 'ext-connector', ref: 'id-list' },
  'se:corner-radius': { owner: 'corner-radius.ts' },
  'se:dash-fit': { owner: 'dash-fit.ts', look: true },
  'se:dash-fit-offset': { owner: 'dash-fit.ts', look: true },
  'se:draw-inside': { owner: 'draw-inside.ts', holds: true },
  'se:draw-inside-art': { owner: 'draw-inside.ts' },
  'se:draw-inside-stroke': { owner: 'draw-inside.ts' },
  'se:fill-swatch': { owner: 'swatches.ts', look: true },
  'se:fx': { owner: 'live-effects.ts' },
  'se:fx-d': { owner: 'live-effects.ts', source: true },
  'se:fx-style': { owner: 'live-effects.ts' },
  'se:grayscale': { owner: 'grayscale-drawing.ts' },
  'se:guides': { owner: 'guides.ts' },
  'se:gutter': { owner: 'text-frame.ts' },
  'se:indent': { owner: 'text-frame.ts' },
  'se:inset': { owner: 'text-frame.ts' },
  'se:fx-base': { owner: 'fx-filter.ts', look: true },
  'se:head-align': { owner: 'width-heads.ts' },
  'se:head-end': { owner: 'width-heads.ts' },
  'se:head-mid': { owner: 'width-heads.ts' },
  'se:head-start': { owner: 'width-heads.ts' },
  'se:layer': { owner: 'paint-layers.ts' },
  'se:layer-width': { owner: 'paint-layers.ts' },
  'se:layers': { owner: 'paint-layers.ts', holds: true, leaf: true },
  'se:leading': { owner: 'text-frame.ts' },
  'se:locked': { owner: 'layer.ts' },
  'se:mirror-axis': { owner: 'ext-mirror' },
  'se:mirror-of': { owner: 'ext-mirror', ref: 'id' },
  'se:nib': { owner: 'brush-model.ts' },
  'se:nib-c': { owner: 'brush-model.ts' },
  'se:nonce': { owner: 'draw.ts' },
  'se:orig-d': { owner: 'corner-radius.ts', source: true },
  'se:para-space': { owner: 'text-frame.ts' },
  'se:persp-grid': { owner: 'perspective.ts' },
  'se:pattern-params': { owner: 'pattern-paint.ts' },
  'se:plane': { owner: 'perspective.ts' },
  'se:puppet-d': { owner: 'ext-puppet-warp' },
  'se:puppet-pins': { owner: 'ext-puppet-warp' },
  'se:puppet-rest-d': { owner: 'ext-puppet-warp' },
  'se:repeat': { owner: 'ext-repeat', holds: true, leaf: true },
  'se:repeat-copy': { owner: 'ext-repeat' },
  'se:repeat-source': { owner: 'ext-repeat' },
  'se:segment': { owner: 'segment.ts', holds: true },
  'se:segment-line': { owner: 'segment.ts' },
  'se:soft': { owner: 'text-frame.ts' },
  'se:stroke-align': { owner: 'paint-layers.ts' },
  'se:stroke-blend': { owner: 'paint-layers.ts' },
  'se:stroke-swatch': { owner: 'swatches.ts', look: true },
  'se:taper': { owner: 'width-profile.ts' },
  'se:taper-d': { owner: 'width-profile.ts', source: true },
  'se:taper-dash': { owner: 'width-profile.ts' },
  'se:taper-style': { owner: 'width-profile.ts' },
  'se:template': { owner: 'layer.ts' },
  'se:valign': { owner: 'text-frame.ts' },
  'se:width-profile': { owner: 'width-profile.ts' },
  'se:wrap-height': { owner: 'text-frame.ts' },
  'se:wrap-poly': { owner: 'text-frame.ts' },
  'se:wrap-width': { owner: 'text-frame.ts' }
}

/** The attribute names whose row satisfies `test`. */
export const seNames = (test: (attr: SeAttr) => unknown): string[] =>
  Object.keys(SE_ATTRS).filter((name) => test(SE_ATTRS[name]))
