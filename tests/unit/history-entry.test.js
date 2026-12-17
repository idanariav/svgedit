import { describe, it, expect } from 'vitest'
import { DEFAULT_LIMITS, MIN_STEPS, canCoalesce, historyBytes, mergeEntries, nextSerial, planTrim } from '../../packages/svgcanvas/core/history-entry.ts'
import { addedBytes, nodeBytes } from '../../packages/svgcanvas/core/model/size.ts'
import { parseSvg } from '../../packages/svgcanvas/core/model/index.ts'
import { share } from '../../packages/svgcanvas/core/snapshot-history.ts'

const entry = (over = {}) => ({
  serial: nextSerial(),
  label: 'step',
  selectionBefore: [],
  selectionAfter: [],
  bytes: 10,
  nextBytes: 10,
  coalesceKey: null,
  time: 0,
  cmd: { getText: () => 'step' },
  ...over
})
const steps = (n, over) => Array.from({ length: n }, () => entry(over))

describe('serials', () => {
  it('only grow, so a view can tell its rows from the history', () => {
    const a = nextSerial()
    const b = nextSerial()
    expect(b).toBeGreaterThan(a)
  })
})

describe('planTrim', () => {
  it('lets the oldest steps go past maxSteps', () => {
    expect(planTrim(steps(12), 12, { maxSteps: 10, maxBytes: 0 })).toBe(2)
    expect(planTrim(steps(5), 5, { maxSteps: 10, maxBytes: 0 })).toBe(0)
  })

  it('keeps everything with no limit (0)', () => {
    expect(planTrim(steps(1000), 1000, { maxSteps: 0, maxBytes: 0 })).toBe(0)
  })

  it('lets the oldest go until the memory fits, but never the last MIN_STEPS', () => {
    const all = steps(30, { bytes: 100 })
    expect(planTrim(all, 30, { maxSteps: 0, maxBytes: 1000 })).toBe(20)
    // a budget nothing fits in still keeps the last few
    expect(planTrim(all, 30, { maxSteps: 0, maxBytes: 1 })).toBe(30 - MIN_STEPS)
  })

  it('counts redo steps by what redoing them keeps, and never drops them', () => {
    const all = steps(20, { bytes: 100, nextBytes: 1 })
    expect(historyBytes(all, 10)).toBe(10 * 100 + 10 * 1)
    expect(planTrim(all, 10, { maxSteps: 0, maxBytes: 500 })).toBe(10 - MIN_STEPS)
  })

  it('has sane defaults', () => {
    expect(DEFAULT_LIMITS.maxSteps).toBeGreaterThan(MIN_STEPS)
    expect(DEFAULT_LIMITS.coalesceMs).toBeGreaterThan(0)
  })
})

describe('canCoalesce / mergeEntries', () => {
  it('folds a step with the same key within the window, and only then', () => {
    const prev = entry({ coalesceKey: 'nudge|a', time: 1000 })
    expect(canCoalesce(prev, entry({ coalesceKey: 'nudge|a', time: 1500 }), 1000, false)).toBe(true)
    expect(canCoalesce(prev, entry({ coalesceKey: 'nudge|a', time: 3000 }), 1000, false)).toBe(false)
    expect(canCoalesce(prev, entry({ coalesceKey: 'nudge|b', time: 1500 }), 1000, false)).toBe(false)
    expect(canCoalesce(prev, entry({ coalesceKey: null, time: 1500 }), 1000, false)).toBe(false)
    expect(canCoalesce(prev, entry({ coalesceKey: 'nudge|a', time: 1500 }), 1000, true)).toBe(false)
    expect(canCoalesce(undefined, entry({ coalesceKey: 'x' }), 1000, false)).toBe(false)
  })

  it('does not fold a command that runs itself', () => {
    const prev = entry({ coalesceKey: 'k', cmd: { getText: () => 'bg', domless: true } })
    expect(canCoalesce(prev, entry({ coalesceKey: 'k' }), 1000, false)).toBe(false)
  })

  it('merges into the older entry: its selection before, the newer name, selection and time, a new serial', () => {
    const lower = entry({ label: 'a', selectionBefore: ['x'], selectionAfter: ['y'], bytes: 5, time: 1 })
    const top = entry({ label: 'b', selectionBefore: ['y'], selectionAfter: ['z'], bytes: 7, time: 9 })
    const before = lower.serial
    const merged = mergeEntries(lower, top)
    expect(merged).toBe(lower)
    expect(merged).toMatchObject({ label: 'b', selectionBefore: ['x'], selectionAfter: ['z'], bytes: 12, time: 9 })
    expect(merged.serial).toBeGreaterThan(before)
  })
})

describe('model/size', () => {
  const a = parseSvg('<svg><g id="l"><rect id="a" x="1"/><rect id="b" x="2"/></g><g id="m"><rect id="c"/><rect id="d"/></g></svg>').root
  const edited = share(a, parseSvg('<svg><g id="l"><rect id="a" x="1"/><rect id="b" x="9"/></g><g id="m"><rect id="c"/><rect id="d"/></g></svg>').root)

  it('measures a whole tree, and strings count', () => {
    expect(nodeBytes(a)).toBeGreaterThan(0)
    expect(nodeBytes(parseSvg('<svg><text id="t">' + 'x'.repeat(1000) + '</text></svg>').root)).toBeGreaterThan(2000)
  })

  it('costs nothing for what is shared, and only the changed path for an edit', () => {
    expect(addedBytes(a, a)).toBe(0)
    const added = addedBytes(a, edited)
    expect(added).toBeGreaterThan(0)
    expect(added).toBeLessThan(nodeBytes(a) / 2)
  })

  it('is asymmetric: a deleted subtree adds nothing going forward and is kept going back', () => {
    const without = share(a, parseSvg('<svg><g id="l"><rect id="a" x="1"/></g><g id="m"><rect id="c"/><rect id="d"/></g></svg>').root)
    expect(addedBytes(a, without)).toBeLessThan(addedBytes(without, a))
    expect(addedBytes(without, a)).toBeGreaterThanOrEqual(nodeBytes(a.children[0].children[1]))
  })
})
