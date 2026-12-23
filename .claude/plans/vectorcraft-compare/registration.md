# Tool and attribute registration: svgedit vs VectorCraft

Compared: 2026-12-23 · svgedit a1bc8b81 · vectorcraft 3f4b871

Scope: svgedit `core/tool-registry.ts`, `editor/commands.ts`, `panels/{LeftPanel,TabletShell,panelSections,TopPanel}.ts`,
`toolCategories.ts`, `toolCursors.ts`, the `se:*` registries (`geometry-remap-registry`, `drawing-invariants`,
`live-stack`, `model/features`) and the reference rewriters (`paste-elem`, `selected-elem`, `svg-defs`, `dom-utils`).
VectorCraft `crates/tools/src/{lib,catalog,option_check}.rs`, `crates/engine/src/{cmd,schemas}.rs`,
`crates/engine/src/cmd/params.rs`, `crates/apischema`, `crates/doc/src/node.rs`.

Recommendations are C1…, so they don't collide with the roadmap's R-numbers.

## Summary

Behaviour registration (commands, tools) is close to parity and in places ahead. What is weak is *description*: a tool's
identity and an `se:` attribute's meaning are each spread over several hand-kept lists. The attribute side has a live
bug: **Duplicate leaves a connector bound to the original shapes.** The rearchitecture plan has no item for either.

## Comparison

### Structure

| Topic | svgedit | VectorCraft | Mark |
|---|---|---|---|
| Commands | one table: id, typed `params`, `enabled` with a reason (`commands.ts`) | `CommandSpec` (`engine/src/cmd.rs:143`) | parity |
| Tool behaviour | `ToolDef` object; registering it is enough to take events (`tool-registry.ts`) | `trait Tool` (`tools/src/lib.rs:138`) plus a separate `create(id)` match with a `NoopTool` fallback (`lib.rs:386`) | ahead |
| Tool identity (icon, key, group) | spread: button HTML in the extension, `addModeCommand`, `TOOL_CATEGORIES`, a cursor file by name, `TabletShell.MORE_TOOLS`, `ConfigObj` default list, hint locale | one static `ToolInfo` table with groups (`catalog.rs:6-24`) | **gap** |
| Built-in shape / select / path / text modes | still `switch` arms in `event.ts` | every tool is a `Tool` | **gap** |
| Attribute meaning | `se:` names in separate registries (remap, validator, live stage) and lists (`LIVE_ATTRS`, `HELD_PARENTS` ×2, `LEAF_GROUP_ATTRS`, `model/features`) | typed fields on `Node` (`doc/src/node.rs:63`) | **gap** |
| Panel fields | hand-written HTML, an id list in `TopPanel.ts`, per-tag branches in `topPanelContext.ts` | hand-written panels (`ui-egui/src/panels/*.rs`) | parity |

### Computation

- **ID references in `se:` attributes are not remapped generically.** Four rewriters each handle `url(#…)` / `href`
  (`paste-elem.ts:80`, `selected-elem.ts:229`, `svg-defs.ts:72`, `dom-utils.ts:328`); none knows `se:bind-start`,
  `se:bind-end`, `se:connector`, `se:mirror-of`. Only paste covers the connector, through the `IDsUpdated` extension hook
  (`ext-connector.ts:835`). `svg-defs.ts:75-81` notes the problem in a comment. **gap**
  - Reproduced 2026-12-23 in the browser: select two rects and their bound line, run `tool_clone`. The copied line has
    `se:bind-start="a" se:bind-end="b"`; the copied rects are `a1`, `b2`.
  - Duplicate Layer and Release to Layers had the same fault.
- About half of the `se:` names (37 of 73 found by a static scan) have a per-value validator. Some of the others may be
  covered by element checks; not audited. **gap**
- Command params: unknown keys are refused, numbers clamped (`commands.ts:309`). **parity**
- Tool options: `setToolOption` passes any value to the tool; the descriptor's `type`, `min`, `max`, `choices` are only
  used to draw the bar. VectorCraft checks each value first (`option_check.rs`, `Tool::check_option`). **gap**

### Features

- Tool options can't be set by a command, so the journal, automation and a future CLI can't reach them. VectorCraft has
  `tool.setOption`. **gap**
- VectorCraft's command schemas carry an API version and a hash test (`schemas.rs`). Our contract is the command ids;
  no consumer needs more yet. **n/a**

### Usability

- Tablet "More" tools is a hand list, so a new tool is missing there until someone adds it. **gap** (small)

### Web search

Sources agree on declarative descriptors (label, group, editor, validation) read generically by the UI. That is worth it
for *tool metadata and `se:` attributes* here, not for a schema-driven property panel: VectorCraft doesn't do it either.

## Recommendations

- **C1 Remap `se:` ID references on every copy path** (computation). One function, `remapReferences(elements, idMap)`,
  that knows `url()`, `href` and the `se:` id / id-list attributes; used by paste, duplicate, import and canvas layouts,
  replacing the connector's `IDsUpdated` handling. Rule: a reference to a copied element follows the copy, any other
  stays. Done: unit and e2e (duplicate, paste, Alt-drag, mirror). A wrong binding points at a real element, so
  `checkDrawing` can't detect it and no repair script is possible. **S**, low risk.
- **C2 One descriptor table for `se:` attributes** (structure). Per attribute: owner, parser / validator, kind (data,
  id, id list, source geometry), geometry remap, live source, leaf / held group. DOM-free file, so the headless model
  reads it. `LIVE_ATTRS`, the holder lists, validators and `model/features` derive from it; a test fails on an `se:`
  literal with no row. Unknown attributes stay verbatim. **M**, after C1.
- **C3 Check and set tool options through a command** (features). Validate in `setToolOption` against the
  `ToolOption`; add `tool_set_option`. **S**.
- **C4 One declaration per tool** (structure). Command id, mode, label, icon, key, hint, category / slot, tablet listing
  next to the `ToolDef`; button, flyout, tablet list and command are derived. Command ids unchanged. Start with a test
  that every registered tool has a command, category and hint. **M-L**.
- **C5 Move the built-in shape modes onto `registerTool`** (structure). rect, square, ellipse, circle, fhrect,
  fhellipse, line, frame, image; delete their `switch` arms. Select, path and text stay. **M**, touches the connector
  (`gesture*` events) and the gesture fuzz. Lowest value: the code works.

## Checklist

- [x] C1 Remap `se:` id references on every copy path — S — deps: none (`core/id-refs.ts`; also duplicate / release layer, which had the same fault; the `IDsUpdated` hook is gone; `tests/e2e/copy-references.spec.js`)
- [x] C2 `se:` attribute descriptor table — M — deps: C1 (`core/se-attrs.ts`; validators, parsers, remaps and `model/features` stay with their owners, since they need a DOM or their own grammar)
- [x] C3 Tool option validation and `tool_set_option` — S — deps: none (`toolOptionValue` in `tool-registry.ts`)
- [x] C4 One declaration per tool — M-L — deps: none (`src/editor/toolCatalog.ts`, `leftPanel.addTool`; the editor's own buttons stay in `LeftPanel.html`, listed in the catalog for their place only)
- [x] C5 Built-in shape modes on `registerTool` — M — deps: C4 (`core/shape-tools.ts`; text stays with select and path; the dead `foreignObject` mode labels are gone; the drawn shape is now selected at once, not 200 ms later, as other tools' are)

## Adjustments to the rearchitecture plan (applied 2026-12-23; the R1 item-1 wording follows what C2 built: parsers stay with owners)

| Where | Now | Change |
|---|---|---|
| New item R14 | missing | "An `se:` attribute is declared once" (C1 + C2). R8-R13 are about one owner per behaviour; this is the same rule for saved state |
| R1, "Left in (a)" item 1 | typed fields wait on missing parsers | point at R14: the table is where the parsers go |
| R4, "Next" | move features, then rename `extensions/` | replace with C4: what is left is a tool declaring itself, not where the folder is. Drop the rename |
| R4, "Path" paragraph | puppet warp still to move | done, per its own status paragraph |
| R1 (e) / R9 | covers registered tools and built-in gestures | add C5 as optional, or record the shape modes as deliberately left |
| `roadmap.md`, R3 row | "the editor is next" | the editor is TypeScript |
| `roadmap.md`, R table | R2-R4, R6 look open | mark done |
| `roadmap.md`, Plugin command access | "no editor command declares any [params] yet" | stale: they do, e.g. `panelCommands.ts:301` |
| `roadmap/llm-cli.md` | — | note C3: tool options are unreachable by script |

Standing guideline to add once R14 lands: "a new `se:` attribute gets a row in the table".

## Logged elsewhere (out of scope)

- techdebt.md: A duplicated repeat source keeps the original's repeat key
