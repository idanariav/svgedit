# Export and round trip: svgedit vs VectorCraft

Compared: 2026-12-22 · svgedit b64fd7e9 · vectorcraft 3f4b871

Scope: svgedit `core/svg-exec.ts`, `core/sanitize.ts`, `core/selection.ts` (`prepareSvg`), `editor/MainMenu.ts`,
`editor/dialogs/exportDialog.ts`, `ext-opensave`, `tests/e2e/roundtrip.spec.js`. VectorCraft `crates/svg`,
`crates/format/src/atomic.rs`, `crates/engine/src/cmd/webexport.rs`.

## Summary

svgedit round-trips **its own** drawings well. A drawing from anywhere else can lose content or look different after one
load and save, and nothing tells the user. Fix the visible damage first (R2, R3), say what was removed (R4), and make
export failures visible (R7). R1 (a corpus of foreign files compared by rendering) comes before all of them.

## Probe results (load with `setSvgString`, save with `getSvgString`; raster with `rasterExport`)

| Input | After one load and save |
|-------|-------------------------|
| `viewBox="100 100 200 200"` | the origin is dropped: content at 150 was drawn at 50 and is now at 150 |
| `width="400" viewBox="0 0 100 100"` | saved as `width="100"`: a quarter of the size wherever it is shown |
| `visibility="hidden"` | removed: a hidden object appears |
| `transform-origin` | removed: a transformed object is drawn elsewhere (inferred from the removal; not compared by pixels) |
| `vector-effect`, `shape-rendering` (attribute or style) | removed |
| `fill`, `font-family` on the root `<svg>` | removed: children that inherit them change |
| `inkscape:label`, `aria-label`, `role`, `tabindex` | removed |
| `<animate>` | removed |
| `<metadata>` with RDF | the elements are removed, the text is left loose inside `<metadata>` |
| unused gradient / `<symbol>` in `<defs>` | deleted by saving |
| `<switch>` | kept, but left outside every layer, so it cannot be edited |
| `210mm` page | saved in px (same physical size) |
| comments, `<style>`, class, `data-*`, `<title>`, `<desc>`, `<a>`, nested `<svg>`, `@font-face`, external image href | kept |

| PNG export | Result |
|------------|--------|
| an image that returns 404 | succeeds, the image is missing, `issues` is `[]` |
| 20000 px page at 4× | rejects with "Could not encode the image"; `clickExport` has no `catch`, so the user sees nothing |

## Comparison

### Structure

| Difference | svgedit | VectorCraft | Mark |
|------------|---------|-------------|------|
| What saving may change | `svgCanvasToString` (`svg-exec.ts:53`) deletes unused defs (`:55`), unwraps and rewraps `gsvg`, inserts a font `<style>` into the live drawing, ends path editing | `export(&Document)` is a function of the document (`svg/src/lib.rs`) | gap |
| What loading reports | the sanitizer drops and `warn`s to the console (`sanitize.ts:213`, `:314`) | `import_with_report` returns warnings (`lib.rs:585`) | gap |
| Unknown data | allowlist; only `se:`, `oi:`, `data-*` pass | `data-*` and other apps' namespaced attributes are kept with the object (`tests/it/foreign_attributes.rs`) | gap |
| Failed load | the previous drawing is restored (`restorePreviousDocument`) | error | parity |
| Source of truth | the DOM; `core/model` has a lossless serializer that save does not use | the model | gap (roadmap R1) |
| Tests | 40+ own-drawing fixtures: stable after one pass | plus foreign-attribute, property and render-comparison tests (`prop_svg.rs`) | gap |

### Computation

- **gap:** `setSvgString` reads only width and height from `viewBox` (`svg-exec.ts:629`); VectorCraft bakes the viewBox
  transform into the geometry and keeps absolute root units.
- **gap:** `convertImagesToBase64` (`svg-exec.ts:966`) swallows fetch errors and does not check the response status;
  `issues` (`:1011`) is never filled.
- **parity:** paths are normalised to absolute commands on load; numbers are shortened on save.
- **n/a:** import budgets for hostile files (`import/budget.rs`, `depth.rs`) and atomic writes (`format/atomic.rs`): the
  host (Obsidian) writes the file, and drawings are the user's own.

### Features

| Feature | Mark |
|---------|------|
| SVG export of one frame, or with options (outlined text, decimals, minify, responsive) | gap: SVG is "save the whole drawing" only |
| Raster of a frame at 1-4×, PNG / JPEG / WebP, fonts embedded | parity |
| Comment layers and frames left out of raster output; fonts inlined; live data kept in `se:` attributes | ahead (keep) |
| PDF / EPS / CMYK | n/a (deliberately not borrowed, port README) |

### Usability

- **gap:** no message when a load drops content, when an exported image is missing, or when an export fails.
- **gap:** the export dialog shows the output size but allows one the browser cannot encode.

## Recommendations

**R1. A corpus of other apps' files, compared by rendering** (computation; `prop_svg.rs`, `foreign_attributes.rs`). Small
files in the style of Inkscape, Illustrator and Figma, and one per probe row. The test renders before and after one load
and save and compares pixels, so later items have a failing test to turn green. Done: `tests/e2e/fixtures/foreign/`, a
spec beside `roundtrip.spec.js`, known failures marked. **S**, low risk.

**R2. Keep the page as the file describes it** (computation; VectorCraft `import`). A `viewBox` origin moves the content
into the layer by that offset; a `width` / `height` that differs from the `viewBox` is kept as the output size. Done:
load, save, `rasterExport` and canvas size agree; drawing properties show it; unit and e2e tests. **M**, medium risk
(rulers, frames and the plugin assume a 0,0 page). Depends R1.

**R3. Keep what changes how a drawing looks** (computation). `visibility`, `vector-effect`, `shape-rendering` and their
style forms pass the sanitizer; `transform-origin` is folded into `transform` on load (the editor's matrix math does not
know it); presentation attributes on the root move to the layer. Done: allowlist, tests per attribute, a check that a
hidden object stays hidden and can be shown again. **M**, medium risk. Depends R1.

**R4. Say what a load removed** (structure; `import_with_report`). The sanitizer returns a list; the canvas exposes it
and raises an event; the editor shows one message; the host can keep a copy of the original before the first save. Done:
host API type, debug-log event, message, and the plugin follow-up logged there. **S-M**, low risk.

**R5. Keep other apps' data** (structure; `ObjectAttributes`). Attributes in foreign namespaces, `aria-*`, `role` and
`<metadata>` children survive untouched. Scripts, `on*` handlers and `javascript:` links stay blocked. **M**, medium risk
(security). Depends R1.

**R6. Saving changes nothing** (structure; `export(&Document)`). Purge only defs the editor generated, on a copy, and
serialize without touching the live drawing. Closes the techdebt entry on the defs purge. Done: a test that the drawing,
undo stack and `documentChanges` are identical before and after `getSvgString`. **M**, medium risk. A step toward roadmap
R1 (save from the model).

**R7. Export failures are visible** (usability). Fill `issues` for an image that cannot be fetched; catch a failed encode
and say why; limit the scale choices to sizes the browser can encode. **S**, low risk.

**R8. SVG export of a frame or the whole drawing** (features; `ExportOptions`). SVG in the export dialog, reusing the
raster path's clone (frames and comment layers out, fonts in); options only if asked for (outlined text first). **M**,
low risk. Depends R6.

Smaller, folded in: `<switch>` outside layers goes with R3; `<animate>` is reported by R4 rather than kept (this is a
still-image editor).

## Checklist

- [x] R1 Foreign-file corpus with render comparison — S — deps: none
- [x] R7 Export failures are visible — S — deps: none
- [x] R2 Keep the page (viewBox origin and output size) — M — deps: R1
- [x] R3 Keep what changes how a drawing looks — M — deps: R1
- [x] R4 Say what a load removed — S-M — deps: none
- [x] R6 Saving changes nothing — M — deps: none
- [x] R5 Keep other apps' data — M — deps: R1
- [x] R8 SVG export of a frame — M — deps: R6

## Not checked

- Nothing was tried by hand in Obsidian, and the plugin has not been synced to this build.
- Real files from Inkscape, Illustrator and Figma: the corpus is hand-written in their style.

## Implemented 2026-12-22 (not committed)

All eight. The plugin does write an opened drawing back without edits (`SvgView.runTeardown`); keeping a copy when
content was dropped is logged in the plugin's `techdebt.md`. Also fixed on the way: a save stripped `stroke="none"` and
other defaults that override a parent's value.

## Logged elsewhere (out of scope)

- techdebt.md: What a load can still get wrong
- plugin techdebt.md: A drawing that lost content on load is written back without a copy
