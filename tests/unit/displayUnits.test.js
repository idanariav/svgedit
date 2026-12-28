import { describe, expect, it } from 'vitest'
import { readLength, showLength } from '../../src/editor/displayUnits.ts'

describe('display units', () => {
  it('shows pixels to one decimal and larger units to three', () => {
    expect(showLength('px', 100.04)).toBe(100)
    expect(showLength(undefined, 12.36)).toBe(12.4)
    expect(showLength('in', 100)).toBe(1.042)
  })

  it('reads a field back in pixels', () => {
    expect(readLength('px', '12.5')).toBe(12.5)
    expect(readLength('in', 2)).toBe(192)
    expect(readLength('cm', showLength('cm', 96))).toBeCloseTo(96, 1)
  })
})
