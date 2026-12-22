/**
 * @file DebugActionStream.ts
 *
 * The debug log's *action* channel. Where `DebugSnapshotLogger` reports what the
 * editor looks like, this reports what was done to it, so a log can be read
 * back (by a person or an LLM) as the user's session:
 *
 *  - `session-start`  once, when the log is switched on: mode, zoom, the drawing's
 *                     shape (elements by tag, layers) and its `checkDrawing` findings
 *  - `action`         every command run (id, params, source, outcome, undo size before / after,
 *                     drawing health after)
 *  - `key`, `pointer-down`, `pointer-up`, `selection`, `set-mode`, `gesture`, `history-push`,
 *    `history-apply` and the path-editing events come from the canvas (`svgCanvas.logDebugEvent`)
 *
 * Order and time are the host's: it stamps each line. A `path-commit` leaves `before` out when it is the `d` the log
 * last showed for that path. Content is never recorded: elements are `tag#id`, params and strings
 * are cut by `redact` (see packages/svgcanvas/core/debug-events.js). The vocabulary is documented in
 * `.claude/debug-log.md`.
 *
 * @license MIT
 */
import { redact, describeElement } from '@svgedit/svgcanvas/core/debug-events.ts'

/** Findings listed per action; the rest are only counted. */
const MAX_FINDINGS = 5

const drawingHealth = (svgCanvas: import('@svgedit/svgcanvas').default): { ok: true } | { ok: false, count: number, findings: object[] } => {
  try {
    const found = svgCanvas.checkDrawing()
    return found.length ? { ok: false, count: found.length, findings: found.slice(0, MAX_FINDINGS) } : { ok: true }
  } catch (err) {
    return { ok: false, count: 1, findings: [{ code: 'check-threw', message: String(err) }] }
  }
}

/** What the drawing is made of, for the start of a log. */
const describeDrawing = (svgCanvas: import('@svgedit/svgcanvas').default): object => {
  const tags: Record<string, number> = {}
  const content = svgCanvas.getSvgContent()
  for (const el of content.querySelectorAll('*')) tags[el.tagName] = (tags[el.tagName] ?? 0) + 1
  return { tags, layers: svgCanvas.getCurrentDrawing?.().getNumLayers?.() }
}

type PathDetail = { elemId?: string, d?: string, before?: string | null, after?: string }

/** Drop what a path event repeats: `shown` holds the `d` the log last gave for each path. */
const withoutKnownPath = (shown: Map<string, string>, event: string, detail?: object): object | undefined => {
  if (event !== 'pathedit-enter' && event !== 'path-commit') return detail
  const { before, ...rest } = detail as PathDetail
  const known = shown.get(rest.elemId ?? '')
  const d = event === 'path-commit' ? rest.after : rest.d
  if (rest.elemId && d) shown.set(rest.elemId, d)
  return before === undefined || (before !== null && before === known) ? rest : { before, ...rest }
}

/**
 * Start streaming. `emit` is the sink every other channel of the log (the state snapshots) should write through.
 * @param sink the host's `(event, detail)` log
 */
export const attachDebugActionStream = (editor: EditorInstance, sink: (event: string, detail?: object) => void): { emit: (event: string, detail?: object) => void, stop: () => void } => {
  const { svgCanvas } = editor
  const shownPaths = new Map<string, string>()
  const emit: (event: string, detail?: object) => void = (event, detail) => sink(event, withoutKnownPath(shownPaths, event, detail))

  svgCanvas.setDebugEventSink(emit)
  // names and counts only: what a file lost on the way in
  let attached = true
  svgCanvas.bind('contentRemoved', (_win, removed: unknown) => {
    if (attached) emit('content-removed', { removed })
  })
  const off = editor.commands.onRun((e: import('./commands.ts').RunEntry) => {
    const { undoBefore, undoAfter } = e
    emit('action', {
      command: e.id,
      ...(Object.keys(e.params ?? {}).length ? { params: redact(e.params) } : {}),
      source: e.source,
      ...(e.depth ? { nested: true } : {}),
      outcome: e.outcome,
      ...(e.error ? { error: redact(e.error) } : {}),
      undo: `${undoBefore}->${undoAfter}`,
      ms: e.ms,
      mode: svgCanvas.getMode(),
      selected: svgCanvas.getSelectedElements().filter(Boolean).map(describeElement),
      drawing: drawingHealth(svgCanvas)
    })
  })

  emit('session-start', {
    mode: svgCanvas.getMode(),
    zoom: svgCanvas.getZoom(),
    bytes: svgCanvas.getSvgString().length,
    ...describeDrawing(svgCanvas),
    drawing: drawingHealth(svgCanvas)
  })

  return {
    emit,
    stop: () => {
      attached = false
      off()
      svgCanvas.setDebugEventSink(null)
    }
  }
}
