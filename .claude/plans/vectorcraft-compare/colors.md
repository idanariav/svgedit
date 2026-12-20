# Colors (picker, swatches, palettes, gradients, recolor, eyedropper, color models): svgedit vs VectorCraft
Compared: 2026-12-20 · svgedit dc9062d8 · vectorcraft 3f4b871
Scope: svgedit `packages/svgcanvas/core/{recolor,swatches,gradient-edit,paint,pattern-paint}.ts`, `src/editor/components/colorPicker/**`,
`components/sePalette.ts`, `components/palette/PaletteDialog.ts`, `src/editor/palette/*` (OKLCH generator), `documentColors.ts`, `styleCopy.ts`,
`extensions/{ext-recolor,ext-eyedropper,ext-color-shift,ext-gradient-tool}`; VectorCraft `crates/color/src/*` (`lib`, `oklab`, `wcag`, `harmony`, `recolor`,
`swatch`, `libraries`, `palette_io`, `gradient`), `crates/ui-egui/src/panels/{color_wheel,color_guide,swatches/*}`, `crates/tools/src/xform/eyedropper.rs`.

## Summary

The *features* are mostly there (Recolor Artwork with 21 harmonies and 5 methods, an on-canvas gradient tool, palette links, pattern paint, an OKLCH
palette generator that VectorCraft has no equivalent of). The gaps are in the **foundation under them** and in the **small readouts around the picker**.
There is no shared colour module: five modules each parse CSS colours and convert RGB↔HSB/HSL/Lab/OKLCH on their own, and the three that parse
are not the same parser. That causes a real bug today: the **eyedropper reads only the `fill` attribute**, so sampling a gradient-filled, style-filled or
stroke-only shape silently gives black. Top recommendations: one colour module (R1), a correct eyedropper (R2), a contrast readout and a wider hex field in the
picker (R3, R4), then palette import/export and Limit to Library for Recolor (R5, R6). CMYK / Lab / ICC / spot colours are **n/a**: svgedit's file
is standard SVG for screens (`principles.md` #1).

## Comparison

### Structure
- **Colour model** — gap. VectorCraft: one `Color` enum and one conversion layer (`crates/color/src/lib.rs`, `oklab.rs`, `cms/`), every other module
  imports it. svgedit: `recolor.ts:61` (`parseColor`: hex, `rgb()`, names), `recolor.ts:86,110` (HSB, Lab D65), `documentColors.ts:15`
  (`normalizeColor`, hex + `rgb()` only), `swatches.ts:31` (`normalizeHex`), `PaintModel.ts:61-121` (`hsvToRgb`, `hexToRgb`…), `ext-color-shift.ts:61,97,121`
  (a fourth parser, HSL, 8-digit hex), `oklchColor.ts:10,78` (culori; a fifth path). They already disagree: `recolor.parseColor` drops a colour with alpha < 1,
  Color Shift keeps it, `documentColors` ignores named colours that Recolor accepts. The layering rule (`check-layers`) means the editor-side culori
  wrapper cannot be reused by the canvas package, which is why the canvas side grew its own.
- **Where colour logic lives** — parity. Canvas-side pure modules (`recolor.ts`, `swatches.ts`, `gradient-edit.ts`) are DOM-light and unit tested
  (`tests/unit/{recolor,swatches,gradient-edit,paint}.test.js`); the editor holds the UI. Same split as VectorCraft's `color` crate vs `ui-egui`.
- **Undo / commands** — ahead of the old state, parity with the rest: palette link and recolor edits go through `snapshotHistory.edit` (`swatches.ts:96-105`).
- **Tests** — gap (small): VectorCraft has panel-level tests per feature (`tests_color_wheel_{contrast,gamut,hex,opacity,vision,harmony}.rs`,
  `engine/src/tests/colorcontrast.rs`, `gradient/tests.rs` 1.5k lines). svgedit has no e2e for the picker, palette or eyedropper beyond
  `tests/unit/ext-eyedropper.test.js`.

### Computation
- **Colour spaces** — gap. VectorCraft has OKLab/OKLCH with a gamut-clamp (`oklab.rs:19-118`), CIEDE2000 (`cms::delta_e2000`, used by Limit to Library,
  `recolor.rs:688`), WCAG luminance and a "closest passing colour" search (`wcag.rs:63-131`). svgedit has OKLCH only inside the palette generator (`oklchColor.ts`)
  and Lab (D65, CIE76-style Euclid) only inside `recolor.ts:110,244`. Picks and harmonies are done in HSB, so a "Triad" has uneven perceived lightness
  (VectorCraft does the same for the wheel, but offers OKLCH separately).
- **Recolor math** — parity. Methods (exact, preserve / scale tints, tints and shades, hue shift), keep white/black/grays, k-means reduction in Lab and the 21
  harmony rules all match `recolor.rs` / `harmony.rs` (the port is listed in `roadmap/appearance.md:6-26`). VectorCraft adds colour identity keys by model,
  `Palette::nearest` (ΔE2000), `theme_palette` (weighted clustering), `weigh` / `row_shares` (area-weighted rows) and randomizers (`recolor.rs:426-725`).
- **Gradient interpolation** — gap, partly by design. VectorCraft mixes stops in a chosen method (RGB, OKLab, hue clockwise / counter, `gradient.rs:61-190`) and
  expands the stops when it exports. SVG interpolates in sRGB only; svgedit has no way to make a red→green gradient not go muddy. Midpoints are
  deliberately not a control (`roadmap/appearance.md:34`).
- **Eyedropper sampling** — gap, and a bug. `ext-eyedropper.ts:36` reads `target.getAttribute('fill')` through `normalizeFillToHex` (`oklchColor.ts:78-91`):
  `url(#gradient)`, `none` and style-declared fills all return `#000000` with a warning. VectorCraft samples fill, stroke, a gradient's colour at the point,
  a pattern's tile, an image's pixels (`xform/eyedropper.rs:1-40`).

### Features
| Feature | svgedit | VectorCraft | Mark |
|---|---|---|---|
| Solid picker: HSB box, hue, alpha, RGB, hex | yes (`HsvBox.ts`) | yes + Lab/CMYK, box channel view | parity |
| Hex field | 6 digits only (`HsvBox.ts:104` `maxlength=6`) | 3/4/6/8 digits and CSS `rgb()` `hsl()` `oklch()` (`color_wheel.rs`) | gap |
| Contrast readout (WCAG ratio, AA/AAA, closest passing colour, contrast lines on the field) | none in the picker; contrast only inside the palette generator | `wcag.rs`, `color_wheel.rs` "Show Contrast" | gap |
| Colour-blindness preview, out-of-gamut | none | `Show Color Vision Preview`, gamut mask | gap (vision), n/a (gamut: sRGB only) |
| Harmony markers on the wheel, Color Guide variations | harmonies only in Recolor; no variation grid (`roadmap/appearance.md:15`) | `color_guide.rs`, `harmony.rs` `Guide` | gap |
| Swatches | one small global palette (`DEFAULT_PALETTE`), per-slot override / remove, "Recent" row, links by slot index (`sePalette.ts`, `swatches.ts`) | named swatches, groups, tints of global swatches, spot, 5 view modes (`swatch.rs`, `swatches/*`) | gap |
| Swatch libraries and palette import / export | none | built-in libraries, import / export GPL, ASE, ACO, … (`libraries.rs`, `palette_io.rs`) | gap |
| Linked (global) swatch | yes, `se:fill-swatch`, solid only (`swatches.ts`) | yes + tints, gradient stops linked | parity (partial) |
| Recolor Artwork | rows, methods, 21 harmonies, reduce, preserve | + Limit to Library, Pick from Swatches, randomizers, per-row model, Color Guide grid | gap (listed in roadmap) |
| Gradient types | linear, radial (focal), spread pad / reflect / repeat, on-canvas tool, creation by drag | + conic, diamond, freeform (mesh-like) points, methods, repeat count, presets (`gradient.rs`) | gap (conic / diamond / freeform have no SVG form: n/a) |
| Gradient stop operations | add, remove, copy, move, colour dialog | + midpoint, reverse, duplicate, span, sort (`gradient.rs:826-960`) | gap (reverse, preset library) |
| Pattern paint | yes (`pattern-paint.ts`) | yes + libraries | parity |
| Document colours | last 5 as "Recent" (`documentColors.ts`) | "Document colors" and "Save colors as swatches" (`tests_color_wheel_document_colors.rs`) | gap (small) |
| OKLCH palette generator with contrast optimisation | yes (`src/editor/palette/*`) | `theme_palette` clustering only | **ahead** |
| Colour models CMYK / Gray / Lab / ICC / spot, overprint | none | full (`cms/*`, `inks.rs`) | n/a |

### Usability
- The picker is a good, fast direct-manipulation control (**parity**), and the palette strip with "Recent" is quicker to use than VectorCraft's panels (**ahead**
  for a limited-palette illustrator).
- **Gap:** you cannot see whether text or a line will be readable on the canvas colour while you pick it. The editor targets diagrams and flat illustration inside notes, where
  contrast against the note background is the most common colour mistake. `principles.md` #2 (defaults that look good, discoverable) argues for putting it in the
  picker, not in a separate tool.
- **Gap:** pasting `oklch(0.7 0.15 250)`, `#rrggbbaa` or `hsl()` into the hex field does nothing; those are what designers copy from the web.
- **Gap:** a failed eyedropper pick gives black with no message; the user thinks the tool is broken.
- Touch: the tablet shell has no colour readouts beyond the picker; no change recommended.

### Web search (best practice, 2026)
OKLCH is the reference space for modern picks (Evil Martians' OKLCH picker, Adobe Leonardo); gamut handling is "reduce chroma at fixed L and h until in gamut", which is
exactly what `oklchColor.ts` already does (so keep it, move it); WCAG 2.x ratios remain the compliance number and APCA is guidance only, so the readout should be WCAG 2 as VectorCraft's is.
Browsers parse `oklch()` natively, so a pasted CSS string needs only parsing, not a conversion library at runtime. Sources: <https://evilmartians.com/chronicles/exploring-the-oklch-ecosystem-and-its-tools>,
<https://github.com/evilmartians/oklch-picker>.

## Recommendations

Ranked by value over cost, prerequisites first.

**R1. One colour module** (Structure + Computation, `crates/color/src/{lib,oklab,css}.rs`) — **M, risk low, deps none.**
New `packages/svgcanvas/core/color.ts` (pure, `.ts`, in `tsconfig.strict.json`): `parseCss` (hex 3/4/6/8, `rgb()`, `hsl()`, `oklch()`, names, `transparent`) returning
`{ r, g, b, a }`, `toHex`, RGB↔HSB↔HSL↔Lab↔OKLCH, `maxChroma` / gamut clamp, `deltaE2000`, `wcagLuminance`, `contrastRatio`, `closestPassing` (ports of `wcag.rs:63-131`, `oklab.rs`).
Use culori inside it rather than hand-coding the spaces (rule: don't reinvent the wheel), and move `oklchColor.ts` onto it so there is one gamut routine. Then delete the five
local parsers (`recolor.ts`, `documentColors.ts`, `swatches.ts`, `ext-color-shift.ts`, `PaintModel.ts`, `oklchColor.ts`), keeping their exported names as re-exports only where a caller
outside the module needs them. Done includes: unit tests ported from VectorCraft's colour tests (named colours, alpha, out-of-gamut, grays have no hue, ΔE2000 reference pairs), the existing
recolor / swatch / palette tests still green, `architecture.md` and `file-map` updated, attribution header on the ported maths, a techdebt line removed. Behaviour to decide while doing it:
whether a colour with alpha < 1 is "a colour" for Recolor (today no, `recolor.ts:75`).

**R2. Eyedropper samples what the user sees** (Computation, `xform/eyedropper.rs`) — **S then M, risk low, deps R1.**
S part: resolve the paint through the shared parser: computed `fill`, falling back to `stroke` when fill is `none`, honouring `style`, and a visible "no solid colour here" message instead of black.
M part: Shift-click samples the *gradient colour at that point* (reuse `colorAt` from `gradient-edit.ts:348` and `gradientToLocal`), Alt-click applies the selection's style to the clicked
object (already in the menu as `onStyleFromSelection`). Done includes: tool `hint`, `tools.md`, an e2e that clicks a gradient shape and a stroke-only shape, unit tests of the resolver, a new
test in `ext-eyedropper.test.js` for a gradient fill and a stroke-only shape (today's tests only click solid `fill` rects).

**R3. Contrast readout in the colour picker** (Features/Usability, `wcag.rs`, `color_wheel.rs` "Show Contrast") — **M, risk low, deps R1.**
A row in the solid panel: ratio against the colour behind the selection (canvas background, or the topmost filled shape under the selection's centre) or against a pinned colour,
AA / AAA badges for Normal text / Large text / Graphics, and a "closest passing colour" chip that applies on click. Default off in Preferences (keeps the picker calm), command
`view_color_contrast` or a picker toggle with a stable id. Done includes: `se-color-dialog` styles via tokens only, `DIALOG_TOKENS` check, dark/light, unit tests (ratio values from the
WCAG spec: black on white 21, #777 on white 4.48), e2e for the row, docs (`tools.md`, `css-rules.md`).

**R4. Hex field takes any CSS colour** (Usability, `color_wheel.rs` hex field) — **S, risk low, deps R1.**
`HsvBox.ts:104`: accept `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`, `rgb()`, `hsl()`, `oklch()` on paste or Enter, set alpha from an 8-digit value, clamp out-of-gamut colours with the R1 gamut routine, and
flag an unparsable entry instead of ignoring it. Done includes: a test per syntax, `maxlength` removed, an i18n string for the invalid state.

**R5. Palette import / export** (Features, `palette_io.rs`) — **S–M, risk low, deps R1.**
Export and import the palette strip and the document's colours as `.gpl` (GIMP / Inkscape / Krita, plain text), `.hex` / `.txt` lists and a JSON form; ASE / ACO binary formats are optional later.
Import reads through the user-data adapter so a host can store it (`userDataAdapter.ts`). Uses the existing "Recent" row source plus a new command `palette_export` / `palette_import` (not
`.claude/plans` hotkeys, picker menu only). Done includes: round-trip unit test (write → read gives the same colours and names), a corrupt-file test (no crash, error text), docs. Gives users a way to
carry a "limited palette" between vaults, which links by slot index cannot do.

**R6. Recolor: Limit to Library and Pick from Swatches** (Features, `recolor.rs:678-690`) — **M, risk medium, deps R1, R5 (soft).**
After R1 the maths is small: `nearest(palette, colour)` by ΔE2000. Add a "Limit to palette" toggle and a per-row "Pick from palette" to the Recolor dialog, targeting the editor palette (and an imported
library from R5). Randomizers (shuffle, random saturation / brightness, `recolor.rs:695-725`) are cheap with a seeded RNG and are included as S. Done includes: `roadmap/appearance.md:13-14`
updated (the items are removed, the Color Guide grid stays), tests with a known three-colour palette, dialog layout at narrow width.

**R7. Gradient stop conveniences** (Features, `gradient.rs:826-960`) — **S, risk low, deps none.**
Reverse stops (command `gradient_reverse`), duplicate stop at a position, distribute stops evenly, sort. The picker's `StopBar.ts` and the on-canvas gradient tool both call one stops helper in
`gradient-edit.ts` (so the two UIs stay in step). Done includes: commands registry entry, `commands.md` regenerated, unit tests on `readStops` / `setStops`.

**R8. Gradient interpolation in OKLab** (Computation, `gradient.rs:124-190`) — **M, risk medium, deps R1, R7.**
SVG interpolates in sRGB. Offer "Smooth (OKLab)" which inserts computed intermediate stops (VectorCraft's `expanded_stops` idea) so the saved SVG still renders the same everywhere and stays plain. The
catch is re-editability: store `se:grad-method` on the gradient and re-expand when a stop changes, with a `checkDrawing` rule that the stops still match the expansion. Do this only after R7; if the extra
`se:` state looks heavy, defer it (principle: one way, done well).

**R9. Colour-vision preview** (Features, `color_wheel.rs` vision row, `cms::ProofSetup`) — **S–M, risk low, deps R1.**
A view toggle that applies a protanopia / deuteranopia / tritanopia filter (an SVG `feColorMatrix` on the canvas root through the interaction-style sheet, so nothing touches the drawing, R11). Matches the
"limited palette, flat illustration" audience. Done includes: command id, `interactionStyle` mark, not exported, e2e that the exported SVG is unchanged.

**R10. Harmony on the wheel and a Color Guide strip** (Features, `harmony.rs`, `color_guide.rs`) — **L, risk low, deps R1.**
The harmony rules already exist in `recolor.ts:326`; surface them as markers in the picker and as a variation strip (tints / shades / saturation steps). Lowest priority: it is a convenience on top of tools
that already exist (Recolor harmonies, the OKLCH generator); do it after the palette work if users ask.

**Not recommended:** CMYK, Gray, Lab as stored models, ICC / CMS, spot colours, overprint, mesh and freeform gradients, conic / diamond gradients (no SVG form, the file would stop being standard SVG, `principles.md` #1).
Swatch groups and tints of global swatches are deferred: the palette has no named entries yet, so they would sit on top of R5's model; revisit after R5.

## Checklist
- [x] R1 One colour module (`core/color.ts`) replacing five parsers — M — deps: none
- [x] R2 Eyedropper samples stroke, style fills and gradient colour at the point — S/M — deps: R1
- [x] R3 Contrast readout (WCAG, AA/AAA, closest passing) in the colour picker — M — deps: R1
- [x] R4 Hex field accepts 3/4/6/8-digit hex and CSS rgb/hsl/oklch — S — deps: R1
- [x] R5 Palette import / export (`.gpl`, hex list, JSON) — S–M — deps: R1
- [x] R6 Recolor: Limit to palette, Pick from palette, randomizers — M — deps: R1, R5 (soft)
- [x] R7 Gradient stop conveniences (reverse, duplicate, distribute, sort) — S — deps: none
- [~] R8 (deferred: extra `se:` state to keep in step with every stop edit; see roadmap/appearance.md) Gradient interpolation in OKLab (expanded stops) — M — deps: R1, R7
- [x] R9 Colour-vision preview (view only) — S–M — deps: R1
- [x] R10 Harmony markers and Color Guide strip in the picker — L — deps: R1

## Logged elsewhere (out of scope)
- `techdebt.md`: nothing outside colours turned up in this scan, so no entry was added.
- `roadmap/appearance.md`: R6 removes the "RGB only / Limit to Library / randomizers" items once done; "Stroke gradient along a path" and "gradient midpoints" stay deferred as they are.
