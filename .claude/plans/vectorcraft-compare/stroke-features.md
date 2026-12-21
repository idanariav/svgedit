# Stroke features: svgedit vs VectorCraft
Compared: 2026-12-21 · svgedit 225265fe · vectorcraft 3f4b871
Scope: svgedit `core/width-profile.ts`, `width-outline.ts`, `taper-stroke.ts`, `dash-fit.ts`, `arrow-align.ts`, `art-brush.ts`,
`art-brush-canvas.ts`, `blend.ts`, `blend-canvas.ts`, `ext-width-tool`, `ext-markers`, `ext-art-brush`, `ext-blend`.
VectorCraft `crates/effects/src/stroke/{width,dash,outline}.rs`, `crates/doc/src/arrow.rs`, `crates/doc/src/live/blend_spec.rs`,
`crates/brush/src/{lib,colorize,warp,track}.rs`, `crates/tools/src/blendwidget.rs`.
Out of scope here: pencil and brush *drawing* (`plans/vectorcraft-compare/pencil-brush.md`), live stack internals, export fidelity as a whole.

## Summary
The three width / dash / arrowhead modules are faithful ports of VectorCraft's geometry, so the *computation* lens is mostly parity.
The gaps are in **composition** and **editing**. VectorCraft treats width, dashes, arrowheads and brushes as independent stroke
properties that stack; here most are mutually exclusive (a profiled stroke has no dashes and no tip-aligned head), because each is an
SVG-attribute trick (marker refX, one explicit dasharray, a polygon `d`) rather than generated geometry. Top recommendations: let
**dashes work on a width-profiled stroke** (R1), a **numeric Width Point editor** (R2), **pattern brush corner / start / end tiles**
(R3), **brush colorization** (R4), **Blend easing** (R5), **per-end arrowhead scale** (R6).

## Comparison

### Width profiles and the Width tool
| Lens | Finding | Mark |
|---|---|---|
| Structure | Profile data is DOM-free (`width-profile.ts:1-14`), outline in `width-outline.ts`, the live stack chains it last. VectorCraft has `WidthProfile` in `doc` and the outline in `effects/stroke/width.rs:1-21`. Same split. | parity |
| Computation | Outline reads the stroke's join / cap / miter (`roadmap/appearance.md` Width section), closed paths as two loops, steps supported. Output is an `M/L/Z` polygon flattened to 0.1 (`appearance.md` "Output is a polygon"); VectorCraft flattens to `OUTLINE_TOL = 0.01` (`outline.rs:18`) and its cubic fit (`fit_cubics_through`, `width.rs:13`) is used where it shrinks output. | gap (size, precision) |
| Computation | VectorCraft prunes whole-subpath runs with `width_outline_near` (`width.rs:28`) for local re-outline during a drag; ours re-outlines the whole stroke each step. Untested on very long strokes. | gap (perf, unmeasured) |
| Features | One subpath only; VectorCraft runs the profile along each subpath (`width.rs:99-107` `outline_spans` loops `subpaths`). | gap |
| Features | **A profiled stroke refuses dashes** (`dash-fit.ts:217` "A tapered stroke has no dashes"); VectorCraft's dashes are pieces of the longer subpath that read the profile where they sit (`width.rs:8-9`, test `each_dash_takes_its_width_from_the_profile_along_the_whole_path`, `tests_fit.rs:167`). | gap |
| Features | Arrowheads on a profiled stroke are exclusive here (`appearance.md` live stack); VectorCraft composes heads, profile and dashes in one `for_writer` pass (`outline.rs:68-86`). | gap |
| Features | Presets (6), add / slide / widen / delete a point, steps possible but no gesture. | parity (with the v1 limits listed) |
| Usability | No numeric editor for a point, no multi-select of points, no Alt-drag copy, no drop-on-point step (`appearance.md` Width "Not in v1"). | gap |
| Usability | Tool does not select a stroke on entry; Delete routed through `toolKeyDown`. Fine. | parity |

### Dashes
| Lens | Finding | Mark |
|---|---|---|
| Structure | Fit is a one-time write of `stroke-dasharray` plus `se:dash-fit` (nominal pattern) (`dash-fit.ts:32,243`); VectorCraft generates dash geometry on every render from `Dash.align_corners` (`dash.rs:5-8`), so the fit is always live. | gap (structural) |
| Computation | Corners fitted side by side with a 20-sample `cubicLength` (approximate along curves), capped at `MAX_DASH_ENTRIES = 4000` (`dash-fit.ts:38`); VectorCraft uses `ParamCurveArclen` with accuracy, 200,000 dashes and a step budget (`dash.rs:12-22`). | gap (accuracy), n/a (cap is SVG's cost) |
| Computation | Zero-length dashes (dots) with a cap: VectorCraft has `Dot` and `dot_outline` (`dash.rs:31,354`), so dots follow the profile and are exact for butt caps. Ours leaves round / square caps to the browser, and the fit ignores the cap length (`appearance.md` Dashes). | gap |
| Features | The fit is **not live**: resize / node edit leaves it stale until toggled (`appearance.md` Dashes). | gap, high annoyance |
| Features | A user's `stroke-dashoffset` is replaced and not restored; the Dash select shows blank for non-preset patterns. | gap (small) |
| Usability | Fit toggle sits in the Dash row; no live preview of the fitted result needed because SVG applies it directly. | parity |

### Arrowheads
| Lens | Finding | Mark |
|---|---|---|
| Structure | Heads are SVG `<marker>`s with `refX` and a trimmed `d` (`arrow-align.ts:41-76`); VectorCraft draws heads as filled geometry (`arrow.rs:59-110`), so they stack with profile and dashes and carry no marker clipping. | n/a to copy outright (markers keep the file standard SVG, `principles.md` #1), but explains the exclusions |
| Computation | Tip / Extend inset table ported (`arrow-align.ts:63`); marker-box clipping makes the tip slightly blunt (`appearance.md` Arrowhead). | parity (known) |
| Features | About a dozen head kinds (`ext-markers.ts:335`) against 23 in `Arrowhead` (`stroke_style.rs:148-173`: half arrows, feather, double arrow, target, plus, dot-on-bar, concave, barbed). No custom heads. | gap |
| Features | Per-end **scale** of a head: VectorCraft has `arrow_scale` as a pair (blend.rs:444), ours scales only with stroke width (no scale control found in `ext-markers.ts`; `arrow-align.ts` `DEFAULT_MARKER_SIZE = 5`). | gap |
| Features | Only start / end heads on a line, polyline or one open path; mid markers never aligned. VectorCraft: first / last open subpath only. | parity |
| Usability | The head position picker is clear. Marker colour follows stroke; open heads forced `fill:none`. | parity |

### Art and pattern brushes
| Lens | Finding | Mark |
|---|---|---|
| Structure | Brushed path is a group of hidden spine + hidden art copy + generated art (`art-brush-canvas.ts:38-43`), library in `<defs>`. VectorCraft stores definitions in `Document::unknown["brushes"]` and strokes name the brush (`brush/lib.rs:4-7`), so editing the brush updates every stroke. | gap (copied, not linked) |
| Computation | Art bent as a polyline thinned to 0.01 (`appearance.md` Art); VectorCraft refits cubics to the bent art and falls back to chords only when that costs more anchors (`warp.rs:4-6`). | gap (file size, smoothness at zoom) |
| Computation | Tracks: corners kept discontinuous, frame on a smooth curve through the vertices (`track.rs:1-6`); ours has `makeTrack` / `frameAt` (`art-brush.ts:61,107`). | parity (assumed from port; not re-verified line by line) |
| Features | Pattern brush: side tile only. VectorCraft has outer and inner corner tiles, start and end tiles, and five automatic corner sources (`lib.rs:494-600`). | gap |
| Features | Colorization (None / Tints / Tints and Shades / Hue Shift, `lib.rs:91-115`, `colorize.rs`): the art here keeps its own colours. | gap |
| Features | Art brush "Between guides" scaling, `overlap` on corners, width and pattern scale driven by pen pressure (`lib.rs:407-455,531-600`). Ours: stretch / proportional only. | gap (guides, overlap); n/a (pen-driven width: the live brush kinds already take pressure, `pencil-brush.md`) |
| Features | No brush on top of live effects, corners or a width stroke (`appearance.md` Art). VectorCraft stacks brushes in the stroke. | gap (structural) |
| Usability | One brush per path, an Edit path button into the group; generated paths can be edited by hand and are silently overwritten. | gap (the trap: edits are lost without notice) |

### Blend
| Lens | Finding | Mark |
|---|---|---|
| Structure | `se:blend` group of keys and steps with spine / pins / align attributes (`blend-canvas.ts:55-60`); VectorCraft `BlendSpec` (`blend_spec.rs:87-116`) is live data on the node. Both regenerate steps. | parity |
| Computation | Anchor matching, OKLab colour, switched caps / joins, spacing by steps / distance / smooth colour. | parity (VectorCraft's `blend.rs` is far larger: ~3000 lines of tests) |
| Features | **Easing** (`ease` In / Out / InOut / OutIn with strength) and independent **colorShift** (`blend_spec.rs:92-97`, easing widget in `blendwidget.rs`): none here (no `ease` in `blend*.ts`). | gap |
| Features | Per-key start anchor (`starts`, `blend_spec.rs:106-110`), no-spine blends, gradient resampling, groups as keys. | gap (all listed in `appearance.md` Blend) |
| Features | Blending `arrow_scale`, profile and arrowheads between keys (`blend.rs:444,1048`): ours blends opacity, stroke width, miter, dashes only. | gap (follows R1, R6) |
| Usability | On-canvas widgets for easing and appearance (`blendwidget.rs:317-476`); ours: options bar, no live drag preview while a key moves (steps rewritten on mouse-up). | gap |
| Usability | Step cap 200 per pair (DOM cost); VectorCraft has no such cap. | n/a (inherent to generating DOM elements) |

### Cross-cutting
- **Tests.** VectorCraft states each geometric invariant as a test (`tests_arrows.rs:55` "every outline is drawn inside its box without self-intersections"; `tests_fit.rs:203,227` profile corners take the join, smooth points stay smooth; `tests_fit.rs:242` a long pattern restarted on many short subpaths draws solid; `brush/tests.rs` ~268 tests). Ours has 14 width-outline, 12 profile, 57 dash-fit, 30 arrow, 20 art brush, 25 blend unit tests plus e2e. Ours has no self-intersection property test for the width outline. **gap**
- **Exports.** VectorCraft's `for_writer` (`outline.rs:68`) answers one question for every writer: is this stroke plain SVG, or does it need outlines? `is_plain` (`outline.rs:45`) is the single list. Ours has no equivalent single predicate: each module decides on its own what it writes. **gap (structure)**; handled in the export area comparison, not here.
- **Web research.** The variable-width literature agrees with what both implement: trim the offset curves past the intersection on the inner side of a join, special-case end caps, and prune self-intersections as a separate pass ([FontForge expand stroke](https://fontforge.org/docs/techref/stroke.html), [vwline line ends and joins](https://www.stat.auckland.ac.nz/~paul/Reports/VWline/line-styles/line-styles.html)). Whether our outline prunes inner-join overlap rather than relying on the non-zero fill is not verified (R7). For markers, `orient="auto-start-reverse"` differs between engines historically ([W3C SVG markers](https://www.w3.org/TR/svg-markers), [librsvg #484](https://gitlab.gnome.org/GNOME/librsvg/-/issues/484)), which is one more reason not to move heads off markers.

## Recommendations (ranked by value over cost, prerequisites first)

**R1. Dashes on a width-profiled stroke** (Features, Computation) · VC `width.rs:8-9`, `dash.rs:40-49` (`Dashed.spans`), `tests_fit.rs:167`
Today a profiled stroke has no dashes at all (`dash-fit.ts:217`), so a user who tapers a line loses dashed styles. Cut the centerline into dash
pieces (reuse `fitDashes` / `fitDashesCornered` to get the runs), record each piece's span as fractions of the whole subpath, and run
`widthOutline` per piece so each dash reads the profile where it sits. The output is a compound polygon, so the stroke stays standard SVG.
*Done includes:* `se:dash-fit` / dasharray kept as the editable source on the profiled element (as `se:taper-d` is for width), the live-stack
stage order (dashes between corners and width), `checkDrawing` rule for a stale dash set, round-trip fixture `width-dash.svg`, command-sweep coverage,
unit tests mirroring `each_dash_takes_its_width_from_the_profile_along_the_whole_path` and the corner tests, update `appearance.md` and `architecture.md`, remove the "no dashes" refusal in `dashFitIssue`.
**Size L · risk M (output size, live stack ordering) · depends on none.**

**R2. Make the dash fit live** (Features) · VC `dash.rs:5-8` (geometry regenerated on every render)
Stale fit after a resize or node edit is the most visible dash gap. Fold the refit into the same transaction as the edit (the follow-up
the roadmap already names: "a way to fold an attribute change into the command that was just recorded"). Do it through the live stack's
derive pass (`snapshotHistory.derive`, as Draw Inside does) rather than a second undo step.
*Done includes:* refit on `changed` for elements with `se:dash-fit`, restore a user's `stroke-dashoffset` on un-fit (store it), Dash select shows "Custom" for non-presets, unit and e2e test (resize a fitted rect, assert the array still sums to the outline), `appearance.md` entries removed.
**Size M · risk M (undo semantics) · depends on none.**

**R3. Width Point numeric editor** (Usability) · VC Width Point Edit (`width.rs`, tool in `crates/tools`), `appearance.md` Width note
Double-click a stroke to create a point, double-click a diamond to open a small form (position %, left, right, optional "adjust adjoining"); OK is one undo step, Cancel changes nothing, adjoining adjustments must not overflow (VectorCraft Oct 2026 note). This is the largest usability gap of the Width tool and the one that touches precision work.
*Done includes:* registered command ids, the tool options bar rather than a modal if possible (`principles.md` #2: direct manipulation first), keyboard path, touch story (`ui-polish.md` entry), `tools.md` and `commands.md`, unit tests on the point math, e2e on the form.
**Size M · risk S · depends on none.**

**R4. Pattern brush corner, start and end tiles** (Features) · VC `brush/lib.rs:494-600`, `track.rs` `corner_positions`
The geometry already splits the path at corners (`appearance.md`: "the geometry already splits the path into runs at corners"). Add the library fields (outer / inner corner, start, end) and the five automatic sources (`CornerSource`). Start with the automatic sources (no new art needed), then stored tiles.
*Done includes:* library schema in `<defs>` additive (old brushes unchanged), `sanitizeOptions`, `ext-art-brush` UI rows, a round-trip fixture with a framed pattern, unit tests from VectorCraft's `brush/tests.rs` corner cases, docs.
**Size L · risk M · depends on none.**

**R5. Brush colorization** (Features) · VC `brush/colorize.rs`, `Colorization` (`lib.rs:91-115`)
Tints, Tints and Shades, Hue Shift of the art toward the stroke colour. The art copy lives in the group, so colorization is a pure function of art paints plus the spine's stroke paint, applied at generation. Per `appearance.md` "colorization … the art keeps its own colours".
*Done includes:* option stored in `se:art-brush` params (additive), recolor when the spine's stroke changes (watch the existing `changed` hook), OKLab helpers reused from `blend.ts`, unit tests per mode, docs.
**Size M · risk S · depends on none (R4 colorizes tiles too, so do R5 after or with R4).**

**R6. Blend easing and colour shift** (Features) · VC `blend_spec.rs:92-97`, `BlendEaseType`
Easing remaps the interpolation parameter `t` per step (In / Out / InOut / OutIn with strength); colour shift remaps only the colour parameter. Pure math in `blend.ts` (`stepCount`, `pathAt`, `lerpStyle`), stored in `se:blend` additively, options bar sliders.
*Done includes:* `parseBlend` / `formatBlend` fields, options bar rows (the tool contract's `options()`), unit tests (monotonic, endpoints fixed), round-trip fixture, docs. An on-canvas easing widget (VectorCraft's) is a follow-up, not part of this item.
**Size S · risk S · depends on none.**

**R7. Width outline verification and fitting** (Computation, Tests)
(a) Add a property test: no self-intersections introduced beyond the non-zero fill's tolerance, across corners, steps and closed paths (VectorCraft's `every_outline_is_drawn_inside_its_box…`, `tests_arrows.rs:55`, and `profile_corners_take_the_stroke_join`, `tests_fit.rs:203`, as cases). (b) Fit cubics per smooth run instead of emitting an `M/L/Z` polygon at 0.1 (the roadmap's own follow-up; `fitCubics` exists in `bezier-fit.ts`). Measure file size on a long curve before and after; keep tolerance below one device pixel at 800% zoom.
*Done includes:* round-trip fixtures keep rendering identical (pixel compare, `model-ink.spec.js` pattern), no change in saved `se:width-profile` data, docs.
**Size M · risk M (visual regression; saved drawings regenerate on the next edit only) · depends on none.**

**R8. Arrowhead scale per end and more kinds** (Features) · VC `arrow.rs`, `arrow_scale`, `Arrowhead` (`stroke_style.rs:148-173`)
A per-end size (percent of default) in the Markers panel, written as `markerWidth/Height` on the per-element marker (already per-element, `ext-markers.ts` clones markers per target). Then add the missing kinds that have a tip (half arrows, double arrow, concave, barbed, feather) to `markerTypes` with icons drawn fresh (never copy VectorCraft assets). Keep markers (the file stays standard SVG).
*Done includes:* `arrow-align` inset table rows for new kinds, tablet sheet unchanged unless there, tests in `arrow-align.test.js`, `tools.md`.
**Size M · risk S · depends on none.**

**R9. Linked brushes** (Structure) · VC `brush/lib.rs:4-7`, `stored_art.rs`
The group remembers its library entry (`se:brush-name` already exists, `art-brush-canvas.ts:43`); an **Update from library** action regenerates every path using it (one undo step). Editing a library brush then updates all strokes without breaking the "paths keep a working copy" safety (`appearance.md`).
*Done includes:* the command, an "N paths use this brush" count, the `checkDrawing` rule that a brush name resolves to a library entry or a working copy exists, docs.
**Size M · risk S · depends on none.**

**R10. Art brush: between guides, overlap at corners, cubic refit** (Computation, Features) · VC `lib.rs:407-455`, `warp.rs:4-6`
(a) `ArtScale::BetweenGuides` (keep the art's end caps at size, stretch the middle). (b) `overlap` so folds at sharp corners do not stack. (c) Fit cubics to the bent art to shrink files and stay smooth at zoom. Lowest value of the set because the generated group is regenerated anyway.
**Size L · risk M · depends on none.**

### Not recommended
- Replace markers with drawn geometry. It would remove the exclusions at once, but it makes heads stop being SVG `<marker>`s that survive in every viewer and in the user's hand edits (`principles.md` #1). Instead R1 and R8 widen what composes.
- Pen-pressure width on art / pattern brushes (`lib.rs:422-455`): the live pencil / brush kinds already take pressure (`pencil-brush.md`); a brushed *path* is not pen input.
- VectorCraft's mesh blend and symbol staining: no svgedit counterpart (techdebt "areas with no counterpart").

## Checklist
- [x] R1 Dashes on a width-profiled stroke — L — deps: none
- [x] R2 Live dash fit — M — deps: none
- [x] R3 Width Point numeric editor — M — deps: none
- [ ] R4 Pattern brush corner, start and end tiles — L — deps: none
- [ ] R5 Brush colorization — M — deps: none (after R4 preferred)
- [x] R6 Blend easing and colour shift — S — deps: none
- [x] R7 Width outline verification (property tests) and cubic fitting — M — deps: none
- [ ] R8 Arrowhead scale per end and more kinds — M — deps: none
- [ ] R9 Linked brushes (update strokes from library) — M — deps: none
- [ ] R10 Art brush: between guides, corner overlap, cubic refit — L — deps: none

Suggested first batch (value over cost): R6, R3, R2, R1.

## Logged elsewhere (out of scope)
- `techdebt.md` › "Areas never compared with VectorCraft in depth": the stroke-features line removed (this file is its comparison); the export-predicate finding (one `is_plain`-style decision for every writer) is left to the **Export and file-format round-tripping** line, which is still open, and the entry now says so.
