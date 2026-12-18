---
name: comparing-to-vectorcraft
metadata:
  last-updated: 2026-12-18
description: >
  Compare one svgedit component (a tool, panel, command family, canvas subsystem, file format path,
  effect…) with its VectorCraft equivalent on structure, computation, features and usability, then
  produce a ranked recommendation checklist. When the user asks to implement the recommendations,
  work through that checklist item by item, including the architectural and peripheral changes that
  make each one stick (not a patch). Findings that are outside the component's scope go to techdebt.md.

  USE when the user:
  - says "/comparing-to-vectorcraft <component>", "compare <X> to vectorcraft", "how does vectorcraft do <X>"
  - asks what svgedit could learn from VectorCraft for an area
  - says "implement the recommendations", "work the checklist" after a comparison exists

  Do NOT use for:
  - Porting one specific VectorCraft feature that is already planned (see .claude/plans/vectorcraft-port/)
  - Bug fixes (use airtight)
---

# Comparing to VectorCraft

VectorCraft (`/Users/idanariav/GitProjects/vectorcraft`, Rust, `MIT OR Apache-2.0`) is a mature vector
editor. This skill turns "look at how VectorCraft does it" into a repeatable process: **Compare → Recommend →
Implement from a checklist**. Port the *idea* (structure, invariants, edge cases, test cases), not the Rust.
Where the two differ by nature (svgedit is DOM and attribute driven; its source of truth, undo and persistence
differ), follow svgedit's conventions. See `.claude/plans/vectorcraft-port/README.md` for the type mapping,
attribution header and what was deliberately not borrowed (`tier-0.md`).

Input: a component name or path (`"pen tool"`, `"layers panel"`, `"undo"`, `packages/svgcanvas/core/path.js`).
If it is ambiguous, or maps to several areas, list the candidates and ask which one.

## Phase 1: Orient (both sides, before judging)

1. **svgedit side.** Read `CLAUDE.md`, `.claude/principles.md` (which value wins in a conflict),
   `.claude/roadmap.md` + the matching `roadmap/` area file, `.claude/techdebt.md` for the area, and the
   relevant `architecture.md` / `tools.md` / `file-map.md` / `commands.md` sections. Then read the code. Use `LSP`
   (load via `ToolSearch` `select:LSP`) for symbol questions on JS/TS.
2. **VectorCraft side.** Start with its `CLAUDE.md` / `AGENTS.md`, `docs/architecture.md`, `ROADMAP.md`,
   `docs/gaps.md` and any `docs/` page for the area, then the crate that owns it (`crates/engine`, `effects`,
   `tools`, `doc`, `format`, `svg`, `ui-egui`…). Its tests are a source of cases.
3. **Prior art in this repo.** Check `.claude/plans/vectorcraft-port/` status board and `tier-*.md`: the area may
   already be ported, partly ported, or deliberately skipped. Don't recommend what was decided against; do note
   deferred items that are still open.
4. Run a **web search** (CLAUDE.md requires it before any plan): current best practice for the component, known
   pitfalls, and whether any library svgedit already uses covers it. Fold the findings in.

## Phase 2: Compare (four lenses)

Write a short, evidence-backed comparison; cite `file:line` on both sides.

| Lens | Questions |
|------|-----------|
| **Structure** | Where does the logic live, and what are the module boundaries? Is the model separate from the UI and tools? Which contracts exist (commands, tools, transactions, invariants, layering)? What is the source of truth? How is it tested (unit, property, sweep, e2e)? |
| **Computation** | Algorithms and data structures, numeric robustness (degenerate input, tolerance, precision), determinism, performance (caching, incremental work, hot loops), edge cases VectorCraft's tests cover that ours don't. |
| **Features** | What can it do that svgedit can't, and the reverse? Options, modifiers, snapping, live preview, re-editability, file round-tripping. |
| **Usability** | Discoverability, feedback while dragging, keyboard and modifier behaviour, numeric entry, undo granularity, error and empty states, touch/tablet. Judge against `principles.md`, not against VectorCraft's desktop-app taste. |

Mark each difference as **gap** (svgedit worse), **parity**, **ahead** (svgedit better; say so, don't regress it)
or **n/a** (doesn't apply to a DOM/SVG editor, or is Obsidian-specific, so it belongs in the plugin repo).

## Phase 3: Recommend

Turn the gaps into recommendations. For each:

- **ID and title** (`R1`, …), the lens it came from, and the VectorCraft reference (file/crate).
- **What and why**: the user or maintainer benefit, in one or two sentences.
- **What "done" includes**: the architectural and peripheral work, not only the headline change. Think through:
  command registry entry (stable id, never rename), `transact`, tool contract (`registerTool`), `checkDrawing`
  rule, placement policy, typing, docs (`tools.md`, `architecture.md`, `css-rules.md`, `commands.md`,
  `file-map.md`), unit and e2e tests, round-trip fixture for any new `se:*` attribute, `repair-drawings.mjs`
  for corruption fixes, attribution header on ported modules.
- **Size** (S/M/L), **risk**, and **depends on** (other recommendation IDs).
- **Value ranking**: order by value over cost, with prerequisites first.

Anything found during the scan that is **not about this component** (a hazard in a neighbouring module, a
shortcut, a missing test, a gap in another area) does not become a recommendation. Add it to
`.claude/techdebt.md` (what, why not now, rough size/risk; follow the file's existing entry style) or, if it is
a feature or planned follow-up, to the matching `.claude/roadmap/` area file. Plugin-specific debt goes in the
plugin repo's `techdebt.md`. Check for an existing entry first and extend it rather than duplicating.

### Write the report and the checklist

Save to `.claude/plans/vectorcraft-compare/<component-slug>.md` (create the folder if needed). Structure:

```markdown
# <Component>: svgedit vs VectorCraft
Compared: <date> · svgedit <short sha> · vectorcraft <short sha>
Scope: <files/crates on each side>

## Summary          (3-5 lines: the verdict and the top recommendations)
## Comparison       (the four lenses, with the gap/parity/ahead/n-a marks)
## Recommendations  (R1…Rn as above, ranked)
## Checklist
- [ ] R1 <title> — S — deps: none
- [ ] R2 …
## Logged elsewhere (out of scope)
- techdebt.md: <entry titles>
```

Present the summary and the checklist to the user and **stop**. Don't implement until asked. The user may drop,
reorder or add items; update the file to match.

## Phase 4: Implement (only when the user asks)

The checklist file is the source of truth, and it survives context loss. Re-read it at the start of every
resumption.

1. **Confirm scope**: which items (all by default, or the subset the user names). Mirror them into the session's
   task list so none can be forgotten.
2. **One item at a time**, in dependency order. For each:
   - Re-read `.claude/principles.md` and the area's roadmap file; apply the standing guidelines in
     `.claude/roadmap.md`.
   - Do the **whole** change: the core logic plus the architectural and peripheral work listed under "What done
     includes" (contracts, invariants, commands, typing, docs, tests). If the right fix needs a refactor of the
     surrounding code, do the refactor rather than bolting on a patch. If that grows past the item's size, say so
     and agree with the user before continuing.
   - Tests: unit in `tests/unit/`, e2e for real DOM wiring, the new behaviour asserted. A corruption-class fix also
     needs the `checkDrawing` rule and a narrow `scripts/repair-drawings.mjs` entry (see CLAUDE.md).
   - Verify: run the touched suites, then `npm test` gates (lint, layers, typecheck, file-map) before ticking.
   - Tick the box in the checklist file (`- [x]`, add the commit sha if one exists) and update the docs the change
     touches.
3. **Don't commit unless the user asks**; one item per commit when they do. Don't carry unrelated cleanups into an
   item; log them in techdebt.
4. **Close-out**: re-read the checklist and show it. Every item must be `[x]`, or explicitly `[~]` skipped/deferred
   with the reason (deferred ones also go to the area's `roadmap/` file). Update the port plan's status board if
   the work corresponds to a row, and report what was verified and what was not.

## Rules

- Evidence over impression: every claim about either codebase cites a file and line you read in this session.
- Never copy VectorCraft assets (icons, fonts, images). Modules that port logic carry the attribution header from
  the port README.
- Don't recommend changes that violate `principles.md` or the repo boundary (Obsidian-specific work belongs in
  `../obsidian-svgedit-plugin`).
- Keep the comparison proportionate: a small component gets a page, not a thesis.
