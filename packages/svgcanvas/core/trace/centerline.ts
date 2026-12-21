/**
 * Centerlines: the thin parts of a traced picture become stroked open paths (with their width) instead of
 * filled outlines.
 *
 * Pipeline, after VectorCraft (https://github.com/storytold/vectorcraft),
 * `crates/trace/src/centerline.rs`, MIT OR Apache-2.0:
 *  1. `thinParts`: the part of a colour's pixels that no disc `maxWidth` wide fits in (a morphological opening
 *     takes the wide areas away), so a line that touches a filled area is still found; what is left is kept
 *     when it is a line of its own or long enough not to be a rounded-off corner of the area;
 *  2. chamfer 3-4 distance transform, Zhang-Suen thinning, then staircase cleanup;
 *  3. skeleton graph: runs between ends and junctions (junction pixels merged into one node), short spurs and
 *     specks pruned, runs re-joined across junctions that no longer branch;
 *  4. each run is fitted with `fitFreehand` (corners stay corners); its width is the ink area that belongs to
 *     it divided by its length.
 *
 * Pure: masks in, runs out, no DOM. The heavy stages hand control back to the event loop now and then
 * (`tick`), so a large scan keeps the UI alive instead of freezing it for a second or two.
 *
 * @module trace/centerline
 * @license MIT
 */

import { fitFreehand } from '../path-fit.ts'
import { anchorsToD } from '../anchor-path.ts'
import { joinSubpaths } from '../path-edit.ts'
import { tick } from './yield.ts'

export interface CenterlineOptions {
  /** widest stroke, in pixels, that counts as a line (default 12) */
  maxWidth?: number
  /** shortest line, in pixels, that is kept (default 6) */
  minLength?: number
  /** side branches shorter than this, in pixels, are dropped (default 6) */
  minSpur?: number
  /** how far, in pixels, the fitted curve may stray from the skeleton (default 1) */
  tolerance?: number
}

export interface CenterlineRun {
  /** the skeleton polyline, in pixel units */
  points: { x: number, y: number }[]
  closed: boolean
  /** mean stroke width in pixels */
  width: number
}

export const DEFAULTS = Object.freeze({ maxWidth: 12, minLength: 6, minSpur: 6, tolerance: 1 })

const DX8 = [0, 1, 1, 1, 0, -1, -1, -1]
const DY8 = [-1, -1, 0, 1, 1, 1, 0, -1]

// ---- 2. distance transform and line components --------------------------------

/**
 * Chamfer 3-4 distance of every ink pixel to the nearest background pixel (3 per pixel step, 4 per diagonal).
 * The image edge is not background.
 */
export const distanceTransform = (ink: Uint8Array, w: number, h: number): Uint16Array => {
  const INF = 65000
  const d = new Uint16Array(w * h)
  for (let i = 0; i < d.length; i++) d[i] = ink[i] ? INF : 0
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? INF : d[y * w + x])
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      if (!d[i]) continue
      d[i] = Math.min(d[i], at(x - 1, y) + 3, at(x - 1, y - 1) + 4, at(x, y - 1) + 3, at(x + 1, y - 1) + 4)
    }
  }
  for (let y = h - 1; y >= 0; y--) {
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x
      if (!d[i]) continue
      d[i] = Math.min(d[i], at(x + 1, y) + 3, at(x + 1, y + 1) + 4, at(x, y + 1) + 3, at(x - 1, y + 1) + 4)
    }
  }
  return d
}

/**
 * The thin parts of a mask: what no disc `maxWidth` wide fits in. The mask is opened (eroded, then dilated back by
 * the same distance), and what the opening loses is the thin part. A leftover that touches the opened area is kept
 * only when it is at least `2 × maxWidth` pixels (a rounded-off corner of an area is not a line); one that stands
 * alone is kept from 3 pixels.
 * @param mask 0/1
 * @returns 0/1, the pixels of the lines
 */
export const thinParts = (mask: Uint8Array, w: number, h: number, maxWidth: number): Uint8Array => {
  const dist = distanceTransform(mask, w, h)
  // a pixel that is the centre of a disc wider than maxWidth
  const reach = 1.5 * (maxWidth + 1)
  const notCore = new Uint8Array(w * h)
  let anyCore = false
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] && dist[i] > reach) anyCore = true
    else notCore[i] = 1
  }
  const opened = new Uint8Array(w * h)
  if (anyCore) {
    const fromCore = distanceTransform(notCore, w, h)
    for (let i = 0; i < mask.length; i++) if (mask[i] && fromCore[i] <= reach) opened[i] = 1
  }
  const out = new Uint8Array(w * h)
  const seen = new Uint8Array(w * h)
  const stack: number[] = []
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || opened[start] || seen[start]) continue
    const members: number[] = []
    let touches = false
    stack.push(start)
    seen[start] = 1
    while (stack.length) {
      const i = stack.pop() as number
      members.push(i)
      const x = i % w
      const y = (i - x) / w
      for (let k = 0; k < 8; k++) {
        const nx = x + DX8[k]
        const ny = y + DY8[k]
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
        const j = ny * w + nx
        if (opened[j]) touches = true
        else if (mask[j] && !seen[j]) {
          seen[j] = 1
          stack.push(j)
        }
      }
    }
    if (members.length >= (touches ? 2 * maxWidth : 3)) for (const i of members) out[i] = 1
  }
  return out
}
// ---- 3. thinning -------------------------------------------------------------

/**
 * Zhang-Suen thinning, in place, then staircase cleanup (a pixel that links two neighbours which already
 * touch each other is redundant).
 * @param img 0/1, changed to the skeleton
 */
export const thin = async (img: Uint8Array, w: number, h: number): Promise<void> => {
  let live = []
  for (let i = 0; i < img.length; i++) if (img[i]) live.push(i)
  const get = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : img[y * w + x])
  const ring = new Array(8)
  const neighbours = (i: number) => {
    const x = i % w
    const y = (i - x) / w
    for (let k = 0; k < 8; k++) ring[k] = get(x + DX8[k], y + DY8[k]) // N, NE, E, SE, S, SW, W, NW
  }
  let changed = true
  while (changed) {
    changed = false
    for (let pass = 0; pass < 2; pass++) {
      const remove = []
      for (const i of live) {
        neighbours(i)
        let b = 0
        for (let k = 0; k < 8; k++) b += ring[k]
        if (b < 2 || b > 6) continue
        let a = 0
        for (let k = 0; k < 8; k++) if (!ring[k] && ring[(k + 1) % 8]) a++
        if (a !== 1) continue
        const [n, , e, , s, , wst] = ring
        if (pass === 0 ? (n * e * s || e * s * wst) : (n * e * wst || n * s * wst)) continue
        remove.push(i)
      }
      if (remove.length) {
        changed = true
        for (const i of remove) img[i] = 0
        live = live.filter((i) => img[i])
      }
    }
    await tick()
  }
  // Staircase cleanup.
  let again = true
  while (again) {
    again = false
    for (const i of live) {
      if (!img[i]) continue
      const x = i % w
      const y = (i - x) / w
      const near = []
      for (let k = 0; k < 8; k++) if (get(x + DX8[k], y + DY8[k])) near.push(k)
      if (near.length !== 2) continue
      const [p, q] = near
      const px = x + DX8[p]
      const py = y + DY8[p]
      const qx = x + DX8[q]
      const qy = y + DY8[q]
      if (Math.max(Math.abs(px - qx), Math.abs(py - qy)) === 1) {
        img[i] = 0
        again = true
      }
    }
    if (again) live = live.filter((i) => img[i])
  }
}

// ---- 4. skeleton graph -------------------------------------------------------

export interface Node {
  pixels: number[]
  /** centre, in pixel units */
  x: number
  y: number
  junction: boolean
}

export interface Edge {
  /** node index */
  a: number
  /** node index (equal to `a` for a loop) */
  b: number
  /** skeleton points strictly between the two nodes */
  inner: { x: number, y: number }[]
  /** skeleton pixels of the run (indices) */
  seeds: number[]
  alive: boolean
}

const center = (i: number, w: number) => ({ x: (i % w) + 0.5, y: Math.floor(i / w) + 0.5 })

/** Break a skeleton into runs between ends and junctions. */
export const skeletonGraph = (skel: Uint8Array, w: number, h: number): { nodes: Node[], edges: Edge[], rings: Array<{ points: { x: number, y: number }[], seeds: number[] }> } => {
  const neigh = (i: number) => {
    const x = i % w
    const y = (i - x) / w
    const out = []
    for (let k = 0; k < 8; k++) {
      const nx = x + DX8[k]
      const ny = y + DY8[k]
      if (nx >= 0 && ny >= 0 && nx < w && ny < h && skel[ny * w + nx]) out.push(ny * w + nx)
    }
    return out
  }
  const pixels = []
  for (let i = 0; i < skel.length; i++) if (skel[i]) pixels.push(i)
  const degree = new Map()
  for (const i of pixels) degree.set(i, neigh(i).length)

  const nodes: Node[] = []
  const nodeOf = new Map()
  const addNode = (members: number[], junction: boolean) => {
    const id = nodes.length
    let x = 0
    let y = 0
    for (const i of members) {
      nodeOf.set(i, id)
      x += (i % w) + 0.5
      y += Math.floor(i / w) + 0.5
    }
    nodes.push({ pixels: members, x: x / members.length, y: y / members.length, junction })
  }
  for (const i of pixels) {
    if (nodeOf.has(i)) continue
    const deg = degree.get(i)
    if (deg === 1) addNode([i], false)
    else if (deg >= 3) {
      const members = [i]
      nodeOf.set(i, -1)
      for (let m = 0; m < members.length; m++) {
        for (const j of neigh(members[m])) {
          if (degree.get(j) >= 3 && !nodeOf.has(j)) {
            nodeOf.set(j, -1)
            members.push(j)
          }
        }
      }
      addNode(members, true)
    }
  }

  const edges: Edge[] = []
  const visited = new Set()
  const direct = new Set()
  nodes.forEach((node, a) => {
    for (const p of node.pixels) {
      for (const s of neigh(p)) {
        if (nodeOf.get(s) === a) continue
        if (nodeOf.has(s)) {
          const b = nodeOf.get(s)
          const key = Math.min(a, b) + '|' + Math.max(a, b)
          if (direct.has(key)) continue
          direct.add(key)
          edges.push({ a, b, inner: [], seeds: [], alive: true })
          continue
        }
        if (visited.has(s)) continue
        const inner = []
        const seeds = []
        let prev = p
        let cur = s
        let b = -1
        for (;;) {
          visited.add(cur)
          inner.push(center(cur, w))
          seeds.push(cur)
          const next = neigh(cur).find((j) => j !== prev)
          if (next === undefined) break
          if (nodeOf.has(next)) {
            b = nodeOf.get(next)
            break
          }
          if (visited.has(next)) break
          prev = cur
          cur = next
        }
        if (b >= 0) edges.push({ a, b, inner, seeds, alive: true })
      }
    }
  })

  // Closed loops with no end or junction on them.
  const rings = []
  for (const i of pixels) {
    if (nodeOf.has(i) || visited.has(i)) continue
    const points = []
    const seeds = []
    let prev = -1
    let cur: number | undefined = i
    while (cur !== undefined && !visited.has(cur)) {
      visited.add(cur)
      points.push(center(cur, w))
      seeds.push(cur)
      const next: number | undefined = neigh(cur).find((j) => j !== prev && !visited.has(j))
      prev = cur
      cur = next
    }
    if (points.length >= 3) rings.push({ points, seeds })
  }
  return { nodes, edges, rings }
}

/** Length of a polyline. */
const lengthOf = (pts: { x: number, y: number }[]) => {
  let l = 0
  for (let i = 1; i < pts.length; i++) l += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y)
  return l
}

/** The polyline of an edge, node centres included. */
const edgePoints = (nodes: Node[], e: Edge) => [{ x: nodes[e.a].x, y: nodes[e.a].y }, ...e.inner, { x: nodes[e.b].x, y: nodes[e.b].y }]

/**
 * Drop specks and short side branches, then join the runs on either side of a junction that no longer
 * branches. Mutates `edges` (`alive`), may add merged edges.
 * @returns the surviving edges
 */
export const pruneGraph = (nodes: Node[], edges: Edge[], opts: { minLength: number, minSpur: number }): Edge[] => {
  const deg = new Array(nodes.length).fill(0)
  const incident: Set<Edge>[] = nodes.map(() => new Set())
  const add = (e: Edge) => {
    deg[e.a]++
    deg[e.b]++
    incident[e.a].add(e)
    incident[e.b].add(e)
  }
  const kill = (e: Edge) => {
    e.alive = false
    deg[e.a]--
    deg[e.b]--
    incident[e.a].delete(e)
    incident[e.b].delete(e)
  }
  edges.forEach(add)
  for (let round = 0; round < 4; round++) {
    let changed = false
    for (const e of edges.filter((x) => x.alive)) {
      if (e.a === e.b) continue
      const len = lengthOf(edgePoints(nodes, e))
      const spur = ((deg[e.a] === 1 && deg[e.b] >= 3) || (deg[e.b] === 1 && deg[e.a] >= 3)) && len < opts.minSpur
      const speck = deg[e.a] === 1 && deg[e.b] === 1 && len < opts.minLength
      if (spur || speck) {
        kill(e)
        changed = true
      }
    }
    // Join across junctions with exactly two runs left.
    nodes.forEach((node, n) => {
      if (!node.junction || deg[n] !== 2 || incident[n].size !== 2) return
      const [e1, e2] = [...incident[n]]
      /** The run, turned so that it ends at `n`. */
      const toward = (e: Edge) => (e.b === n
        ? { from: e.a, inner: e.inner, seeds: e.seeds }
        : { from: e.b, inner: [...e.inner].reverse(), seeds: [...e.seeds].reverse() })
      const first = toward(e1)
      const second = toward(e2)
      const merged = {
        a: first.from,
        b: second.from,
        inner: [...first.inner, { x: node.x, y: node.y }, ...[...second.inner].reverse()],
        seeds: [...first.seeds, ...[...second.seeds].reverse()],
        alive: true
      }
      kill(e1)
      kill(e2)
      add(merged)
      edges.push(merged)
      changed = true
    })
    if (!changed) break
  }
  return edges.filter((e) => e.alive)
}

// ---- 5. runs and widths -------------------------------------------------------

/**
 * Give every run the ink that is closest to it: a breadth-first flood from the runs' skeleton pixels over the
 * line ink. A run's pixel count over its length is its stroke width.
 * @param lineInk the ink of the lines
 * @param seeds per run, skeleton pixels
 * @returns the ink pixels each run owns (`count`), and which pixels of `lineInk` a run owns
 */
const assignInk = (lineInk: Uint8Array, w: number, h: number, seeds: number[][]): { count: number[], owned: Uint8Array } => {
  const owner = new Int32Array(w * h).fill(-1)
  const queue: number[] = []
  seeds.forEach((list, id) => {
    for (const i of list) {
      if (owner[i] === -1) {
        owner[i] = id
        queue.push(i)
      }
    }
  })
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q]
    const x = i % w
    const y = (i - x) / w
    for (let k = 0; k < 8; k++) {
      const nx = x + DX8[k]
      const ny = y + DY8[k]
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
      const j = ny * w + nx
      if (lineInk[j] && owner[j] === -1) {
        owner[j] = owner[i]
        queue.push(j)
      }
    }
  }
  const count = new Array(seeds.length).fill(0)
  const owned = new Uint8Array(w * h)
  for (const i of queue) {
    count[owner[i]]++
    owned[i] = 1
  }
  return { count, owned }
}

/**
 * The centerlines of the lines in a mask.
 * @param lineInk 0/1, the pixels of the lines (see `thinParts`)
 * @returns `runs`, and `owned`: the pixels of `lineInk` that belong to a kept run (what a stroke now stands for)
 */
export const runsOfInk = async (lineInk: Uint8Array, w: number, h: number, options: CenterlineOptions = {}): Promise<{ runs: CenterlineRun[], owned: Uint8Array }> => {
  const opts = { ...DEFAULTS, ...options }
  const skel = Uint8Array.from(lineInk)
  await thin(skel, w, h)
  const graph = skeletonGraph(skel, w, h)
  await tick()
  const edges = pruneGraph(graph.nodes, graph.edges, opts)

  const found: Array<{ points: { x: number, y: number }[], closed: boolean, seeds: number[] }> = []
  for (const e of edges) {
    const closed = e.a === e.b
    const points = edgePoints(graph.nodes, e)
    if (!closed && lengthOf(points) < opts.minLength) continue
    if (closed && points.length < 4) continue
    found.push({ points, closed, seeds: e.seeds.length ? e.seeds : graph.nodes[e.a].pixels })
  }
  for (const r of graph.rings) {
    if (lengthOf(r.points) >= opts.minLength) found.push({ points: [...r.points, r.points[0]], closed: true, seeds: r.seeds })
  }
  const { count, owned } = assignInk(lineInk, w, h, found.map((f) => f.seeds))
  const runs = found.map((f, id) => ({
    points: f.points,
    closed: f.closed,
    width: Math.max(1, count[id] / Math.max(1, lengthOf(f.points)))
  }))
  return { runs, owned }
}

/**
 * Path data for a run: a corner-keeping Bézier fit of its skeleton.
 * @returns '' when the run has too few points to fit
 */
export const runToD = (run: CenterlineRun, tolerance: number = DEFAULTS.tolerance): string => {
  const fitted = fitFreehand(run.points, tolerance)
  if (fitted.anchors.length < 2) return ''
  return anchorsToD(run.closed ? joinSubpaths([fitted], Math.max(2, tolerance * 2)) : [fitted])
}
