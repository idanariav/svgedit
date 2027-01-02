// @ts-check
/**
 * panelCommands.js — the commands behind the panel / menu buttons, as real
 * registry commands (see commands.js, coreCommands.js). Each one used to be a
 * `$click` binding in a panel that the registry only wrapped as an *adapter*
 * (`run` = click the button). Now the button is a view (`command="<id>"` in the
 * markup) and `run` calls the same panel method directly, so a hotkey, the
 * favorites menu, the tablet shell, `editor.automation` or a host can run it
 * without the button being rendered.
 *
 * Ids are persisted user data (hotkey overrides, favorites): they are the
 * buttons' existing ids and must never be renamed. `enabled` mirrors what the
 * panels already did to the button's `disabled` state; a command without one is
 * always runnable, as its button always was.
 * @module panelCommands
 */

import { canClip, canDeleteLayer, canMoveLayerDown, canMoveLayerUp, canMakeMask, canDrawInside, hasClipOrMask, hasMask, needsGroup, needsSelection, needsTwo, selectedOf } from './commandGates.ts'
import { registerLayerCommands } from './layerCommands.ts'
import { registerAppearanceCommands } from './appearanceCommands.ts'
import { registerPaletteCommands } from './paletteCommands.ts'
import { registerColorVisionCommands } from './colorVision.ts'
import { BLEND_MODES, type BlendMode } from '@svgedit/svgcanvas/core/transparency.ts'

export type CommandRegistry = import('./commands.ts').CommandRegistry

/** @returns node editing needs the path editor open */
const inPathEdit = (editor: EditorInstance): true | string => editor.svgCanvas.getMode() === 'pathedit' ? true : 'Edit a path’s nodes first'

/** Elements Convert to Path leaves alone: nothing to convert (already a path) or no outline to take (image, text, group, use). */
const NOT_CONVERTIBLE = ['image', 'text', 'path', 'g', 'use']

/** The one selected element, if exactly one is selected. */
const soleSelected = (editor: EditorInstance): Element | null => {
  const list = editor.svgCanvas.getSelectedElements().filter(Boolean)
  return list.length === 1 ? list[0] : null
}

/** @returns Convert to Path needs a shape that is not yet a path */
const convertible = (editor: EditorInstance): true | string => {
  const el = soleSelected(editor)
  return el && !NOT_CONVERTIBLE.includes(el.tagName.toLowerCase()) ? true : 'Select one shape (not a path, text, image or group)'
}

/** @returns Stroke to Path needs a shape (a path too: a thick line becomes an outline) with a visible stroke */
const strokeToPathable = (editor: EditorInstance): true | string => {
  const el = soleSelected(editor)
  return el && editor.svgCanvas.hasVisibleStroke(el) ? true : 'Select one shape with a visible stroke'
}

/** @returns Fit Dashes works on whatever of the selection can be fitted, or undoes a fit */
const dashFittable = (editor: EditorInstance): true | string => {
  const list = editor.svgCanvas.getSelectedElements().filter(Boolean)
  if (!list.length) return 'Select a line, circle, ellipse or path first'
  if (editor.svgCanvas.isDashFitted(list)) return true
  const issues = list.map((el: Element) => editor.svgCanvas.dashFitIssue(el))
  return issues.includes(null) ? true : (issues[0] as string)
}

const textSelected = (editor: EditorInstance): true | string => editor.topPanel.anyTextSelected ? true : 'Select some text'

/** Both fill and stroke are `none`: nothing a path or text tool draws would be visible. */
const bareFillAndStroke = (editor: EditorInstance): boolean =>
  editor.svgCanvas.getColor('fill') === 'none' && editor.svgCanvas.getColor('stroke') === 'none'

/** @returns Unlink works on a group, a hyperlink or a linked copy */
const unlinkable = (editor: EditorInstance): true | string => {
  const list = selectedOf(editor)
  return list.length === 1 && ['use', 'g', 'a'].includes(list[0].tagName.toLowerCase()) ? true : 'Select a group or a linked copy'
}

/** @returns Crop needs one image the canvas can crop */
const croppable = (editor: EditorInstance): true | string => {
  const list = selectedOf(editor)
  return list.length === 1 && editor.svgCanvas.imageCrop.isEligible(list[0]) ? true : 'Select one image'
}

/** @returns Apply / Cancel exist only while a crop session is open */
const cropping = (editor: EditorInstance): true | string => editor.svgCanvas.imageCrop.isCropping() ? true : 'Start cropping an image first'

/** @returns Trace needs one selected image */
const traceable = (editor: EditorInstance): true | string => {
  const list = selectedOf(editor)
  return list.length === 1 && list[0].tagName === 'image' ? true : 'Select one image'
}

/** i18n keys of the buttons' titles (the live `title` of the button wins once it is rendered). */
const LABELS: Record<string, string> = {
  clipmask_disable: 'tools.clipmask_disable',
  clipmask_edit: 'tools.clipmask_edit',
  clipmask_invert: 'tools.clipmask_invert',
  clipmask_luminance: 'tools.clipmask_luminance',
  clipmask_make: 'tools.clipmask_make',
  draw_inside: 'tools.draw_inside',
  clipmask_release: 'tools.clip_release',
  clipmask_view: 'tools.clipmask_view',
  layer_delete: 'layers.del',
  layer_down: 'layers.move_down',
  layer_locate: 'layers.locate',
  layer_new: 'layers.new',
  layer_rename: 'layers.rename',
  layer_template: 'layers.template',
  layer_up: 'layers.move_up',
  tool_add_subpath: 'tools.add_subpath',
  tool_bold: 'properties.bold',
  tool_clip_set: 'tools.clip_set',
  tool_ellipse: 'tools.mode_ellipse',
  tool_fhpath: 'tools.mode_fhpath',
  tool_flip_h: 'tools.flip_horizontal',
  tool_flip_v: 'tools.flip_vertical',
  tool_frame: 'tools.tool_frame',
  tool_image_crop: 'tools.image_crop',
  tool_image_crop_apply: 'tools.image_crop_apply',
  tool_image_crop_cancel: 'tools.image_crop_cancel',
  tool_italic: 'properties.italic',
  tool_line: 'tools.mode_line',
  tool_make_link: 'tools.make_link',
  tool_make_link_multi: 'tools.make_link',
  tool_mask_set: 'tools.mask_set',
  tool_match_strokes: 'tools.match_strokes',
  tool_node_clone: 'tools.node_clone',
  tool_node_delete: 'tools.node_delete',
  tool_node_link: 'tools.node_link',
  tool_node_corner: 'tools.node_corner',
  tool_node_smooth: 'tools.node_smooth',
  tool_openclose_path: 'tools.openclose_path',
  tool_path: 'tools.mode_path',
  tool_ratio_lock: 'properties.ratio_lock',
  tool_rect: 'tools.mode_rect',
  tool_select: 'tools.mode_select',
  tool_stroke_to_path: 'tools.stroke_to_path',
  tool_text: 'tools.mode_text',
  tool_text_area: 'properties.text_area',
  tool_text_allcaps: 'properties.text_allcaps',
  tool_text_smallcaps: 'properties.text_smallcaps',
  tool_text_superscript: 'properties.text_superscript',
  tool_text_subscript: 'properties.text_subscript',
  tool_text_stroke_behind: 'properties.text_stroke_behind',
  tool_text_autosize: 'properties.text_autosize',
  tool_text_fit_box: 'properties.text_fit_box',
  tool_text_decoration_linethrough: 'properties.text_decoration_linethrough',
  tool_text_decoration_overline: 'properties.text_decoration_overline',
  tool_text_decoration_underline: 'properties.text_decoration_underline',
  tool_topath: 'tools.to_path',
  tool_unlink_use: 'tools.tool_unlink_use',
  tool_wireframe: 'tools.wireframe_mode',
  tool_grayscale_view: 'tools.grayscale_view',
  view_tray_toggle: 'tools.view_tray_toggle'
}

/** the layer buttons that depend on where the current layer sits */
const LAYER_GATES: Record<string, (editor: EditorInstance) => true | string> = { layer_delete: canDeleteLayer, layer_up: canMoveLayerUp, layer_down: canMoveLayerDown }

/** Mode buttons: pressing one highlights it in the left panel and switches the canvas mode. */
const MODE_BUTTONS = [
  ['tool_select', 'clickSelect'],
  ['tool_fhpath', 'clickFHPath'],
  ['tool_text', 'clickText'],
  ['tool_path', 'clickPath'],
  ['tool_line', 'clickLine'],
  ['tool_rect', 'clickRect'],
  ['tool_ellipse', 'clickEllipse']
]

/** [id, group, TopPanel method, extra spec] */
const TOP_PANEL: Array<[string, string, string, { enabled?: (editor: EditorInstance) => true | string, interactive?: boolean, viewOf?: string }?]> = [
  ['tool_frame', 'View', 'clickFrame'],
  ['tool_wireframe', 'View', 'clickWireframe'],
  ['tool_grayscale_view', 'View', 'clickGrayscaleView'],
  ['view_tray_toggle', 'View', 'toggleViewTray'],
  ['tool_ratio_lock', 'Transform', 'clickRatioLock'],
  ['tool_topath', 'Path', 'convertToPath', { enabled: convertible }],
  ['tool_stroke_to_path', 'Path', 'strokeToPath', { enabled: strokeToPathable }],
  ['tool_match_strokes', 'Tools', 'clickMatchStrokes', { enabled: needsSelection }],
  ['tool_dash_fit', 'Tools', 'clickDashFit', { enabled: dashFittable }],
  ['tool_make_link', 'Group', 'makeHyperlink', { enabled: needsSelection }],
  ['tool_make_link_multi', 'Group', 'makeHyperlink', { enabled: needsSelection, viewOf: 'tool_make_link' }],
  ['tool_flip_h', 'Transform', 'clickFlipHorizontal', { enabled: needsSelection, viewOf: 'flip_horizontal' }],
  ['tool_flip_v', 'Transform', 'clickFlipVertical', { enabled: needsSelection, viewOf: 'flip_vertical' }],
  ['tool_clip_set', 'Mask', 'clickClipSet', { enabled: canClip }],
  ['tool_mask_set', 'Mask', 'clickMaskSet', { enabled: needsTwo }],
  ['clipmask_release', 'Mask', 'clickClipRelease', { enabled: hasClipOrMask }],
  ['clipmask_make', 'Mask', 'clickMakeMask', { enabled: canMakeMask }],
  ['draw_inside', 'Mask', 'toggleDrawInside', { enabled: canDrawInside }],
  ['clipmask_edit', 'Mask', 'toggleMaskEdit', { enabled: hasMask }],
  ['clipmask_luminance', 'Mask', 'toggleMaskLuminance', { enabled: hasMask }],
  ['clipmask_invert', 'Mask', 'toggleMaskInvert', { enabled: hasMask }],
  ['clipmask_view', 'Mask', 'toggleMaskView', { enabled: hasMask }],
  ['clipmask_disable', 'Mask', 'toggleClipMaskDisable', { enabled: hasClipOrMask }],
  ['tool_node_smooth', 'Path', 'smoothPathNode', { enabled: inPathEdit }],
  ['tool_node_corner', 'Path', 'cornerPathNode', { enabled: inPathEdit }],
  ['tool_node_clone', 'Path', 'clonePathNode', { enabled: inPathEdit }],
  ['tool_node_delete', 'Path', 'deletePathNode', {
    enabled: (editor: EditorInstance) => {
      const open = inPathEdit(editor)
      if (open !== true) return open
      return editor.topPanel.path?.canDeleteNodes ? true : 'A path needs at least two nodes'
    }
  }],
  ['tool_openclose_path', 'Path', 'opencloseSubPath', {
    enabled: (editor: EditorInstance) => {
      const open = inPathEdit(editor)
      return open !== true ? open : editor.svgCanvas.pathActions.openCloseIssue() ?? true
    }
  }],
  ['tool_add_subpath', 'Path', 'addSubPath', { enabled: inPathEdit }],
  ['tool_node_link', 'Path', 'linkControlPoints', { enabled: inPathEdit }],
  ['tool_bold', 'Text', 'clickBold', { enabled: textSelected }],
  ['tool_italic', 'Text', 'clickItalic', { enabled: textSelected }],
  ['tool_text_area', 'Text', 'clickTextArea', { enabled: textSelected }],
  ['tool_unlink_use', 'Group', 'clickGroup', { enabled: unlinkable }],
  ['tool_image_crop', 'Tools', 'clickImageCrop', { interactive: true, enabled: croppable }],
  ['tool_image_crop_apply', 'Tools', 'applyImageCrop', { enabled: cropping }]
]

/** Character toggles on the selected characters (or the whole text): [id, property, value when on]. */
const TEXT_TOGGLES: Array<[string, string, string]> = [
  ['tool_text_allcaps', 'text-transform', 'uppercase'],
  ['tool_text_smallcaps', 'font-variant-caps', 'small-caps'],
  ['tool_text_superscript', 'baseline-shift', 'super'],
  ['tool_text_subscript', 'baseline-shift', 'sub'],
  ['tool_text_stroke_behind', 'paint-order', 'stroke']
]

const areaTextSelected = (editor: EditorInstance): true | string =>
  editor.svgCanvas.getSelectedElements().some((el: Element) => el?.tagName === 'text' && editor.svgCanvas.isAreaText(el)) ? true : 'Select an area text'

/** Text-decoration toggles: [id, CSS value]. */
const TEXT_DECORATIONS = [
  ['tool_text_decoration_underline', 'underline'],
  ['tool_text_decoration_linethrough', 'line-through'],
  ['tool_text_decoration_overline', 'overline']
]

/**
 * Register the command of a drawing-tool button: press the button in the left
 * panel, switch the canvas mode, then run `onEnter`. The button itself carries
 * `command="<id>"`, so a click, its hotkey, the favorites menu and `commands.run(id)`
 * share this one path (the same behaviour as `LeftPanel.clickRect()` & co.).
 * @param id the button's id (a persisted command id: never rename)
 * @param mode the canvas mode the tool uses
 * @param opts.hint how the tool is used, shown on the hint line while its mode is on
 */
export const registerModeCommand = (editor: EditorInstance, id: string, mode: string, { label = id, group = 'Tools', onEnter, enabled, hint }: { label?: string, group?: string, onEnter?: () => void, enabled?: (editor: EditorInstance) => true | string, hint?: string } = {}): void => {
  // how the tool is used, for the hint line (toolHints.ts): a locale key or text, `**…**` around keys and gestures
  if (hint) editor.toolHints?.set(mode, hint)
  editor.commands.register({
    id,
    label,
    group,
    pd: true,
    enabled,
    run: () => {
      if (editor.leftPanel.updateLeftPanel(id)) {
        editor.svgCanvas.setMode(mode)
        onEnter?.()
      }
    }
  })
}

export const registerPanelCommands = (commands: CommandRegistry): void => {
  // Left panel tools. The stroke / fill gating is what BottomPanel.updateToolButtonState
  // does to the buttons.
  const modeGate: Record<string, (editor: EditorInstance) => true | string> = {
    tool_fhpath: (editor) => editor.svgCanvas.getColor('stroke') === 'none' ? 'Needs a stroke' : true,
    tool_line: (editor) => editor.svgCanvas.getColor('stroke') === 'none' ? 'Needs a stroke' : true,
    tool_text: (editor) => bareFillAndStroke(editor) ? 'Needs a fill or a stroke' : true,
    tool_path: (editor) => bareFillAndStroke(editor) ? 'Needs a fill or a stroke' : true
  }
  for (const [id, method] of MODE_BUTTONS) {
    commands.register({
      id,
      label: LABELS[id] ?? id,
      group: 'Tools',
      pd: true,
      enabled: modeGate[id],
      run: (editor: EditorInstance) => (editor.leftPanel as unknown as Record<string, () => void>)[method]()
    })
  }
  commands.register({
    id: 'tool_image',
    label: 'tools.mode_image',
    group: 'Tools',
    pd: true,
    interactive: true,
    run: (editor) => editor.leftPanel.clickImage()
  })

  for (const [id, group, method, extra] of TOP_PANEL) {
    commands.register({
      id,
      label: LABELS[id] ?? id,
      group,
      pd: true,
      run: (editor: EditorInstance) => (editor.topPanel as unknown as Record<string, () => void>)[method](),
      ...extra
    })
  }
  // Transparency: a blend mode on the selection (Normal removes it), Isolate Blending on the selected groups.
  commands.register({
    id: 'transparency_blend_mode',
    label: 'tools.blend_mode',
    group: 'Edit',
    pd: true,
    params: { mode: { type: 'enum', values: [...BLEND_MODES], default: 'multiply' } },
    enabled: needsSelection,
    run: (editor: EditorInstance, { mode }: { mode: BlendMode }) => editor.svgCanvas.transparency.setBlendMode(mode)
  })
  commands.register({
    id: 'transparency_isolate',
    label: 'tools.isolate_blending_label',
    group: 'Edit',
    pd: true,
    enabled: needsGroup,
    run: (editor: EditorInstance) => {
      const { transparency } = editor.svgCanvas
      transparency.setIsolated(transparency.isolated() !== true)
    }
  })
  commands.register({
    id: 'tool_image_crop_cancel',
    label: LABELS.tool_image_crop_cancel,
    group: 'Tools',
    pd: true,
    enabled: cropping,
    run: (editor) => editor.svgCanvas.imageCrop.cancel()
  })
  for (const [id, prop, value] of TEXT_TOGGLES) {
    commands.register({
      id,
      label: LABELS[id] ?? id,
      group: 'Text',
      pd: true,
      enabled: textSelected,
      run: (editor) => {
        const { svgCanvas } = editor
        const active = svgCanvas.getTextStyle(prop) === value
        if (prop === 'baseline-shift') svgCanvas.setTextScript(active ? null : value as 'super' | 'sub')
        else svgCanvas.setTextStyle({ [prop]: active ? null : value }, LABELS[id])
        editor.topPanel.updateContextPanel()
      }
    })
  }
  commands.register({
    id: 'tool_text_autosize',
    label: LABELS.tool_text_autosize,
    group: 'Text',
    pd: true,
    enabled: areaTextSelected,
    run: (editor) => {
      editor.svgCanvas.setTextAutoSize(!editor.svgCanvas.isTextAutoSize())
      editor.topPanel.updateContextPanel()
    }
  })
  commands.register({
    id: 'tool_text_fit_box',
    label: LABELS.tool_text_fit_box,
    group: 'Text',
    pd: true,
    enabled: areaTextSelected,
    run: (editor) => {
      editor.svgCanvas.fitTextBox()
      editor.topPanel.updateContextPanel()
    }
  })
  for (const [id, value] of TEXT_DECORATIONS) {
    commands.register({
      id,
      label: LABELS[id] ?? id,
      group: 'Text',
      pd: true,
      enabled: textSelected,
      run: (editor) => editor.topPanel.clickTextDecoration(value)
    })
  }

  // The "multi-selection" toolbar twins of clone / delete, and the top bar's search button, have ids of their own
  // (persisted), but they are aliases: the keys belong to the command they run alone.
  for (const [id, target, label, group] of [
    ['tool_clone_multi', 'tool_clone', 'tools.clone', 'Edit'],
    ['tool_delete_multi', 'tool_delete', 'tools.del', 'Edit'],
    ['tool_search', 'tool_command_search', 'tools.command_search', 'Tools']
  ]) {
    commands.register({
      id,
      label,
      group,
      pd: true,
      alias: true,
      enabled: (editor: EditorInstance) => commands.isEnabled(target),
      run: (editor) => commands.run(target)
    })
  }

  // Layers panel.
  for (const [id, run] of ([
    ['layer_new', (editor) => editor.rightPanel.newLayer()],
    ['layer_delete', (editor) => editor.rightPanel.deleteLayer()],
    ['layer_up', (editor) => editor.rightPanel.moveLayer(-1)],
    ['layer_down', (editor) => editor.rightPanel.moveLayer(1)],
    ['layer_rename', (editor) => editor.rightPanel.layerRename()]
  ] as Array<[string, (editor: EditorInstance) => unknown]>)) {
    commands.register({ id, label: LABELS[id] ?? id, group: 'Layers', pd: true, enabled: LAYER_GATES[id], run })
  }
  registerLayerCommands(commands)
  registerAppearanceCommands(commands)
  registerPaletteCommands(commands)
  registerColorVisionCommands(commands)
  commands.register({
    id: 'layer_template',
    label: LABELS.layer_template,
    group: 'Layers',
    pd: true,
    run: (editor: EditorInstance) => editor.rightPanel.toggleLayerTemplate()
  })
  commands.register({
    id: 'layer_locate',
    label: LABELS.layer_locate,
    group: 'Layers',
    pd: true,
    enabled: (editor: EditorInstance) => soleSelected(editor) ? true : 'Select one object first',
    run: (editor: EditorInstance) => editor.rightPanel.layerTree.locate(soleSelected(editor) as Element)
  })

  // Main menu.
  commands.register({
    id: 'tool_export',
    label: 'tools.export_img',
    group: 'Tools',
    pd: true,
    interactive: true,
    run: (editor) => {
      // A host that owns exporting (window.svgEditHost.exportDrawing) takes over;
      // standalone svgedit keeps its own dialog.
      const host = (window as unknown as { svgEditHost?: { exportDrawing?: () => void } }).svgEditHost
      if (typeof host?.exportDrawing === 'function') {
        host.exportDrawing()
        return
      }
      editor.$req('se-export-dialog').setAttribute('dialog', 'open')
    }
  })
  commands.register({
    id: 'tool_tablet_mode',
    label: 'tools.tablet_mode',
    group: 'Tools',
    pd: true,
    run: (editor) => editor.mainMenu.clickTabletMode()
  })
  commands.register({
    id: 'tool_mobile_mode',
    label: 'tools.mobile_mode',
    group: 'Tools',
    pd: true,
    run: (editor) => editor.mainMenu.clickMobileMode()
  })
  commands.register({
    id: 'mobile_edit_toggle',
    label: 'tools.mobile_edit_toggle',
    group: 'Tools',
    pd: true,
    enabled: (editor) => editor.$svgEditor?.classList.contains('ui-mobile') ? true : 'only in mobile mode',
    run: (editor) => editor.mobileShell.setEditing(editor.viewOnly)
  })
  commands.register({
    id: 'tool_command_search',
    label: 'tools.command_search',
    group: 'Tools',
    pd: true,
    interactive: true,
    run: (editor) => (editor.$req('se-command-search-dialog') as import('./dialogs/commandSearchDialog.ts').SeCommandSearchDialog).open()
  })
  commands.register({
    id: 'tool_hotkeys',
    label: 'tools.hotkey_manager',
    group: 'Tools',
    pd: true,
    interactive: true,
    run: (editor) => editor.$req('se-hotkey-dialog').setAttribute('dialog', 'open')
  })
  commands.register({
    id: 'tool_favorites',
    label: 'tools.favorites_manager',
    group: 'Tools',
    pd: true,
    interactive: true,
    run: (editor) => editor.$req('se-favorites-dialog').setAttribute('dialog', 'open')
  })
  commands.register({
    id: 'tool_editor_prefs',
    label: 'config.editor_prefs',
    group: 'Tools',
    pd: true,
    interactive: true,
    run: (editor) => editor.mainMenu.showPreferences()
  })

  // "Convert to editable SVG" (image trace) on the selected <image>.
  commands.register({
    id: 'tool_trace_image',
    label: 'tools.trace_image',
    group: 'Tools',
    pd: true,
    interactive: true,
    enabled: traceable,
    run: (editor) => editor.rightPanel.openTraceDialog()
  })
}
