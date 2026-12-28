# Debug log — event vocabulary

`editor.setDebugLogger(sink)` (Editor.ts) turns the log on; `sink(event, detail)` is the host's log (the Obsidian plugin
writes `<ISO time> <event> <json detail>` lines to a file). `null` turns it off. Everything below goes through that one
sink. Written so a person or an LLM can read a log top to bottom as **the user's session**: what they pressed, which
command ran from where, what a gesture committed, and what the editor looked like afterwards.

Order and time come from the host's line (the details carry no sequence number or clock). The Obsidian plugin names
the drawing once, on a `file` line, whenever the drawing the following lines belong to changes. Content is never logged: elements are
`tag#id`, text content is not read, strings are cut at 80 characters and `data:` URIs reduced to their size
(`redact()` in `packages/svgcanvas/core/debug-events.js`). `d` of a committed path is the one drawing-geometry field.

| event | when | detail |
|---|---|---|
| `session-start` | log switched on | `mode`, `zoom`, `bytes`, `tags` (element counts by tag), `layers`, `drawing` |
| `action` | **every command run** (`commands.run` / `tryRun`, any source) | `command`, `params`, `source` (`hotkey` / `button` / `favorites` / `context-menu` / `tablet` / `api` = host, extension or automation code), `outcome` (`ran` / `disabled` / `badParams` / `unknown` / `internal`), `error`, `undo` (`before->after` stack size), `ms`, `mode`, `selected`, `nested` (ran inside another command), `drawing` |
| `key` | a keydown the editor owns | `combo`, `command` (the bound id or null), `handledBy: 'tool'`, `mode`. A key bound to a *disabled* command logs here only (no `action`) |
| `pointer-down` / `pointer-up` | mouse press / release on the canvas | `mode`, `target`, `button`, `mods`, `client`, `doc` (document coordinates, from the screen matrix read at that moment), `selected`, `undoSize`; `pointer-up` adds `moves` (mouse-moves in between), `undoSizeAtDown` and `targetRule` (the press rule that chose what the press was on: `hit`, `prefer-selected`, `stroke-near`, `area-text`, `selection-box` or `select-behind`, `core/press-target.ts`), or `noPress: true` when the press began outside the canvas (a panel, a scrollbar) and only the release reached it. Mouse-moves are counted, not logged |
| `set-mode` | tool changed | `from`, `to` |
| `selection` | selection changed | `elems`, `mode` |
| `gesture` | a gesture on the gesture session (`core/gesture-session.ts`; registered tools are `kind: tool:<id>`) | `kind`, `phase` (`begin` / `commit` / `cancel`), `at`, `created`, `why` (`escape`, `mode switch`, `undo`, `new press`, `focus lost`, `context menu`, `error`, `not committed`, …) |
| `history-push` | a command landed on the undo stack | `text`, `type`, `undoSize`, `elemIds` (the elements the step changed: from the renderer for a model step (a reorder, which only moves nodes: the parent whose order changed), from the command for a DOM one, from the snapshot diff for a transaction's or gesture's step, where a removal names the parent that lost the child; first 20). A drawn shape is pushed during its release, so before its `pointer-up` line; nothing after it changes the shape (a `document-changed` with `cause: edit` right after a creation was the old 200 ms settle-up, outside the history) |
| `history-push` (continued) | | the canvas also announces every change of the stack as the `historyChanged` event (`kind`: push, undo, redo, jump, reset, merge, trim); it is not in the debug log, the History tab and the Undo tooltips follow it. A step that folded into the one before it (`undoMgr.coalesce`) is one `history-push` per event, then a merge |
| `history-apply` | undo / redo applied | `direction`, `cmdType`, `text`, `elemIds`, `mode`, `refreshedInPlace` (by snapshot: `direction: 'snapshot'`, `elemIds` of the elements the step changed, no `cmdType`) |
| `path-*`, `pathedit-*` | node selection, enter / exit path edit, open / close subpath, node delete, commits | `pathedit-enter` carries `d`; `path-commit` carries `after`, and `before` only when it differs from the `d` last logged for that path. See `path-actions.ts`, `path-method.ts` |
| `debug-snapshot` | the visibility state changed (polled every 400 ms) | selectors and path grips that show or are `stale` (rendered without a model behind them); the hidden pool is a count (`hiddenSelectors`, `hiddenGrips`); group dimming as `disabledCount`; `pathEditing.mode`, `shownGrips` (a count; positions follow from the path's `d`) and the `stale` grips; `selection.paint`: the computed `visibility`, `opacity` (with the ancestors'), fill, stroke, stroke width and on-screen `size` of up to 5 selected elements (`hidden` under `display: none`), for a shape that is selected but cannot be seen |
| `document-changed` | the drawing differs from the one last announced (`core/document-changes.ts`), raised with the `documentChanged` canvas event | `cause` (`step` / `history` = undo or redo / `edit` = outside the history, announced by `changed`), `elems` (how many elements differ) |
| `content-removed` | a load, import or insert dropped something from its file (`contentRemoved` canvas event, `core/load-report.ts`) | `removed`: `{ kind: element / attribute / reference, name, count }` per name, never values |
| `clipboard-copy` | a native `copy` / `cut` event this drawing filled with the selected shapes (`EditorStartup.ts` `onNativeCopy`) | `via: 'native'`, `event` (`copy` / `cut`), `fromKey` (the editor's own Cmd/Ctrl+C / X keydown ran just before), `bytes` |
| `shape-library-save` | "Add to Shape Library" saved a shape (`addToShapeLibrary.ts`) | `label`, `category`, `overwrote` (the label already existed in the category), `bytes` of the saved markup, `stored` (read back from the store right after the write: `false` means the host dropped it) |
| `clipboard-paste` | a keyboard paste was handled | `via` (`native`: the browser's `paste` event / `fallback`: the keydown fallback for hosts without one), `kind` (`internal` / `external-svg` from the system clipboard, `stored`: the drawing's own copy because the system clipboard held nothing usable, `none`), `types` (the clipboard's MIME types, native only) |
| `layer-tree` | the Layers panel's object tree folded or opened | `action` (`expand` / `collapse` by the user, `reveal` when a canvas selection opened it), `target` (`layer:<name>` or `tag#id`); on `expand` / `collapse` also `shown` (what the panel draws once it has redrawn: `open` (the row's arrow), `rows` (rows listed under it), `onScreen` (its row is in the panel's visible area)) and `skipped` when the rows were not redrawn (`drag`, `rename`, `hidden` tab, `no-table`) |
| `layer-row` | a press, release or click on a layer row of the Layers panel (`layerGestures.ts`), a row drag beginning, the events a drag swallows, and the switch itself (`RightPanel.selectLayerRow`, run by the release on the name cell) | `phase` (`pointerdown` / `mouseup` / `click`, logged in the capture phase; `drag`; `swallow` with `types`; `select`), `layer`, `target` (the element the event went to, `tag#id.class`), `hit` (the topmost element at the point when it is not `target`: something covering the row), `button`, `current` (the current layer when it happened); on `pointerdown` also `pointerType` and `defaultPrevented` (a prevented press gets no `mouseup`, so no switch); on `select` `ok` (the layer was found) and `current` after. A click that switches logs `pointerdown`, `mouseup`, `select`, `click`: the first one missing says where it stopped |

`drawing` is `{ ok: true }` or `{ ok: false, count, findings: [{ code, message, id }] }` (first 5): the `checkDrawing()`
result *after* the action, so the first `ok: false` names the step that corrupted the drawing.

## Reading a log for a bug

1. Find the first `debug-snapshot` with a `stale` entry (or the first `drawing.ok: false`).
2. Walk **back** from it: the `pointer-*`, `key`, `action`, `gesture` and `history-*` entries before it are the
   sequence that produced it; `mode` on each says which tool was active, `selected` what was selected.
3. `undo: "n->n"` on a command that should edit means it changed nothing; `n->n+1` is one undo step.

## Adding an event

Call `svgCanvas.logDebugEvent('name', { … })` (core; a no-op while the log is off, so hot paths pay one property read) with
ids, counts and numbers — never text content. Commands need nothing: the registry reports them. Add the event to the table
above. Tests: `tests/unit/debug-events.test.js`, `debug-action-stream.test.js`, `commands.test.js` (`onRun`),
`tests/e2e/debug-log.spec.js`.

## Not done

- **Replay.** A log does not yet replay (`automation` + `commands.run` over a starting SVG) as a repro script. The starting
  drawing is not stored either, only its shape (`session-start`).
- **Ring buffer / size cap** is the host's (the plugin cuts its file back to 10M characters once it passes 20M).
