# Image tracing (PNG → SVG): svgedit vs VectorCraft
Compared: 2026-12-21 · svgedit 44e77097 · vectorcraft 3f4b871
Scope: svgedit `src/editor/dialogs/traceImage.ts` (108 lines, `imagetracerjs` presets), `traceCenterline.ts` (602, own centerline pipeline), `seTraceDialog.{ts,html}`, command `tool_trace_image`; tests `tests/unit/dialogs/traceImage.test.js`, `traceCenterline.test.js`, `tests/e2e/trace-centerline.spec.js`. VectorCraft `crates/trace` (~9k lines of source, 4.2k lines of unit tests plus a quality harness), `docs/image-trace-quality.md`, `docs/image-trace-adjustments.md`.
Origin: the "Tracing and the Shaper" entry in `techdebt.md`. The Shaper is not part of this report; it stays in techdebt.

## Summary

svgedit traces in two unrelated ways. Four colour presets hand the whole job to `imagetracerjs` 1.2.6 (a 2018 library, an opaque quantiser and fitter). Centerline mode is our own pipeline, ported from VectorCraft's `centerline.rs`. Only the second is under our control. VectorCraft's tracer is one pipeline whose colour-layer, outline and stroke stages are shared. Its quality is measured by a harness that draws inputs from vector art.

On a 256 px anti-aliased image of a red disc and a blue square on white (3 colours), `imagetracerjs`' default preset returns **19 paths in 4 colours**: a fourth, pink `rgb(244,189,189)` colour is a blend of the edge pixels, and the white background is traced as a shape. `detailed` returns 79 paths. These are the failures VectorCraft's tracer is built to prevent (odd-colour slivers, gaps between abutting colours, wobbly edges, no corners).

Top recommendations, in order: **R1** a measuring harness first (we cannot judge any change without it); **R2** own palette and noise stage; **R3** boundary following and fitting through the existing `bezier-fit` module; **R5** fills and strokes in one pass, which closes the techdebt "wide areas are skipped" item; **R4** dialog parameters that match.

## Comparison

### Structure
| Aspect | svgedit | VectorCraft | Mark |
|---|---|---|---|
| Module boundary | Tracing logic is in `src/editor/dialogs/` next to the dialog (`traceCenterline.ts:1-57`). `traceImage.ts` is a thin wrapper over a third-party tracer. The only pure unit is `buildTraceOptions`. | `crates/trace` owns it: quantize → denoise → contour → sub-pixel → fit → seam → group, with `TraceParams` and a `TraceResult` (`lib.rs:1-99`, `pipeline.rs:10-47`). The UI only builds params. | **gap**: a pure core belongs in `packages/svgcanvas/core/` (as `bezier-fit.ts` is), not under `dialogs/`. |
| Contract | `traceImageToSvg` builds an SVG *string* and re-parses it with `insertSvgElements(... asPaths)` (`traceImage.ts:78-107`). | Returns typed `TracedPath { path, color, pixels, stroke, shape, gradient }` and a palette. | **gap**: a typed result lets us build elements directly, apply "ignore colour", and test without parsing. |
| Parameters | Preset name plus `numberofcolors` (`seTraceDialog.ts:134-141`). | `TraceParams`: mode, palette, colours, Paths, Corners, Noise, Method, Create, ignore colour, threshold, plus 15 presets. | **gap** |
| Re-editability | Static paths are inserted; the source image is left untouched. | The tracing object keeps the source and re-traces on each slider commit, until Expand or Release (`image-trace-adjustments.md:1-40`). | **gap** (a feature; see R7) |
| Undo | One undo step. | One undo step per adjustment. | parity |
| Tests | One option-builder unit test; the centerline module has unit and e2e tests. Nothing checks the colour presets' output. | A quality harness draws inputs from vector art, traces every preset, and measures ΔE, edge distance, anchors per art anchor, odd colours, gaps and specks (`docs/image-trace-quality.md:425-486`; `crates/trace/tests/quality`). 4.2k lines of unit tests. | **gap**: biggest structural difference. |
| Command / theme / dialog | Registered command `tool_trace_image`, themed dialog. | n/a | parity |

### Computation
- **Palette and noise.** `imagetracerjs` quantises by its own colour sampling, which makes blend colours. Measured: a pink sliver colour on a 3-colour image. VectorCraft builds the palette from the picture's *own* colours (blends take none), merges whole 4-connected regions smallest first into the most common neighbouring colour (noise), and smooths photographic input within its tones first (`lib.rs:5-20`, `quantize.rs:43`, `smooth.rs`). **gap**
- **Boundaries and fit.** `imagetracerjs` fits each layer's boundary on its own, so two touching colours get two different curves (gaps or overlap); it also snaps corners through `rightangleenhance`, which we had to turn off for line art (`traceImage.ts:21-37`). VectorCraft cuts outlines at junctions, fits each piece once from either side so abutting regions share one curve, places edges at sub-pixel positions from the anti-aliased pixels, restores corners and fits straight runs, circles and as few cubics as the Paths tolerance allows (`lib.rs:21-38`, `subpixel.rs`, `seam.rs`, `fit.rs`). **gap**. We already have the fitter: `fitCubics`, `fitSingle` and the corner finder in `core/bezier-fit.ts:163-225` (used by `traceCenterline`, `fitFreehand`).
- **Centerlines.** svgedit's pipeline is a port of VectorCraft's (Zhang–Suen thinning, graph pruning, fit), so it is **parity** on method, with the known lower points: a component wider than 12 px is dropped (`traceCenterline.ts:57`, `roadmap/drawing-tools.md:104`) where VectorCraft's one pass traces thin parts as strokes and wide parts as fills; global Otsu ink threshold; a 2 × 2 blob can vanish. **gap** (wide areas) and **parity** (rest).
- **Background and transparency.** The white paper is traced as a path (measured). VectorCraft has Ignore Color (white by default), `ignoreBackground`, `keepColors`, and transparent pixels are left out (`image-trace-adjustments.md:20-50`). **gap**
- **Scale and safety.** No pixel or anchor limit in `traceImage.ts`. VectorCraft refuses past `MAX_PIXELS` / `OUTLINE_MAX_ANCHORS`, warns over 1500 px and publishes time and memory per size (`image-trace-quality.md:59-88`). svgedit's centerline runs in ~1.6 s on 2000 × 2000 and yields to the event loop; there is no worker. **gap** on guards, **parity** on responsiveness for now.

### Features
| Feature | svgedit | VectorCraft | Mark |
|---|---|---|---|
| Colour presets | 4 (Line art, Color, Detailed, Posterized) | 15 (Auto Color, photos, 3/6/16 colours, grey, B/W logo, sketch, silhouette, technical, outline, Flat Logo) | gap |
| Centerline strokes | yes, separate style | one pass with fills, "Create: Strokes" | gap (R5) |
| Paths / Corners / Noise / Threshold | none | sliders | gap (R4) |
| Abutting vs overlapping | none (gaps possible) | both, with a seam fill | gap |
| Ignore / keep colour | none | yes | gap |
| Shapes (primitives), gradients, auto grouping | none | yes (`shapes.rs`, `gradient.rs`, `group.rs`) | gap, deferred |
| Non-destructive source, one undo step, fitted to the image's rect | yes | yes | parity |
| Works offline, no network | yes | yes | parity |

### Usability
- **Feedback.** The dialog shows "Working…" and an inline error (`seTraceDialog.ts:111-125`). No preview, so the user commits to a style blind and undoes to retry. VectorCraft re-traces on slider release with View modes (source / result / outlines). `principles.md` ("creating with ease") favours a quick preview over more options. **gap**
- **Few, clear choices.** svgedit's four-option dialog is simpler than VectorCraft's panel; do not copy the whole panel. A small set of presets with Detail, Noise and Corners is the target (R4). **ahead on simplicity, gap on control**
- **Defaults.** The user's most common input is a clean PNG (icon, logo, scan). Odd colours and the traced white background are what they see first. **gap** (R2).
- **Touch / tablet.** Dialog is a plain form, so it works. n/a for the pipeline.

## Recommendations

Ranked by value over cost, prerequisites first. The pipeline is pure TypeScript in `packages/svgcanvas/core/trace/` (no DOM, so it passes `check-layers`), imported by the dialog. Modules that port logic carry the attribution header from `plans/vectorcraft-port/README.md`.

**R1. Trace quality harness** (Structure/Tests) — VC: `crates/trace/tests/quality`, `image-trace-quality.md` "How it is measured". *Size S–M, risk low, deps none.*
Draw inputs from vector art in code (disc, ellipses, polygons, thin lines, a flat 3-colour badge, an anti-aliased, a blurred and a noisy variant). Trace through today's `imagetracerjs` path to record a baseline. Measure paths, anchors, odd colours (colours not in the art), gap px and ΔE. Fail a unit test on regression. *Done includes:* `tests/unit/trace/quality.test.js` (Node, `{width,height,data}` rasters; no canvas), a baseline table in this report, and a `docs` note on how to run it.

**R2. Own palette + noise stage** (Computation) — VC: `quantize.rs`, `smooth.rs`, `denoise`. *Size M, risk med, deps R1.*
Palette from the picture's own colours (blend pixels take none), regions smaller than Noise merged into the most common neighbour, white / transparent left out by default (Ignore Color), median-cut for the colour count. *Done includes:* typed `Quantized` result, unit tests for blends, noise stability and transparency, the harness showing 0 odd colours on the badge input.

**R3. Boundary following and fitting through `bezier-fit`** (Computation) — VC: `contour.rs`, `subpixel.rs`, `seam.rs`, `fit.rs`. *Size L, risk med-high, deps R2.*
Crack-edge loops with 4-connectivity; outlines cut at junctions and fitted once so neighbouring colours share an edge; sub-pixel edge placement; corners, straight runs and circles from the existing fitter. Output is `TracedPath[]`. *Done includes:* `imagetracerjs` removed from `package.json` and the bundle (check `roadmap/rearchitecture.md:323` bundle notes), `buildTraceOptions` and its test removed or replaced, harness metrics (gap px, anchors × art) beating the R1 baseline, large-image guard (R6). If the junction-sharing step is too large, ship per-layer fitting first and keep sharing as a follow-up in the roadmap file; say so explicitly.

**R4. Presets and parameters in the dialog** (Features/Usability) — VC: `params.rs` presets, `image-trace-adjustments.md`. *Size M, risk low, deps R2, R3.*
Presets that map to params (Black and White logo, Grayscale, 3/6/16 colours, Auto Color, Line art, Silhouette) and three controls: Detail (Paths), Corners, Noise; Ignore white background on by default. *Done includes:* `tool_trace_image` keeps its id; locale strings in `lang.en.js`; theme tokens only in `seTraceDialog.html`; `tools.md`, `commands.md` if params are exposed; e2e covering preset → path count.

**R5. Fills and strokes in one pass; retire "wide areas are skipped"** (Features) — VC: `centerline.rs`, `layers.rs` Create: Strokes. *Size M, risk med, deps R3.*
Reuse `traceCenterline`'s thinning and graph on the thin parts of each colour layer, and the R3 outline path on the rest, so one image with lines and fills traces in one run. Expose `maxWidth` as "Stroke width". *Done includes:* removing the "Line art (centerlines)" special case from `traceImage.ts` (or keeping it as the preset that sets the thin-part width), updating `roadmap/drawing-tools.md` "Centerline tracing" and the techdebt entry, extending `trace-centerline.spec.js` with a drawing that has a block and a line.

**R6. Size guards and worker** (Computation) — VC: `MAX_PIXELS`, `OUTLINE_MAX_ANCHORS`, large-image table. *Size S–M, risk low, deps R3 (guards can ship earlier).*
Refuse or downscale past a pixel limit and cap anchors with a clear error in the dialog. Keep the yielding pipeline; add a worker only if R3 makes a 2000 px trace take more than ~3 s (the plugin re-bundles a single file, so it would need an inlined worker). *Done includes:* a unit test for each limit and a timing line in the harness.

**R7. Re-traceable result** (Features) — VC: tracing object, Expand / Release. *Size L, risk high, deps R4.* **Recommend deferring.**
Keeping the source and the parameters in the file means a new `se:*` attribute, a round-trip fixture, a `checkDrawing` rule and a re-trace command. Value is real, but the non-destructive insert (source image kept) already covers retry via undo. Put it in `roadmap/drawing-tools.md` rather than building it now.

Deferred (not recommended now; logged in the roadmap file): shapes (primitive recognition), gradients, auto grouping, Document Library palette, Flat Logo mode.

## Checklist
- [x] R1 Trace quality harness — `tests/unit/helpers/trace-quality.js` (scenes drawn from vector art, a renderer, the measures), `tests/unit/trace-quality.test.js`, `node scripts/trace-quality.mjs` (`npm run trace-quality`)
- [x] R2 Own palette + noise stage — `core/trace/quantize.ts`
- [x] R3 Boundary following and fitting through `bezier-fit` (`imagetracerjs` removed) — `core/trace/contour.ts`, `core/trace/trace.ts`; **partial by design**, see "What was not done"
- [x] R4 Presets and Detail / Corners / Noise in the dialog — six styles, `seTraceDialog`
- [x] R5 Fills and strokes in one pass (closes "wide areas are skipped") — `thinParts` in `core/trace/centerline.ts`, Lines and fills style
- [x] R6 Size guards; no worker — `core/trace/raster.ts`; a worker was measured and not needed
- [~] R7 Re-traceable result — deferred, logged in `roadmap/drawing-tools.md`

## Outcome

Measured with the harness (256 px pictures drawn from vector art; `imagetracerjs` is the old `Color` style, "now" is Auto color). "× art" is anchors per anchor of the art; "odd colours" are paths in a colour the art does not have.

| picture | variant | paths before → now | anchors before → now | ΔE before → now | odd colours before → now |
|---|---|---|---|---|---|
| disc | anti-aliased | 30 → 1 | 138 → 7 | 0.09 → 0.09 | 29 → 0 |
| disc | noisy | 5221 → 1 | 30447 → 7 | 2.44 → 1.22 | 5111 → 0 |
| badge (3 colours) | anti-aliased | 32 → 3 | 162 → 20 | 0.21 → 0.10 | 17 → 0 |
| badge | noisy | 6161 → 3 | 35084 → 20 | 4.62 → 1.24 | 5319 → 0 |
| polygons | anti-aliased | 42 → 3 | 184 → 36 | 0.19 → 0.12 | 39 → 0 |
| polygons | noisy | 6895 → 3 | 30395 → 36 | 1.54 → 1.17 | 6870 → 0 |
| letter D | anti-aliased | 41 → 2 (1 in B/W) | 208 → 24 | 0.26 → 0.19 | 40 → 0 |
| letter D | noisy | 7476 → 2 | 39024 → 24 | 17.57 → 1.28 | 4801 → 0 |
| colour plate | anti-aliased | 52 → 2 | 252 → 14 | 0.58 → 0.18 | 41 → 0 |
| colour plate | noisy | 5177 → 2 | 27807 → 13 | 18.82 → 1.45 | 1976 → 0 |

Centerlines (3 px line in a picture with a block): centre off 0.16 to 0.36 px, width off 0.06 to 0.27 px, in all three variants. The block is a fill and the line a stroke in one run.

Time: a 256 px picture takes 15 to 140 ms; a 2000 × 2000 flat-colour picture 0.4 to 0.6 s; a noisy 1500 × 1500 photograph 1.8 s (Auto) and is refused after fitting 300 000 anchors rather than after minutes (Limited colors, 16). The pipeline yields to the event loop every 40 ms.

### What changed against the plan
- **Stacking replaces Abutting/Overlapping as a choice.** Each colour is traced from its own pixels and those of the colours above it (VectorCraft's Overlapping), so there is no gap to close and no Method control. The price is hidden outline under the layers above; the anchor counts above include it.
- **A worker was not needed.** R6 asked for one only past about 3 s on a 2000 px picture. It is 0.6 s for graphics and 1.8 s for a photo, with yielding in between.
- **Ignore white** is on by default and leaves out only the white that touches the border (a white eye in a face stays), as VectorCraft's `ignoreBackground`; Black and white leaves out all the paper.
- **Presets**: six styles (Auto color, Limited colors, Shades of gray, Black and white, Lines and fills, Line art (centerlines)) instead of VectorCraft's fifteen; Detail, Corners and Noise are sliders.

### What was not done (and where it is logged)
- **Sub-pixel edge placement and fitting each shared edge once** (R3's last two parts): the outline follows the pixel edge, then the fit; the edge is within about half a pixel of the true one (the "gap px" column is under 40 on every picture). Both are in `roadmap/drawing-tools.md` › Image trace.
- **Smoothing a photograph within its tones before quantising**, **Keep Colors / an Ignore Color picker**, **shapes, gradients, auto grouping**: `roadmap/drawing-tools.md`.
- **1 px anti-aliased lines in Auto color**: done (2026-12-21): `quantize.ts` `flatMask` also takes a run of two rows that are darker (or lighter) than two matching flanks lying on flat ground, unless a thicker line's core is within a pixel. A blurred 1 px line is still not seen (its flanks ramp); the Line art style takes it by luminance.

## Logged elsewhere (out of scope)
- `techdebt.md`: the "Tracing and the Shaper" entry now points to this report and is down to the Shaper (`shaper`, `docs/shaper.md`), which is not covered here; the follow-ups of the trace are under "Image trace" in `roadmap/drawing-tools.md`.
- Findings:
  - (fixed by R1 and R6) `traceImage.test.js` covered only the option builder, and `loadImageData` read a huge PNG at its natural size.
