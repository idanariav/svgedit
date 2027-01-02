/**
 * toolCatalog.ts — every left-column tool, declared once: where it sits, its command id, mode, icon, key, hint and
 * place in the tablet shell. The column's categories (`toolCategories.ts`), an extension's button and mode command
 * (`leftPanel.addTool`) and the tablet shell's flyouts are all derived from it.
 *
 * The idea is VectorCraft's tool catalogue (`crates/tools/src/catalog.rs` `TOOL_GROUPS`, MIT OR Apache-2.0).
 *
 * A new tool gets one entry here; its cursor is `images/cursors/<mode>_cursor.svg` (`toolCursors.ts`). The tools the
 * editor builds itself have their buttons in `LeftPanel.html`, so theirs only say where they go.
 * @module toolCatalog
 */

export interface ToolInfo {
  /** the command and button id: persisted, never rename */
  id: string
  /** the canvas mode it arms */
  mode?: string
  /** `images/` file name */
  icon?: string
  /** default key binding of the button */
  keys?: string
  /** the hint line's text (a locale key) */
  hint?: string
  /** in the tablet shell's "More tools" flyout, in `rank` order */
  more?: { label: string, rank: number }
}

export interface ToolCategory {
  /** stable key: the drawer's slot name (`cat-<key>`) and the locale key `tools.categories.<key>` */
  key: string
  /** each slot lists its tools, the default face first */
  slots: ToolInfo[][]
}

export const TOOL_CATALOG: ToolCategory[] = [
  {
    key: 'select',
    slots: [
      [{ id: 'tool_select' }],
      [
        { id: 'tool_wand', mode: 'wand', icon: 'magic-wand.svg', hint: 'hints.wand', more: { label: 'Magic Wand', rank: 11 } },
        { id: 'tool_lasso', mode: 'lasso', icon: 'lasso.svg', more: { label: 'Lasso', rank: 12 } }
      ]
    ]
  },
  {
    key: 'draw',
    slots: [
      [{ id: 'tool_fhpath' }, { id: 'tool_smooth', mode: 'smooth', icon: 'smooth-tool.svg', hint: 'hints.smooth', more: { label: 'Smooth', rank: 3 } }],
      [
        { id: 'tool_brush', mode: 'brush', icon: 'brush.svg', keys: 'W', hint: 'hints.brush' },
        { id: 'tool_blobbrush', mode: 'blobbrush', icon: 'brush.svg', keys: 'shift+B', hint: 'hints.blobbrush' }
      ],
      [{ id: 'tool_path' }, { id: 'tool_curvature', mode: 'curvature', icon: 'curvature.svg', keys: 'Y', hint: 'hints.curvature' }],
      [
        { id: 'tool_cutter', mode: 'cutter', icon: 'cutter.svg', keys: 'C', hint: 'hints.cutter' },
        { id: 'tool_scissors', mode: 'scissors', icon: 'scissors.svg', hint: 'hints.scissors', more: { label: 'Scissors', rank: 2 } }
      ]
    ]
  },
  {
    key: 'shapes',
    slots: [
      [{ id: 'tools_shapes' }],
      [{ id: 'tool_line' }],
      [{ id: 'tool_shaper', mode: 'shaper', icon: 'shaper.svg', keys: 'shift+N', hint: 'hints.shaper', more: { label: 'Shaper', rank: 1 } }],
      [{ id: 'tool_shapelib' }]
    ]
  },
  {
    key: 'modify',
    slots: [
      [
        { id: 'tool_width', mode: 'width', icon: 'width-tool.svg', hint: 'hints.width', more: { label: 'Width', rank: 4 } },
        { id: 'tool_distort', mode: 'distort', icon: 'distort-tool.svg', hint: 'hints.distort', more: { label: 'Distort', rank: 6 } },
        { id: 'tool_puppet_warp', mode: 'puppetwarp', icon: 'pin.svg', keys: 'X', hint: 'hints.puppet_warp' },
        { id: 'tool_rotate3d', mode: 'rotate3d', icon: 'rotate3d-tool.svg', hint: 'hints.rotate3d', more: { label: '3D Rotate', rank: 7 } },
        { id: 'tool_perspective', mode: 'perspective', icon: 'perspective-tool.svg', hint: 'hints.perspective', more: { label: 'Perspective grid', rank: 10 } }
      ],
      [{ id: 'tool_blend', mode: 'blend', icon: 'blend-tool.svg', hint: 'hints.blend', more: { label: 'Blend', rank: 5 } }],
      [{ id: 'tool_corners', mode: 'corners', icon: 'corner-tool.svg', hint: 'hints.corners', more: { label: 'Corners', rank: 9 } }]
    ]
  },
  { key: 'insert', slots: [[{ id: 'tool_text' }], [{ id: 'tool_image' }]] },
  {
    key: 'color',
    slots: [[
      { id: 'tool_gradient', mode: 'gradient', icon: 'gradient-tool.svg', hint: 'hints.gradient', more: { label: 'Gradient', rank: 8 } },
      { id: 'tool_eyedropper', mode: 'eyedropper', icon: 'eye_dropper.svg', keys: 'ctrl+I', hint: 'hints.eyedropper' }
    ]]
  },
  {
    key: 'view',
    slots: [[
      { id: 'ext-panning', mode: 'ext-panning', icon: 'panning.svg', hint: 'hints.panning' },
      { id: 'tool_measure', mode: 'measure', icon: 'measure.svg', hint: 'hints.measure', more: { label: 'Measure', rank: 10 } }
    ]]
  }
]

export interface ShapeToolInfo extends ToolInfo {
  mode: string
  icon: string
  /** its title in the tablet shell's Shapes flyout */
  tablet: string
  /** a canvas mode with no button on the desktop */
  tabletOnly?: true
}

/** The tools inside the Shapes flyout (`tools_shapes`), in its order. */
export const SHAPE_TOOLS: ShapeToolInfo[] = [
  { id: 'tool_rect', mode: 'rect', icon: 'rect.svg', tablet: 'Rectangle' },
  { id: 'tool_square', mode: 'square', icon: 'square.svg', tablet: 'Square', tabletOnly: true },
  { id: 'tool_ellipse', mode: 'ellipse', icon: 'ellipse.svg', tablet: 'Ellipse' },
  { id: 'tool_circle', mode: 'circle', icon: 'circle.svg', tablet: 'Circle', tabletOnly: true },
  { id: 'tool_star', mode: 'star', icon: 'star.svg', hint: 'hints.star', tablet: 'Star' },
  { id: 'tool_polygon', mode: 'polygon', icon: 'polygon.svg', hint: 'hints.polygon', tablet: 'Polygon' },
  { id: 'tool_spiral', mode: 'spiral', icon: 'spiral.svg', hint: 'hints.shape_family', tablet: 'Spiral' },
  { id: 'tool_arc', mode: 'arc', icon: 'arc.svg', hint: 'hints.shape_family', tablet: 'Arc' },
  { id: 'tool_rectgrid', mode: 'rectgrid', icon: 'grid_rect.svg', hint: 'hints.shape_family', tablet: 'Rectangular grid' },
  { id: 'tool_polargrid', mode: 'polargrid', icon: 'grid_polar.svg', hint: 'hints.shape_family', tablet: 'Polar grid' }
]

const BY_ID = new Map<string, ToolInfo>(
  [...TOOL_CATALOG.flatMap((c) => c.slots.flat()), ...SHAPE_TOOLS].map((t) => [t.id, t])
)

export const toolInfo = (id: string): ToolInfo | undefined => BY_ID.get(id)
