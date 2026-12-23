import fc from 'fast-check'
import { test, expect } from './fixtures.js'
import { visitAndApproveStorage, rotationDriftOf } from './helpers.js'

// Model-based fuzzing of the selection gestures (rotate, resize, move, flip, a still press) on every kind of placement the
// editor writes differently: a shape baked into its attributes, a group that keeps a transform, a text, an image, a clipped
// shape (the matrix path), a group already scaled by a matrix and one holding a turned child. Each step is checked against
// what the gesture means on the page, measured from the content's own box in document coordinates, not against the
// transform the editor wrote:
// - a turn keeps the content's centre and turns it by the drag;
// - a resize keeps the turn, never shears or mirrors (the drags do not cross the opposite side), keeps the anchor (the
//   corner opposite the grip) and scales by what the grip asks (Shift: along the box's diagonal, both axes alike);
// - a move translates by the drag; a flip mirrors about the centre; a press that does not move changes nothing;
// - after every step: undo restores the element exactly, redo restores the step, the rotation the editor reads is the one
//   drawn, a leading rotate() is centred on the content (the editor's normal form), and checkDrawing is clean.
// Found by a drawing debug log: a turned group, resized and turned again, jumped (roadmap R12 follow-up). A failure prints
// fast-check's seed and the shrunk sequence; replay with FUZZ_SEED=<seed>. FUZZ_RUNS raises the runs per kind (default 6).

const RUNS = Number(process.env.FUZZ_RUNS || 6)
const SEED = process.env.FUZZ_SEED ? Number(process.env.FUZZ_SEED) : undefined

const IMG = 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="red"/></svg>').toString('base64')

/** Each subject has id S. */
const SUBJECTS = {
  'thin group': '<g id="S"><rect x="300" y="120" width="40" height="240" fill="#a86"/><ellipse cx="320" cy="170" rx="8" ry="8" fill="#333"/><ellipse cx="320" cy="230" rx="8" ry="8" fill="#333"/></g>',
  rect: '<rect id="S" x="260" y="180" width="140" height="80" fill="#36c" stroke="#000" stroke-width="2"/>',
  ellipse: '<ellipse id="S" cx="320" cy="240" rx="90" ry="50" fill="#c63"/>',
  path: '<path id="S" d="M260 300 C 260 180 380 180 380 260 S 320 320 300 300 Z" fill="#6a6"/>',
  text: '<text id="S" x="240" y="260" font-size="56" font-family="sans-serif" fill="#222">Flute</text>',
  image: `<image id="S" x="270" y="190" width="120" height="90" href="${IMG}"/>`,
  'clipped rect': '<defs><clipPath id="cp"><circle cx="320" cy="240" r="70"/></clipPath></defs><rect id="S" x="250" y="180" width="140" height="120" fill="#939" clip-path="url(#cp)"/>',
  'scaled group': '<g id="S" transform="matrix(1.5 0 0 0.8 -100 50)"><rect x="250" y="200" width="80" height="60" fill="#3aa"/><circle cx="330" cy="260" r="20" fill="#a33"/></g>',
  'group with a turned child': '<g id="S"><rect x="260" y="200" width="100" height="40" fill="#aa3" transform="rotate(25 310 220)"/><rect x="300" y="250" width="60" height="60" fill="#3a3"/></g>',
  'turned rect': '<rect id="S" x="260" y="200" width="120" height="50" fill="#36c" transform="rotate(-35 320 225)"/>',
  'turned text': '<text id="S" x="240" y="260" font-size="56" font-family="sans-serif" fill="#222" transform="rotate(30 302.25 241)">Flute</text>',
  'mirrored text': '<text id="S" x="240" y="260" font-size="56" font-family="sans-serif" fill="#222" transform="matrix(-1 0 0 1 640 0)">Flute</text>',
  use: '<defs><g id="src"><rect width="120" height="70" fill="#36c"/></g></defs><use id="S" href="#src" x="260" y="200"/>',
  // a turn written behind another term, as imports write it
  'translated then turned rect': '<rect id="S" x="0" y="0" width="120" height="60" fill="#36c" transform="translate(270 190) rotate(25)"/>',
  'translated then turned group': '<g id="S" transform="translate(270 190) rotate(25)"><rect width="120" height="60" fill="#3a3"/><circle cx="30" cy="20" r="12" fill="#a33"/></g>'
}

/**
 * A subject written as `rotate(a cx cy)` is in the editor's normal form only with that centre on its content, and a text's
 * content is where this machine's font puts it: re-centre it on the measured box.
 */
const centreTurn = (page) => page.evaluate(() => {
  const el = document.getElementById('S')
  const turn = el.getAttribute('transform')?.match(/^rotate\((\S+) \S+ \S+\)$/)
  if (!turn) return
  const b = el.getBBox()
  el.setAttribute('transform', `rotate(${turn[1]} ${b.x + b.width / 2} ${b.y + b.height / 2})`)
})

/** A subject's own `<defs>` go to the drawing's root, the rest into the layer. */
const drawing = (subject) => {
  const defs = subject.match(/^<defs>.*?<\/defs>/)?.[0] ?? ''
  return `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">${defs}<g class="layer" id="layer1"><title>Layer 1</title>${subject.slice(defs.length)}</g></svg>`
}
/**
 * Screen pixels a press must travel to be a drag (core/pointer-intent.ts `DRAG_PX` = 4; the runs are at zoom 1). The pointer
 * lands on whole pixels, so a travel near the threshold can go either way: below STILL_PX it is a click, from DRAG_SURE_PX a
 * drag, and in between only the invariants are checked.
 */
const STILL_PX = 2.5
const DRAG_SURE_PX = 6
/** Shapes whose geometry absorbs a mirror when a move or resize bakes it (the picture is the same, its own frame turns over). */
const ABSORBS_MIRROR = new Set(['rect', 'ellipse', 'circle', 'path', 'line', 'polyline', 'polygon'])

/** The content's box corners in document coordinates, the grips, and what the editor says of the element (once the selection
 * box has followed: it is redrawn a frame after a change). */
const measure = async (page) => {
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  return { ...await measureNow(page), drift: await rotationDriftOf(page, 'S') }
}
const measureNow = (page) => page.evaluate(() => {
  const c = window.svgEditor.svgCanvas
  const el = document.getElementById('S')
  const rel = document.getElementById('svgcontent').getCTM().inverse().multiply(el.getCTM())
  const b = el.getBBox()
  const quad = [[b.x, b.y], [b.x + b.width, b.y], [b.x + b.width, b.y + b.height], [b.x, b.y + b.height]]
    .map(([x, y]) => { const p = new DOMPoint(x, y).matrixTransform(rel); return [p.x, p.y] })
  const f = window.svgEditor.automation.frame()
  const grip = (id) => {
    const r = document.getElementById(id).getBoundingClientRect()
    return [(r.x + r.width / 2 - f.rootLeft - f.contentX) / f.zoom, (r.y + r.height / 2 - f.rootTop - f.contentY) / f.zoom]
  }
  const grips = Object.fromEntries(['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w', 'rotate'].map((g) => [g, grip(g === 'rotate' ? 'selectorGrip_rotate' : `selectorGrip_resize_${g}`)]))
  return {
    quad,
    grips,
    html: el.outerHTML,
    angle: c.getRotationAngle(el),
    undo: c.undoMgr.getUndoStackSize(),
    findings: c.checkDrawing().map((x) => `${x.code}: ${x.message}`)
  }
})

const sub = (p, q) => [p[0] - q[0], p[1] - q[1]]
const len = (v) => Math.hypot(v[0], v[1])
const centre = (quad) => [(quad[0][0] + quad[2][0]) / 2, (quad[0][1] + quad[2][1]) / 2]
/** The direction of the content's own x axis, in degrees. */
const turnOf = (quad) => Math.atan2(quad[1][1] - quad[0][1], quad[1][0] - quad[0][0]) * 180 / Math.PI
/** Signed area sign: negative when mirrored. */
const handed = (quad) => Math.sign(sub(quad[1], quad[0])[0] * sub(quad[3], quad[0])[1] - sub(quad[1], quad[0])[1] * sub(quad[3], quad[0])[0])
const wrap = (deg) => ((deg % 360) + 540) % 360 - 180
/** Corners as a set: the largest distance from a corner of `a` to the nearest corner of `b`. */
const quadDistance = (a, b) => Math.max(...a.map((p) => Math.min(...b.map((q) => len(sub(p, q))))))

/**
 * Drags from `from` to `to` (document coordinates). `grip`: the id that must be under the press, else the run is the
 * harness's fault, not the editor's (reported as such).
 */
const drag = async (page, from, to, shift = false, grip = null) => {
  const miss = await page.evaluate(([from, to, shift, grip]) => {
    const a = window.svgEditor.automation
    // both ends in view first (as the automation scrolls to them), then what the press lands on
    for (const p of [from, to]) {
      const fr = a.frame()
      a.revealClientPoint(fr.rootLeft + fr.contentX + p[0] * fr.zoom, fr.rootTop + fr.contentY + p[1] * fr.zoom)
    }
    const under = (p) => {
      const f = a.frame()
      return document.elementFromPoint(f.rootLeft + f.contentX + p[0] * f.zoom, f.rootTop + f.contentY + p[1] * f.zoom)
    }
    // the side panel lies over part of the workarea: a move that ends on it never reaches the canvas, so scroll the end out
    // from under it
    const workarea = document.getElementById('workarea')
    for (let i = 0; i < 16 && !under(to)?.closest('#svgcanvas'); i++) workarea.scrollLeft += 40
    if (!under(to)?.closest('#svgcanvas')) return `the drag's end, on ${under(to)?.id || under(to)?.tagName}`
    const hit = under(from)
    if (grip && hit?.id !== grip) return hit ? (hit.id || hit.tagName) : 'nothing'
    a.pointer([{ kind: 'drag', x: from[0], y: from[1], to: { x: to[0], y: to[1] }, steps: 8, mods: { shift } }])
    return null
  }, [from, to, shift, grip])
  if (miss) throw new Error(`harness: the press for #${grip} lands on ${miss}`)
}

const op = fc.oneof(
  fc.record({ kind: fc.constant('rotate'), deg: fc.integer({ min: -150, max: 150 }).filter((d) => Math.abs(d) >= 5) }),
  fc.record({
    kind: fc.constant('resize'),
    grip: fc.constantFrom('nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'),
    out: fc.integer({ min: -45, max: 80 }).map((v) => v / 100),
    out2: fc.integer({ min: -45, max: 80 }).map((v) => v / 100),
    shift: fc.boolean()
  }),
  fc.record({ kind: fc.constant('move'), dx: fc.integer({ min: -60, max: 60 }), dy: fc.integer({ min: -60, max: 60 }) }),
  fc.record({ kind: fc.constant('flip'), axis: fc.constantFrom('h', 'v') }),
  fc.record({ kind: fc.constant('press') })
)

/** Runs one step and checks what it did against what it means. Throws with a description on a mismatch. */
const step = async (page, s, tag) => {
  const before = await measure(page)
  const c0 = centre(before.quad)
  // a press that travels less than the threshold is a click: it changes nothing
  let still = s.kind === 'press'
  let unsure = false
  const travel = (d) => { still = d < STILL_PX; unsure = !still && d < DRAG_SURE_PX }
  const fail = (what) => { throw new Error(`${JSON.stringify(s)}: ${what}\n  before ${before.html}`) }

  if (s.kind === 'rotate') {
    const g = before.grips.rotate
    const r = len(sub(g, c0))
    const a0 = Math.atan2(g[1] - c0[1], g[0] - c0[0])
    const a1 = a0 + s.deg * Math.PI / 180
    const to = [c0[0] + r * Math.cos(a1), c0[1] + r * Math.sin(a1)]
    // a small turn near the centre is a short chord: under the threshold it is a click, like any other press
    travel(len(sub(to, g)))
    await drag(page, g, to, false, 'selectorGrip_rotate')
  } else if (s.kind === 'resize') {
    const { grips } = before
    const u = sub(grips.e, grips.w)
    const v = sub(grips.s, grips.n)
    const W = len(u)
    const H = len(v)
    const corner = s.grip.length === 2
    const ou = /[ew]/.test(s.grip) ? s.out : 0
    const ov = /[ns]/.test(s.grip) ? (corner ? s.out2 : s.out) : 0
    // across a side grip's own axis the pointer wanders (ignored by the resize)
    const du = (s.grip.includes('e') ? ou : s.grip.includes('w') ? -ou : 0.25 * s.out2) * W
    const dv = (s.grip.includes('s') ? ov : s.grip.includes('n') ? -ov : 0.25 * s.out2) * H
    const g = grips[s.grip]
    travel(Math.hypot(du, dv))
    await drag(page, g, [g[0] + du * u[0] / W + dv * v[0] / H, g[1] + du * u[1] / W + dv * v[1] / H], s.shift, `selectorGrip_resize_${s.grip}`)
  } else if (s.kind === 'move') {
    travel(Math.hypot(s.dx, s.dy))
    await drag(page, c0, [c0[0] + s.dx, c0[1] + s.dy])
  } else if (s.kind === 'flip') {
    await page.evaluate((a) => window.svgEditor.commands.run(a === 'h' ? 'flip_horizontal' : 'flip_vertical'), s.axis)
  } else {
    const g = before.grips.rotate
    await page.evaluate((g) => window.svgEditor.automation.pointer([{ kind: 'down', x: g[0], y: g[1] }, { kind: 'up', x: g[0], y: g[1] }]), g)
  }
  const after = await measure(page)
  const c1 = centre(after.quad)
  const size0 = Math.max(len(sub(before.quad[1], before.quad[0])), len(sub(before.quad[3], before.quad[0])))

  if (after.findings.length) fail(`checkDrawing: ${after.findings.join('; ')}\n  after ${after.html}`)
  // the editor writes a turn about the content's centre: off it, the next turn throws the content by the distance
  if (after.drift > 0.01) fail(`the rotate() sits ${after.drift.toFixed(3)} off the content's centre\n  after ${after.html}`)
  // the rotation the editor reads is the one drawn (a mirrored content reads either way round, half a turn apart)
  const shownTurn = turnOf(after.quad)
  const readOff = Math.abs(wrap(after.angle - shownTurn))
  if (handed(after.quad) > 0 ? readOff > 0.5 : Math.min(readOff, 180 - readOff) > 0.5) {
    fail(`the editor reads ${after.angle.toFixed(2)}° but the content is drawn at ${shownTurn.toFixed(2)}°\n  after ${after.html}`)
  }

  if (unsure) {
    // only the invariants above
  } else if (still) {
    if (after.html !== before.html || after.undo !== before.undo) fail(`a press that never became a drag changed the element\n  after ${after.html}`)
  } else if (s.kind === 'rotate') {
    if (len(sub(c1, c0)) > 1) fail(`the turn moved the content's centre by ${len(sub(c1, c0)).toFixed(1)}\n  after ${after.html}`)
    const turned = wrap(turnOf(after.quad) - turnOf(before.quad))
    // (the editor measures the pointer about its own box's centre, a few pixels from the content's for a group)
    if (Math.abs(wrap(turned - s.deg)) > 3) fail(`turned by ${turned.toFixed(1)}°, the drag asked ${s.deg}°\n  after ${after.html}`)
    if (quadDistance(after.quad.map((p) => {
      const a = turned * Math.PI / 180
      const d = sub(p, c1)
      return [c1[0] + d[0] * Math.cos(-a) - d[1] * Math.sin(-a), c1[1] + d[0] * Math.sin(-a) + d[1] * Math.cos(-a)]
    }), before.quad) > 1) fail(`the turn changed the content's shape\n  after ${after.html}`)
  } else if (s.kind === 'resize') {
    const absorbed = ABSORBS_MIRROR.has(tag.split(' ').pop()) && handed(after.quad) !== handed(before.quad)
    if (!absorbed && handed(after.quad) !== handed(before.quad)) fail(`the resize mirrored the content\n  after ${after.html}`)
    if (!absorbed && Math.abs(wrap(turnOf(after.quad) - turnOf(before.quad))) > 0.5) {
      fail(`the resize turned the content by ${wrap(turnOf(after.quad) - turnOf(before.quad)).toFixed(2)}°\n  after ${after.html}`)
    }
    const u0 = sub(before.quad[1], before.quad[0])
    const v0 = sub(before.quad[3], before.quad[0])
    const u1 = sub(after.quad[1], after.quad[0])
    const v1 = sub(after.quad[3], after.quad[0])
    const skew = Math.abs(u1[0] * v1[0] + u1[1] * v1[1]) / (len(u1) * len(v1))
    if (skew > 0.01) fail(`the resize sheared the content (cos ${skew.toFixed(3)})\n  after ${after.html}`)
    const sx = len(u1) / len(u0)
    const sy = len(v1) / len(v0)
    // a text scales by its font size, both ways at once, and its box is the font's, not a linear map of it: proportional
    // only as near as a font's metrics are (and a flip it took as a matrix is mirrored, never stretched)
    if (tag.endsWith('text')) {
      if (Math.abs(sx / sy - 1) > 0.06) fail(`a text's resize stretched it ${sx.toFixed(3)} × ${sy.toFixed(3)}\n  after ${after.html}`)
      return afterStep(page, s, before, after, fail)
    }
    const corner = s.grip.length === 2
    let ex = /[ew]/.test(s.grip) ? 1 + s.out : 1
    let ey = /[ns]/.test(s.grip) ? 1 + (corner ? s.out2 : s.out) : 1
    const proportional = (tag === 'image') !== s.shift
    if (proportional) {
      const W = len(sub(before.grips.e, before.grips.w))
      const H = len(sub(before.grips.s, before.grips.n))
      ex = ey = corner ? (ex * W * W + ey * H * H) / (W * W + H * H) : (ex === 1 ? ey : ex)
      if (Math.abs(sx / sy - 1) > 0.02) fail(`a proportional resize scaled ${sx.toFixed(3)} × ${sy.toFixed(3)}\n  after ${after.html}`)
    }
    // the grips sit a little outside the content (its stroke, the selection's padding): the factor is that much off
    const tolerance = (e) => 0.04 + 0.2 * Math.abs(e - 1)
    if (Math.abs(sx - ex) > tolerance(ex) || Math.abs(sy - ey) > tolerance(ey)) {
      fail(`scaled ${sx.toFixed(3)} × ${sy.toFixed(3)}, the grip asked about ${ex.toFixed(3)} × ${ey.toFixed(3)}\n  after ${after.html}`)
    }
    // the corner opposite the grip stays (for a side grip under a proportional resize, the box's top or left edge holds):
    // the content's corner nearest that grip on the page (on a mirrored element its own frame runs the other way)
    const anchorGrip = (s.grip.includes('n') ? 's' : 'n') + (s.grip.includes('w') ? 'e' : 'w')
    const nearest = (quad, p) => quad.reduce((best, q) => (len(sub(q, p)) < len(sub(best, p)) ? q : best))
    const anchor = nearest(before.quad, before.grips[anchorGrip])
    const moved = len(sub(nearest(after.quad, anchor), anchor))
    const slack = 1.5 + 8 * Math.max(Math.abs(sx - 1), Math.abs(sy - 1))
    if (moved > slack) fail(`the anchor moved by ${moved.toFixed(1)} (allowed ${slack.toFixed(1)})\n  after ${after.html}`)
  } else if (s.kind === 'move') {
    const shift = sub(c1, c0)
    if (len(sub(shift, [s.dx, s.dy])) > 1) fail(`moved by ${shift.map((n) => n.toFixed(1))}, the drag asked ${[s.dx, s.dy]}\n  after ${after.html}`)
    if (quadDistance(after.quad.map((p) => sub(p, shift)), before.quad) > 1) fail(`the move changed the content's shape\n  after ${after.html}`)
  } else if (s.kind === 'flip') {
    const mirrored = before.quad.map(([x, y]) => (s.axis === 'h' ? [2 * c0[0] - x, y] : [x, 2 * c0[1] - y]))
    if (quadDistance(after.quad, mirrored) > 1 + 0.01 * size0) fail(`the flip did not mirror the content in place\n  after ${after.html}`)
  }

  return afterStep(page, s, before, after, fail)
}

/** Undo puts the element back exactly, redo brings the step back. */
const afterStep = async (page, s, before, after, fail) => {
  if (after.undo > before.undo) {
    await page.evaluate(() => window.svgEditor.commands.run('tool_undo'))
    const undone = await page.evaluate(() => document.getElementById('S').outerHTML)
    if (undone !== before.html) fail(`undo left ${undone}`)
    await page.evaluate(() => window.svgEditor.commands.run('tool_redo'))
    const redone = await page.evaluate(() => document.getElementById('S').outerHTML)
    if (redone !== after.html) fail(`redo left ${redone}, the step had ${after.html}`)
    await page.evaluate(() => window.svgEditor.svgCanvas.selectOnly([document.getElementById('S')], true))
  }
}

test.describe('gesture fuzz', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    // the action bar and the side panel lie over the canvas, where a grown subject's grip or a long drag's end may be:
    // the press would be the harness's miss
    await page.addStyleTag({ content: '.action_bar, #sidepanels, #sidepanels * { visibility: hidden !important }' })
    await page.evaluate(() => {
      window.svgEditor.setConfig({ gridSnapping: false })
      window.svgEditor.svgCanvas.getCurConfig().smartSnapping = false
    })
    // FUZZ_SMART=1 keeps the smart guides' snapping on (the default in the editor): a snapped move or resize is off the
    // oracle by the snap, so expect a few findings that are only that
    if (process.env.FUZZ_SMART) await page.evaluate(() => { window.svgEditor.svgCanvas.getCurConfig().smartSnapping = true })
  })

  for (const [tag, subject] of Object.entries(SUBJECTS)) {
    test(`${tag}: rotate, resize, move, flip and press sequences`, async ({ page }) => {
      test.setTimeout(60000 + RUNS * 15000)
      // FUZZ_CASE='[ops…]' replays one sequence (from a counterexample) on every subject
      const examples = process.env.FUZZ_CASE ? [[JSON.parse(process.env.FUZZ_CASE)]] : []
      await fc.assert(fc.asyncProperty(fc.array(op, { minLength: 1, maxLength: 5 }), async (ops) => {
        await page.evaluate((svg) => {
          const c = window.svgEditor.svgCanvas
          c.setSvgString(svg)
          c.setZoom(1)
          window.svgEditor.updateCanvas()
        }, drawing(subject))
        await centreTurn(page)
        await page.evaluate(() => window.svgEditor.svgCanvas.selectOnly([document.getElementById('S')], true))
        for (const s of ops) await step(page, s, tag)
      }), { numRuns: examples.length || RUNS, examples, ...(SEED === undefined ? {} : { seed: SEED }), endOnFailure: false })
      expect(true).toBe(true)
    })
  }
})
