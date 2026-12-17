import { describe, it, expect } from 'vitest'
import { CommandJournal, paramsBytes } from '../../src/editor/commandJournal.ts'

describe('CommandJournal', () => {
  it('numbers entries from the first command on', () => {
    const j = new CommandJournal()
    expect(j.length).toBe(0)
    const a = j.add('tool_clone', {}, 'hotkey')
    const b = j.add('align_left', { to: 'selection' })
    expect([a.n, b.n]).toEqual([0, 1])
    expect(j.length).toBe(2)
    expect(j.get(1)).toMatchObject({ id: 'align_left', params: { to: 'selection' }, source: 'api' })
    expect(j.get(5)).toBeUndefined()
  })

  it('keeps naming the same entry by its number when older ones are let go', () => {
    const j = new CommandJournal()
    for (let i = 0; i < CommandJournal.MAX_ENTRIES + 10; i++) j.add('c', { i })
    expect(j.length).toBe(CommandJournal.MAX_ENTRIES + 10)
    expect(j.all().length).toBe(CommandJournal.MAX_ENTRIES)
    expect(j.firstKept).toBe(10)
    expect(j.get(9)).toBeUndefined()
    expect(j.get(10)).toMatchObject({ n: 10, params: { i: 10 } })
    expect(j.since(0)[0].n).toBe(10)
    expect(j.since(CommandJournal.MAX_ENTRIES + 8).map((e) => e.n)).toEqual([CommandJournal.MAX_ENTRIES + 8, CommandJournal.MAX_ENTRIES + 9])
  })

  it('lets the oldest go past its memory bound, but always keeps the last MIN_ENTRIES whatever they take', () => {
    const j = new CommandJournal()
    const mb = 'x'.repeat(1 << 20)
    for (let i = 0; i < 100; i++) j.add('paste', { text: mb })
    expect(j.all().length).toBe(CommandJournal.MIN_ENTRIES)
    expect(j.firstKept).toBe(100 - CommandJournal.MIN_ENTRIES)
    // fewer entries than that are kept even when they are large
    const few = new CommandJournal()
    for (let i = 0; i < 40; i++) few.add('paste', { text: mb })
    expect(few.all().length).toBe(40)
    // within the bound nothing goes
    const small = new CommandJournal()
    for (let i = 0; i < 70; i++) small.add('c', { i })
    expect(small.all().length).toBe(70)
  })

  it('keeps everything from where a recording began while held, and trims on release', () => {
    const j = new CommandJournal()
    j.hold(0)
    for (let i = 0; i < CommandJournal.MAX_ENTRIES + 50; i++) j.add('c', {})
    expect(j.all().length).toBe(CommandJournal.MAX_ENTRIES + 50)
    j.release()
    expect(j.all().length).toBe(CommandJournal.MAX_ENTRIES)
  })

  it('clear lets everything go without renumbering', () => {
    const j = new CommandJournal()
    j.add('a', {})
    j.add('b', {})
    j.clear()
    expect(j.length).toBe(2)
    expect(j.all()).toEqual([])
    expect(j.add('c', {}).n).toBe(2)
  })

  it('measures params that cannot be written as JSON', () => {
    const cyclic = {}
    cyclic.self = cyclic
    expect(paramsBytes(cyclic)).toBeGreaterThan(0)
    expect(paramsBytes({ a: 'bc' })).toBeGreaterThan(5)
  })
})
