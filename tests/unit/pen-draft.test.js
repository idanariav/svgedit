import { describe, it, expect } from 'vitest'
import {
  newDraft, pressStart, pressPlace, pressClose, pressRetract, pickConvert, dragPress, releaseClick, releaseDrag,
  rubberBandD, handleLines, draftD, isSmooth, bendSegment, pickReshape, pulledHandle
} from '../../packages/svgcanvas/core/pen-draft.ts'

const NONE = { shift: false, alt: false, space: false }
const pt = (x, y) => ({ x, y })
/** A draft of corner anchors through `pts`. */
const corners = (...pts) => {
  let d = newDraft(pt(...pts[0]))
  for (const p of pts.slice(1)) d = pressPlace(d, pt(...p)).draft
  return d
}
const last = (d) => d.anchors[d.anchors.length - 1]

describe('pen draft: placing anchors', () => {
  it('a click adds a corner anchor with no handles', () => {
    const { draft } = pressPlace(newDraft(pt(0, 0)), pt(10, 0))
    expect(draft.anchors).toHaveLength(2)
    expect(draftD(draft)).toBe('M0,0 L10,0')
    expect(draft.closed).toBe(false)
  })

  it('a drag pulls symmetric handles: out follows the pointer, in mirrors it', () => {
    const { draft, press } = pressPlace(corners([0, 0]), pt(100, 0))
    const out = dragPress(draft, press, pt(130, 20), pt(100, 0), NONE).draft
    expect(last(out).p).toEqual(pt(100, 0))
    expect(last(out).hOut).toEqual(pt(130, 20))
    expect(last(out).hIn).toEqual(pt(70, -20))
  })

  it('the previous anchor keeps its own outgoing handle', () => {
    let { draft, press } = pressPlace(newDraft(pt(0, 0)), pt(100, 0))
    draft = dragPress(draft, press, pt(130, 20), pt(100, 0), NONE).draft
    expect(draft.anchors[0].hOut).toEqual(pt(0, 0))
  })

  it('Alt pressed mid-drag freezes the incoming handle: only the outgoing one follows', () => {
    const start = pressPlace(corners([0, 0]), pt(100, 0))
    const first = dragPress(start.draft, start.press, pt(130, 20), pt(100, 0), NONE)
    const alt = dragPress(first.draft, first.press, pt(150, 50), pt(130, 20), { ...NONE, alt: true })
    expect(last(alt.draft).hIn).toEqual(pt(70, -20))
    expect(last(alt.draft).hOut).toEqual(pt(150, 50))
  })

  it('Alt held from the start leaves the incoming handle retracted', () => {
    const start = pressPlace(corners([0, 0]), pt(100, 0))
    const { draft } = dragPress(start.draft, start.press, pt(130, 20), pt(100, 0), { ...NONE, alt: true })
    expect(last(draft).hIn).toEqual(pt(100, 0))
    expect(last(draft).hOut).toEqual(pt(130, 20))
  })

  it('Space moves the anchor by as much as the pointer moved, handles and all', () => {
    const start = pressPlace(corners([0, 0]), pt(100, 0))
    const a = dragPress(start.draft, start.press, pt(130, 0), pt(100, 0), NONE)
    const moved = dragPress(a.draft, a.press, pt(140, 10), pt(130, 0), { ...NONE, space: true })
    expect(last(moved.draft).p).toEqual(pt(110, 10))
    // the pointer is where the outgoing handle goes; the incoming mirrors it about the moved anchor
    expect(last(moved.draft).hOut).toEqual(pt(140, 10))
    expect(last(moved.draft).hIn).toEqual(pt(80, 10))
    // letting go of Space, the anchor stays where it was moved to
    const after = dragPress(moved.draft, moved.press, pt(150, 10), pt(140, 10), NONE)
    expect(last(after.draft).p).toEqual(pt(110, 10))
  })

  it('Shift constrains the handle to a 15° step', () => {
    const start = pressPlace(corners([0, 0]), pt(100, 0))
    const { draft } = dragPress(start.draft, start.press, pt(150, 3), pt(100, 0), { ...NONE, shift: true })
    expect(last(draft).hOut.y).toBeCloseTo(0, 6)
    expect(last(draft).hOut.x).toBeCloseTo(100 + Math.hypot(50, 3), 6) // the length is kept, the angle snapped
  })

  it('the first anchor of a path takes handles the same way', () => {
    const { draft, press } = pressStart(pt(0, 0))
    expect(draft.anchors).toHaveLength(1)
    const out = dragPress(draft, press, pt(20, 0), pt(0, 0), NONE).draft
    expect(out.anchors[0].hOut).toEqual(pt(20, 0))
    expect(out.anchors[0].hIn).toEqual(pt(-20, 0))
  })
})

describe('pen draft: closing', () => {
  it('a press on the first anchor closes the path as a corner: the incoming handle is retracted', () => {
    const d = corners([0, 0], [100, 0], [100, 100])
    const { draft } = pressClose(d)
    expect(draft.closed).toBe(true)
    expect(draft.anchors[0].hIn).toEqual(pt(0, 0))
    expect(draftD(draft).endsWith('Z')).toBe(true)
  })

  it('a drag from there shapes the closing curve: the incoming handle mirrors the pointer', () => {
    const d = corners([0, 0], [100, 0], [100, 100])
    const { draft, press } = pressClose(d)
    const out = dragPress(draft, press, pt(-20, 30), pt(0, 0), NONE).draft
    expect(out.anchors[0].hIn).toEqual(pt(20, -30))
    // a corner's outgoing handle stays where it was: the first segment keeps its shape
    expect(out.anchors[0].hOut).toEqual(pt(0, 0))
  })

  it('on a smooth first anchor the outgoing handle turns to stay in line, at its own length', () => {
    let { draft } = pressPlace(newDraft(pt(0, 0)), pt(0, 0))
    // give the first anchor symmetric handles of length 10 along x
    draft.anchors[0] = { p: pt(0, 0), hIn: pt(-10, 0), hOut: pt(10, 0) }
    draft = pressPlace(draft, pt(100, 0)).draft
    draft = pressPlace(draft, pt(100, 100)).draft
    expect(isSmooth(draft.anchors[0])).toBe(true)
    const closing = pressClose(draft)
    const out = dragPress(closing.draft, closing.press, pt(0, -30), pt(0, 0), NONE).draft
    // the pointer is above, so the incoming handle goes below; the outgoing one lies opposite it, length 10, i.e. up
    expect(out.anchors[0].hIn).toEqual(pt(0, 30))
    expect(out.anchors[0].hOut.x).toBeCloseTo(0, 6)
    expect(out.anchors[0].hOut.y).toBeCloseTo(-10, 6)
    expect(isSmooth(out.anchors[0])).toBe(true)
  })

  it('Alt makes the first anchor a corner: the outgoing handle stays where the drag last left it', () => {
    let draft = corners([0, 0])
    draft.anchors[0] = { p: pt(0, 0), hIn: pt(-10, 0), hOut: pt(10, 0) }
    draft = pressPlace(draft, pt(100, 0)).draft
    draft = pressPlace(draft, pt(100, 100)).draft
    const closing = pressClose(draft)
    const turned = dragPress(closing.draft, closing.press, pt(0, -30), pt(0, 0), NONE)
    const alt = dragPress(turned.draft, turned.press, pt(-40, 0), pt(0, -30), { ...NONE, alt: true })
    expect(alt.draft.anchors[0].hIn).toEqual(pt(40, 0))
    expect(alt.draft.anchors[0].hOut.y).toBeCloseTo(-10, 6)
    expect(alt.draft.anchors[0].hOut.x).toBeCloseTo(0, 6)
  })

  it('Space moves the first anchor, handles and all, while closing', () => {
    const closing = pressClose(corners([0, 0], [100, 0], [100, 100]))
    const a = dragPress(closing.draft, closing.press, pt(-20, 0), pt(0, 0), NONE)
    const moved = dragPress(a.draft, a.press, pt(-10, 10), pt(-20, 0), { ...NONE, space: true })
    expect(moved.draft.anchors[0].p).toEqual(pt(10, 10))
  })

  it('a draft of one anchor cannot close on itself', () => {
    expect(pressClose(newDraft(pt(0, 0)))).toBeNull()
  })

  it('two anchors close only along a curved closing edge', () => {
    const closing = pressClose(corners([0, 0], [100, 0]))
    expect(releaseClick(closing.draft, closing.press).closed).toBe(false)
    const dragged = dragPress(closing.draft, closing.press, pt(-30, 30), pt(0, 0), NONE)
    expect(releaseDrag(dragged.draft, dragged.press).closed).toBe(true)
  })

  it('three anchors close on a click', () => {
    const closing = pressClose(corners([0, 0], [100, 0], [100, 100]))
    expect(releaseClick(closing.draft, closing.press).closed).toBe(true)
  })
})

describe('pen draft: the last anchor', () => {
  it('a press retracts its outgoing handle', () => {
    let { draft, press } = pressPlace(corners([0, 0]), pt(100, 0))
    draft = dragPress(draft, press, pt(130, 0), pt(100, 0), NONE).draft
    expect(last(draft).hOut).toEqual(pt(130, 0))
    const retract = pressRetract(draft)
    expect(last(retract.draft).hOut).toEqual(pt(100, 0))
    // the incoming handle is left alone
    expect(last(retract.draft).hIn).toEqual(pt(70, 0))
  })

  it('a drag from it pulls a new outgoing handle out on its own', () => {
    const { draft, press } = pressRetract(corners([0, 0], [100, 0]))
    const out = dragPress(draft, press, pt(120, 40), pt(100, 0), NONE).draft
    expect(last(out).hOut).toEqual(pt(120, 40))
    expect(last(out).hIn).toEqual(pt(100, 0))
  })
})

describe('pen draft: Alt lends the Anchor Point tool', () => {
  const smooth = () => {
    const { draft, press } = pressPlace(corners([0, 0]), pt(100, 0))
    return dragPress(draft, press, pt(130, 0), pt(100, 0), NONE).draft
  }

  it('Alt over a handle end picks that handle; dragging moves it alone', () => {
    const d = smooth()
    const press = pickConvert(d, pt(131, 1), 5)
    expect(press).toMatchObject({ kind: 'handle', index: 1, which: 'out' })
    const out = dragPress(d, press, pt(130, 40), pt(130, 0), NONE).draft
    expect(last(out).hOut).toEqual(pt(130, 40))
    expect(last(out).hIn).toEqual(pt(70, 0))
  })

  it('Alt over an anchor pulls symmetric handles out of it', () => {
    const d = corners([0, 0], [100, 0])
    const press = pickConvert(d, pt(99, 1), 5)
    expect(press).toMatchObject({ kind: 'pull', index: 1 })
    const out = dragPress(d, press, pt(100, 30), pt(100, 0), NONE).draft
    expect(last(out).hOut).toEqual(pt(100, 30))
    expect(last(out).hIn).toEqual(pt(100, -30))
  })

  it('an Alt click on a smooth anchor makes it a corner', () => {
    const d = smooth()
    const press = pickConvert(d, pt(100, 0), 5)
    const out = releaseClick(d, press)
    expect(last(out).hIn).toEqual(pt(100, 0))
    expect(last(out).hOut).toEqual(pt(100, 0))
  })

  it('a handle beats the anchor under it; nothing in reach picks nothing', () => {
    const d = smooth()
    expect(pickConvert(d, pt(300, 300), 5)).toBeNull()
  })
})

describe('pen draft: feedback', () => {
  it('the rubber band is a line from a last anchor with no outgoing handle', () => {
    expect(rubberBandD(corners([0, 0], [100, 0]), pt(150, 50))).toBe('M100,0 L150,50')
  })

  it('the rubber band leaves along the outgoing handle', () => {
    const { draft, press } = pressPlace(corners([0, 0]), pt(100, 0))
    const d = dragPress(draft, press, pt(130, 0), pt(100, 0), NONE).draft
    expect(rubberBandD(d, pt(200, 0))).toBe('M100,0 C130,0 200,0 200,0')
  })

  it('handleLines lists the live handles only', () => {
    expect(handleLines(corners([0, 0], [100, 0]))).toEqual([])
    const { draft, press } = pressPlace(corners([0, 0]), pt(100, 0))
    const d = dragPress(draft, press, pt(130, 0), pt(100, 0), NONE).draft
    expect(handleLines(d)).toHaveLength(2)
  })
})

describe('pen draft: reshaping a segment (Alt)', () => {
  const at = (c, t) => {
    const u = 1 - t
    return {
      x: u ** 3 * c.p0.x + 3 * u * u * t * c.p1.x + 3 * u * t * t * c.p2.x + t ** 3 * c.p3.x,
      y: u ** 3 * c.p0.y + 3 * u * u * t * c.p1.y + 3 * u * t * t * c.p2.y + t ** 3 * c.p3.y
    }
  }
  const cubicOf = (sp, i = 0) => {
    const a = sp.anchors[i]
    const b = sp.anchors[i + 1]
    return { p0: a.p, p1: a.hOut, p2: b.hIn, p3: b.p }
  }

  it('moves the spot at t by exactly the drag, the anchors staying put', () => {
    for (const t of [0.2, 0.5, 0.8]) {
      const sp = corners([0, 0], [100, 0])
      const was = at({ p0: pt(0, 0), p1: pt(100 / 3, 0), p2: pt(200 / 3, 0), p3: pt(100, 0) }, t)
      const bent = bendSegment(sp, 0, t, pt(0, 30))
      const now = at(cubicOf(bent), t)
      expect(now.x).toBeCloseTo(was.x, 6)
      expect(now.y).toBeCloseTo(was.y + 30, 6)
      expect(bent.anchors[0].p).toEqual(pt(0, 0))
      expect(bent.anchors[1].p).toEqual(pt(100, 0))
    }
  })

  it('leaves the input alone and a straight segment becomes a curve', () => {
    const sp = corners([0, 0], [100, 0])
    const before = JSON.stringify(sp)
    const bent = bendSegment(sp, 0, 0.5, pt(0, 20))
    expect(JSON.stringify(sp)).toBe(before)
    expect(draftD(bent)).toContain('C')
  })

  it('keeps a smooth anchor smooth', () => {
    let { draft, press } = pressPlace(corners([0, 0]), pt(100, 0))
    draft = dragPress(draft, press, pt(130, 0), pt(100, 0), NONE).draft
    draft = pressPlace(draft, pt(200, 0)).draft
    expect(isSmooth(draft.anchors[1])).toBe(true)
    const bent = bendSegment(draft, 1, 0.5, pt(0, 40))
    expect(isSmooth(bent.anchors[1])).toBe(true)
  })

  it('works on the closing segment of a closed subpath', () => {
    const sp = { ...corners([0, 0], [100, 0], [100, 100]), closed: true }
    const bent = bendSegment(sp, 2, 0.5, pt(-20, 0))
    expect(bent.anchors[2].hOut.x).not.toBe(100)
    expect(bent.anchors[0].hIn.x).not.toBe(0)
  })

  it('pickReshape finds the segment under the pointer, and the drag bends from where the press began', () => {
    const sp = corners([0, 0], [100, 0])
    expect(pickReshape(sp, pt(50, 30), 5)).toBeNull()
    const press = pickReshape(sp, pt(50, 2), 5)
    expect(press.kind).toBe('bend')
    const out = dragPress(sp, press, pt(50, 32), pt(50, 2), NONE)
    expect(out.draft.anchors[0].hOut.y).toBeGreaterThan(0)
    // dragging back to the press point restores the shape (the drag is "from where it began", not cumulative)
    const back = dragPress(out.draft, out.press, pt(50, 2), pt(50, 32), NONE)
    expect(back.draft.anchors[0].hOut.y).toBeCloseTo(0, 6)
  })

  it('a click on a segment changes nothing', () => {
    const sp = corners([0, 0], [100, 0])
    const press = pickReshape(sp, pt(50, 0), 5)
    expect(draftD(releaseClick(sp, press))).toBe('M0,0 L100,0')
  })
})

describe('pen draft: the handle being pulled', () => {
  it('names the outgoing handle of a new anchor, the incoming of a closing one', () => {
    const { draft, press } = pressPlace(corners([0, 0]), pt(100, 0))
    const d = dragPress(draft, press, pt(130, 40), pt(100, 0), NONE)
    expect(pulledHandle(d.draft, d.press)).toEqual([pt(100, 0), pt(130, 40)])
    const closing = pressClose(corners([0, 0], [100, 0], [100, 100]))
    const c = dragPress(closing.draft, closing.press, pt(-30, 0), pt(0, 0), NONE)
    expect(pulledHandle(c.draft, c.press)).toEqual([pt(0, 0), pt(30, 0)])
  })

  it('a handle Alt grabs reports that handle; a segment press has none', () => {
    const { draft, press } = pressPlace(corners([0, 0]), pt(100, 0))
    const d = dragPress(draft, press, pt(130, 0), pt(100, 0), NONE).draft
    const grab = pickConvert(d, pt(130, 0), 4)
    const m = dragPress(d, grab, pt(140, 10), pt(130, 0), NONE)
    expect(pulledHandle(m.draft, m.press)).toEqual([pt(100, 0), pt(140, 10)])
    expect(pulledHandle(d, pickReshape(corners([0, 0], [100, 0]), pt(50, 0), 5))).toBeNull()
  })
})
