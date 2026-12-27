---
name: airtight
metadata:
  last-updated: 2026-12-20
description: >
  Bug-solving discipline for the svgedit fork: rebuild the bug from first principles before
  touching code, see how VectorCraft prevents the same bug and adopt that structure, reproduce it in a
  test that fails first, fix it where the bad state is born,
  then try to break the fix from every angle (shapes, transforms, gestures, saved drawings, the
  Obsidian host) and finish with an Airtight report.

  ALWAYS USE at the start of a bug-solving session, when the user:
  - reports a bug or regression ("there's a bug", "X jumped / broke / disappeared", "this used to work")
  - points at the debug log or a drawing ("see debug log", "look at this drawing", "check the vault")
  - asks to fix, debug or investigate wrong behaviour in the editor or the canvas
  - says "/airtight", "is this fix airtight?", "are you sure about this fix?", "stress test the fix"

  ALSO USE when a bug fix is done and about to be committed, released or synced to the plugin.

  Do NOT use for:
  - New features or UI changes (read .claude/principles.md and plan instead)
  - Refactors with no behaviour change (use /simplify)
  - Reviewing a whole diff for any bug (use /code-review)
  - Typo, copy, doc or config-only changes
---

# Airtight

A fix is airtight when you can show, with evidence rather than confidence, that it removes the
cause, holds for every element, transform and gesture that reaches it, changes nothing for correct
drawings, and leaves the person drawing better off.

Fixes usually leak through the **streetlight effect**. You check the reported shape, the file you
edited and the test you wrote, because that is where the light is, and the leak is somewhere else. In this editor the
dark is almost always one of these:
- another element kind: a group, `<text>`, `<use>`, a clipped or masked shape, an image;
- another transform: turned, mirrored, skewed, drifted, a matrix;
- another writer of the same attribute, such as the DOM fallback `recalculateDimensions` beside the model's placement
  policy;
- a drawing saved before the fix.

This skill works in two halves. Passes 1 and 2 come **before** you write the fix. Passes 3 to 6 come after it, and the
report closes the session.

## Random sweeps

When asked to look for bugs in a random component (no reported bug), read `.claude/sweeps.md` before picking:
skip every component swept in the last 30 days. When the sweep ends, record it there with today's date, even if it
found nothing. A subagent doing the sweep needs both instructions in its prompt.

## Depth scales with risk

| The bug | Depth |
|---------|-------|
| Local UI glitch: a panel label, a cursor, a style in one component | A line or two per pass |
| Gesture, tool, command, transform or placement logic (`packages/svgcanvas/core/**`) | Every pass in full |
| It corrupts or changes **saved** SVG, or loses the user's work (undo, save, clipboard, host lifecycle) | Every pass in full, evidence on every lamppost row, and the corruption trio (below) |

Three steps are never skipped, because they catch a symptom patch:
- the cause sentence (Pass 1);
- the reproduction that fails first (Pass 2);
- the lamppost sweep (Pass 4).

## Pass 0: Intake (what actually happened)

Before theorising, collect the evidence the user pointed at.

- **The debug log**: `<vault>/.obsidian/plugins/obsidian-svg-plugin/debug.log`. Its vocabulary is in
  `.claude/debug-log.md`. Find the last events before the bad state: the gesture, its press and release, the command id
  and the undo step.
- **The saved drawing**: the vault's `.md` holds a compressed-svg block. Decompress it as `scripts/repair-drawings.mjs`
  does. Read the element's actual `transform` and attributes. Corruption shows there even when the log looks fine.
- **The right repo**: does this bug make sense for any svgedit consumer? If not (an Obsidian view, settings, the theme
  guard), it belongs in `../obsidian-svgedit-plugin`. Stop and switch.
- **Known debt**: check `.claude/techdebt.md` and the relevant `roadmap/` area file. The bug may be a documented hazard
  with a planned proper fix.

## Pass 1: Ground truth (first principles)

Do this before writing or re-reading a fix. A fix you have already seen anchors you: you start
checking whether it works instead of whether it is the right fix.

- **Invariant**: in one sentence, what must be true? State it in the editor's own terms where one exists:
  - a `checkDrawing` rule (`drawing-invariants.ts`);
  - the rotation normal form (`rotate(a cx cy)` first, centred where the content's centre lands);
  - one undo step per gesture (the transaction);
  - a press that never became a drag writes nothing;
  - what a drag previews is what it writes (the placement policy).

  The bug is a place where that stopped being true.
- **Cause**: in one sentence, which element, transform or event sequence, entering where, breaks the invariant, and why.
  If the sentence needs "somehow" or "sometimes", you don't understand it yet. Trace back from the wrong pixels to the
  writer that produced the wrong attribute.
- **Why the old code looked that way**: for every line you change or remove, run `git log -L` or `git blame`. Many guards
  here exist for one tag or one transform shape that you can't see from the call site.
- **Expected fix**: from the invariant, decide where the fix belongs. That is usually the writer, not the reader that
  showed the jump. Prefer the engine's contracts over a new local manipulation:
  - `planPlacement` / `moveEdit` (placement);
  - `svgCanvas.transact` (transactions);
  - the gesture session;
  - `svgCanvas.frames` (coordinates);
  - the command registry.

  See `.claude/roadmap.md` › Standing guidelines.
- **How VectorCraft prevents it** (`/Users/idanariav/GitProjects/vectorcraft`): never skip this, and do it before the
  fix is designed, not after. VectorCraft is a mature editor whose architecture often makes this class of bug impossible,
  not just fixed. Ask of its equivalent area (`CLAUDE.md` / `AGENTS.md` / `docs/` first, then the owning crate under
  `crates/`, `ROADMAP.md`, and its tests):
  - **Which structure removes the bug?** A single source of truth, a type that cannot hold the bad state, one writer every
    path goes through, an invariant it checks, a coordinate space it keeps everything in. (Example: its groups carry no
    matrix, so Pathfinder never meets two frames, and a reparent cannot displace an object.)
  - **What does it do at the seam where svgedit broke?** The edge cases and failure handling, and which of its tests cover
    them (a source of cases for ours).
  - **Is that structure available here?** svgedit is DOM and attribute driven, so port the *idea*, not the Rust: if the
    structure cannot exist (a group's `transform` attribute is part of the SVG), find the closest equivalent (one
    helper every writer ends with, a `checkDrawing` rule, a model-side op) and say why the original does not apply.
  - **Write the answer down** in two lines: what VectorCraft does, and what svgedit takes from it (or why nothing).
  For a whole component, use the `comparing-to-vectorcraft` skill instead of a quick look. Take no code or assets
  verbatim: a module that ports its logic carries the attribution header (`.claude/plans/vectorcraft-port/README.md`).
- **Compare** with the diff, once there is one. A fix downstream of where you expected is probably a symptom patch. Move
  it, or write down why downstream is right; for example, imported SVGs can hold any transform, so a reader must also
  defend itself.

**Gate**: the invariant and the cause, one sentence each, what VectorCraft does about it (or why it has no equivalent),
and the fix restores the invariant rather than hiding its effect.

## Pass 2: Reproduce (analytical)

- **Replay the user's sequence** from the log. Drive it in the real editor with the automation API:
  - `svgEditor.automation.pointer` for drags, in document coordinates;
  - `automation.key` for keys;
  - `svgEditor.commands.run(id)` for commands.

  Use the actual drawing from the vault, not a simplified shape, until it fails.
- **Write the test that fails first**:
  - Behaviour that spans real DOM wiring (gestures, selection boxes, panels) goes in `tests/e2e/`.
  - Pure logic goes in `tests/unit/`.
  - A gesture or placement bug also gets a `FUZZ_CASE` replay against `tests/e2e/gesture-fuzz.spec.js`, and a new
    subject or op if the fuzz could not have produced it.
- **Run it both ways**: `git stash push -- <fix paths>`, run, then `git stash pop` straight away. Record both outputs.
  e2e runs against `dist/editor`, so rebuild with `COVERAGE=true npm run build` each way.
- **Don't trust a mock of the layer the bug lives in.** jsdom's `getBBox` is a stub: a geometry bug needs a real browser.
  A hand-mocked `svgCanvas` proves the mock.

**Gate**: the test fails before and passes after, both shown. If you can't reproduce it, you
don't have a fix. Say so, and name what would reproduce it: the full log, the saved drawing, the zoom,
the host.

## Pass 3: Try to break it (critical)

Assume the fix is wrong and look for the proof.

- **Every shape at the fix point.** Write what the fix does for each:
  - **Element:** rect, ellipse, path, line or polyline, text (multiline, area text), image, `<use>`, group, nested group,
    clipped, masked, with feature data (`se:fx`, live effects).
  - **Transform:** none, translate, turned, mirrored, mirrored and turned, skewed, a matrix, a rotate() off centre (old
    drawings), a turned parent.
  - **Context:** zoom ≠ 1, multi-selection, inside an entered group, grid and smart snapping on, Shift or Alt held.
  - **Gesture:** a still press, a wobble under `DRAG_PX`, Escape mid-gesture, undo then redo.

  Add a test, or a fuzz subject or op, for every shape that reaches new code.
- **Correct drawings are untouched**: when does the new code run for a drawing that was already right? Ideally never. If
  it does, show that the output is identical: same attributes, and the same undo stack size.
- **Disconfirming evidence**: what would prove the cause sentence wrong? Look in the rest of the log, the other drawings
  in the vault, and the fixtures. One counter-example sends you back to Pass 1.
- **Pre-mortem**: "Two weeks after release, a drawing broke because of this fix. What happened?" Write the two or three
  likeliest stories and check each one.
- **Fuzz** gesture and transform changes with `FUZZ_RUNS=25 npx playwright test tests/e2e/gesture-fuzz.spec.js`. A
  harness failure (a press that missed its grip) is the harness's, not the editor's. Fix the oracle, don't widen it until
  it passes.

**Gate**: every shape listed with its outcome, the touched modules' suites green, each pre-mortem
story closed with evidence or a fix.

## Pass 4: Leave the lamppost (where you didn't look)

Answer every row with what you checked and what you found, or `n/a: <why>`.

| Look here | Question |
|-----------|----------|
| Other writers | Every place that writes the same attribute: the model path (`placement.ts`, `model-commands.ts`) **and** the DOM fallback (`recalculateDimensions`, `event-select.ts` release, nudge, `selection.ts`, flip, ungroup, `group-detach.ts`), plus extensions. Same bug? Does your change break them? |
| Every tag branch | A fix in one `switch (tagName)` or `canBake`-style check: find every other branch over tags or transform types (recalculate, bbox, `remapElement`, placement). |
| Every reader | Selection box and grips (`select.ts`), the rotate handle, the angle and size panels, `getRotationAngle`, export and `svgToString`, the plugin's reader. Do they assume the shape you now write? |
| Saved drawings | Do drawings in the old shape still break? The corruption trio: **prevention** with a unit test, a **`checkDrawing` rule**, and a **`scripts/repair-drawings.mjs` entry** with a test; then ask the user to run it on the vault. Never a `setSvgString` sanitizer. A pattern that legitimate imported SVGs also produce is not corruption: check it as a gesture post-condition (the fuzz) instead. |
| Other entry points | Mouse, touch / tablet mode, hotkey, the context menu, the panel inputs, a command run by id, nudge, an extension tool, `transact` in a script. Does each one reach the fixed path? |
| Undo and cancel | One undo step? Does undo restore the exact `outerHTML`, and redo bring the step back? Does cancel (Escape, mode switch, lost focus) leave no `gestureLeftovers()` and keep the selection's grips? |
| The host | Two editors in one page, a leaf switch with no click, the clipboard, Obsidian's theme. Use the host harness (`tests/e2e/host-harness.js`) if the bug touches any of these. Does the plugin need `npm run sync-svgedit` and a release in order (the fork's asset first)? |
| Will we know | If this breaks again, does a `checkDrawing` rule, the command sweep, the fuzz or a debug-log event catch it? |

**Gate**: every row answered with evidence or a reason it doesn't apply.

## Pass 5: Through the user's eyes (product)

The person is drawing in Obsidian. Read `.claude/principles.md`: **drawing safety** wins over everything else.

- **Before and after**: one line each. What did they see (the flute jumped and over-turned), and what will they see now
  (it turns in place by the drag)? "No exception" is not the goal. The right drawing is.
- **Quiet is rarely better**: silently dropping an attribute, a mirror or a turn to avoid a crash damages their drawing
  without telling them. Prefer, in order:
  1. the correct result;
  2. a visible refusal (nothing happens, a toast);
  3. a silent fallback.

  If you chose a fallback, say why the user would want it.
- **Who else**: which saved drawings in the vault carry the bad shape? Do they need the repair script? Which other
  gestures or tools showed the same symptom?
- **The real ask**: does the fix solve what the user needed? For example, they asked for this bug, but also a sturdier
  backend. Or does it only fix the one replay?

**Gate**: the before and after lines are written, and any fallback is justified from the user's side.

## Pass 6: Generalize and clean

- Is the fix keyed to one tag, one angle or one fixture? Fix the class, or write why this case is unique.
- If Pass 3 keeps finding new shapes, the fix is at the wrong layer. Move it to the writer, or to a single helper every
  writer ends with.
- **Adopt the structure, not only the patch.** If Pass 1 found that VectorCraft prevents the bug by design, implement that
  design here as far as svgedit allows: the one helper, the contract, the invariant or the gate (`checkDrawing` rule,
  layering or ratchet script) that makes the bug impossible or loud, and route the other writers through it. A patch at
  the reported call site alone is not done. If the structure is too large for this session, put the proper adoption in
  `techdebt.md` or the matching `roadmap/` area file, name it under **Open**, and ask before widening scope.
- `git diff` holds only the fix, its tests and docs. Remove the following:
  - debug prints;
  - commented-out code;
  - comments that narrate the change;
  - files outside the scratchpad.
- Pass the gates:
  - `npm run pretest`: lint, layering, file map, typecheck, the `check-dom-writes` ratchet and strict files;
  - `npx vitest run`;
  - the relevant and then the full e2e suite.

  Fix pre-existing breakage that blocks the suite in the same task.
- **Docs**: update the `.claude/` docs the change touches (`architecture.md`, `tools.md`, …). Put a deferred proper fix
  in `techdebt.md`, or in the plugin repo's if it is plugin-specific, and a follow-up in its `roadmap/` area file.
- Don't commit unless the user asks.

**Gate**: the fix is generic, or there is a written reason it isn't; VectorCraft's structure is adopted or its deferral is
written down; the gates are green; the diff is clean.

## The Airtight report

End the session with this report, in chat. Evidence means a command and its output, or a `file:line`.
"Should be fine" is not evidence.

Open with one or two plain sentences: can it be committed, and what changed. Keep table cells short;
longer detail goes in a list under the table.

```markdown
## Airtight: <the fix, in a few words>
**Verdict**: AIRTIGHT | LEAKS FIXED | NOT AIRTIGHT
**Invariant**: <one sentence>
**Cause**: <one sentence>
**Reproduced**: <test> fails before (<what it saw>), passes after

| Pass | Result | Evidence |
|------|--------|----------|
| Ground truth | <fix at the writer / moved from X to Y / downstream on purpose because …> | |
| VectorCraft | <what it does and where (`file`); what svgedit took from it, or why nothing> | |
| Break it | <N shapes, all handled; fuzz runs; pre-mortem closed> | |
| Lamppost | <what each relevant row turned up> | |
| User | before: … / after: … | |
| Clean | <gates green; diff = fix + tests + docs> | |

**Adopted from VectorCraft**: <the structure now in svgedit and the writers routed through it / deferred to `<doc>` because … / no equivalent, because …>
**Leaks found and fixed**: <list, or none>
**Saved drawings**: <repair entry + how to run it / none affected / not corruption, because …>
**Open**: <a leak left for the user, a redesign to decide, something unchecked; or none>
```

- **AIRTIGHT**: no leaks found, and every gate has evidence.
- **LEAKS FIXED**: leaks were found and fixed during the session, with evidence. Nothing is open.
- **NOT AIRTIGHT**: something is open. Name it and say what closes it.

If closing a leak means redesigning the fix or changing another feature's behaviour, stop and present it first. That is
the user's call, not a review detail.

## Example (abridged)

> I think there's another bug with rotation (see debug log): the flute jumped and turned too far.

```markdown
## Airtight: a turned group stays in place when resized and turned again
**Verdict**: LEAKS FIXED
**Invariant**: a leading rotate() is centred where the content's centre lands (the normal form every rotation reader relies on).
**Cause**: the select release after a group's resize kept `rotate(a, old centre) translate scale translate`; the next turn re-centred the rotate() and threw the content.
**Reproduced**: turned-group-resize.spec.js › "the next turn…": before, the centre jumps; after, it moves < 1 px

| Pass | Result | Evidence |
|------|--------|----------|
| Ground truth | Fixed at the writers (resize begin and release end in `normalTransform`), plus `setRotationAngle` reading a drifted rotate() for old drawings | dom-utils.ts, selection.ts |
| VectorCraft | Its placement is one function of the model (`crates/…`), so a drag cannot write what it did not preview; svgedit's `planPlacement` is that contract, and the DOM fallback writers now end in it | placement.ts |
| Break it | Fuzz over 10 placement kinds × rotate/resize/move/flip/press; 25 runs each green | gesture-fuzz.spec.js |
| Lamppost | Same family in 7 other writers (text mirror on move, clip shear, anchor under mirror, …): fixed. Drift is legitimate in imported SVGs, so it is a post-condition, not a checkDrawing rule | |
| User | before: the flute jumps and over-turns / after: it turns in place by the drag | |
| Clean | pretest, unit and full e2e green | command output |

**Adopted from VectorCraft**: every writer of a rotate() now ends in `normalTransform` (one helper), as VectorCraft has one transform writer
**Saved drawings**: not corruption; the rotate press restates a drifted rotate() inside its own step
**Open**: a scale entry in the placement policy for text, `<use>` and clipped shapes (roadmap R12 follow-up)
```

## Troubleshooting

**Every pass is green but the fix still feels wrong.** Go back to the cause sentence. If you can't
say which writer produced the bad attribute, you are patching the reader that showed it.

**Pass 3 keeps finding new shapes.** You are at the wrong layer. Make every writer end in one helper,
or route the case through the placement policy.

**It only happens in Obsidian.** Reproduce it with the host harness and the real saved drawing. If
you still can't, the verdict is NOT AIRTIGHT. Name what would reproduce it, such as the full log, the
zoom, or tablet mode. Don't call it fixed.

**The lamppost table feels like busywork for a small fix.** Answer the rows that don't apply with a
few words of `n/a`. The rows that matter are the ones you would have skipped.
