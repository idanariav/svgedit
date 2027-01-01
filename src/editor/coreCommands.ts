// @ts-check
/**
 * coreCommands.js — the pilot commands that live in the command registry as
 * real commands (one implementation shared by hotkey, toolbar button,
 * favorites / quick-action menu, tablet shell and the host API). Every other
 * button is still an *adapter* command (see commands.js) until it is migrated
 * here. Ids are persisted user data: they are the buttons' existing ids and
 * must never be renamed.
 * @module coreCommands
 */

import { canPaste, needsSelection, selectedOf } from './commandGates.ts'
import { alignBoxChild, canBeAlignBox, isAlignBoxMark } from '@svgedit/svgcanvas/core/align-box.ts'
import type { GroupByMode } from '@svgedit/svgcanvas/core/group-by.ts'
import { isExpandableGroup, OBJECT_SCOPES, type ObjectScope } from '@svgedit/svgcanvas/core/object-state.ts'
import { parentContext } from './contextBreadcrumb.ts'
import { CommandError, type ParamSpec } from './commands.ts'
import { refreshToolOptions } from './panels/toolOptionsBar.ts'
import { PANEL_IDS, type PanelId } from './panels/panelSections.ts'

const hasSelection = (editor: EditorInstance): true | string => (editor.selectedElement || editor.multiselected) ? true : 'No selection'

export const registerCoreCommands = (commands: import('./commands.ts').CommandRegistry): void => {
  commands.register({
    id: 'tool_clone',
    label: 'tools.clone',
    group: 'Edit',
    keys: 'd',
    enabled: hasSelection,
    atomic: true,
    run: (editor) => editor.svgCanvas.cloneSelectedElements(20, 20)
  })
  commands.register({
    id: 'tool_delete',
    label: 'tools.del',
    group: 'Edit',
    enabled: hasSelection,
    atomic: true,
    run: (editor) => editor.topPanel.deleteSelected()
  })
  // `G` has always toggled: it groups a multi-selection and ungroups a single
  // selected group, so this keeps `clickGroup`'s behaviour for the shared hotkey.
  commands.register({
    id: 'tool_group_elements',
    label: 'tools.group_elements',
    group: 'Group',
    keys: 'g',
    // a multi-selection is grouped (unless the groups would nest too deep); a single selection is ungrouped
    enabled: (editor) => editor.multiselected ? editor.svgCanvas.groupingIssue(selectedOf(editor)) ?? true : hasSelection(editor),
    atomic: true,
    run: (editor) => editor.topPanel.clickGroup()
  })
  commands.register({
    id: 'tool_ungroup',
    label: 'tools.ungroup',
    group: 'Group',
    // every selected group is taken apart; an imported <use> or <svg> is converted to a group instead
    enabled: (editor) => selectedOf(editor).some((el) => ['g', 'a', 'use', 'svg'].includes(el.tagName.toLowerCase())) ? true : 'Select a group',
    atomic: true,
    run: (editor) => editor.svgCanvas.ungroupSelectedElement()
  })
  // The way into node editing that a double-click on a path is (the action bar offers it for a selected path).
  const singlePath = (editor: EditorInstance): Element | null => {
    const el = editor.multiselected ? null : editor.selectedElement
    return el?.tagName === 'path' ? el : null
  }
  commands.register({
    id: 'path_edit_nodes',
    label: 'tools.edit_points',
    group: 'Path',
    enabled: (editor) => singlePath(editor) && editor.svgCanvas.getMode() === 'select' ? true : 'Select one path',
    run: (editor) => {
      const el = singlePath(editor)
      if (el) editor.svgCanvas.pathActions.toEditMode(el)
    }
  })
  // Group by Row / Column / Overlapping Objects (core/group-by.ts): one group per cluster, at its front-most member's place
  const groupBy: Array<[string, GroupByMode, string]> = [
    ['object_group_rows', 'rows', 'tools.group_rows'],
    ['object_group_columns', 'columns', 'tools.group_columns'],
    ['object_group_overlapping', 'overlap', 'tools.group_overlapping']
  ]
  for (const [id, mode, label] of groupBy) {
    commands.register({
      id,
      label,
      group: 'Group',
      // a frame is a page, not an object to sort
      enabled: (editor) => selectedOf(editor).filter((el) => !el.hasAttribute('data-frame')).length >= 2 ? true : 'Select two or more objects',
      atomic: true,
      run: (editor) => { editor.svgCanvas.groupBy.run(mode) }
    })
  }
  // Send to Current Layer: the selection goes on top of the layer chosen in the Layers panel, keeping where it is on the page.
  // Moved out of a group, an object leaves it; nothing happens when the selection already is the top of that layer.
  const currentLayerIssue = (editor: EditorInstance): { layer: Element, sel: Element[] } | string => {
    const sel = selectedOf(editor)
    if (!sel.length) return 'Select something first'
    const layer = editor.svgCanvas.getCurrentDrawing().getCurrentLayer()
    if (!layer) return 'There is no current layer'
    if (layer.getAttribute('display') === 'none') return 'The current layer is hidden'
    const issue = editor.svgCanvas.objectMoveIssue(sel, layer)
    if (issue) return `Cannot send to the current layer: ${issue}`
    const top = Array.from(layer.children).filter((c) => c.tagName !== 'title').slice(-sel.length)
    return sel.length === top.length && sel.every((el) => top.includes(el)) ? 'Already on top of the current layer' : { layer, sel }
  }
  commands.register({
    id: 'object_send_to_current_layer',
    label: 'tools.send_to_current_layer',
    group: 'Arrange',
    enabled: (editor) => { const r = currentLayerIssue(editor); return typeof r === 'string' ? r : true },
    atomic: true,
    run: (editor) => {
      const r = currentLayerIssue(editor)
      if (typeof r !== 'string') editor.svgCanvas.moveObjects(r.sel, r.layer)
    }
  })
  // Isolation: edit one group on its own (the rest dims, the breadcrumb shows the way out). The commands behind a double-click
  // on a group and the breadcrumb's Exit / Escape, for the keyboard, touch and the command palette.
  const isolatable = (editor: EditorInstance): Element | null => {
    const sel = selectedOf(editor)
    return sel.length === 1 && isExpandableGroup(sel[0]) ? sel[0] : null
  }
  commands.register({
    id: 'object_isolate',
    label: 'tools.isolate_group',
    group: 'Group',
    // (a group inside a mask cannot be entered: leaving the mask's context loses the space its shapes are drawn in)
    enabled: (editor) => !isolatable(editor) ? 'Select one group' : editor.svgCanvas.clipMask.editedMask() ? 'Not while editing a mask' : true,
    run: (editor) => {
      const group = isolatable(editor)
      if (group) editor.svgCanvas.setContext(group)
    }
  })
  commands.register({
    id: 'object_exit_isolation',
    label: 'tools.exit_isolation',
    group: 'Group',
    enabled: (editor) => editor.svgCanvas.getCurrentGroup() ? true : 'No group is being edited',
    run: (editor) => {
      const canvas = editor.svgCanvas
      const group = canvas.getCurrentGroup()
      if (!group) return
      // one level up, to the group around it, or out to the layer
      const up = parentContext(group, canvas.getCurrentDrawing().getCurrentLayer())
      if (up) canvas.setContext(up)
      else canvas.leaveContext()
    }
  })
  // Alignment box (core/align-box.ts): the child of a group that align, distribute and smart snapping measure it by.
  // Clear works on the group, or on its alignment box child (selected inside the group).
  const alignBoxGroups = (editor: EditorInstance): Element[] => selectedOf(editor)
    .map((el) => alignBoxChild(el) ? el : (isAlignBoxMark(el) && canBeAlignBox(el) ? el.parentElement : null))
    .filter((g): g is Element => !!g)
  commands.register({
    id: 'group_align_box',
    label: 'tools.use_as_align_box',
    group: 'Group',
    icon: 'align_box.svg',
    enabled: (editor) => {
      const sel = selectedOf(editor)
      if (sel.length !== 1 || !canBeAlignBox(sel[0])) return 'Select one object inside a group'
      return isAlignBoxMark(sel[0]) ? 'Already the alignment box' : true
    },
    run: (editor) => editor.svgCanvas.alignBox.set(selectedOf(editor)[0])
  })
  commands.register({
    id: 'group_align_box_clear',
    label: 'tools.clear_align_box',
    group: 'Group',
    icon: 'align_box.svg',
    enabled: (editor) => alignBoxGroups(editor).length ? true : 'Select a group with an alignment box',
    atomic: true,
    run: (editor) => alignBoxGroups(editor).forEach((g) => editor.svgCanvas.alignBox.clear(g))
  })
  // Layers-panel object state, from the canvas (Illustrator's Cmd+2 / Cmd+3 family).
  const objectState: Array<[string, string, string, (editor: EditorInstance) => true | string, (editor: EditorInstance) => unknown]> = [
    ['object_lock_selection', 'mod+2', 'tools.lock_selection', needsSelection,
      (editor) => editor.svgCanvas.setObjectsLocked(editor.svgCanvas.getSelectedElements().filter(Boolean), true)],
    ['object_hide_selection', 'mod+3', 'tools.hide_selection', needsSelection,
      (editor) => editor.svgCanvas.setObjectsHidden(editor.svgCanvas.getSelectedElements().filter(Boolean), true)]
  ]
  for (const [id, keys, label, enabled, run] of objectState) {
    commands.register({ id, label, group: 'Edit', keys, enabled, run })
  }
  // Unlock All / Show All look in the whole drawing, or inside the group being edited, or with `scope: "group"` inside the groups
  // that hold the selected objects (a selected group holds its own members).
  const scopeParam: ParamSpec = { type: 'enum', values: [...OBJECT_SCOPES], default: 'auto' }
  const scopeOf = (params?: Record<string, unknown>): ObjectScope => (params?.scope as ObjectScope | undefined) ?? 'auto'
  commands.register({
    id: 'object_unlock_all',
    label: 'tools.unlock_all',
    group: 'Edit',
    keys: 'mod+alt+2',
    params: { scope: scopeParam },
    enabled: (editor, params) => editor.svgCanvas.hasLockedObjects(scopeOf(params)) ? true : 'Nothing is locked',
    run: (editor, params: { scope?: ObjectScope }) => editor.svgCanvas.unlockAllObjects(scopeOf(params))
  })
  commands.register({
    id: 'object_show_all',
    label: 'tools.show_all',
    group: 'Edit',
    keys: 'mod+alt+3',
    params: { scope: scopeParam },
    enabled: (editor, params) => editor.svgCanvas.hasHiddenObjects(scopeOf(params)) ? true : 'Nothing is hidden',
    run: (editor, params: { scope?: ObjectScope }) => editor.svgCanvas.showAllObjects(scopeOf(params))
  })
  commands.register({
    id: 'tool_undo',
    label: 'tools.undo',
    group: 'Edit',
    ownsKey: true,
    enabled: (editor) => editor.svgCanvas.toolHoldsDraft() || editor.svgCanvas.undoMgr.getUndoStackSize() > 0 ? true : 'Nothing to undo',
    run: (editor) => editor.topPanel.clickUndo()
  })
  commands.register({
    id: 'tool_redo',
    label: 'tools.redo',
    group: 'Edit',
    ownsKey: true,
    enabled: (editor) => editor.svgCanvas.toolHoldsDraft() || editor.svgCanvas.undoMgr.getRedoStackSize() > 0 ? true : 'Nothing to redo',
    run: (editor) => editor.topPanel.clickRedo()
  })
  commands.register({
    id: 'history_jump',
    label: 'history.jump_to',
    group: 'Edit',
    palette: false,
    // `index` is the state to show: 0 is the drawing before the first step, `n` the drawing after step `n` (the History tab's rows)
    params: { index: { type: 'number', required: true, min: 0 } },
    enabled: (editor, params) => {
      const { undoMgr } = editor.svgCanvas
      if (params?.index === undefined) return undoMgr.getUndoStackSize() + undoMgr.getRedoStackSize() > 0 ? true : 'No steps yet'
      return Number(params.index) === undoMgr.getUndoStackSize() ? 'Already showing this step' : true
    },
    run: (editor, params: { index: number }) => {
      editor.svgCanvas.undoMgr.jumpTo(params.index)
      editor.rightPanel.refreshAfterHistory()
    }
  })
  commands.register({
    id: 'tool_set_option',
    label: 'Set tool option',
    group: 'Tools',
    palette: false,
    // a control of the current tool's options bar (`svgCanvas.getToolOptions()` lists them), so a recording or a script sets it
    params: { option: { type: 'string', required: true }, value: { type: 'string', default: 'true' } },
    enabled: (editor, params) => (params?.option === undefined ? 'Needs an option' : true),
    run: (editor, { option, value }: { option: string, value: string }) => {
      if (!editor.svgCanvas.setToolOption(option, value)) {
        throw new CommandError('badParams', 'tool_set_option', `tool_set_option: the ${editor.svgCanvas.getMode()} tool has no option "${option}" that takes "${value}"`)
      }
      refreshToolOptions(editor)
    }
  })
  commands.register({
    id: 'history_show',
    viewOf: 'panel_history',
    label: 'history.title',
    group: 'Edit',
    run: (editor) => editor.rightPanel.showPanel('history')
  })
  // The side rail's panels (panelSections.ts PANELS): `panel_show` opens one (what a host or the palette runs), `panel_<id>`
  // is the rail icon's own command: it opens its panel, or puts it away when it is the one showing.
  commands.register({
    id: 'panel_show',
    label: 'ui.panels.rail',
    group: 'View',
    palette: false,
    params: { panel: { type: 'enum', values: [...PANEL_IDS], required: true } },
    enabled: (editor, params) => (params?.panel && !editor.rightPanel.panelAvailable(params.panel as PanelId)) ? 'Nothing to show here yet' : true,
    run: (editor, params: { panel: PanelId }) => editor.rightPanel.showPanel(params.panel)
  })
  for (const panel of PANEL_IDS) {
    commands.register({
      id: `panel_${panel}`,
      label: `ui.panels.${panel}`,
      group: 'View',
      enabled: (editor) => editor.rightPanel.panelAvailable(panel) ? true : 'Nothing to show here yet',
      run: (editor) => editor.rightPanel.togglePanel(panel)
    })
  }
  // Context-menu staples that have no toolbar button (formerly `EXTRA_TRIGGERS`
  // in favoriteActions.js).
  commands.register({
    id: 'paste',
    label: 'tools.paste',
    group: 'Edit',
    icon: 'paste.svg',
    // No key: Cmd/Ctrl+V is the OS's. The browser delivers the clipboard on the native `paste` event, which runs this
    // command with the text (EditorStartup), as the keydown fallback does when a host swallows that event.
    params: {
      /** the system clipboard's content, from a source that has it (the native event, the keydown fallback) */
      text: { type: 'string' },
      /** the centre of the view, or the point the context menu was opened at */
      at: { type: 'enum', values: ['center', 'pointer'], default: 'center' }
    },
    // an external SVG lands as several edits (import, ungroup, centre): one undo step
    atomic: true,
    enabled: canPaste,
    run: (editor, { text, at }: { text?: string, at?: 'center' | 'pointer' }) => { editor.paste({ text, at }) }
  })
  commands.register({
    id: 'paste_in_place',
    label: 'tools.paste_in_place',
    group: 'Edit',
    icon: 'paste_in_place.svg',
    atomic: true,
    enabled: canPaste,
    run: (editor) => { editor.paste({ inPlace: true }) }
  })
  // In front of / behind the selection, where it was copied, in the selection's own parent (Illustrator's Cmd+F / Cmd+B)
  for (const [id, label, place] of [
    ['paste_in_front', 'tools.paste_in_front', 'front'],
    ['paste_in_back', 'tools.paste_in_back', 'back']
  ] as const) {
    commands.register({
      id,
      label,
      group: 'Edit',
      atomic: true,
      enabled: canPaste,
      run: (editor) => { editor.paste({ inPlace: true, stack: place }) }
    })
  }
  commands.register({
    id: 'zoom_fit',
    label: 'tools.fit_to_canvas',
    group: 'View',
    icon: 'zoom_fit.svg',
    run: (editor) => editor.bottomPanel.changeZoom('canvas')
  })
}
