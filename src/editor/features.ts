/**
 * features.ts — the feature index: one entry per user docs page (`docs/user-tutorials/<slug>.md`), naming where the
 * feature lives in the editor.
 *
 * It feeds Command Search's feature results ("show me where" + "read the docs") and the "?" docs buttons on panel
 * section headers (`featureHelp.ts`). `target` is a CSS selector resolved inside the editor's own container; the
 * Right Panel tab that holds it is found from the DOM, so no tab is named here. `needs` is the hint shown when the
 * target is hidden because the selection does not suit it yet. `tests/unit/features.test.js` checks every entry has a
 * docs page and every page an entry.
 * @module features
 */

export interface Feature {
  /** the docs page (`docs/user-tutorials/<slug>.md`); also the feature's id */
  slug: string
  /** shown in Command Search */
  label: string
  /** extra search words (the label is always searched) */
  keywords?: string[]
  /** CSS selector of the control or panel section, inside the editor container */
  target: string
  /** why the target may be hidden, shown as a hint when it is */
  needs?: string
}

const SELECT_ONE = 'Select an object first.'
const SELECT_TWO = 'Select two or more objects first.'

export const FEATURES: Feature[] = [
  // Drawing & creating shapes
  { slug: 'select-and-move', label: 'Select & Move', keywords: ['pick', 'resize', 'drag'], target: '#tool_select' },
  { slug: 'rectangle-and-square', label: 'Rectangle & Square', keywords: ['box', 'rect'], target: '#tool_rect' },
  { slug: 'ellipse-and-circle', label: 'Ellipse & Circle', keywords: ['oval', 'round'], target: '#tool_ellipse' },
  { slug: 'line', label: 'Line', keywords: ['straight', 'arrow'], target: '#tool_line' },
  { slug: 'path-and-bezier', label: 'Path & Bezier', keywords: ['pen', 'curve', 'node'], target: '#tool_path' },
  { slug: 'freehand-pencil', label: 'Freehand Pencil', keywords: ['draw', 'sketch'], target: '#tool_fhpath' },
  { slug: 'curvature-tool', label: 'Curvature Tool', keywords: ['smooth curve'], target: '#tool_curvature' },
  { slug: 'text', label: 'Text', keywords: ['type', 'label', 'caption'], target: '#tool_text' },
  { slug: 'insert-image', label: 'Insert Image', keywords: ['photo', 'picture', 'png'], target: '#tool_image' },
  { slug: 'shape-library', label: 'Shape Library', keywords: ['icons', 'symbols'], target: '#tool_shapelib' },
  { slug: 'star-and-polygon', label: 'Star & Polygon', keywords: ['badge', 'hexagon'], target: '#tool_star' },
  { slug: 'connectors', label: 'Connectors', keywords: ['bind', 'link shapes', 'flowchart'], target: '#tool_line' },
  // Arranging objects
  { slug: 'alignment', label: 'Alignment', keywords: ['align', 'distribute'], target: '#align_left_btn', needs: SELECT_ONE },
  { slug: 'layering-z-order', label: 'Layering (Z-Order)', keywords: ['front', 'back', 'raise', 'lower'], target: '#arrange_to_front', needs: SELECT_ONE },
  { slug: 'grouping', label: 'Grouping', keywords: ['group', 'ungroup'], target: '#tool_group_elements', needs: SELECT_TWO },
  { slug: 'layers-panel', label: 'Layers Panel', keywords: ['layer'], target: '#layerpanel' },
  { slug: 'flip-and-rotate', label: 'Flip & Rotate', keywords: ['mirror', 'rotate'], target: '#tool_flip_h', needs: SELECT_ONE },
  { slug: 'zoom-and-pan', label: 'Zoom & Pan', keywords: ['zoom', 'scroll'], target: '#zoom' },
  // Styling
  { slug: 'fill-and-stroke-color', label: 'Fill & Stroke Color', keywords: ['colour', 'outline'], target: '#fill_color' },
  { slug: 'eyedropper', label: 'Eyedropper', keywords: ['copy style', 'pick color'], target: '#tool_eyedropper' },
  { slug: 'gradients', label: 'Gradients', keywords: ['blend colors', 'linear', 'radial'], target: '#tool_gradient' },
  { slug: 'stroke-properties', label: 'Stroke Properties', keywords: ['width', 'dash', 'cap', 'join'], target: '#stroke_style' },
  { slug: 'opacity', label: 'Opacity', keywords: ['transparency', 'see-through'], target: '#opacity' },
  { slug: 'markers-arrowheads', label: 'Markers & Arrowheads', keywords: ['arrow', 'marker'], target: '#marker_panel', needs: 'Select a line or path first.' },
  { slug: 'fonts', label: 'Fonts', keywords: ['typeface', 'google fonts'], target: '#tool_font_family', needs: 'Select a text object first.' },
  { slug: 'style-presets', label: 'Style Presets', keywords: ['class', 'saved style'], target: '#elem_class', needs: SELECT_ONE },
  // Combining & shaping
  { slug: 'boolean-operations', label: 'Boolean Operations', keywords: ['union', 'subtract', 'intersect', 'merge'], target: '#tool_bool_ops', needs: SELECT_TWO },
  { slug: 'clipping-and-masking', label: 'Clipping & Masking', keywords: ['clip', 'mask', 'crop', 'feather'], target: '#clipmask_panel', needs: SELECT_ONE },
  { slug: 'scissors', label: 'Scissors', keywords: ['cut path', 'split path', 'open path', 'remove segment', 'break'], target: '#tool_scissors' },
  { slug: 'cutter-knife', label: 'Cutter (Knife)', keywords: ['slice', 'cut', 'split'], target: '#tool_cutter' },
  // Effects
  { slug: 'blur', label: 'Blur', keywords: ['soften'], target: '#blur', needs: SELECT_ONE },
  { slug: 'drop-shadow', label: 'Drop Shadow', keywords: ['shadow'], target: '#shadow_panel', needs: SELECT_ONE },
  { slug: 'color-shift', label: 'Color Shift', keywords: ['hue', 'recolor', 'saturation'], target: '#color_shift_panel', needs: SELECT_ONE },
  // Canvas & view
  { slug: 'grid-and-snapping', label: 'Grid & Snapping', keywords: ['grid', 'snap', 'isometric'], target: '#grid_settings' },
  { slug: 'canvas-settings', label: 'Canvas Settings', keywords: ['page size', 'background'], target: '#tool_canvas_settings' },
  { slug: 'wireframe-and-source', label: 'Wireframe View', keywords: ['outline view', 'outlines'], target: '#tool_wireframe' },
  { slug: 'theme-toggle', label: 'Light & Dark Theme', keywords: ['dark mode', 'light mode', 'theme'], target: '#main_button' },
  // Files & history
  { slug: 'frame', label: 'Frame', keywords: ['artboard', 'region'], target: '#tool_frame' },
  { slug: 'export', label: 'Export', keywords: ['png', 'jpg', 'pdf', 'webp'], target: '#main_button' },
  { slug: 'open-save-import', label: 'Open, Save & Import', keywords: ['file', 'svg'], target: '#main_button' },
  { slug: 'editing-basics', label: 'Editing Basics', keywords: ['undo', 'redo', 'clone', 'delete'], target: '#tool_undo' }
]

/** The feature with this slug. */
export const featureBySlug = (slug: string): Feature | undefined => FEATURES.find((f) => f.slug === slug)

/**
 * The docs page of a feature, or null when the host turned docs links off (`docsBaseUrl: ''`).
 * @param base `curConfig.docsBaseUrl`
 */
export const docsUrl = (base: string, slug: string): string | null =>
  base ? `${base.replace(/\/?$/, '/')}${slug}` : null
