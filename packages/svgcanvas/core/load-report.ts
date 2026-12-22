/**
 * What a load dropped from a file: the sanitizer records it here, so the user and the host can be told before a save
 * makes the loss permanent.
 * @module load-report
 * @license MIT
 */

export interface RemovedContent {
  /** `element`, `attribute` (a style property too) or `reference` (a link to something outside the file). */
  kind: 'element' | 'attribute' | 'reference'
  name: string
  count: number
}

/** Attributes that change nothing about the drawing or its data: not worth a message. */
const NOISE = new Set(['xml:space', 'baseProfile', 'version', 'pointer-events'])

export class LoadReport {
  private readonly removed = new Map<string, RemovedContent>()

  add (kind: RemovedContent['kind'], name: string): void {
    if (kind === 'attribute' && NOISE.has(name)) return
    const entry = this.removed.get(`${kind} ${name}`)
    if (entry) entry.count++
    else this.removed.set(`${kind} ${name}`, { kind, name, count: 1 })
  }

  list (): RemovedContent[] {
    return Array.from(this.removed.values(), entry => ({ ...entry }))
  }
}

/** The report as one line of names: `<animate>, onclick (3), link in <use>`. */
export const describeRemoved = (removed: RemovedContent[], limit = 8): string => {
  const names = removed.map(({ kind, name, count }) => {
    const what = kind === 'element' ? `<${name}>` : kind === 'reference' ? `link in <${name}>` : name
    return count > 1 ? `${what} (${count})` : what
  })
  return names.length > limit ? `${names.slice(0, limit).join(', ')}, …` : names.join(', ')
}
