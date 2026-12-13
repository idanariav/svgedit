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
    enabled: hasSelection,
    atomic: true,
    run: (editor) => editor.topPanel.clickGroup()
  })
  commands.register({
    id: 'tool_ungroup',
    label: 'tools.ungroup',
    group: 'Group',
    enabled: (editor) => editor.selectedElement ? true : 'Select a group',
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
    ['object_unlock_all', 'mod+alt+2', 'tools.unlock_all',
      (editor) => editor.svgCanvas.hasLockedObjects() ? true : 'Nothing is locked',
      (editor) => editor.svgCanvas.unlockAllObjects()],
    ['object_hide_selection', 'mod+3', 'tools.hide_selection', needsSelection,
      (editor) => editor.svgCanvas.setObjectsHidden(editor.svgCanvas.getSelectedElements().filter(Boolean), true)],
    ['object_show_all', 'mod+alt+3', 'tools.show_all',
      (editor) => editor.svgCanvas.hasHiddenObjects() ? true : 'Nothing is hidden',
      (editor) => editor.svgCanvas.showAllObjects()]
  ]
  for (const [id, keys, label, enabled, run] of objectState) {
    commands.register({ id, label, group: 'Edit', keys, enabled, run })
  }
  commands.register({
    id: 'tool_undo',
    label: 'tools.undo',
    group: 'Edit',
    enabled: (editor) => editor.svgCanvas.undoMgr.getUndoStackSize() > 0 ? true : 'Nothing to undo',
    run: (editor) => editor.topPanel.clickUndo()
  })
  commands.register({
    id: 'tool_redo',
    label: 'tools.redo',
    group: 'Edit',
    enabled: (editor) => editor.svgCanvas.undoMgr.getRedoStackSize() > 0 ? true : 'Nothing to redo',
    run: (editor) => editor.topPanel.clickRedo()
  })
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
  commands.register({
    id: 'zoom_fit',
    label: 'tools.fit_to_canvas',
    group: 'View',
    icon: 'zoom_fit.svg',
    run: (editor) => editor.bottomPanel.changeZoom('canvas')
  })
}
