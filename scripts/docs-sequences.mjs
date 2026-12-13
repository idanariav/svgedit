/**
 * docs-sequences.mjs — the step-by-step picture sequences of the user guide, played by the site's `<StepPlayer>`.
 *
 * One entry per guide page that has a sequence (the others keep a single picture): `crop`, the parts of the editor
 * every frame shows (their union over the whole sequence, so the frame never moves), and `steps`. A step runs
 * `setup`, points the cursor at `point` (a selector, outlined, or a document point), takes the frame with its
 * `caption`, then runs `then` (usually the click the frame pointed at). `t` is the toolkit of
 * `docs-screenshots.mjs`: `js(code)` runs page code with `e`, `c` and the drawing helpers, `cmd(id)`, `click(sel)`,
 * `down([x, y], { shift })` / `move([x, y])` / `up()` drive the real mouse in document coordinates, `key(k)`.
 */

/** Two overlapping shapes, both selected. */
const twoShapes = (t) => t.js(`
  const r = add('rect', { x: 60, y: 60, width: 200, height: 150, rx: 16, fill: '#fb923c', stroke: '#9a3412', 'stroke-width': 4 })
  const o = add('ellipse', { cx: 270, cy: 200, rx: 110, ry: 80, fill: '#60a5fa', stroke: '#1e3a8a', 'stroke-width': 4 })
  sel(r, o)
`)

const openBoolMenu = (t) => t.click('#tool_bool_ops')

/** What a frame shows: the tool column, the canvas and the right panel; with the top bar; the panel side only. */
const WITH_TOOLS = ['#tools_left', '#canvasBackground', '#sidepanels']
const WITH_TOP = ['#tools_top', '#tools_left', '#canvasBackground', '#sidepanels']
const PANEL = ['#canvasBackground', '#sidepanels']

/** Page code for the shared demo shapes (an orange card, a blue oval over it, a word). */
const RECT = "add('rect', { x: 60, y: 60, width: 180, height: 130, rx: 14, fill: '#fb923c', stroke: '#9a3412', 'stroke-width': 4 })"
const OVAL = "add('ellipse', { cx: 330, cy: 200, rx: 100, ry: 75, fill: '#60a5fa', stroke: '#1e3a8a', 'stroke-width': 4 })"
const WORD = "(() => { const w = add('text', { x: 70, y: 200, 'font-size': 64, 'font-family': 'sans-serif', fill: '#0f172a' }); w.textContent = 'Hello'; return w })()"
/** an F, so a flip either way shows */
const LETTER_F = "add('polygon', { points: '170,60 330,60 330,105 225,105 225,145 305,145 305,190 225,190 225,280 170,280', fill: '#a78bfa', stroke: '#5b21b6', 'stroke-width': 4 })"
const all = 'sel(...c.getSvgContent().querySelectorAll("rect, ellipse, polygon, path, line, text"))'
/** open the shapes group in the left column */
const openShapes = (t) => t.js('document.querySelector("#tools_shapes").setAttribute("opened", "opened")')
const openMainMenu = (t) => t.click('#main_button')

export const SEQUENCES = {
  'rectangle-and-square': {
    crop: ['#tools_left', '#canvasBackground', '#sidepanels'],
    steps: [
      { caption: 'Click the Rectangle tool in the shapes group, or press R.', point: '#tools_shapes', then: (t) => t.key('r') },
      { caption: 'Drag on the canvas to draw it.', setup: async (t) => { await t.down([70, 70]); await t.move([290, 230]) } },
      { caption: 'Let go: the rectangle is drawn and selected, its size in the right panel.', setup: (t) => t.up() },
      { caption: 'Raise Corner Radius to round the corners.', point: '#rect_rx', then: (t) => t.fill('#rect_rx', 30) },
      { caption: 'The corners round off; 0 makes them sharp again.' },
      { caption: 'Hold Shift while you drag to keep it a perfect square.', setup: async (t) => { await t.key('r'); await t.down([330, 60], { shift: true }); await t.move([440, 250]) } },
      { caption: 'A square, as wide as it is tall.', setup: (t) => t.up() }
    ]
  },
  'boolean-operations': {
    crop: ['#canvasBackground', '#sidepanels'],
    steps: [
      { caption: 'Draw two overlapping shapes and select both.', setup: twoShapes },
      { caption: 'Open the Boolean menu in the Combine section.', point: '#tool_bool_ops', then: openBoolMenu },
      { caption: 'Click Union.', point: '#tool_bool_union', then: (t) => t.click('#tool_bool_union') },
      { caption: 'The two fuse into one shape.' },
      { caption: 'Undo, then choose Subtract.', setup: async (t) => { await t.js('e.svgCanvas.undoMgr.undo(); sel(...c.getSvgContent().querySelectorAll("rect, ellipse"))'); await openBoolMenu(t) }, point: '#tool_bool_subtract', then: (t) => t.click('#tool_bool_subtract') },
      { caption: 'The top shape cuts its outline out of the bottom one.' },
      { caption: 'Undo, then choose Intersect.', setup: async (t) => { await t.js('e.svgCanvas.undoMgr.undo(); sel(...c.getSvgContent().querySelectorAll("rect, ellipse"))'); await openBoolMenu(t) }, point: '#tool_bool_intersect', then: (t) => t.click('#tool_bool_intersect') },
      { caption: 'Only the overlap is kept.' }
    ]
  },
  'clipping-and-masking': {
    crop: ['#canvasBackground', '#sidepanels'],
    steps: [
      {
        caption: 'Put the object to show on top of the shape that will be its window.',
        setup: (t) => t.js(`
          const ns = 'http://www.w3.org/2000/svg'
          const svg = c.getSvgContent()
          let defs = svg.querySelector('defs')
          if (!defs) { defs = document.createElementNS(ns, 'defs'); svg.prepend(defs) }
          const grad = document.createElementNS(ns, 'linearGradient')
          Object.entries({ id: 'docs_sunset', x1: 0, y1: 0, x2: 0, y2: 1 }).forEach(([k, v]) => grad.setAttribute(k, v))
          for (const [offset, color] of [[0, '#f43f5e'], [0.5, '#f59e0b'], [1, '#22c55e']]) {
            const stop = document.createElementNS(ns, 'stop')
            stop.setAttribute('offset', offset)
            stop.setAttribute('stop-color', color)
            grad.append(stop)
          }
          defs.append(grad)
          add('ellipse', { cx: 250, cy: 170, rx: 120, ry: 120, fill: '#e2e8f0', stroke: '#64748b', 'stroke-width': 3 })
          add('rect', { x: 60, y: 40, width: 380, height: 260, fill: 'url(#docs_sunset)', opacity: 0.85 })
        `)
      },
      { caption: 'Select both.', setup: (t) => t.js('sel(...c.getSvgContent().querySelectorAll("ellipse, rect"))') },
      { caption: 'Click Set Mask in the Combine section (Set Clip makes a hard cut instead).', point: '#tool_mask_set', then: (t) => t.click('#tool_mask_set') },
      { caption: 'The object now shows only through the window shape.', setup: (t) => t.js('sel(c.getSvgContent().querySelector("[mask]"))') },
      { caption: 'Raise Feather in the Effects tab to soften the edge.', setup: (t) => t.js('e.rightPanel.activateTab("effects")'), point: '#clipmask_feather', then: (t) => t.fill('#clipmask_feather', 14) },
      { caption: 'The edge fades softly.' },
      { caption: 'Release takes the clip or mask off again.', point: '#clipmask_release' }
    ]
  },
  'select-and-move': {
    crop: WITH_TOOLS,
    steps: [
      { caption: 'Pick the Select tool (the arrow), or press V.', setup: (t) => t.js(`${RECT}; ${OVAL}`), point: '#tool_select', then: (t) => t.key('v') },
      { caption: 'Click an object: a box with handles appears around it.', setup: (t) => t.clickDoc([110, 100]) },
      { caption: 'Drag it to a new spot.', setup: async (t) => { await t.down([110, 100]); await t.move([150, 120]) } },
      { caption: 'Let go: it stays where you put it.', setup: (t) => t.up() },
      { caption: 'Drag a corner handle to resize it.', setup: async (t) => { await t.downOn('#selectorGrip_resize_se'); await t.moveBy(50, 30) }, then: (t) => t.up() },
      { caption: 'Shift-click a second object: both are selected and move together.', setup: (t) => t.clickDoc([380, 240], { shift: true }) }
    ]
  },
  'ellipse-and-circle': {
    crop: WITH_TOOLS,
    steps: [
      { caption: 'Pick the Ellipse tool in the shapes group, or press E.', point: '#tools_shapes', then: (t) => t.key('e') },
      { caption: 'Press where its centre goes and drag outward.', setup: async (t) => { await t.down([130, 160]); await t.move([225, 225]) } },
      { caption: 'Let go: the ellipse is drawn and selected.', setup: (t) => t.up() },
      { caption: 'Hold Shift while you drag for a perfect circle.', setup: async (t) => { await t.key('e'); await t.down([375, 170], { shift: true }); await t.move([445, 235]) } },
      { caption: 'A circle, as wide as it is tall.', setup: (t) => t.up() },
      { caption: 'Lower its Arc below 360° to cut a pie slice.', point: '#ellipse_arc', then: (t) => t.fill('#ellipse_arc', 270) },
      { caption: 'A three-quarter pie.' }
    ]
  },
  line: {
    crop: WITH_TOOLS,
    steps: [
      { caption: 'Pick the Line tool, or press L.', point: '#tool_line', then: (t) => t.key('l') },
      { caption: 'Drag from the start point to the end point.', setup: async (t) => { await t.down([60, 270]); await t.move([400, 80]) } },
      { caption: 'Let go: a straight line, its end points in the right panel.', setup: (t) => t.up() },
      { caption: 'Type exact end points for an exact length.', point: '#line_x2', then: (t) => t.fill('#line_x2', 440) },
      { caption: 'Pick an arrowhead under End, in the Markers section.', point: '#end_marker_list_opts', then: (t) => t.fill('#end_marker_list_opts', 'rightarrow') },
      { caption: 'The line ends in an arrow.' }
    ]
  },
  'path-and-bezier': {
    crop: WITH_TOP,
    steps: [
      { caption: 'Pick the Path tool, or press P.', point: '#tool_path', then: (t) => t.key('p') },
      { caption: 'Click to drop points one at a time.', setup: async (t) => { await t.clickDoc([70, 260]); await t.clickDoc([180, 80]); await t.clickDoc([300, 250]) } },
      { caption: 'Drag as you place a point to curve the segment.', setup: async (t) => { await t.down([430, 140]); await t.move([470, 60]) }, then: (t) => t.up() },
      { caption: 'Click the first point to close the shape.', point: [70, 260], then: (t) => t.clickDoc([70, 260]) },
      { caption: 'Double-click the path to edit its points.', setup: (t) => t.clickDoc([250, 200], { double: true }) },
      { caption: 'Drag a point to reshape the path.', setup: async (t) => { await t.downOn('#pathpointgrip_1'); await t.moveBy(-30, -10) }, then: (t) => t.up() },
      { caption: 'Link control points keeps a curve point smooth; turn it off to make a sharp corner.', point: '#tool_node_link' }
    ]
  },
  'freehand-pencil': {
    crop: WITH_TOOLS,
    steps: [
      { caption: 'Pick the Pencil tool, or press Q.', point: '#tool_fhpath', then: (t) => t.key('q') },
      { caption: 'Press and drag: the line follows the pointer.', setup: async (t) => { await t.down([50, 200]); await t.trace([[90, 140], [130, 120], [170, 150], [200, 210], [240, 240], [280, 220]]) } },
      { caption: 'Let go to finish the stroke.', setup: async (t) => { await t.trace([[320, 160], [360, 120], [400, 130], [440, 180]]); await t.up() } },
      { caption: 'It becomes a smooth path: raise Stroke width to make it bolder.', setup: (t) => t.js('sel(c.getSvgContent().querySelector("path"))'), point: '#stroke_width', then: (t) => t.fill('#stroke_width', 12) },
      { caption: 'A bolder line.' }
    ]
  },
  'curvature-tool': {
    crop: WITH_TOOLS,
    steps: [
      { caption: 'Pick the Curvature tool, or press Y.', point: '#tool_curvature', then: (t) => t.key('y') },
      { caption: 'Click points across the canvas: a smooth curve threads through them.', setup: async (t) => { await t.clickDoc([50, 250]); await t.clickDoc([150, 80]); await t.clickDoc([250, 250]) } },
      { caption: 'Shift-click for a sharp corner instead of a bend.', setup: async (t) => { await t.clickDoc([350, 80], { shift: true }); await t.clickDoc([450, 250]) } },
      { caption: 'Press Esc, or double-click the last point, to finish the curve.', setup: (t) => t.key('Escape') }
    ]
  },
  text: {
    crop: WITH_TOOLS,
    steps: [
      { caption: 'Pick the Text tool, or press T.', point: '#tool_text', then: (t) => t.key('t') },
      { caption: 'Click on the canvas and type.', setup: async (t) => { await t.clickDoc([60, 170]); await t.type('Hello there') } },
      { caption: 'Press Enter to finish (Shift+Enter starts a new line). Its settings are in the Text tab.', setup: (t) => t.key('Enter') },
      { caption: 'Make it Bold.', point: '#tool_bold', then: (t) => t.click('#tool_bold') },
      { caption: 'Change the Size.', point: '#font_size', then: (t) => t.fill('#font_size', 56) },
      { caption: 'Font family picks another typeface.', point: '#tool_font_family' }
    ]
  },
  'insert-image': {
    crop: WITH_TOOLS,
    steps: [
      { caption: 'Pick the Image tool, or press M.', point: '#tool_image', then: (t) => t.click('#tool_image') },
      { caption: 'Choose a file, drop one on the dialog, or paste an image address.', point: '#image_dropzone', crop: ['#image_import_box'], then: (t) => t.files('#image_file_input', 'src/editor/images/logo.svg') },
      { caption: 'Check the preview, then click Insert.', point: '#image_import_ok', crop: ['#image_import_box'], then: (t) => t.click('#image_import_ok') },
      { caption: 'The image is placed on the canvas, selected.' },
      { caption: 'Drag a corner handle to resize it.', setup: async (t) => { await t.js('sel(c.getSvgContent().querySelector("image"))'); await t.downOn('#selectorGrip_resize_se'); await t.moveBy(60, 40) }, then: (t) => t.up() }
    ]
  },
  'shape-library': {
    crop: WITH_TOOLS,
    steps: [
      { caption: 'Click the Shape library tool.', point: '#tool_shapelib', then: (t) => t.click('#tool_shapelib') },
      { caption: 'Browse the categories and click a shape.', crop: ['se-shape-library'] }
    ]
  },
  'star-and-polygon': {
    crop: WITH_TOP,
    steps: [
      { caption: 'Open the shapes group and pick Star.', setup: openShapes, point: '#tool_star', then: (t) => t.click('#tool_star') },
      { caption: 'Press where its centre goes and drag outward.', setup: async (t) => { await t.down([140, 170]); await t.move([225, 250]) } },
      { caption: 'Let go: a star. Points and Pointy in the options bar change it.', setup: (t) => t.up(), point: '#starNumPoints', then: (t) => t.fill('#starNumPoints', 8) },
      { caption: 'Eight points.' },
      { caption: 'Polygon, in the same group, draws even sides; Sides sets how many.', setup: async (t) => { await openShapes(t); await t.click('#tool_polygon'); await t.down([375, 170]); await t.move([450, 245]); await t.up() }, point: '#polySides' }
    ]
  },
  connectors: {
    crop: WITH_TOOLS,
    steps: [
      { caption: 'Draw two shapes, then pick the Line tool (L).', setup: (t) => t.js(`${RECT}; ${OVAL}`), point: '#tool_line', then: (t) => t.key('l') },
      { caption: 'Drag from one shape to the other: each end snaps to a shape’s edge.', setup: async (t) => { await t.down([150, 125]); await t.move([330, 200]) } },
      { caption: 'Let go: the line is bound to both shapes.', setup: (t) => t.up() },
      { caption: 'Move a shape: the line follows it.', setup: async (t) => { await t.key('v'); await t.down([390, 240]); await t.move([400, 300]) } },
      { caption: 'It stays attached wherever the shapes go. Hold Alt while drawing for a free line instead.', setup: (t) => t.up() }
    ]
  },
  alignment: {
    crop: WITH_TOP,
    steps: [
      {
        caption: 'Select an object and open Align in the top bar.',
        setup: (t) => t.js(`${RECT}; ${OVAL}; sel(add('rect', { x: 140, y: 230, width: 90, height: 70, fill: '#4ade80', stroke: '#166534', 'stroke-width': 4 }))`),
        point: '#tool_position',
        then: (t) => t.click('#tool_position')
      },
      { caption: 'Align Center moves it to the middle of the page.', point: '#tool_poscenter', then: (t) => t.click('#tool_poscenter') },
      { caption: 'Centred on the page.' },
      { caption: 'With several selected, open Align again.', setup: (t) => t.js(all), point: '#tool_align_multi', then: (t) => t.click('#tool_align_multi') },
      { caption: 'Align Left lines up their left edges.', point: '#tool_align_multi se-list-item[value="l"]', then: (t) => t.click('#tool_align_multi se-list-item[value="l"]') },
      { caption: 'Their left edges line up.' }
    ]
  },
  'layering-z-order': {
    crop: WITH_TOP,
    steps: [
      { caption: 'Select the shape at the back.', setup: (t) => t.js(`sel(${RECT}); ${OVAL}; sel(c.getSvgContent().querySelector('rect'))`) },
      { caption: 'Open Arrange in the top bar.', point: '#tool_arrange', then: (t) => t.click('#tool_arrange') },
      { caption: 'Choose Bring to Front.', point: '#arrange_front', then: (t) => t.click('#arrange_front') },
      { caption: 'It now sits above the other.' },
      { caption: 'Send Backward moves it one step down again.', setup: (t) => t.click('#tool_arrange'), point: '#arrange_backward', then: (t) => t.click('#arrange_backward') },
      { caption: 'Back underneath.' }
    ]
  },
  grouping: {
    crop: WITH_TOP,
    steps: [
      { caption: 'Select two or more objects.', setup: twoShapes },
      { caption: 'Press G, or click Group in the top bar.', setup: (t) => t.key('g') },
      { caption: 'One box now surrounds them all.' },
      { caption: 'Drag the group: every piece moves together.', setup: async (t) => { await t.down([120, 100]); await t.move([160, 130]) }, then: (t) => t.up() },
      { caption: 'Ungroup, in the top bar, makes them independent again.', setup: (t) => t.cmd('tool_ungroup') }
    ]
  },
  'layers-panel': {
    crop: PANEL,
    steps: [
      { caption: 'Open the Layers tab.', setup: (t) => t.js(`${RECT}; ${OVAL}`), point: '.sidepanel_tab[data-tab="layers"]', then: (t) => t.click('.sidepanel_tab[data-tab="layers"]') },
      { caption: 'Click New Layer.', point: '#layer_new', then: (t) => t.click('#layer_new') },
      { caption: 'Name it and press Enter.', crop: ['se-text-prompt-dialog'], then: async (t) => { await t.type(' sketch'); await t.key('Enter') } },
      { caption: 'What you draw now lands on the new layer, the active one.', setup: (t) => t.js(`${LETTER_F}`) },
      { caption: 'The eye hides a layer and everything on it.', point: '#layerlist tr.layer >> nth=1 >> td.layervis', then: (t) => t.click('#layerlist tr.layer >> nth=1 >> td.layervis') },
      { caption: 'Layer 1 is hidden until you click its eye again.' }
    ]
  },
  'flip-and-rotate': {
    crop: WITH_TOP,
    steps: [
      { caption: 'Select an object.', setup: (t) => t.js(`sel(${LETTER_F})`) },
      { caption: 'Click Flip Horizontally.', point: '#tool_flip_h', then: (t) => t.click('#tool_flip_h') },
      { caption: 'It mirrors left to right.' },
      { caption: 'Click Flip Vertically.', point: '#tool_flip_v', then: (t) => t.click('#tool_flip_v') },
      { caption: 'It mirrors top to bottom.' },
      { caption: 'Drag the round handle above the selection to rotate it.', setup: async (t) => { await t.downOn('#selectorGrip_rotate'); await t.moveBy(90, 25) }, then: (t) => t.up() },
      { caption: 'Turned. For an exact angle, open Advanced in the Design tab and type it.' }
    ]
  },
  'zoom-and-pan': {
    crop: WITH_TOP,
    steps: [
      { caption: 'The zoom level is at the top right: click it to pick a level.', setup: (t) => t.js(`${RECT}; ${OVAL}; ${WORD}`), point: '#zoom' },
      { caption: 'Ctrl/Cmd + ↑ (or Ctrl/Cmd + mouse wheel) zooms in.', setup: (t) => t.cmd('zoom_in') },
      { caption: 'Drag with the Hand tool, or hold Space and drag, to slide the view.', point: '#ext-panning' },
      { caption: 'Fit to canvas brings the whole page back into view.', setup: (t) => t.cmd('zoom_fit') }
    ]
  },
  'fill-and-stroke-color': {
    crop: [...WITH_TOOLS, '#tools_bottom'],
    steps: [
      { caption: 'Select a shape.', setup: (t) => t.js(`sel(${RECT})`) },
      { caption: 'Click a colour in the palette: it fills the shape.', point: '#palette .palette_item:nth-of-type(12)', then: (t) => t.click('#palette .palette_item:nth-of-type(12)') },
      { caption: 'A new fill.' },
      { caption: 'Shift-click a colour to paint the outline instead.', point: '#palette .palette_item:nth-of-type(28)', then: (t) => t.click('#palette .palette_item:nth-of-type(28)', { modifiers: ['Shift'] }) },
      { caption: 'A new outline.' },
      { caption: 'The Fill and Stroke swatches open the full colour picker, gradients included.', point: '#fill_color' }
    ]
  },
  eyedropper: {
    crop: WITH_TOOLS,
    steps: [
      { caption: 'Select the shape to restyle.', setup: (t) => t.js(`${RECT}; sel(add('ellipse', { cx: 360, cy: 170, rx: 90, ry: 70, fill: '#e5e7eb', stroke: '#6b7280', 'stroke-width': 2 }))`) },
      { caption: 'Pick the Eyedropper (Ctrl/Cmd + I) from Additional tools.', point: '#tools_overflow', then: (t) => t.cmd('tool_eyedropper') },
      { caption: 'Click the shape whose look you want.', point: [150, 125], then: (t) => t.clickDoc([150, 125]) },
      { caption: 'Choose Apply style to selection.', point: 'a[data-action="styleToSelection"]', then: (t) => t.click('a[data-action="styleToSelection"]') },
      { caption: 'The selected shape takes on that look.' }
    ]
  },
  gradients: {
    crop: WITH_TOP,
    steps: [
      { caption: 'Select a shape.', setup: (t) => t.js("sel(add('rect', { x: 60, y: 60, width: 380, height: 220, rx: 20, fill: '#38bdf8', stroke: 'none' }))") },
      { caption: 'Pick the Gradient tool from Additional tools.', point: '#tools_overflow', then: (t) => t.cmd('tool_gradient') },
      { caption: 'Drag across the shape: the gradient runs along your drag.', setup: async (t) => { await t.down([90, 170]); await t.move([410, 170]) } },
      { caption: 'Let go: a linear gradient, with its ends on the canvas to drag.', setup: (t) => t.up() },
      { caption: 'The options bar switches between Fill and Stroke, or starts a new linear or radial gradient.', point: '#tool_options_panel' }
    ]
  },
  'stroke-properties': {
    crop: PANEL,
    steps: [
      { caption: 'Select a shape with an outline.', setup: (t) => t.js("sel(add('path', { d: 'M60 260 L160 90 L260 260 L360 90 L440 200', fill: 'none', stroke: '#334155', 'stroke-width': 5 }))") },
      { caption: 'Raise Stroke width.', point: '#stroke_width', then: (t) => t.fill('#stroke_width', 16) },
      { caption: 'The outline thickens.' },
      { caption: 'Pick a dash style.', point: '#stroke_style', then: (t) => t.fill('#stroke_style', '5,5') },
      { caption: 'Dashed.' },
      { caption: 'Back to a solid line, set Cap and Join to round for soft ends and corners.', setup: (t) => t.fill('#stroke_style', 'none'), point: '#stroke_linecap', then: async (t) => { await t.fill('#stroke_linecap', 'round'); await t.fill('#stroke_linejoin', 'round') } },
      { caption: 'Rounded ends and corners.' }
    ]
  },
  opacity: {
    crop: PANEL,
    steps: [
      { caption: 'Select an object.', setup: (t) => t.js(`${RECT}; sel(${OVAL})`) },
      { caption: 'Lower Opacity.', point: '#opacity', then: (t) => t.fill('#opacity', 40) },
      { caption: 'Whatever sits behind it shows through; 100 makes it solid again.' }
    ]
  },
  'markers-arrowheads': {
    crop: PANEL,
    steps: [
      { caption: 'Select a line or path.', setup: (t) => t.js("sel(add('line', { x1: 70, y1: 250, x2: 430, y2: 100, stroke: '#334155', 'stroke-width': 6 }))") },
      { caption: 'Pick an arrowhead under End, in the Markers section.', point: '#end_marker_list_opts', then: (t) => t.fill('#end_marker_list_opts', 'rightarrow') },
      { caption: 'An arrow at the end.' },
      { caption: 'Pick one under Start too for a double-ended arrow.', point: '#start_marker_list_opts', then: (t) => t.fill('#start_marker_list_opts', 'leftarrow') },
      { caption: 'Arrows at both ends. Head position sets where the tip sits.' }
    ]
  },
  fonts: {
    crop: PANEL,
    steps: [
      { caption: 'Select a text object.', setup: (t) => t.js(`sel(${WORD})`) },
      { caption: 'Open Font family in the Text tab.', point: '#tool_font_family', then: (t) => t.click('#tool_font_family') },
      { caption: 'Pick a typeface: the text updates.', crop: ['#tool_font_family'] },
      { caption: 'The Font library button beside it finds more fonts, Google Fonts included.', setup: (t) => t.key('Escape'), point: '#tool_font_library' }
    ]
  },
  'style-presets': {
    crop: PANEL,
    steps: [
      { caption: 'Style an object the way you like it.', setup: (t) => t.js("sel(add('rect', { x: 60, y: 70, width: 170, height: 120, rx: 24, fill: '#fde68a', stroke: '#b45309', 'stroke-width': 6, 'stroke-dasharray': '14,8' }))") },
      { caption: 'Click + beside Class to save its look as a preset.', point: '#elem_class button.add' }
    ]
  },
  'cutter-knife': {
    crop: WITH_TOOLS,
    steps: [
      { caption: 'Select the shape to cut.', setup: (t) => t.js("sel(add('ellipse', { cx: 250, cy: 170, rx: 170, ry: 120, fill: '#f472b6', stroke: '#9d174d', 'stroke-width': 4 }))") },
      { caption: 'Pick the Cutter, or press C.', point: '#tool_cutter', then: (t) => t.key('c') },
      { caption: 'Drag a line across the shape.', setup: async (t) => { await t.down([60, 40]); await t.move([440, 300]) } },
      { caption: 'Let go: it splits into separate pieces.', setup: (t) => t.up() },
      { caption: 'Each piece moves on its own. Clicks instead of a drag cut along a zigzag; Enter finishes it.', setup: async (t) => { await t.key('v'); await t.clickDoc([480, 320]); await t.down([330, 110]); await t.move([380, 70]) }, then: (t) => t.up() }
    ]
  },
  blur: {
    crop: PANEL,
    steps: [
      { caption: 'Select an object.', setup: (t) => t.js(`${RECT}; sel(${OVAL})`) },
      { caption: 'In the Effects tab, raise Blur Amount.', setup: (t) => t.js('e.rightPanel.activateTab("effects")'), point: '#blur', then: (t) => t.fill('#blur', 5) },
      { caption: 'Soft and hazy; 0 makes it crisp again.' }
    ]
  },
  'drop-shadow': {
    crop: PANEL,
    steps: [
      { caption: 'Select an object.', setup: (t) => t.js(`sel(${RECT})`) },
      { caption: 'In the Effects tab, turn the Drop Shadow on.', setup: (t) => t.js('e.rightPanel.activateTab("effects")'), point: '#shadow_enabled', then: (t) => t.click('#shadow_enabled') },
      { caption: 'A shadow appears; its settings open below.' },
      { caption: 'Angle moves it around the object.', point: '#shadow_angle', then: (t) => t.fill('#shadow_angle', 135) },
      { caption: 'Blur softens it; Opacity and Color finish the look.', point: '#shadow_blur', then: (t) => t.fill('#shadow_blur', 14) },
      { caption: 'A soft shadow.' }
    ]
  },
  'color-shift': {
    crop: PANEL,
    steps: [
      { caption: 'Select one or more coloured shapes.', setup: (t) => t.js(`${RECT}; ${OVAL}; ${all}`) },
      { caption: 'In the Effects tab, move Hue: the colours rotate.', setup: (t) => t.js('e.rightPanel.activateTab("effects")'), point: '#color_shift_h', then: (t) => t.fill('#color_shift_h', 140) },
      { caption: 'New colours, same relationships between them.' },
      { caption: 'Saturation and Lightness make them richer or softer; Reset brings the originals back.', point: '#color_shift_reset' }
    ]
  },
  'grid-and-snapping': {
    crop: WITH_TOP,
    steps: [
      { caption: 'Open the Grid settings in the top bar.', setup: (t) => t.js(`${RECT}`), point: '#grid_settings', then: (t) => t.click('#grid_settings') },
      { caption: 'Turn on Show grid.', point: '#grid_show', then: (t) => t.click('#grid_show') },
      { caption: 'Turn on Snap: shapes lock to the grid lines as you draw and move them.', point: '#grid_snap', then: (t) => t.click('#grid_snap') },
      { caption: 'Change the grid shape for isometric or perspective drawing.', point: '#grid_shape_sel', then: (t) => t.fill('#grid_shape_sel', 'isometric') },
      { caption: 'An isometric grid.' }
    ]
  },
  'canvas-settings': {
    crop: WITH_TOP,
    steps: [
      { caption: 'Open Canvas settings in the top bar.', setup: (t) => t.js(`${RECT}; ${OVAL}`), point: '#tool_canvas_settings', then: (t) => t.click('#tool_canvas_settings') },
      { caption: 'Type a Width and Height, or pick a size preset, then Apply.', point: '#canvas_w' }
    ]
  },
  'wireframe-and-source': {
    crop: WITH_TOP,
    steps: [
      { caption: 'Click Wireframe in the top bar, or press F.', setup: (t) => t.js(`${RECT}; ${OVAL}; ${WORD}`), point: '#tool_wireframe', then: (t) => t.click('#tool_wireframe') },
      { caption: 'Colours vanish and every outline shows, hidden ones included.' },
      { caption: 'Click it again for the normal view.', point: '#tool_wireframe', then: (t) => t.click('#tool_wireframe') },
      { caption: 'Back to normal.' }
    ]
  },
  'theme-toggle': {
    crop: WITH_TOP,
    steps: [
      { caption: 'Open the main menu and choose Editor Preferences.', setup: async (t) => { await t.js(`${RECT}; ${OVAL}`); await openMainMenu(t) }, point: '#tool_editor_prefs', then: (t) => t.click('#tool_editor_prefs') },
      { caption: 'Pick Dark (or Light) under Theme, then OK.', point: '#theme_select', then: async (t) => { await t.fill('#theme_select', 'dark'); await t.click('#tool_prefs_save') } },
      { caption: 'The editor switches to its dark look; your drawing does not change.' }
    ]
  },
  frame: {
    crop: WITH_TOP,
    steps: [
      { caption: 'Click Frame in the top bar, or press U.', setup: (t) => t.js(`${RECT}; ${OVAL}`), point: '#tool_frame', then: (t) => t.key('u') },
      { caption: 'Drag around the part you want to export.', setup: async (t) => { await t.down([40, 40]); await t.move([270, 220]) } },
      { caption: 'Let go: a dashed frame, selected.', setup: (t) => t.up() },
      { caption: 'Name it in the Frame section; Export can then crop to it.', point: '#frame_name', then: (t) => t.fill('#frame_name', 'Card') },
      { caption: 'Its name shows on the canvas.' }
    ]
  },
  export: {
    crop: WITH_TOP,
    steps: [
      { caption: 'Open the main menu and choose Export.', setup: async (t) => { await t.js(`${RECT}; ${OVAL}`); await openMainMenu(t) }, point: '#tool_export', then: (t) => t.click('#tool_export') },
      { caption: 'Pick a format, a scale and the region (the whole page, or a frame), then Export.', point: '#export_ok' }
    ]
  },
  'open-save-import': {
    crop: WITH_TOP,
    steps: [
      { caption: 'Save SVG (S) downloads the drawing as an SVG file.', setup: async (t) => { await t.js(`${RECT}; ${OVAL}`); await openMainMenu(t) }, point: '#tool_save' },
      { caption: 'Open SVG loads a file in place of the current drawing.', point: '#tool_open' },
      { caption: 'Import SVG adds a file on top of the current drawing. You can also drop an SVG on the canvas.', point: '#tool_import' }
    ]
  },
  'editing-basics': {
    crop: WITH_TOP,
    steps: [
      { caption: 'Draw a shape.', setup: async (t) => { await t.key('r'); await t.down([60, 60]); await t.move([240, 190]); await t.up() } },
      { caption: 'Ctrl/Cmd + Z (or the Undo arrow) takes it back.', point: '#tool_undo', then: (t) => t.click('#tool_undo') },
      { caption: 'Ctrl/Cmd + Y (or Redo) puts it back.', point: '#tool_redo', then: (t) => t.click('#tool_redo') },
      { caption: 'Select it and click Duplicate, or press D: a copy appears beside it.', setup: (t) => t.js("sel(c.getSvgContent().querySelector('rect'))"), point: '#tool_clone', then: (t) => t.click('#tool_clone') },
      { caption: 'Delete (or the Delete key) removes the selection.', point: '#tool_delete', then: (t) => t.click('#tool_delete') },
      { caption: 'The copy is gone; Undo would bring it back.' }
    ]
  }
}
