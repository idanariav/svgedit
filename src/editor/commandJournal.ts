/**
 * commandJournal.ts — the editor's journal of executed commands: what a recording of an action is made from, and what a replay
 * runs, kept within a memory bound.
 *
 * Entries are numbered from the editor's first command on, and a number keeps naming the same entry when older ones are let go:
 * `length` counts every entry ever journaled, so a recording that remembers where it started finds its steps by that number.
 * Only the most recent entries are kept (at most `MAX_ENTRIES` and about `MAX_BYTES`, always the last `MIN_ENTRIES`): a long
 * session does not grow the journal forever. A recording that must keep everything from its start holds the journal there
 * (`hold`).
 *
 * VectorCraft `crates/engine/src/journal.rs` (`Journal`), MIT OR Apache-2.0.
 * @module commandJournal
 * @license MIT
 */

/** One journaled command: what ran, with which (validated) params, who asked and when. */
export interface JournalEntry {
  /** the entry's number: its place in the editor's whole run of commands (it never changes when older entries go) */
  readonly n: number
  readonly id: string
  readonly params: Record<string, unknown>
  /** who asked, as `CommandRegistry.run`'s `source` */
  readonly source: string
  /** `Date.now()` when it ran */
  readonly time: number
}

/** About the bytes `params` take as JSON; a value that cannot be written as JSON counts as a small constant. */
export const paramsBytes = (params: Record<string, unknown>): number => {
  try {
    return JSON.stringify(params)?.length ?? 2
  } catch {
    return 64
  }
}

export class CommandJournal {
  /** Most entries kept (the oldest go first). */
  static readonly MAX_ENTRIES = 10_000
  /** About the most memory the kept entries take, in bytes. */
  static readonly MAX_BYTES = 32 << 20
  /** The most recent entries are kept whatever they take. */
  static readonly MIN_ENTRIES = 64

  private dropped = 0
  private entries: JournalEntry[] = []
  private sizes: number[] = []
  private bytes = 0
  private heldFrom: number | null = null

  /** Every entry ever journaled, kept or let go: the number the next one gets. */
  get length (): number {
    return this.dropped + this.entries.length
  }

  /** The number of the oldest entry kept. */
  get firstKept (): number {
    return this.dropped
  }

  /** What the kept entries take, estimated (bytes). */
  get size (): number {
    return this.bytes
  }

  /** Journal a command that ran; returns its entry. */
  add (id: string, params: Record<string, unknown>, source = 'api'): JournalEntry {
    const entry: JournalEntry = Object.freeze({ n: this.length, id, params, source, time: Date.now() })
    const size = paramsBytes(params) + id.length + 48
    this.entries.push(entry)
    this.sizes.push(size)
    this.bytes += size
    this.trim()
    return entry
  }

  /** Entry number `n`, if it is kept. */
  get (n: number): JournalEntry | undefined {
    return this.entries[n - this.dropped]
  }

  /** The kept entries, oldest first. */
  all (): readonly JournalEntry[] {
    return this.entries
  }

  /** The kept entries from number `start` on (all of them when older ones were let go). */
  since (start: number): readonly JournalEntry[] {
    return this.entries.slice(Math.max(0, start - this.dropped))
  }

  /** Keep every entry from number `start` on, whatever the bounds say, until `release` (a recording in progress). */
  hold (start: number = this.length): void {
    this.heldFrom = start
  }

  release (): void {
    this.heldFrom = null
    this.trim()
  }

  clear (): void {
    this.dropped += this.entries.length
    this.entries = []
    this.sizes = []
    this.bytes = 0
  }

  private trim (): void {
    const keepFrom = this.heldFrom ?? Infinity
    let n = 0
    while (this.entries.length - n > CommandJournal.MIN_ENTRIES && this.dropped + n < keepFrom &&
      (this.entries.length - n > CommandJournal.MAX_ENTRIES || this.bytes > CommandJournal.MAX_BYTES)) {
      this.bytes -= this.sizes[n]
      n++
    }
    if (n === 0) return
    this.entries.splice(0, n)
    this.sizes.splice(0, n)
    this.dropped += n
  }
}
