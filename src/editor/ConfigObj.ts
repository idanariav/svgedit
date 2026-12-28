// ConfigObj.ts — `pref(key)`, `setConfig(obj)`, localStorage persistence
import { isAngleSet } from '@svgedit/svgcanvas/core/snap-settings.ts'
import { mergeDeep } from '@svgedit/svgcanvas/common/util.ts'
import { toUiMode } from './uiMode.ts'

/**
* Escapes special characters in a regular expression.
* @function regexEscape
 */
export const regexEscape = function (str: string): string {
  // Originally from: http://phpjs.org/functions
  return String(str).replace(/[.\\+*?[^\]$(){}=!<>|:-]/g, '\\$&')
}

/**
 * Prefs that describe the CURRENT DOCUMENT's canvas background rather than a
 * user's standing editor preference. Unlike `lang`, `grid_color`, etc. — where
 * "remember my last choice across drawings" is the desired behavior — a
 * background color set on one drawing has no business becoming the starting
 * point for a different drawing. Consumers that host multiple documents in one
 * page/process (e.g. several svgedit instances open at once) would otherwise
 * see one drawing's background leak into another's via shared `storage`. These
 * keys are therefore excluded from `pref()`'s persistent-storage read/write;
 * they only ever live in `curPrefs`/`defaultPrefs` for the lifetime of the
 * editor instance that set them, and hosts that want a per-document background
 * persist it themselves (see `Editor#setBackground`'s `recordUndo` param).
 */
export const SESSION_ONLY_PREFS = new Set(['bkgd_color', 'bkgd_url', 'bkgd_gradient'])

/** The settings a host passes to `setConfig` / `init`; unknown keys are kept (extensions read their own). */
export interface EditorConfig {
  canvasName: string
  canvas_expansion: number
  initFill: { color: string, opacity: number }
  initStroke: { width: number, color: string, opacity: number }
  text: { stroke_width: number, font_size: number, font_family: string }
  initOpacity: number
  initTool: string
  exportWindowType: string
  wireframe: boolean
  showlayers: boolean
  no_save_warning: boolean
  imgPath: string
  extPath: string
  dimensions: [number, number]
  gridSnapping: boolean
  wireframeSnapping: boolean
  /** the snap engine's options (core/snap-settings.ts); each persisted as its `snap_*` preference */
  snapTolerance: number
  snapPoints: boolean
  snapEdges: boolean
  snapSpacing: boolean
  snapGuides: boolean
  snapPaths: boolean
  snapLabels: boolean
  snapAngles: import('@svgedit/svgcanvas/core/snap-settings.ts').AngleSet
  snapLastLocation: boolean
  pixelSnapping: boolean
  pixelSnapDraw: boolean
  pixelSnapMove: boolean
  pixelSnapScale: boolean
  alignBounds: 'visual' | 'geometric'
  gridColor: string
  baseUnit: string
  snappingStep: number
  showRulers: boolean
  hideTabletToggle: boolean
  hideTitle: boolean
  docsBaseUrl: string
  dynamicOutput: boolean
  noDefaultExtensions: boolean
  disabledFeatures: string[]
  showGrid: boolean
  gridShape: string
  avoidClientSide: boolean
  avoidClientSideDownload: boolean
  avoidClientSideOpen: boolean
  layerView: boolean
  pencilStabilization: number
  pencilFidelity: number
  /** How many undo steps are kept (0: all) and about how much memory they may take (MB, 0: no limit); mirrors the prefs */
  historySteps: number
  historyMemoryMB: number
  userDataAdapter: import('./userDataAdapter.ts').UserDataAdapter | null
  extensions?: string[]
  [key: string]: unknown
}

/** Preferences persisted per user (localStorage or the host adapter). */
export type EditorPrefs = Record<string, string | number | boolean>

/**
 * @class configObj
 */
export default class ConfigObj {
  defaultPrefs: EditorPrefs
  defaultConfig: EditorConfig
  curPrefs: Partial<EditorPrefs>
  defaultExtensions: string[]
  curConfig: EditorConfig
  editor: EditorInstance

  /** Whether the preferences dialog is open (the editor sets it). */ preferences: boolean

  constructor (editor: EditorInstance) {
    /**
      * Preferences.
      * @interface module:SVGEditor.Prefs
      * @property {string} [lang="en"] Two-letter language code. This fork ships English only (see `src/editor/locale/`); non-English codes fall back to "en" via `locale.js`.
      * @property {string} [bkgd_color="#FFF"] Color hex for canvas background color. Defaults to white.
      * @property {string} [bkgd_url=""] Background raster image URL. This image will fill the background of the document; useful for tracing purposes.
      * @property {"embed"|"ref"} [img_save="embed"] Defines whether included raster images should be saved as Data URIs when possible, or as URL references. Settable in the Document Properties dialog.
      * @property {boolean} [save_notice_done=false] Used to track alert status
      * @property {boolean} [export_notice_done=false] Used to track alert status
      * @todo `save_notice_done` and `export_notice_done` should be changed to flags rather than preferences
    */
    this.defaultPrefs = {
      // EDITOR OPTIONS (DIALOG)
      /**
        * Default to "en" if locale.js detection does not detect another language.
        */
      lang: 'en',
      /**
        * Will default to 's' if the window height is smaller than the minimum
        * height and 'm' otherwise.
        */
      bkgd_color: '#FFF',
      bkgd_url: '',
      bkgd_gradient: '',
      /** UI color theme: 'light' | 'dark' */
      theme: 'light',
      /** UI shell: 'desktop' | 'tablet' | 'mobile' (see uiMode.ts). `setConfig` still takes the legacy boolean `tabletMode` */
      uiMode: 'desktop',
      /** The action bar's settings (actionBarModel.ts `ActionBarSettings` as JSON): on, favorites shown, the suggestions taken off it; '' = the defaults */
      action_bar: '',
      /** The Properties panel's section folds the user chose (panelSections.ts `Folds` as JSON: section key → folded); '' = the defaults */
      panel_folds: '',
      side_panel: '',
      /** The rulers and the display unit the Preferences dialog set (mirror `curConfig.showRulers` / `baseUnit`); '' = never chosen, so the config's (a host's) holds */
      show_rulers: '',
      base_unit: '',
      /** Drag a numeric field's label to change its value (seSpinInput.js); a stored 'false' turns it off */
      scrub_numeric_fields: true,
      /** Enter in a text being edited adds a new row (Escape or a click outside finishes); a stored 'false' makes Enter finish it and Shift+Enter add the row */
      text_enter_newline: false,
      /** The hint line under the canvas (toolHints.ts); a stored 'false' turns it off */
      tool_hints: true,
      /** Colour distance (OKLab, black to white = 100) within which "Select same" fill / stroke match; 0 = exact */
      select_same_tolerance: 0,
      /** Pencil stabilisation, 0-95 (%): how much the pen trails the pointer to damp tremor (mirrors `curConfig.pencilStabilization`, 0-0.95) */
      pencil_stabilization: 30,
      /** Pencil fidelity, 0.5-10 screen pixels (user units at 100% zoom): the most the committed curve may stray from the stroke (mirrors `curConfig.pencilFidelity`) */
      pencil_fidelity: 2,
      /** Undo steps kept, 0 keeps them all (mirrors `curConfig.historySteps`); the oldest go first, the last 8 always stay */
      history_steps: 500,
      /** About how much memory the undo steps may take, in MB, 0 for no limit (mirrors `curConfig.historyMemoryMB`) */
      history_memory_mb: 192,
      /** Which objects a rubber band takes: 'touch', 'enclose' or 'direction' (mirrors `curConfig.marqueeMode`; the Select tool's options bar sets it) */
      marquee_mode: 'touch',
      /** The Pen and the Curvature tool edit the selected path on a click (add / delete / move a point); a stored 'false' turns it off (mirrors `curConfig.penAutoEdit`) */
      pen_auto_edit: true,
      /** The Pen shows a handle's length and angle while one is pulled; a stored 'false' turns it off (mirrors `curConfig.penReadout`) */
      pen_readout: true,
      /** The Curvature tool shows the curve to the pointer between clicks; a stored 'false' turns it off (its options bar's Rubber band) */
      curvature_rubber_band: true,
      // DOCUMENT PROPERTIES (DIALOG)
      img_save: 'embed',
      // ALERT NOTICES
      // Only shows in UI as far as alert notices, but useful to remember, so keeping as pref
      save_notice_done: false,
      export_notice_done: false,
      // GRID (persisted mirror of the curConfig grid settings; see seedGridConfigFromPrefs)
      grid_show: false,
      grid_snapping: false,
      grid_color: '#000',
      grid_snapping_step: 10,
      grid_shape: 'square',
      // SMART SNAPPING master switch ('on' | 'off'); a host passes it to `setConfig` to decide how each editor starts
      smart_snapping: 'on',
      // SNAPPING (persisted mirror of the curConfig snap options; see seedSnapConfigFromPrefs)
      snap_tolerance: 8,
      snap_points: true,
      snap_edges: true,
      snap_spacing: true,
      snap_guides: true,
      snap_paths: false,
      snap_labels: true,
      snap_angles: '90-45',
      snap_last_location: false,
      pixel_snapping: false,
      pixel_snap_draw: true,
      pixel_snap_move: true,
      pixel_snap_scale: true,
      align_bounds: 'visual'
    }
    /**
      * @tutorial ConfigOptions
      * @interface module:SVGEditor.Config
      * @property {string} [canvasName="default"] Used to namespace storage provided via `ext-storage.js`; you can use this if you wish to have multiple independent instances of SVG Edit on the same domain
      * @property {boolean} [no_save_warning=false] If `true`, prevents the warning dialog box from appearing when closing/reloading the page. Mostly useful for testing.
      * @property {string} [imgPath="images/"] The path where the SVG icons are located, with trailing slash.
      * @property {boolean} [noDefaultExtensions=false] If set to `true`, prohibits automatic inclusion of default extensions (though "extensions" can still be used to add back any desired default extensions along with any other extensions).
      *   This can only be meaningfully used before `init()`.
      * @property {boolean} [avoidClientSide=false] DEPRECATED (use `avoidClientSideDownload` instead); Used by `ext-server_opensave.js`; set to `true` if you wish to always save to server and not only as fallback when client support is lacking
      * @property {boolean} [avoidClientSideDownload=false] Used by `ext-server_opensave.js`; set to `true` if you wish to always save to server and not only as fallback when client support is lacking
      * @property {boolean} [avoidClientSideOpen=false] Used by `ext-server_opensave.js`; set to `true` if you wish to always open from the server and not only as fallback when FileReader client support is lacking
      * @property {string[]} [extensions=[]] Extensions to load on startup. Use an array in `setConfig`. Extension names must begin with "ext-".
      *   Note that as of version 2.7, paths containing "/", "\", or ":", are disallowed for security reasons.
      *   Although previous versions of this list would entirely override the default list, as of version 2.7, the defaults will always be added to this explicit list unless the configuration `noDefaultExtensions` is included.
      *   See {@link module:SVGEditor~defaultExtensions}.
      * @property {string[]} [disabledFeatures=[]] Built-in features to leave out, by name with or without the `ext-` prefix (`['opensave', 'ext-grid']`). Applies on top of the default list, so a host that wants everything except a few names lists only those, and new built-in tools reach it without a change. Also removes the names from an explicit `extensions` list. Can only be meaningfully set before `init()`.
      * @property {number} [canvas_expansion=3] The minimum area visible outside the canvas, as a multiple of the image dimensions. The larger the number, the more one can scroll outside the canvas.
      * @property {PlainObject} [initFill] Init fill properties
      * @property {string} [initFill.color="FFFFFF"] The initial fill color. Must be a hex code string. Defaults to solid white.
      * @property {number} [initFill.opacity=1] The initial fill opacity. Must be a number between 0 and 1
      * @property {PlainObject} [initStroke] Init stroke properties
      * @property {number} [initStroke.width=5] The initial stroke width. Must be a positive number.
      * @property {string} [initStroke.color="000000"] The initial stroke color. Must be a hex code. Defaults to solid black.
      * @property {number} [initStroke.opacity=1] The initial stroke opacity. Must be a number between 0 and 1.
      * @property {PlainObject} text Text style properties
      * @property {number} [text.stroke_width=0] Text stroke width
      * @property {number} [text.font_size=24] Text font size
      * @property {string} [text.font_family="serif"] Text font family
      * @property {number} [initOpacity=1] Initial opacity (multiplied by 100)
      * @property {module:SVGEditor.XYDimensions} [dimensions=[640, 480]] The default width/height of a new document. Use an array in `setConfig` (e.g., `[800, 600]`).
      * @property {boolean} [gridSnapping=false] Enable snap to grid by default. Set in Editor Options.
      * @property {string} [gridColor="#000"] Accepts hex, e.g., '#000'. Set in Editor Options. Defaults to black.
      * @property {string} [baseUnit="px"] Set in Editor Options.
      * @property {number} [snappingStep=10] Set the default grid snapping value. Set in Editor Options.
      * @property {boolean} [showRulers=true] Initial state of ruler display (v2.6). Set in Editor Options.
      * @property {string} [initTool="select"] The initially selected tool. Must be either the ID of the button for the tool, or the ID without `tool_` prefix (e.g., "select").
      * @property {boolean} [wireframe=false] Start in wireframe mode
      * @property {boolean} [showlayers=false] Open the layers side-panel by default.
      * @property {"new"|"same"} [exportWindowType="new"] Can be "new" or "same" to indicate whether new windows will be generated for each export;
      *   the `window.name` of the export window is namespaced based on the `canvasName` (and incremented if "new" is selected as the type). Introduced 2.8.
      * @property {boolean} [showGrid=false] Set by `ext-grid.js`; determines whether or not to show the grid by default
      * @property {boolean} [show_outside_canvas=true] Defines whether or not elements outside the canvas should be visible. Set and used in `svgcanvas.js`.
      * @property {boolean} [selectNew=true] If true, will replace the selection with the current element and automatically select element objects (when not in "path" mode) after they are created, showing their grips (v2.6).
      * @property {boolean} [layerView=false] Set for 'ext-layer_view.js'; determines whether or not only current layer is shown by default
      *   Set and used in `svgcanvas.js` (`mouseUp`).
      * @property {?module:SVGEditor.UserDataAdapter} [userDataAdapter=null] Optional host storage adapter for persisting user customizations
      *   (custom palette colors, the saved shape library, and custom hotkey bindings) outside the editor's own `localStorage`. When `null`, all fall back to `localStorage`
      *   (keys `svg-edit-custom-palette`, `svg-edit-user-shapes`, `svg-edit-hotkeys`). Reads are synchronous; writes are called with the full current state on every edit
      *   and may be persisted asynchronously by the host. Registered once during `init()`; see `userDataAdapter.js`. Shape:
      *   `{ getPalette(): object, setPalette(overrides: object): void, getUserShapes(): {categories, shapes}, setUserShapes(store): void, getHotkeys(): object, setHotkeys(overrides: object): void }`.
     */
    const defaultExtPath = (() => {
      if (typeof document === 'undefined' || !document.baseURI) return './extensions'
      const url = new URL('./extensions/', document.baseURI).toString()
      return url.endsWith('/') ? url.slice(0, -1) : url
    })()

    this.defaultConfig = {
      canvasName: 'default',
      canvas_expansion: 3,
      initFill: {
        color: 'FFFFFF', // solid white
        opacity: 1
      },
      initStroke: {
        width: 5,
        color: '000000', // solid black
        opacity: 1
      },
      text: {
        stroke_width: 0,
        font_size: 24,
        font_family: 'Serif'
      },
      initOpacity: 1,
      initTool: 'select',
      exportWindowType: 'new', // 'same' (todo: also support 'download')
      wireframe: false,
      showlayers: false,
      no_save_warning: false,
      // PATH CONFIGURATION
      imgPath: './images',
      // Resolve relative to current base URI so deployments outside dist/editor still find extensions.
      extPath: defaultExtPath,
      // DOCUMENT PROPERTIES
      // Change the following to a preference (already in the Document Properties dialog)?
      dimensions: [640, 480],
      // EDITOR OPTIONS
      // Change the following to preferences (already in the Editor Options dialog)?
      gridSnapping: false,
      snapTolerance: 8,
      snapPoints: true,
      snapEdges: true,
      snapSpacing: true,
      snapGuides: true,
      snapPaths: false,
      snapLabels: true,
      snapAngles: '90-45',
      snapLastLocation: false,
      pixelSnapping: false,
      pixelSnapDraw: true,
      pixelSnapMove: true,
      pixelSnapScale: true,
      alignBounds: 'visual',
      wireframeSnapping: false, // Synced at runtime by clickWireframe; snap to canvas proportion lines while wireframe is on
      gridColor: '#000',
      baseUnit: 'px',
      snappingStep: 10,
      showRulers: false,
      hideTabletToggle: false, // Hide the main menu's "Tablet mode" / "Mobile mode" toggles; for hosts that choose the UI mode themselves via `uiMode`
      hideTitle: false, // Hide the drawing-name (e.g. "untitled.svg") panel in the top bar; useful when the host UI already shows the filename
      docsBaseUrl: 'https://idanariav.github.io/svgedit/', // User docs site: Command Search's "read the docs" and the panel sections' "?" buttons open `<docsBaseUrl><page>`; '' turns docs links off

      // SOURCE OUTPUT BEHAVIOR
      dynamicOutput: false,
      // EXTENSION CONFIGURATION
      noDefaultExtensions: false, // can only be meaningfully set before `init()`
      disabledFeatures: [], // built-in `ext-*` names (prefix optional) to leave out; can only be meaningfully set before `init()`
      // EXTENSION-RELATED (GRID)
      showGrid: false, // Set by ext-grid.js
      gridShape: 'square', // 'square' | 'isometric' | 'triangle' | 'perspective1' | 'perspective2'. Set via the grid settings popover.
      // EXTENSION (CLIENT VS. SERVER SAVING/OPENING)
      avoidClientSide: false, // Deprecated in favor of `avoidClientSideDownload`
      avoidClientSideDownload: false,
      avoidClientSideOpen: false,
      layerView: false,
      // PENCIL TOOL
      // EMA low-pass factor applied to raw pointer coords while drawing with
      // the freehand pencil (0 = off/raw input, closer to 1 = more lag/smoothing).
      pencilStabilization: 0.3,
      // How far (screen px) the committed pencil curve may stray from the drawn stroke; sharp turns of
      // the pen stay corners. The rest of the pencil's settings are preferences (`pencilTool.ts`).
      pencilFidelity: 2,
      // UNDO HISTORY (prefs `history_steps`, `history_memory_mb`; core/history-entry.ts)
      historySteps: 500,
      historyMemoryMB: 192,
      // SELECT TOOL
      // Which objects a rubber band takes (pref `marquee_mode`): 'touch', 'enclose' or 'direction' (core/hit.ts).
      marqueeMode: 'touch',
      // PEN TOOL
      // A click on the selected path adds / deletes an anchor; only `false` turns it off (pref `pen_auto_edit`).
      penAutoEdit: true,
      // The handle length / angle label while the Pen pulls a handle; only `false` turns it off (pref `pen_readout`).
      penReadout: true,
      // USER DATA PERSISTENCE
      userDataAdapter: null // Optional host storage adapter for custom palette + user shapes; see userDataAdapter.js. Falls back to localStorage when null.
    }

    this.curPrefs = {}
    // Note: The difference between Prefs and Config is that Prefs
    //   can be changed in the UI and are stored in the browser,
    //   while config cannot
    /** @name module:SVGEditor~defaultExtensions */
    this.defaultExtensions = [
      'ext-connector',
      'ext-grid',
      'ext-proportion-markers',
      'ext-frame-labels',
      'ext-smart-guides',
      'ext-ruler-guides',
      'ext-curvature-comb',
      'ext-corner-radius',
      'ext-repeat',
      'ext-mirror',
      'ext-taper',
      'ext-segment',
      'ext-text-path',
      'ext-shape-builder',
      'ext-markers',
      'ext-panning',
      'ext-brush',
      'ext-shapes',
      'ext-polystar',
      'ext-shape-family',
      'ext-cutter',
      'ext-scissors',
      'ext-shaper',
      'ext-smooth-tool',
      'ext-width-tool',
      'ext-distort-tool',
      'ext-rotate3d-tool',
      'ext-gradient-tool',
      'ext-corner-tool',
      'ext-art-brush',
      'ext-blend',
      'ext-curvature',
      'ext-puppet-warp',
      'ext-opensave',
      'ext-layer_view',
      'ext-shadow',
      'ext-live-effects',
      'ext-outline',
      'ext-glow',
      'ext-path-edit',
      'ext-color-shift',
      'ext-recolor',
      'ext-layout-ops',
      'ext-fonts',
      'ext-eyedropper',
      'ext-measure',
      'ext-magic-wand'
    ]
    this.curConfig = {
      // We do not put on defaultConfig to simplify object copying
      //   procedures (we obtain instead from defaultExtensions)
      extensions: []
    } as Partial<EditorConfig> as EditorConfig
    this.editor = editor
  }

  /** @function setupCurPrefs */
  setupCurPrefs (): void {
    const curPrefs = { ...this.defaultPrefs, ...this.curPrefs } // Now safe to merge with priority for curPrefs in the event any are already set
    // Export updated prefs
    this.curPrefs = curPrefs
  }

  /** Sets up current config based on defaults. */
  setupCurConfig (): void {
    const curConfig = { ...this.defaultConfig, ...this.curConfig } // Now safe to merge with priority for curConfig in the event any are already set

    // Now deal with extensions and other array config
    const asked = curConfig.extensions ?? []
    curConfig.extensions = [...new Set(curConfig.noDefaultExtensions ? asked : [...this.defaultExtensions, ...asked])]
    if (curConfig.disabledFeatures?.length) {
      const off = new Set(curConfig.disabledFeatures.map((name: string) => (name.startsWith('ext-') ? name : `ext-${name}`)))
      curConfig.extensions = (curConfig.extensions ?? []).filter((name: string) => !off.has(name))
    }
    // Export updated config
    this.curConfig = curConfig
  }

  /**
    * Sets `configObj.defaultPrefs` based on previously persisted storage.
    *  This will not override `setConfig` configuration (unless initial user
    *  overriding is explicitly permitted there via `allowInitialUserOverride`).
    * @function module:SVGEditor.loadContentAndPrefs
   */
  loadContentAndPrefs (): void {
    const { storage } = this.editor
    if (!storage) {
      return
    }

    // LOAD PREFS
    Object.keys(this.defaultPrefs).forEach((key) => {
      if (SESSION_ONLY_PREFS.has(key)) { return }
      const storeKey = 'svg-edit-' + key
      const val = storage.getItem(storeKey)
      if (val) {
        this.defaultPrefs[key] = String(val) // Convert to string for FF (.value fails in Webkit)
      }
    })
    // `uiMode` replaced the boolean `tabletMode` pref: a saved tablet choice from before carries over.
    if (!storage.getItem('svg-edit-uiMode') && storage.getItem('svg-edit-tabletMode') === 'true') {
      this.defaultPrefs.uiMode = 'tablet'
    }
  }

  /**
  * Allows setting of preferences or configuration (including extensions).
  * @function module:SVGEditor.setConfig
 * @param opts The preferences or configuration (including extensions). See the tutorial on {@tutorial ConfigOptions} for info on config and preferences.
 * @param cfgCfg Describes configuration which applies to the
particular batch of supplied options; `allowInitialUserOverride` (default `false`): set to true if you wish
to let previously stored preferences (and the user) override the value
you supply as the default; note that it will be too late if you make
such calls in extension code because preference storage will already
have been read.
   */
  setConfig (opts: Partial<EditorConfig> & Record<string, unknown>, cfgCfg: { allowInitialUserOverride?: boolean } = {}): void {
    /** @param val See {@link module :SVGEditor.Config} or {@link module :SVGEditor.Prefs} */
    const extendOrAdd = (cfgObj: Record<string, unknown>, key: string, val: unknown): void => {
      if (cfgObj[key] && typeof cfgObj[key] === 'object' && !Array.isArray(cfgObj[key])) {
        cfgObj[key] = mergeDeep(cfgObj[key] as object, val as object)
      } else {
        cfgObj[key] = val
      }
    }
    Object.entries(opts).forEach(([optKey, optVal]) => {
      // The legacy boolean `tabletMode` is an alias of `uiMode` (hosts still pass it).
      const key = optKey === 'tabletMode' ? 'uiMode' : optKey
      const val = optKey === 'tabletMode' ? toUiMode(optVal) : optVal
      // Only allow prefs defined in configObj.defaultPrefs or...
      // Membership test (`key in`), not truthiness: prefs whose default is falsy
      // (e.g. `scrub_numeric_fields: false`, `bkgd_url: ''`) must still be settable here.
      if (key in this.defaultPrefs) {
        if (cfgCfg.allowInitialUserOverride === true) {
          this.defaultPrefs[key] = val as string | number | boolean
        } else {
          // mayBeEmpty=true so an explicit falsy value (false/'') is written
          // rather than treated as a getter (see pref()).
          this.pref(key, val as string | number | boolean, true)
        }
      } else if (key === 'extensions') {
        this.curConfig[key] = (this.curConfig[key] as string[]).concat(val as string[]) // We will handle any dupes later
      // Only allow other configObj.curConfig if defined in configObj.defaultConfig
      } else if ({}.hasOwnProperty.call(this.defaultConfig, key)) {
        // Potentially overwriting of previously set config
        if ({}.hasOwnProperty.call(this.curConfig, key)) {
          extendOrAdd(this.curConfig, key, val)
        } else if (cfgCfg.allowInitialUserOverride === true) {
          extendOrAdd(this.defaultConfig, key, val)
        } else if (this.defaultConfig[key] && typeof this.defaultConfig[key] === 'object' && !Array.isArray(this.defaultConfig[key])) {
          this.curConfig[key] = {}
          this.curConfig[key] = mergeDeep(this.curConfig[key] as object, val as object)
        } else {
          this.curConfig[key] = val
        }
      }
    })
    // The canvas keeps its own copy of the config (made when it was built): a change after start-up must reach it too.
    this.editor.svgCanvas?.setConfig(this.curConfig)
  }

  /**
  * Store and retrieve preferences. With only a key it reads the preference (the stored one, else the default); with a
  * value it stores it (an empty value is ignored unless `mayBeEmpty` is set, and then reads, as before).
  * @overload
  * @param {string} key The preference name to be read
  * @returns {string}
  */
  /**
  * @overload
  * @param {string} key The preference name to be set
  * @param {string|boolean|number} val The value
  * @param {boolean} [mayBeEmpty] If value may be falsey.
  * @returns {void}
  * @todo Review whether any remaining existing direct references to
  *  getting `curPrefs` can be changed to use `svgEditor.configObj.pref()` getting to ensure
  *  `defaultPrefs` fallback (also for sake of `allowInitialUserOverride`);
  *  specifically, `bkgd_color` could be changed so that the pref dialog has a
  *  button to auto-calculate background, but otherwise uses `svgEditor.configObj.pref()` to
  *  be able to get default prefs or overridable settings
  */
  pref (key: string): string
  pref (key: string, val: string | boolean | number | undefined, mayBeEmpty?: boolean): void
  pref (key: string, val?: string | boolean | number, mayBeEmpty?: boolean): string | void {
    if (mayBeEmpty || val) {
      this.curPrefs[key] = val
      if (!SESSION_ONLY_PREFS.has(key)) {
        this.editor.storage?.setItem('svg-edit-' + key, String(val))
      }
      return undefined
    }
    if (key in this.curPrefs) return this.curPrefs[key] as string
    if (key in this.defaultPrefs) return this.defaultPrefs[key] as string
    // A pref with no default entry (an extension's own setting) is not among those loadContentAndPrefs reads at start-up.
    if (SESSION_ONLY_PREFS.has(key)) return undefined
    return this.editor.storage?.getItem('svg-edit-' + key) ?? undefined
  }

  /** @function load load Config */
  load (): void {
    this.setupCurConfig()
    this.loadContentAndPrefs()
    this.setupCurPrefs()
    this.seedGridConfigFromPrefs()
    this.seedSnapConfigFromPrefs()
    this.seedPencilConfigFromPrefs()
    this.seedHistoryConfigFromPrefs()
    this.seedPenConfigFromPrefs()
    this.seedSelectConfigFromPrefs()
    this.seedRulerConfigFromPrefs()
  }

  /** Copy the stored ruler and unit choices into `curConfig`; one never chosen keeps the config's value. */
  seedRulerConfigFromPrefs (): void {
    const rulers = String(this.pref('show_rulers') ?? '')
    if (rulers) this.curConfig.showRulers = rulers === 'true'
    const unit = String(this.pref('base_unit') ?? '')
    if (unit) this.curConfig.baseUnit = unit
  }

  /**
   * Copy the persisted `grid_*` preferences (loaded from storage as strings)
   * into their runtime `curConfig` counterparts, coercing types. The grid
   * settings are read at runtime from `curConfig` (by `ext-grid` and the
   * snapping helpers), but persisted through the consent-gated prefs storage.
   */
  seedGridConfigFromPrefs (): void {
    const asBool = (v: string | boolean | void) => v === true || v === 'true'
    this.curConfig.showGrid = asBool(this.pref('grid_show'))
    this.curConfig.gridSnapping = asBool(this.pref('grid_snapping'))
    this.curConfig.gridColor = this.pref('grid_color') || this.curConfig.gridColor
    const step = parseFloat(this.pref('grid_snapping_step'))
    if (Number.isFinite(step) && step > 0) this.curConfig.snappingStep = step
    this.curConfig.gridShape = this.pref('grid_shape') || this.curConfig.gridShape
  }

  /**
   * Copy the persisted `snap_*` / `pixel_snap*` preferences (strings from storage) into the `curConfig` options the snap
   * engine reads (core/snap-settings.ts), coercing types. A missing or unusable value keeps the default.
   */
  seedSnapConfigFromPrefs (): void {
    const bool = (key: string, dflt: boolean): boolean => {
      const v = this.pref(key) as string | boolean | undefined
      return v === undefined || v === '' ? dflt : v === true || v === 'true'
    }
    const tol = parseFloat(this.pref('snap_tolerance'))
    if (Number.isFinite(tol) && tol > 0) this.curConfig.snapTolerance = tol
    this.curConfig.snapPoints = bool('snap_points', true)
    this.curConfig.snapEdges = bool('snap_edges', true)
    this.curConfig.snapSpacing = bool('snap_spacing', true)
    this.curConfig.snapGuides = bool('snap_guides', true)
    this.curConfig.snapPaths = bool('snap_paths', false)
    this.curConfig.snapLabels = bool('snap_labels', true)
    const angles = this.pref('snap_angles')
    this.curConfig.snapAngles = isAngleSet(angles) ? angles : this.curConfig.snapAngles
    this.curConfig.snapLastLocation = bool('snap_last_location', false)
    this.curConfig.pixelSnapping = bool('pixel_snapping', false)
    this.curConfig.pixelSnapDraw = bool('pixel_snap_draw', true)
    this.curConfig.pixelSnapMove = bool('pixel_snap_move', true)
    this.curConfig.pixelSnapScale = bool('pixel_snap_scale', true)
    this.curConfig.alignBounds = this.pref('align_bounds') === 'geometric' ? 'geometric' : 'visual'
  }

  /**
   * Copy the persisted pencil preferences (percent and user units, as strings from storage) into the
   * `curConfig` values the pencil reads (a 0-0.95 factor and user units). A missing or unusable value keeps the default.
   */
  seedPencilConfigFromPrefs (): void {
    const stabilization = parseFloat(this.pref('pencil_stabilization'))
    if (Number.isFinite(stabilization)) this.curConfig.pencilStabilization = Math.min(95, Math.max(0, stabilization)) / 100
    const fidelity = parseFloat(this.pref('pencil_fidelity'))
    if (Number.isFinite(fidelity)) this.curConfig.pencilFidelity = Math.min(10, Math.max(0.5, fidelity))
  }

  /** Copy the stored undo limits into `curConfig`; a missing or unusable value keeps the default (0 means no limit). */
  seedHistoryConfigFromPrefs (): void {
    const steps = parseInt(String(this.pref('history_steps')), 10)
    if (Number.isFinite(steps) && steps >= 0) this.curConfig.historySteps = Math.min(100000, steps)
    const memory = parseFloat(String(this.pref('history_memory_mb')))
    if (Number.isFinite(memory) && memory >= 0) this.curConfig.historyMemoryMB = Math.min(65536, memory)
  }

  /** Copy the stored rubber-band rule into `curConfig`; anything but a known mode is touching. */
  seedSelectConfigFromPrefs (): void {
    const mode = String(this.pref('marquee_mode'))
    this.curConfig.marqueeMode = mode === 'enclose' || mode === 'direction' ? mode : 'touch'
  }

  /** Copy the stored Pen switches into `curConfig`: auto add / delete and the handle readout are on unless the preference is `false`. */
  seedPenConfigFromPrefs (): void {
    this.curConfig.penAutoEdit = String(this.pref('pen_auto_edit')) !== 'false'
    this.curConfig.penReadout = String(this.pref('pen_readout')) !== 'false'
  }
}
