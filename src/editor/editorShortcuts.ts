/**
 * Editor-level shortcuts (not associated with a toolbar button). Each entry
 * carries `id`/`group`/`label` so the Hotkey Manager (see Hotkeys.js) can
 * list and rebind it. `key` may use the `mod` token (platform command key)
 * and `/` to separate equivalent default keys; the trailing `true` keeps the
 * original preventDefault behaviour. `atomic: true` runs the command inside an
 * undo transaction (see commands.js), for the ones whose hand-recorded undo
 * missed part of what they change (found by the command sweep).
 * Split out of Editor.js; `buildEditorShortcuts(editor)` returns the table and
 * every handler acts on the given editor instance.
 */

import { SELECT_KINDS, type SelectKind } from '@svgedit/svgcanvas/core/select-ops.ts'
import { BOOL_OPS } from './pathfinderOps.ts'
import { canAlign, canDelete, canDistribute, canRotate, hasObjects, needsSelection, canNudge, needsShapes, needsTwoSiblings } from './commandGates.ts'

/** The command id that selects every object of `kind` (`select_object_open_paths`). */
const selectKindId = (kind: SelectKind): string => `select_object_${kind.replace('-', '_')}`

/** @returns node editing needs the path editor open */
const inPathEdit = (editor: EditorInstance): true | string => editor.svgCanvas.getMode() === 'pathedit' ? true : 'Edit a path’s nodes first'

/**
 * `enabled` gates by command id (see commandGates.js): the precondition each handler
 * below would otherwise silently ignore. Applied at the end of `buildEditorShortcuts`
 * to every entry that doesn't declare its own.
 */
/** Every distribute command: the equal-gap pair, the edge and centre rules, and the gap-value pair. */
const DISTRIBUTE_IDS = ['distribute_horizontal', 'distribute_vertical', 'distribute_left', 'distribute_hcenter', 'distribute_right',
  'distribute_top', 'distribute_vcenter', 'distribute_bottom', 'distribute_space_h', 'distribute_space_v']

const GATES: Record<string, (editor: EditorInstance) => true | string> = {
  ...Object.fromEntries(['rotate_ccw_fine', 'rotate_cw_fine', 'rotate_ccw', 'rotate_cw'].map((id) => [id, canRotate])),
  ...Object.fromEntries(['move_up', 'move_down', 'move_left', 'move_right', 'move_up_big', 'move_down_big', 'move_left_big', 'move_right_big']
    .map((id) => [id, canNudge])),
  ...Object.fromEntries(['raise', 'lower', 'move_to_front', 'move_to_back',
    'clone_up', 'clone_down', 'clone_left', 'clone_right', 'clone_up_big', 'clone_down_big', 'clone_left_big', 'clone_right_big',
    'flip_horizontal', 'flip_vertical', 'cut', 'copy', 'transform_again', 'add_to_shape_library']
    .map((id) => [id, needsSelection])),
  ...Object.fromEntries(['align_left', 'align_center', 'align_right', 'align_top', 'align_middle', 'align_bottom']
    .map((id) => [id, canAlign])),
  ...Object.fromEntries(DISTRIBUTE_IDS.map((id) => [id, canDistribute])),
  ...Object.fromEntries(BOOL_OPS.map(({ id }) => [`bool_${id}`, needsShapes])),
  delete_selected: canDelete,
  switch_zorder: needsTwoSiblings,
  select_all: hasObjects,
  select_inverse: hasObjects,
  select_next_above: needsSelection,
  select_next_below: needsSelection,
  select_behind: needsSelection,
  ...Object.fromEntries(SELECT_KINDS.map((kind) => [selectKindId(kind), hasObjects])),
  cycle_prev: hasObjects,
  cycle_next: hasObjects
}

export const buildEditorShortcuts = (editor: EditorInstance) => [
  {
    id: 'rotate_ccw_fine',
    group: 'Rotate',
    label: 'hotkeys.rotate_ccw_fine',
    key: ['ctrl+arrowleft', true],
    fn: () => {
      editor.rotateSelected(0, 1)
    }
  },
  {
    id: 'rotate_cw_fine',
    group: 'Rotate',
    label: 'hotkeys.rotate_cw_fine',
    key: 'ctrl+arrowright',
    fn: () => {
      editor.rotateSelected(1, 1)
    }
  },
  {
    id: 'rotate_ccw',
    group: 'Rotate',
    label: 'hotkeys.rotate_ccw',
    key: ['ctrl+shift+arrowleft', true],
    fn: () => {
      editor.rotateSelected(0, 5)
    }
  },
  {
    id: 'rotate_cw',
    group: 'Rotate',
    label: 'hotkeys.rotate_cw',
    key: 'ctrl+shift+arrowright',
    fn: () => {
      editor.rotateSelected(1, 5)
    }
  },
  {
    id: 'cycle_prev',
    group: 'Navigate',
    label: 'hotkeys.cycle_prev',
    key: 'shift+o/shift+tab',
    fn: () => {
      editor.svgCanvas.cycleElement(false)
    }
  },
  {
    id: 'cycle_next',
    group: 'Navigate',
    label: 'hotkeys.cycle_next',
    key: 'shift+p/tab',
    fn: () => {
      editor.svgCanvas.cycleElement(true)
    }
  },
  {
    id: 'zoom_in',
    group: 'Zoom',
    label: 'hotkeys.zoom_in',
    key: ['mod+arrowup', true],
    fn: () => {
      editor.zoomImage(2)
    }
  },
  {
    id: 'zoom_out',
    group: 'Zoom',
    label: 'hotkeys.zoom_out',
    key: ['mod+arrowdown', true],
    fn: () => {
      editor.zoomImage(0.5)
    }
  },
  {
    id: 'raise',
    group: 'Arrange',
    label: 'tools.move_forward',
    key: ['mod+]', true],
    fn: () => {
      editor.moveUpDownSelected('Up')
    }
  },
  {
    id: 'lower',
    group: 'Arrange',
    label: 'tools.move_backward',
    key: ['mod+[', true],
    fn: () => {
      editor.moveUpDownSelected('Down')
    }
  },
  {
    id: 'move_up',
    atomic: true,
    // arrow-key nudges taken in a row are one undo step
    coalesce: 'nudge',
    group: 'Move',
    label: 'hotkeys.move_up',
    key: ['arrowup', true],
    fn: () => {
      editor.moveSelected(0, -1)
    }
  },
  {
    id: 'move_down',
    atomic: true,
    // arrow-key nudges taken in a row are one undo step
    coalesce: 'nudge',
    group: 'Move',
    label: 'hotkeys.move_down',
    key: ['arrowdown', true],
    fn: () => {
      editor.moveSelected(0, 1)
    }
  },
  {
    id: 'move_left',
    atomic: true,
    // arrow-key nudges taken in a row are one undo step
    coalesce: 'nudge',
    group: 'Move',
    label: 'hotkeys.move_left',
    key: ['arrowleft', true],
    fn: () => {
      editor.moveSelected(-1, 0)
    }
  },
  {
    id: 'move_right',
    atomic: true,
    // arrow-key nudges taken in a row are one undo step
    coalesce: 'nudge',
    group: 'Move',
    label: 'hotkeys.move_right',
    key: ['arrowright', true],
    fn: () => {
      editor.moveSelected(1, 0)
    }
  },
  {
    id: 'move_up_big',
    atomic: true,
    // arrow-key nudges taken in a row are one undo step
    coalesce: 'nudge',
    group: 'Move',
    label: 'hotkeys.move_up_big',
    key: 'shift+arrowup',
    fn: () => {
      editor.moveSelected(0, -10)
    }
  },
  {
    id: 'move_down_big',
    atomic: true,
    // arrow-key nudges taken in a row are one undo step
    coalesce: 'nudge',
    group: 'Move',
    label: 'hotkeys.move_down_big',
    key: 'shift+arrowdown',
    fn: () => {
      editor.moveSelected(0, 10)
    }
  },
  {
    id: 'move_left_big',
    atomic: true,
    // arrow-key nudges taken in a row are one undo step
    coalesce: 'nudge',
    group: 'Move',
    label: 'hotkeys.move_left_big',
    key: 'shift+arrowleft',
    fn: () => {
      editor.moveSelected(-10, 0)
    }
  },
  {
    id: 'move_right_big',
    atomic: true,
    // arrow-key nudges taken in a row are one undo step
    coalesce: 'nudge',
    group: 'Move',
    label: 'hotkeys.move_right_big',
    key: 'shift+arrowright',
    fn: () => {
      editor.moveSelected(10, 0)
    }
  },
  {
    id: 'clone_up',
    group: 'Clone',
    label: 'hotkeys.clone_up',
    key: ['alt+arrowup', true],
    fn: () => {
      editor.svgCanvas.cloneSelectedElements(0, -1)
    }
  },
  {
    id: 'clone_down',
    group: 'Clone',
    label: 'hotkeys.clone_down',
    key: ['alt+arrowdown', true],
    fn: () => {
      editor.svgCanvas.cloneSelectedElements(0, 1)
    }
  },
  {
    id: 'clone_left',
    group: 'Clone',
    label: 'hotkeys.clone_left',
    key: ['alt+arrowleft', true],
    fn: () => {
      editor.svgCanvas.cloneSelectedElements(-1, 0)
    }
  },
  {
    id: 'clone_right',
    group: 'Clone',
    label: 'hotkeys.clone_right',
    key: ['alt+arrowright', true],
    fn: () => {
      editor.svgCanvas.cloneSelectedElements(1, 0)
    }
  },
  {
    id: 'clone_up_big',
    group: 'Clone',
    label: 'hotkeys.clone_up_big',
    key: ['alt+shift+arrowup', true],
    fn: () => {
      editor.svgCanvas.cloneSelectedElements(0, -10)
    }
  },
  {
    id: 'clone_down_big',
    group: 'Clone',
    label: 'hotkeys.clone_down_big',
    key: ['alt+shift+arrowdown', true],
    fn: () => {
      editor.svgCanvas.cloneSelectedElements(0, 10)
    }
  },
  {
    id: 'clone_left_big',
    group: 'Clone',
    label: 'hotkeys.clone_left_big',
    key: ['alt+shift+arrowleft', true],
    fn: () => {
      editor.svgCanvas.cloneSelectedElements(-10, 0)
    }
  },
  {
    id: 'clone_right_big',
    group: 'Clone',
    label: 'hotkeys.clone_right_big',
    key: ['alt+shift+arrowright', true],
    fn: () => {
      editor.svgCanvas.cloneSelectedElements(10, 0)
    }
  },
  {
    id: 'flip_horizontal',
    group: 'Edit',
    label: 'hotkeys.flip_horizontal',
    key: 'shift+h',
    fn: () => {
      editor.svgCanvas.flipSelectedElements(-1, 1)
    }
  },
  {
    id: 'flip_vertical',
    group: 'Edit',
    label: 'hotkeys.flip_vertical',
    key: 'shift+v',
    fn: () => {
      editor.svgCanvas.flipSelectedElements(1, -1)
    }
  },
  {
    id: 'delete_selected',
    atomic: true,
    group: 'Edit',
    label: 'hotkeys.delete_selected',
    key: ['delete/backspace', true],
    fn: () => {
      if (editor.svgCanvas.getMode() === 'pathedit') {
        if (editor.svgCanvas.pathActions.canDeleteNodes) {
          editor.svgCanvas.pathActions.deletePathNode()
        }
      } else if (editor.selectedElement || editor.multiselected) {
        editor.svgCanvas.deleteSelectedElements()
      }
    }
  },
  {
    id: 'select_all',
    group: 'Selection',
    label: 'hotkeys.select_all',
    key: ['mod+a', true],
    fn: () => {
      editor.svgCanvas.selectAllInCurrentLayer()
    }
  },
  {
    id: 'cut',
    atomic: true,
    group: 'Edit',
    label: 'hotkeys.cut',
    key: 'mod+x',
    fn: () => {
      editor.cutSelected()
    }
  },
  {
    id: 'copy',
    group: 'Edit',
    label: 'hotkeys.copy',
    key: 'mod+c',
    fn: () => {
      editor.copySelected()
    }
  },
  {
    id: 'transform_again',
    group: 'Clone',
    label: 'hotkeys.transform_again',
    key: ['mod+d', true],
    fn: () => {
      editor.svgCanvas.transformAgain()
    }
  },
  {
    id: 'escape',
    group: 'Selection',
    label: 'hotkeys.escape',
    key: 'escape',
    fn: () => {
      if (editor.enableToolCancel) {
        editor.cancelTool()
      }
    }
  },
  // Bindable commands that live in dropdowns / the canvas context menu and
  // so have no toolbar button to click. They ship unbound (no `key`); the
  // user can assign one from the Hotkey Manager.
  {
    id: 'move_to_front',
    group: 'Arrange',
    label: 'tools.move_top',
    fn: () => {
      editor.svgCanvas.moveToTopSelectedElement()
    }
  },
  {
    id: 'move_to_back',
    group: 'Arrange',
    label: 'tools.move_bottom',
    fn: () => {
      editor.svgCanvas.moveToBottomSelectedElement()
    }
  },
  {
    id: 'switch_zorder',
    group: 'Arrange',
    label: 'tools.switch_layers',
    fn: () => {
      editor.svgCanvas.switchSelectedZorder()
    }
  },
  {
    id: 'align_left',
    group: 'Align',
    label: 'tools.align_left',
    fn: () => {
      editor.topPanel.clickAlign('l')
    }
  },
  {
    id: 'align_center',
    group: 'Align',
    label: 'tools.align_center',
    fn: () => {
      editor.topPanel.clickAlign('c')
    }
  },
  {
    id: 'align_right',
    group: 'Align',
    label: 'tools.align_right',
    fn: () => {
      editor.topPanel.clickAlign('r')
    }
  },
  {
    id: 'align_top',
    group: 'Align',
    label: 'tools.align_top',
    fn: () => {
      editor.topPanel.clickAlign('t')
    }
  },
  {
    id: 'align_middle',
    group: 'Align',
    label: 'tools.align_middle',
    fn: () => {
      editor.topPanel.clickAlign('m')
    }
  },
  {
    id: 'align_bottom',
    group: 'Align',
    label: 'tools.align_bottom',
    fn: () => {
      editor.topPanel.clickAlign('b')
    }
  },
  {
    id: 'distribute_horizontal',
    group: 'Align',
    label: 'tools.align_distrib_horiz',
    fn: () => {
      editor.topPanel.clickAlign('dh')
    }
  },
  {
    id: 'distribute_vertical',
    group: 'Align',
    label: 'tools.align_distrib_verti',
    fn: () => {
      editor.topPanel.clickAlign('dv')
    }
  },
  ...([
    ['distribute_left', 'dh', 'start'], ['distribute_hcenter', 'dh', 'center'], ['distribute_right', 'dh', 'end'],
    ['distribute_top', 'dv', 'start'], ['distribute_vcenter', 'dv', 'center'], ['distribute_bottom', 'dv', 'end']
  ] as const).map(([id, axis, mode]) => ({
    id,
    group: 'Align',
    label: `tools.${id}`,
    fn: () => {
      editor.topPanel.clickAlign(axis, mode)
    }
  })),
  ...([['distribute_space_h', 'dh'], ['distribute_space_v', 'dv']] as const).map(([id, axis]) => ({
    id,
    group: 'Align',
    label: `tools.${id}`,
    fn: () => {
      editor.topPanel.clickAlign(axis, 'gaps', true)
    }
  })),
  {
    id: 'path_average_h',
    group: 'Path',
    enabled: () => inPathEdit(editor),
    label: 'tools.node_average_h',
    fn: () => {
      if (editor.svgCanvas.getMode() === 'pathedit') editor.svgCanvas.pathActions.averageSelectedNodes('h')
    }
  },
  {
    id: 'path_average_v',
    group: 'Path',
    enabled: () => inPathEdit(editor),
    label: 'tools.node_average_v',
    fn: () => {
      if (editor.svgCanvas.getMode() === 'pathedit') editor.svgCanvas.pathActions.averageSelectedNodes('v')
    }
  },
  {
    id: 'path_average_both',
    group: 'Path',
    enabled: () => inPathEdit(editor),
    label: 'tools.node_average_both',
    fn: () => {
      if (editor.svgCanvas.getMode() === 'pathedit') editor.svgCanvas.pathActions.averageSelectedNodes('both')
    }
  },
  {
    id: 'path_add_anchors',
    group: 'Path',
    enabled: () => inPathEdit(editor),
    label: 'tools.node_add_anchors',
    fn: () => {
      if (editor.svgCanvas.getMode() === 'pathedit') editor.svgCanvas.pathActions.addAnchorPoints()
    }
  },
  {
    id: 'path_join',
    group: 'Path',
    enabled: () => (editor.svgCanvas.canJoinPaths(editor.svgCanvas.getSelectedElements().filter(Boolean))
      ? true
      : 'Select two open paths, or one open path to close'),
    label: 'tools.join_paths',
    fn: () => {
      editor.svgCanvas.joinSelectedPaths()
    }
  },
  ...[
    ['fill', 'tools.select_same_fill'],
    ['stroke', 'tools.select_same_stroke'],
    ['type', 'tools.select_same_type'],
    ['fillstroke', 'tools.select_same_fillstroke'],
    ['strokeweight', 'tools.select_same_strokeweight'],
    ['opacity', 'tools.select_same_opacity'],
    ['blendmode', 'tools.select_same_blendmode']
  ].map(([criterion, label]) => ({
    id: `select_same_${criterion}`,
    group: 'Select',
    label,
    enabled: () => (editor.svgCanvas.getSelectedElements().some(Boolean) ? true : 'Select a shape first'),
    fn: () => {
      editor.topPanel.clickSelectSame(new CustomEvent('change', { detail: { value: criterion } }))
    }
  })),
  {
    id: 'select_inverse',
    group: 'Select',
    label: 'tools.select_inverse',
    fn: () => {
      editor.svgCanvas.selectOps.inverse()
    }
  },
  ...(['above', 'below'] as const).map((direction) => ({
    id: `select_next_${direction}`,
    group: 'Select',
    label: `tools.select_next_${direction}`,
    fn: () => {
      editor.svgCanvas.selectOps.next(direction)
    }
  })),
  {
    id: 'select_behind',
    group: 'Select',
    label: 'tools.select_behind',
    fn: () => {
      editor.svgCanvas.selectOps.behind()
    }
  },
  ...SELECT_KINDS.map((kind) => ({
    id: selectKindId(kind),
    group: 'Select',
    label: `tools.${selectKindId(kind)}`,
    fn: () => {
      editor.svgCanvas.selectOps.byKind(kind)
    }
  })),
  ...BOOL_OPS.map(({ id }) => ({
    id: `bool_${id}`,
    group: 'Boolean',
    label: `tools.bool_${id}_label`,
    fn: () => {
      editor.topPanel.clickBoolOp(id)
    }
  })),
  {
    id: 'add_to_shape_library',
    group: 'Edit',
    label: 'hotkeys.add_to_shape_library',
    fn: () => {
      editor._addSelectedToShapeLibrary()
    }
  }
].map((sc) => (sc.enabled || !GATES[sc.id] ? sc : { ...sc, enabled: GATES[sc.id] }))
