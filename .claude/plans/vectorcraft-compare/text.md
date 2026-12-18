# Text: svgedit vs VectorCraft

(Migrated from `plans/text-parity/CHECKLIST.md`, 2026-12-18.)

Source: comparison of svgedit text vs VectorCraft (2026-12-16). Tick an item only when code, unit test and docs are done.

## Quick wins
- [x] 1  Leading (`se:leading`) + paragraph spacing / indent
- [x] 2a Weight picker 100-900 (not just bold toggle)
- [x] 2b font-variation-settings / font-feature-settings (ligatures, small caps, numerals)
- [x] 2c baseline-shift (super/subscript)
- [x] 2d text-transform (all caps)
- [x] 2e text stroke with paint-order
- [x] 3a Enter = newline; Escape / click outside commits (preference)
- [x] 3b Double-click = word, triple-click = paragraph
- [x] 3c Discard empty text on exit
- [x] 4  Missing-font warning + embed font bytes (@font-face in defs) on save (warning: `core/font-use.ts`; embedding existed for library fonts on export, now also for any family of a stack)
- [x] 5a Text on path: side (flip)
- [x] 5b Text on path: canvas handle for start offset (`core/text-path-handle.ts`)
- [~] 5c Text on closed paths (a shape becomes a closed path and text follows it; no wrap-around offset)
- [x] 5d Text tool click on a path creates text on it

## Medium
- [~] 6  scale_text_attributes into placement policy (R12 / techdebt): deferred, see techdebt.md (the placement edits are per-element attributes; a text needs its row tspans and runs edited with it, which is the R12 child-edit work, not a text feature)
- [x] 7a Area text: overflow indicator
- [x] 7b Area text: auto-size / fit box to text
- [x] 7c Area text: inset
- [x] 7d Area text: columns
- [~] 7e text-wrap per-line width: layout done (`se:wrap-poly`, `polySpan`, tested); no UI to make text in a shape
- [x] 8  Character + paragraph styles with overrides (`core/text-style.ts` apply/capture/overrides/update, `panels/textStyles.ts`, class library `kind`)

## Structural
- [x] 9  Text to outlines (fontkit, lazy-loaded; `ext-fonts/textOutlines.ts`, command `tool_text_outlines`)
- [x] 10 Runs-based text model (mixed styles, range editing)

## Docs / tests (every item)
- [~] unit tests (text-runs, text-layout), e2e (rich-text.spec.js), techdebt, file-map, commands.md done; tools.md / attributes.md done, roadmap pending; round-trip fixture pending. Not done: 6 (deferred). Original line: unit tests, e2e where DOM wired, round-trip fixtures, tools.md / attributes.md / commands.md / file-map / roadmap / techdebt
