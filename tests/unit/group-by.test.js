import { describe, it, expect } from 'vitest'
import { clusterBoxes, MAX_GROUP_BY } from '../../packages/svgcanvas/core/group-by.ts'

const box = (x, y, width, height) => ({ x, y, width, height })

describe('clusterBoxes', () => {
  it('rows: boxes whose vertical spans meet are one row, whatever their x', () => {
    const boxes = [box(0, 0, 10, 10), box(100, 5, 10, 10), box(50, 40, 10, 10), box(200, 42, 10, 5), box(0, 100, 10, 10)]
    expect(clusterBoxes(boxes, 'rows')).toEqual([[0, 1], [2, 3], [4]])
  })

  it('columns: boxes whose horizontal spans meet are one column', () => {
    const boxes = [box(0, 0, 10, 10), box(5, 100, 10, 10), box(40, 0, 10, 10), box(100, 0, 10, 10)]
    expect(clusterBoxes(boxes, 'columns')).toEqual([[0, 1], [2], [3]])
  })

  it('rows and columns chain: A meets B and B meets C make one cluster although A and C do not meet', () => {
    const boxes = [box(0, 0, 10, 10), box(0, 8, 10, 10), box(0, 16, 10, 10)]
    expect(clusterBoxes(boxes, 'rows')).toEqual([[0, 1, 2]])
  })

  it('rows: spans that only share an edge are separate rows, but two lines on one y are one row', () => {
    expect(clusterBoxes([box(0, 0, 10, 10), box(20, 10, 10, 10)], 'rows')).toEqual([[0], [1]])
    expect(clusterBoxes([box(0, 5, 10, 0), box(30, 5, 10, 0)], 'rows')).toEqual([[0, 1]])
  })

  it('rows: a line with no height at another object’s top edge stays apart, whatever the stacking order', () => {
    expect(clusterBoxes([box(0, 5, 10, 10), box(30, 5, 10, 0)], 'rows')).toEqual([[0], [1]])
    expect(clusterBoxes([box(30, 5, 10, 0), box(0, 5, 10, 10)], 'rows')).toEqual([[0], [1]])
  })

  it('overlap: boxes that overlap or touch, chains included, are one pile', () => {
    const boxes = [box(0, 0, 10, 10), box(10, 0, 10, 10), box(20, 5, 10, 10), box(100, 100, 5, 5), box(0, 50, 10, 10)]
    expect(clusterBoxes(boxes, 'overlap')).toEqual([[0, 1, 2], [3], [4]])
  })

  it('overlap: meeting along x is not enough, the boxes must meet along y too', () => {
    expect(clusterBoxes([box(0, 0, 10, 10), box(5, 20, 10, 10)], 'overlap')).toEqual([[0], [1]])
  })

  it('overlap: a big box swallows everything it covers, in any input order', () => {
    const boxes = [box(5, 5, 2, 2), box(50, 50, 2, 2), box(0, 0, 100, 100), box(300, 300, 1, 1)]
    expect(clusterBoxes(boxes, 'overlap')).toEqual([[0, 1, 2], [3]])
  })

  it('every box is in exactly one cluster, clusters ordered by their first member, members ascending', () => {
    const boxes = Array.from({ length: 200 }, (_, i) => box((i * 37) % 300, (i * 91) % 300, 12, 12))
    for (const mode of ['rows', 'columns', 'overlap']) {
      const clusters = clusterBoxes(boxes, mode)
      expect(clusters.flat().sort((a, b) => a - b)).toEqual(boxes.map((_, i) => i))
      expect(clusters.map((c) => c[0])).toEqual(clusters.map((c) => c[0]).sort((a, b) => a - b))
      for (const c of clusters) expect(c).toEqual([...c].sort((a, b) => a - b))
    }
  })

  it('handles an empty list and a single box', () => {
    expect(clusterBoxes([], 'rows')).toEqual([])
    expect(clusterBoxes([box(0, 0, 1, 1)], 'overlap')).toEqual([[0]])
  })

  it('sorts thousands of boxes quickly (a sweep, not a pairwise scan)', () => {
    const boxes = Array.from({ length: 5000 }, (_, i) => box(i * 20, (i % 7) * 3, 10, 10))
    const t = performance.now()
    expect(clusterBoxes(boxes, 'overlap')).toHaveLength(5000)
    expect(performance.now() - t).toBeLessThan(1000)
    expect(MAX_GROUP_BY).toBe(20000)
  })
})
