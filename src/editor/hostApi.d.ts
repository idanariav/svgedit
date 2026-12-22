/**
 * The host API: everything an embedding application (e.g. the Obsidian plugin)
 * may rely on from an `Editor` instance. Anything not listed here is internal
 * and may change without notice.
 *
 * Self-contained (no imports) so a host can vendor this single file.
 * `npm run typecheck` asserts that `Editor` satisfies these declarations (see
 * `hostApi.check.ts`), so a signature change that breaks a host fails the
 * build. Shipped next to the bundle as `dist/editor/hostApi.d.ts`.
 */
/** `level` is the level name (e.g. 'error', 'warn'). */
export type LogSink = (level: string, info: { message: string, data?: unknown }) => void
export type DebugEventSink = (event: string, detail?: Record<string, unknown>) => void
export type CanvasEventHandler = (win: Window, elems: unknown) => void

/** The slice of `SvgCanvas` hosts use. */
export interface HostCanvas {
  getSvgString(): string
  /** Serialise honouring the save options (`apply` embeds fonts/images). */
  svgCanvasToString(): string
  /** The mutable save-options object (`apply`, `images`, `round_digits`, …). */
  getSvgOption(): { apply?: boolean, [key: string]: unknown }
  setSvgOption(key: string, value: unknown): void
  /**
   * Insert raw SVG child markup into the current layer/group as one undoable
   * step (selects it, fires `changed`). Null if the markup can't be parsed.
   */
  insertSvgFragment(xmlFragment: string): Element[] | null
  /**
   * What the last load, import or insert dropped from its file (scripts, elements and attributes the editor cannot keep,
   * outside links). Also raised as the `contentRemoved` event, detail the same list. A host that writes the file back
   * should keep a copy of the original when this is not empty.
   */
  getLoadReport(): Array<{ kind: 'element' | 'attribute' | 'reference', name: string, count: number }>
  /** Current mode, e.g. `select`, `path`, `pathedit`. */
  getMode(): string
  /** Whether the active drawing tool stays armed after each object. */
  getToolLocked(): boolean
  /**
   * Attach a handler to a canvas event. Handlers stack (the canvas is a native
   * `EventTarget`); nothing is returned and a bound handler is never replaced.
   *
   * `documentChanged` (detail `{ cause: 'step' | 'history' | 'edit', elems }`, `elems`
   * the elements that differ) fires once per real change to the drawing (a step,
   * an undo / redo, an edit outside the history), never for one that changed
   * nothing nor for loading: mark the drawing dirty on it. `changed` fires for UI refreshes and may repeat or fire
   * for changes that went nowhere.
   */
  bind(event: string, cb: CanvasEventHandler): void
  /**
   * The single `CustomEvent` this canvas reuses for every `setMode()`
   * dispatch, so hosts can tell their own editor's `modeChange` events apart
   * by identity when several editors are open.
   */
  modeEvent: Event
}

export interface HostConfigObj {
  /** Read (one argument) or write (two) a persisted preference. */
  pref(key: string, val?: unknown): unknown
}

/** One entry of `EditorHostApi.commands.list()`. */
export interface HostCommandInfo {
  /** Stable, persisted id -- never renamed. */
  id: string
  /** Translated display name. */
  label: string
  group: string
  /** Effective key bindings (canonical, e.g. `meta+d`), after user overrides. */
  keys: string[]
  enabled: boolean
  /** Why the command can't run right now (set when `enabled` is false). */
  disabledReason?: string
  /** Typed parameters `run` accepts: `{ type: 'number'|'string'|'boolean'|'enum', default?, min?, max?, values?, required? }`. */
  params?: Record<string, unknown>
  /** Opens a dialog / file picker / prompt; don't drive it unattended. */
  interactive: boolean
}

export interface EditorHostApi {
  /** Merge config options; call before `init()`. */
  setConfig(cfg: Record<string, unknown>): void
  init(): Promise<unknown>
  /** Re-read custom palette + saved shapes from the user-data adapter. */
  reloadUserData(): void
  loadFromString(svg: string, opts?: { noAlert?: boolean }): Promise<unknown>
  /**
   * Set the canvas background; pass `'gradient'` with a gradient element to
   * restore a gradient.
   */
  setBackground(color: string, url?: string, gradientElem?: Element, recordUndo?: boolean): void
  /** Root element; carries the `theme-light` / `theme-dark` class. */
  $svgEditor: HTMLElement
  /** Tear down document-level listeners registered by this instance. */
  destroy(): void
  /** Route document-level shortcuts and paste to this instance. */
  activate(): void
  /** Forward the dev-mode visibility snapshot to a sink; `null` stops. */
  setDebugLogger(sink: DebugEventSink | null): void
  /** Forward svgedit's central logger (page-global) to a sink. */
  setLogSink(sink: LogSink | null, level?: number): void
  configObj: HostConfigObj
  svgCanvas: HostCanvas
  /**
   * Every user-visible editing action (the same ones hotkeys, toolbar buttons
   * and the favorites menu use). `run` throws a `CommandError`
   * (`code`: `unknown` | `disabled` | `badParams` | `internal`) on failure.
   */
  commands: {
    list(): HostCommandInfo[]
    run(id: string, params?: Record<string, unknown>): unknown
  }
}

export interface EditorHostConstructor {
  new (container: HTMLElement): EditorHostApi
}
