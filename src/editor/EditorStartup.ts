// EditorStartup.ts — Async `init()` sequence: config → i18n → DOM → SvgCanvas → panels → extensions
import {
  putLocale
} from './locale.ts'
import { addSelectedToShapeLibrary } from './addToShapeLibrary.ts'
import { initToolShortcutBadges } from './toolShortcutBadges.ts'
import { initActionBar, type ActionBar } from './actionBar.ts'
import { initToolHints, type ToolHints } from './toolHints.ts'
import { initSelectTool } from './selectTool.ts'
import { initLassoTool } from './lassoTool.ts'
import { initPencilTool } from './pencilTool.ts'
import { initContextBreadcrumb, type ContextBreadcrumb } from './contextBreadcrumb.ts'
import { initTooltips } from './tooltips.ts'
import { setUserDataAdapter } from './userDataAdapter.ts'
import editorTemplate from './templates/editorTemplate.html'
import SvgCanvas from '@svgedit/svgcanvas'
import Rulers from './Rulers.ts'
import { applyTheme } from './themeUtil.ts'
import { applyUiMode } from './uiMode.ts'
import { cursorForMode } from './toolCursors.ts'
import { getExtension } from './extensions/extensionRegistry.ts'
import { setActiveEditor, ownsInput, deepActiveElement, pageTextSelectedOutside, registerEditorRoot } from './domScope.ts'
import { createPasteFallbackArmer } from './pasteFallbackArmer.ts'
import { classifyClipboardText } from './pasteClipboardText.ts'
import { NEW_LAYER_OPTION_VALUE } from './panels/RightPanel.ts'
import { refreshToolOptions } from './panels/toolOptionsBar.ts'
import { eventKey } from './Hotkeys.ts'
// svgedit.css `@import`s tablet.css and mobile.css, so this single inline import carries all three.
import svgeditCss from './svgedit.css?inline'
import { error as logError, warn as logWarn } from '@svgedit/svgcanvas/common/logger.ts'
import type { IdLookup, IdRequire } from '@svgedit/svgcanvas/core/dom-utils.ts'
import type { DocumentChangedDetail } from '@svgedit/svgcanvas/core/document-changes.ts'
import { addSectionHelpButtons } from './featureHelp.ts'

/** @fires module:svgcanvas.SvgCanvas#event:svgEditorReady */
const readySignal = (): void => {
  // let the opener know SVG Edit is ready (now that config is set up)
  const w = window.opener || window.parent
  if (w) {
    try {
      /**
         * Triggered on a containing `document` (of `window.opener`
         * or `window.parent`) when the editor is loaded.
         * @event module:SVGEditor#event:svgEditorReadyEvent
         * @type {Event}
         * @property {true} bubbles
         * @property {true} cancelable
         */
      /** @name module:SVGthis.svgEditorReadyEvent */
      const svgEditorReadyEvent: unknown = new w.CustomEvent('svgEditorReady', {
        bubbles: true,
        cancelable: true
      })
      w.document.documentElement.dispatchEvent(svgEditorReadyEvent)
    } catch (e) {
      logWarn('svgedit: failed to dispatch svgEditorReady on opener/parent (likely cross-origin)', e, 'EditorStartup')
    }
  }
}

/**
 * Inject the editor stylesheet (inlined into the bundle) into the document head
 * once. Replaces the former `<link href="svgedit.css">` so the editor needs no
 * runtime CSS file. Idempotent.
 */
const injectSvgeditStyles = (): void => {
  if (document.querySelector('style[data-svgedit-css]')) return
  const styleEl = document.createElement('style')
  styleEl.setAttribute('data-svgedit-css', '')
  styleEl.textContent = svgeditCss
  document.head.append(styleEl)
}

const { scopedId, scopedReq, scopedQa, scopedQq } = SvgCanvas

/**
 *
 */
class EditorStartup {
  listenerAbort: AbortController
  activate: () => void
  $id: IdLookup
  $req: IdRequire
  $qa: (sel: string) => Element[]
  $qq: (sel: string) => Element | null

  // Members the `Editor` subclass creates in its constructor, declared here so the startup code that uses them is typed.
  configObj: import('./ConfigObj.ts').default
  leftPanel: import('./panels/LeftPanel.ts').default
  topPanel: import('./panels/TopPanel.ts').default
  bottomPanel: import('./panels/BottomPanel.ts').default
  rightPanel: import('./panels/RightPanel.ts').default
  tabletShell: import('./panels/TabletShell.ts').default
  mobileShell: import('./panels/MobileShell.ts').default
  mainMenu: import('./MainMenu.ts').default
  hotkeys: import('./Hotkeys.ts').default
  goodLangs: string[]
  // Seams the built-in extensions fill in when they load (undefined otherwise).
  shadowApi: { read(el: Element | null): import('./classLibrary.ts').ClassPreset['shadow'] | null, apply(el: Element, spec: unknown): void } | undefined
  outlineApi: { read(el: Element | null): import('./classLibrary.ts').ClassPreset['outline'] | null, apply(el: Element, spec: unknown): void } | undefined
  glowApi: { read(el: Element | null): import('./classLibrary.ts').ClassPreset['glow'] | null, apply(el: Element, spec: unknown): void } | undefined
  armShapeInsert: ((detail?: import('./extensions/ext-shapes/ext-shapes.ts').ShapeInsertDetail, target?: Element) => void) | undefined
  fxFilter: ReturnType<typeof import('./extensions/fx-filter.ts').createFxComposer> | undefined
  updateGrid: ((zoom?: number) => void) | undefined
  updateProportionMarkers: (() => void) | undefined
  exportWindowCt: number | undefined
  i18next: import('i18next').i18n
  // Members `init()` creates (a field is set once the editor is up; nothing reads them before).
  /** The canvas; created by `init()`. */ svgCanvas: SvgCanvas
  /** The scrolling area around the canvas. */ workarea: HTMLDivElement
  /** The `.svg_editor` root the template adds to the container. */ $svgEditor: HTMLElement
  /** The element the editor is mounted in. */ $container: HTMLElement
  /** The canvas right-click menu. */ canvMenu: HTMLElement
  /** The window an export opens. */ exportWindow: Window | null
  /** The one selected element, `null` for none or several. */ selectedElement: Element | null
  /** Several elements are selected. */ multiselected: boolean
  storage: Storage | undefined
  rulers: Rulers
  /** What a tool says is under the pointer (see `cursorForMode`). */ cursorHint: string | null
  pasteHandler: ((e: ClipboardEvent) => void) | null
  pasteFallbackArmer: ReturnType<typeof createPasteFallbackArmer> | null
  applyClipboardText: (text: string | undefined) => boolean
  /** when this editor last saw its own Cmd/Ctrl+C or X keydown (performance.now()); see onNativeCopy */
  clipboardKeyAt = -Infinity
  /** Read-only viewing (the mobile shell's view state): commands outside `VIEW_ONLY_COMMANDS` refuse and paste is ignored */ viewOnly = false
  setPanning: (active: boolean) => void
  toolShortcutBadges: ReturnType<typeof initToolShortcutBadges> | undefined
  /** the next-step actions under the selection (actionBar.ts) */
  actionBar: ActionBar | undefined
  /** the hint line: how the current tool is used (toolHints.ts) */
  toolHints: ToolHints | undefined
  /** the group breadcrumb over the canvas (contextBreadcrumb.ts) */
  contextCrumb: ContextBreadcrumb | undefined
  topShortcutBadges: ReturnType<typeof initToolShortcutBadges> | undefined
  enableToolCancel: boolean
  /** 'toolbars' while a toolbar field has focus, 'canvas' after */ uiContext: string
  defaultImageURL: string
  modeEvent: unknown
  /** Messages sent before the extensions finished loading. */ messageQueue: unknown[]
  extensionsAdded: boolean
  showSaveWarning: boolean

  /** @param div the editor's container */
  constructor (div?: HTMLElement | null) {
    this.extensionsAdded = false
    this.messageQueue = []
    // Document/window-level listeners this editor registers (modeChange, key
    // handling, resize, …) are all wired through this controller's signal so
    // destroy() can tear them down in one shot. Without it, every torn-down
    // editor (each drawing open / markdown↔drawing toggle / file switch in a
    // tab) leaks its listeners onto document/window, and they keep firing on a
    // dead instance — e.g. modeListener hitting `this.workarea.style` after the
    // workarea is gone. See Editor.destroy().
    this.listenerAbort = new AbortController()
    const container = div ?? document.getElementById('svg_editor')
    if (!container) throw new Error('svgedit: no container element (#svg_editor) to mount the editor in')
    this.$container = container
    // Mark this container so web components / dialogs nested under it can resolve
    // their owning editor via closestRoot() (see domScope.js).
    this.$container.setAttribute('data-svgedit-root', '')
    // The constructor runs on the base class; every holder of the editor wants the `Editor` this becomes.
    const editor = (this as unknown) as EditorInstance
    registerEditorRoot(this.$container, editor)
    // Make the container itself focusable (script-only, not tab-reachable) so
    // `activate()` below can move real DOM focus into it. Canvas clicks (e.g.
    // on an SVG shape) don't focus anything on their own, so without this,
    // `document.activeElement` would stay wherever it was — leaving
    // isActiveEditor()'s live-focus check (domScope.js) with nothing to go on
    // for the most common interaction. Respect a tabindex the host already set.
    if (!this.$container.hasAttribute('tabindex')) this.$container.setAttribute('tabindex', '-1')
    // Become the "active" editor on any interaction, so document-level keyboard
    // shortcut / paste handlers (registered by every mounted editor) only fire
    // for the focused one (see domScope.js, Editor.setKeyHandlers, pasteHandler).
    // Also repoint the `window.svgEditor` global at this instance: it is set once
    // per editor in the constructor, so it otherwise points at the *last*
    // constructed editor, not the focused one. The ~55 components/dialogs that
    // read the global (e.g. se-class-select.applyClass) would then operate on the
    // wrong (or a destroyed) canvas — querying its empty selection and silently
    // no-op'ing — which makes editing the focused drawing feel "locked" whenever
    // a second drawing has ever been opened in the document. Repointing on every
    // interaction keeps the global tracking the drawing the user is actually in.
    const activate = () => {
      setActiveEditor(editor)
      window.svgEditor = editor
      // Move live focus into this container so isActiveEditor()'s live-focus
      // check (domScope.js) can identify this editor even when the click
      // landed on a non-focusable canvas child (e.g. an SVG shape).
      this.$container.focus?.({ preventScroll: true })
    }
    this.$container.addEventListener('pointerdown', () => {
      // A press in the drawing takes the page's selection with it, as a press anywhere else does (the canvas prevents
      // the browser's own). Left in a note beside the drawing, it would aim the next paste at that note.
      const selection = document.getSelection()
      if (selection?.anchorNode && !this.$container.contains(selection.anchorNode)) selection.removeAllRanges()
      activate()
    }, true)
    // Only track — do NOT call container.focus() here. focusin fires *after*
    // a descendant (an input, a dialog control) already has real focus; the
    // live-focus check already resolves that back to this container, so
    // re-focusing the container would immediately steal focus away from the
    // element the user just clicked into, making it impossible to type or
    // double-click-select text in any field.
    this.$container.addEventListener('focusin', () => {
      setActiveEditor(editor)
      window.svgEditor = editor
    }, true)
    // Exposed so a host that mounts several editors outside a single browser
    // tab (e.g. one editor per pane in a multi-pane app) can mark this editor
    // active on its own pane-focus event, without waiting for a pointerdown/
    // focusin to land inside $container first (switching panes without also
    // clicking the canvas would otherwise leave the previous editor "active",
    // so shortcuts/paste keep targeting the drawing the host just left).
    this.activate = activate
    // Resolve element lookups within this editor's own container so multiple
    // editors mounted in the same document don't collide on the fixed element
    // IDs baked into the template (svgcanvas, workarea, the se-* dialogs, …).
    // Methods read these off `this`; nested callbacks capture them lexically.
    this.$id = scopedId(this.$container)
    this.$req = scopedReq(this.$container)
    this.$qa = scopedQa(this.$container)
    this.$qq = scopedQq(this.$container)
  }

  /**
  * Auto-run after a Promise microtask.
  * @function module:SVGthis.init
  * (`this` is the subclass): `init()` calls the members it defines (`selectedChanged`, `updateCanvas`, …)
   */
  async init (this: EditorInstance): Promise<void> {
    const { $id, $req } = this // container-scoped lookup (see constructor)
    // Register the optional host storage adapter before any component is
    // constructed (the editor template below instantiates <se-palette> and the
    // shape library, which read user data on creation). Falls back to
    // localStorage when no adapter was configured.
    setUserDataAdapter(this.configObj.curConfig.userDataAdapter)
    injectSvgeditStyles()
    if ('localStorage' in window) {
      this.storage = window.localStorage
    }
    this.configObj.load()
    const { i18next } = await putLocale(this.configObj.pref('lang'), this.goodLangs)
    this.i18next = i18next
    await import('./components/index.ts')
    await import('./dialogs/index.ts')
    try {
      // add editor components to the DOM
      const template = document.createElement('template')
      template.innerHTML = editorTemplate
      this.$container.append(template.content.cloneNode(true))
      this.$svgEditor = (this.$container.querySelector('.svg_editor') as HTMLElement)
      // Apply saved theme + UI mode before any rendering
      applyTheme(this.configObj.pref('theme') || 'light', this.$svgEditor)
      applyUiMode(this.configObj.pref('uiMode'), this.$svgEditor)
      initTooltips(this.$container, this.$svgEditor, this.listenerAbort.signal)
      // allow to prepare the dom without display
      this.$svgEditor.style.visibility = 'hidden'
      this.workarea = $req('workarea')
      // Image props dialog added to DOM
      const newSeImgPropDialog = document.createElement('se-img-prop-dialog')
      newSeImgPropDialog.setAttribute('id', 'se-img-prop')
      this.$container.append(newSeImgPropDialog)
      newSeImgPropDialog.init(this.i18next)
      // editor prefences dialoag added to DOM
      const newSeEditPrefsDialog = document.createElement('se-edit-prefs-dialog')
      newSeEditPrefsDialog.setAttribute('id', 'se-edit-prefs')
      this.$container.append(newSeEditPrefsDialog)
      newSeEditPrefsDialog.init(this.i18next)
      // canvas menu added to DOM
      const dialogBox = document.createElement('se-cmenu_canvas-dialog')
      dialogBox.setAttribute('id', 'se-cmenu_canvas')
      this.$container.append(dialogBox)
      dialogBox.init(this.i18next)
      // alertDialog added to DOM
      const alertBox = document.createElement('se-alert-dialog')
      alertBox.setAttribute('id', 'se-alert-dialog')
      this.$container.append(alertBox)
      // on-brand text prompt dialog (replaces native window.prompt)
      const textPromptBox = document.createElement('se-text-prompt-dialog')
      textPromptBox.setAttribute('id', 'se-text-prompt-dialog')
      this.$container.append(textPromptBox)
      textPromptBox.init(this.i18next)
      // Export dialog added to DOM
      const exportDialog = document.createElement('se-export-dialog')
      exportDialog.setAttribute('id', 'se-export-dialog')
      this.$container.append(exportDialog)
      exportDialog.init(this.i18next)

      const imageImportDialog = document.createElement('se-image-import-dialog')
      imageImportDialog.setAttribute('id', 'se-image-import-dialog')
      this.$container.append(imageImportDialog)
      imageImportDialog.init(this.i18next)

      // Image-trace ("Convert to editable SVG") options dialog
      const traceDialog = document.createElement('se-trace-dialog')
      traceDialog.setAttribute('id', 'se-trace-dialog')
      this.$container.append(traceDialog)
      traceDialog.init(this.i18next)

      // Hotkey Manager dialog added to DOM
      const hotkeyDialog = document.createElement('se-hotkey-dialog')
      hotkeyDialog.setAttribute('id', 'se-hotkey-dialog')
      this.$container.append(hotkeyDialog)
      hotkeyDialog.init(this.i18next)
      // Favorites manager dialog added to DOM
      const favoritesDialog = document.createElement('se-favorites-dialog')
      favoritesDialog.setAttribute('id', 'se-favorites-dialog')
      this.$container.append(favoritesDialog)
      favoritesDialog.init(this.i18next)
      // Command Search popup added to DOM
      const commandSearchDialog = document.createElement('se-command-search-dialog')
      commandSearchDialog.setAttribute('id', 'se-command-search-dialog')
      this.$container.append(commandSearchDialog)
      commandSearchDialog.init(this.i18next)
    } catch (err) {
      logError('Failed to init command search dialog', err, 'EditorStartup')
    }

    /**
    * @name module:SVGthis.canvas
    * @type {module:svgcanvas.SvgCanvas}
    */
    this.svgCanvas = new SvgCanvas(
      $req('svgcanvas'),
      this.configObj.curConfig,
      this.$container // scope canvas element lookups to this editor's container
    )

    // The path editor's grips are hover-explained (core has no locale: the translated texts are handed in).
    this.svgCanvas.setPathGripTitles({
      node: this.i18next.t('ui.pathNodeTooltip'),
      ctrl: this.i18next.t('ui.pathCtrlPtTooltip')
    })

    // once svgCanvas is init - adding listener to the changes of the current mode
    this.modeEvent = this.svgCanvas.modeEvent
    document.addEventListener('modeChange', (evt) => this.modeListener(evt), { signal: this.listenerAbort.signal })

    /** if true - selected tool can be cancelled with Esc key
     * disables on dragging (mousedown) to avoid changing mode in the middle of drawing
    */
    this.enableToolCancel = true

    // Each panel is initialized in isolation so one panel's init failure
    // (e.g. a stale DOM id after a template refactor) doesn't abort the
    // remaining panels, the svgCanvas event bindings, and extension loading
    // that all follow later in this method.
    const initPanel = (label: string, fn: () => void) => {
      try {
        fn()
      } catch (err) {
        logError(`Panel failed to init: ${label}; `, err, 'EditorStartup')
      }
    }
    // before the extensions: their tools give the hint line their hints as they register
    initPanel('toolHints', () => { this.toolHints = initToolHints(this as unknown as EditorInstance) })
    initPanel('contextBreadcrumb', () => { this.contextCrumb = initContextBreadcrumb(this as unknown as EditorInstance) })
    initPanel('selectTool', () => initSelectTool(this as unknown as EditorInstance))
    initPanel('leftPanel', () => this.leftPanel.init())
    initPanel('lassoTool', () => initLassoTool(this as unknown as EditorInstance))
    initPanel('pencilTool', () => initPencilTool(this as unknown as EditorInstance))
    initPanel('bottomPanel', () => this.bottomPanel.init())
    initPanel('rightPanel', () => this.rightPanel.init())
    initPanel('topPanel', () => this.topPanel.init())
    initPanel('mainMenu', () => this.mainMenu.init())
    initPanel('tabletShell', () => this.tabletShell.init())
    initPanel('mobileShell', () => this.mobileShell.init())

    const { undoMgr } = this.svgCanvas
    this.canvMenu = $req('se-cmenu_canvas')
    this.exportWindow = null
    this.defaultImageURL = `${this.configObj.curConfig.imgPath}/logo.svg`
    const zoomInIcon = 'crosshair'
    const zoomOutIcon = 'crosshair'
    this.uiContext = 'toolbars'

    // For external openers
    readySignal()

    this.rulers = new Rulers(this)

    this.rightPanel.populateLayers()
    this.selectedElement = null
    this.multiselected = false

    // bind the selected event to our function that handles updates to the UI
    this.svgCanvas.bind('selected', this.selectedChanged.bind(this))
    this.svgCanvas.bind('transition', this.elementTransition.bind(this))
    this.svgCanvas.bind('changed', this.elementChanged.bind(this))
    // Unsaved work is a change to the drawing, announced once from the history (core/document-changes.ts), not every
    // `changed` call: a click or a drag that went nowhere leaves nothing to warn about.
    this.svgCanvas.bind('documentChanged', (_win, detail: DocumentChangedDetail) => {
      this.showSaveWarning = true
      // the panels follow the drawing whatever path the change took, an edit that never called `changed` included
      this.elementChanged(window, detail.elems, { announced: true })
    })
    this.svgCanvas.bind('elementInserted', this.elementInserted.bind(this))
    this.svgCanvas.bind('exported', this.exportHandler.bind(this))
    this.svgCanvas.bind('contentRemoved', this.contentRemoved.bind(this))
    this.svgCanvas.bind('zoomed', this.zoomChanged.bind(this))
    // A tool says what is under the pointer (a pen end to carry on, a width point): its cursor follows.
    this.svgCanvas.bind('cursorHint', (_win, hint: string | null) => {
      this.cursorHint = hint
      this.setCursorStyle(this.svgCanvas.getMode())
    })
    // A very large drawing outgrew the snapping budgets: the deepest art is not a snap target (core/snap-targets.ts).
    this.svgCanvas.bind('snapTruncated', () => this.toolHints?.notice(this.i18next.t('hints.snap_truncated')))
    this.svgCanvas.bind('zoomDone', this.zoomDone.bind(this))
    this.svgCanvas.bind(
      'updateCanvas',
      /** @listens module:svgcanvas.SvgCanvas#event:updateCanvas */
      (_win: Window, { center, newCtr }: { center?: boolean, newCtr?: { x: number, y: number } }): void => {
        this.updateCanvas(center, newCtr)
      }
    )
    this.svgCanvas.bind('contextset', this.contextChanged.bind(this))
    this.svgCanvas.bind('extension_added', this.extAdded.bind(this))

    this.svgCanvas.bind('afterClear', this.afterClear.bind(this))

    this.svgCanvas.textActions.setInputElem(($id('text') as HTMLTextAreaElement))

    const bkgdColor = this.configObj.pref('bkgd_color')
    if (bkgdColor === 'gradient') {
      const gradXml = this.configObj.pref('bkgd_gradient')
      let gradElem = null
      if (gradXml) {
        try {
          gradElem = new DOMParser().parseFromString(gradXml, 'image/svg+xml').documentElement
        } catch (_) { /* fall through — gradient lost, background resets to default */ }
      }
      this.setBackground('gradient', '', gradElem || undefined)
    } else {
      this.setBackground(bkgdColor, this.configObj.pref('bkgd_url'))
    }

    // update resolution option with actual resolution
    const res: { w: number | string, h: number | string } = { ...this.svgCanvas.getResolution() }
    if (this.configObj.curConfig.baseUnit !== 'px') {
      res.w = this.svgCanvas.convertUnit(res.w as number) + this.configObj.curConfig.baseUnit
      res.h = this.svgCanvas.convertUnit(res.h as number) + this.configObj.curConfig.baseUnit
    }
    $req('se-img-prop').setAttribute('dialog', 'close')
    $req('se-img-prop').setAttribute('title', String(this.svgCanvas.getDocumentTitle()))
    $req('se-img-prop').setAttribute('width', String(res.w))
    $req('se-img-prop').setAttribute('height', String(res.h))
    $req('se-img-prop').setAttribute('save', this.configObj.pref('img_save'))

    // Lose focus for select elements when changed (Allows keyboard shortcuts to work better)
    const selElements = this.$qa('select') // container-scoped (see constructor)
    Array.from(selElements).forEach(function (element) {
      element.addEventListener('change', function (evt) {
        ;(evt.currentTarget as HTMLElement).blur()
      })
    })

    // fired when user wants to move elements to another layer
    $req('selLayerNames').addEventListener('change', (evt) => {
      const destLayer = (evt as CustomEvent).detail.value
      if (destLayer === NEW_LAYER_OPTION_VALUE) {
        this.rightPanel.moveSelectedToNewLayer()
        return
      }
      if (destLayer) {
        this.svgCanvas.moveSelectedToLayer(this.svgCanvas.getElement(destLayer) as Element)
        this.svgCanvas.clearSelection()
        this.rightPanel.populateLayers()
      }
    })
    $req('tool_font_family').addEventListener('change', (evt) => {
      this.svgCanvas.setFontFamily((evt as CustomEvent).detail.value)
    })

    $req('seg_type').addEventListener('change', (evt) => {
      this.svgCanvas.setSegType((evt as CustomEvent).detail.value)
    })

    /** @param eventNames space-separated */
    const addListenerMulti = (element: EventTarget, eventNames: string, listener: EventListener, options: boolean | AddEventListenerOptions = false) => {
      eventNames.split(' ').forEach((eventName) => element.addEventListener(eventName, listener, options))
    }

    addListenerMulti($req('text'), 'keyup input', (evt) => {
      this.svgCanvas.setTextContent((evt.currentTarget as HTMLTextAreaElement).value)
    })

    // By default Shift+Enter inserts a new row (the textarea's own behaviour) and plain Enter commits the text and
    // exits edit mode (no newline inserted). With the preference `text_enter_newline` it is the other way round: Enter
    // inserts the row and Shift+Enter commits. Escape finishes editing either way.
    $req('text').addEventListener('keydown', (evt) => {
      const enterAddsRow = String(this.configObj.pref('text_enter_newline')) === 'true'
      if (evt.key === 'Escape') {
        evt.preventDefault()
        evt.stopPropagation()
        this.svgCanvas.textActions.toSelectMode(true)
      } else if (evt.key === 'Enter' && evt.shiftKey === enterAddsRow && !evt.isComposing) {
        evt.preventDefault()
        this.svgCanvas.textActions.toSelectMode(true)
      } else if ((evt.key === 'ArrowUp' || evt.key === 'ArrowDown') && !evt.altKey && !evt.metaKey && !evt.ctrlKey) {
        // area text wraps where the edit buffer cannot see: move by drawn row
        if (this.svgCanvas.textActions.verticalMove(evt.key === 'ArrowUp' ? -1 : 1, evt.shiftKey)) evt.preventDefault()
      } else if ((evt.key === 'Home' || evt.key === 'End') && !evt.altKey && !evt.metaKey && !evt.ctrlKey) {
        if (this.svgCanvas.textActions.lineEdge(evt.key === 'Home' ? 'start' : 'end', evt.shiftKey)) evt.preventDefault()
      }
    })

    $req('link_url').addEventListener('change', (evt) => {
      if ((evt.currentTarget as HTMLInputElement).value.length) {
        this.svgCanvas.setLinkURL((evt.currentTarget as HTMLInputElement).value)
      } else {
        this.svgCanvas.removeHyperlink()
      }
    })

    $req('g_title').addEventListener('change', (evt) => {
      this.svgCanvas.setGroupTitle((evt.currentTarget as HTMLInputElement).value)
    })

    // Frame name reuses the <title>-child mechanism (setGroupTitle works on any
    // selected element, with undo). The name labels the frame in the export
    // region picker.
    $req('frame_name').addEventListener('change', (evt) => {
      this.svgCanvas.setGroupTitle((evt.currentTarget as HTMLInputElement).value)
    })

    let lastX = 0; let lastY = 0
    let panning = false; let keypan = false
    let previousMode = 'select'
    /** the Space-drag under way switched the tool to panning, so letting Space go switches it back */
    let spaceSwitched = false

    $req('svgcanvas').addEventListener('mouseup', (evt) => {
      if (panning === false) { return true }

      this.workarea.scrollLeft -= (evt.clientX - lastX)
      this.workarea.scrollTop -= (evt.clientY - lastY)

      lastX = evt.clientX
      lastY = evt.clientY

      if (evt.type === 'mouseup') { panning = false }
      return false
    })
    $req('svgcanvas').addEventListener('mousemove', (evt) => {
      if (panning === false) { return true }

      this.workarea.scrollLeft -= (evt.clientX - lastX)
      this.workarea.scrollTop -= (evt.clientY - lastY)

      lastX = evt.clientX
      lastY = evt.clientY

      if (evt.type === 'mouseup') { panning = false }
      return false
    })
    // Show the move cursor whenever a left-click at the pointer would move
    // something: over a selectable element (would be selected then moved) or
    // anywhere inside the current selection's bbox (bbox-drag). Only in select
    // mode while not already dragging/panning, so it never fights the
    // drawing/resize/rotate cursors.
    $req('svgcanvas').addEventListener('mousemove', (evt) => {
      const canv = this.svgCanvas
      if (panning || canv.gesture.spaceKey || canv.getStarted() || canv.getMode() !== 'select') { return }
      const svgRoot = canv.getSvgRoot()
      const target = canv.getMouseTarget(evt)
      let movable = target && target !== svgRoot &&
        target !== canv.selectorManager.selectorParentGroup
      // Over empty canvas: still movable if the pointer is inside the current
      // selection's bounding box (matches the bbox-drag behaviour in mouseDown).
      if (!movable) {
        const sel = canv.getSelectedElements().filter(Boolean)
        if (sel.length) {
          let l = Infinity; let t = Infinity; let r = -Infinity; let b = -Infinity
          for (const el of sel) {
            const rect = el.getBoundingClientRect()
            l = Math.min(l, rect.left); t = Math.min(t, rect.top)
            r = Math.max(r, rect.right); b = Math.max(b, rect.bottom)
          }
          movable = evt.clientX >= l && evt.clientX <= r &&
            evt.clientY >= t && evt.clientY <= b
        }
      }
      // The 'move' hint swaps in the select tool's move cursor (cursors/select_move_cursor.svg, see toolCursors.js).
      this.svgCanvas.setCursorHint(movable ? 'move' : null)
    })
    $req('svgcanvas').addEventListener('mousedown', (evt) => {
      this.enableToolCancel = false
      if (evt.button === 1 || keypan === true) {
        // prDefault to avoid firing of browser's panning on mousewheel
        evt.preventDefault()
        panning = true
        // a second drag under the same hold must not take panning for the tool to go back to
        if (!spaceSwitched) previousMode = this.svgCanvas.getMode()
        if (keypan) spaceSwitched = previousMode !== 'ext-panning'
        this.svgCanvas.setMode('ext-panning')
        this.workarea.style.cursor = 'grab'
        lastX = evt.clientX
        lastY = evt.clientY
        return false
      }
      return true
    })

    // Prevent the browser's native scroll/scaling on Ctrl/Cmd+wheel so the
    // svgcanvas zoom handler (DOMMouseScrollEvent) is the only effect.
    this.$container.addEventListener('wheel', (e) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault()
      }
    })

    window.addEventListener('mouseup', (evt) => {
      this.enableToolCancel = true
      if (evt.button === 1) {
        this.svgCanvas.setMode(previousMode ?? 'select')
      }
      panning = false
    }, { signal: this.listenerAbort.signal })

    // Allows quick change to the select mode while panning mode is active
    this.workarea.addEventListener('dblclick', (evt) => {
      if (this.svgCanvas.getMode() === 'ext-panning') {
        this.leftPanel.clickSelect()
      }
    })

    // ownsKeyEvent (domScope.js, part of ownsInput) replaces a bare `e.target.nodeName === 'BODY'`
    // check: once activate() (constructor) started focusing $container on every
    // pointerdown, e.target stopped being <body> after the first click, which
    // silently killed the Cmd/Ctrl+V paste-fallback armer below on hosts that
    // never dispatch a native `paste` event (e.g. Obsidian/Electron) — see
    // domScope.js's ownsKeyEvent doc for the full history.
    document.addEventListener('keydown', (e) => {
      if (!ownsInput(this, e.target)) return
      // A registered tool (core/tool-registry.js) sees the key first; Escape rolls its gesture back.
      if (this.svgCanvas.toolKeyDown?.(e)) {
        e.preventDefault()
        return
      }
      // Collect every extension's answer: without returnArray only the last
      // extension implementing keyDown is heard, silencing the others.
      if (this.svgCanvas.runExtensions('keyDown', { event: e }, true).some((r) => r?.preventDefault)) {
        e.preventDefault()
        return
      }
      if (e.code.toLowerCase() === 'space') {
        this.svgCanvas.gesture.spaceKey = keypan = true
        e.preventDefault()
      } else if ((e.key.toLowerCase() === 'shift') && (this.svgCanvas.getMode() === 'zoom')) {
        this.workarea.style.cursor = zoomOutIcon
        e.preventDefault()
      } else if ((e.metaKey || e.ctrlKey) && (eventKey(e) === 'c' || eventKey(e) === 'x')) {
        // the native copy / cut event that follows carries the shapes (see onNativeCopy below)
        this.clipboardKeyAt = performance.now()
      } else if ((e.metaKey || e.ctrlKey) && eventKey(e) === 'v') {
        // See pasteFallbackArmer.js: arms a fallback paste for hosts that never
        // deliver a native `paste` DOM event to a non-editable workarea.
        this.pasteFallbackArmer?.arm()
      }
    }, { signal: this.listenerAbort.signal })

    // Native clipboard paste (Ctrl/Cmd+V). This is the primary path for paste:
    // the system clipboard tells us whether the content is svgedit's own (an
    // internal copy mirrors its JSON onto the clipboard) or an external SVG
    // document (e.g. "Copy as SVG" from another editor like Excalidraw), which
    // is imported as real, editable elements. Remove any prior listener first so
    // re-initialising the editor does not stack handlers. See
    // pasteFallbackArmer.js for the fallback used when this event never fires.
    //
    // applyClipboardText() holds the side-effecting half of paste (classify,
    // then act); classifyClipboardText() (pasteClipboardText.js) holds the
    // pure parsing rule so the native handler below and the keydown fallback
    // (armed above) apply the exact same logic to whatever text they get.
    this.applyClipboardText = (text) => {
      if (this.viewOnly) return false
      const classified = classifyClipboardText(text)
      if (!classified || !text) return false
      if (classified.type === 'internal') {
        this.pasteInCenter(classified.data)
        return true
      }
      // external-svg
      // the paste (import, ungroup, centring) is one undo step
      const pasted = this.svgCanvas.transact('Paste SVG', () => {
        const el = this.svgCanvas.importSvgString(text)
        if (!el) return false
        // importSvgString places the document as a single non-editable <use>
        // referencing a <symbol> in <defs> — which looks like one opaque image
        // object on the canvas. Select it, then ungroup so the real shapes
        // (paths, text, …) become an editable group.
        this.svgCanvas.selectOnly([el])
        this.svgCanvas.ungroupSelectedElement()
        this.svgCanvas.alignSelectedElements('m', 'page')
        this.svgCanvas.alignSelectedElements('c', 'page')
        return true
      })
      if (pasted) this.topPanel.updateContextPanel()
      return true
    }
    if (this.pasteHandler) {
      document.removeEventListener('paste', this.pasteHandler)
    }
    if (!this.pasteFallbackArmer) {
      // Hosts that swallow the native `paste` DOM event (e.g. Obsidian's
      // Electron renderer, see pasteFallbackArmer.js) never give us
      // `e.clipboardData`, so recovering external content there means asking
      // the async Clipboard API directly. That read can be blocked by
      // permissions/host restrictions, in which case we fall back to the
      // old internal-only behavior (the same sessionStorage clipboard the
      // right-click "Paste" menu item uses).
      this.pasteFallbackArmer = createPasteFallbackArmer(async () => {
        let text: string | undefined
        try { text = await navigator.clipboard.readText() } catch { /* clipboard read blocked by host/permissions */ }
        this.svgCanvas.logDebugEvent?.('clipboard-paste', { via: 'fallback', kind: classifyClipboardText(text)?.type ?? 'stored' })
        // the paste command, as every paste source runs it (roadmap R10): the system clipboard's text, else the stored copy
        this.commands.tryRun('paste', { text }, 'keyboard')
      })
    }
    this.pasteHandler = (e) => {
      // A real native paste event arrived, so the keydown fallback above (armed
      // for Cmd/Ctrl+V) must stand down — otherwise it would fire again ~80ms
      // later and double-paste, or paste what was aimed somewhere else.
      this.pasteFallbackArmer?.disarm()
      // The paste is this drawing's when focus is in it, or when nothing is focused and the event was aimed at the page
      // itself: not at a note or the text selected in one beside the drawing.
      const focused = document.activeElement
      if (!ownsInput(this, this.$container.contains(focused) ? focused : e.target)) return
      // Let editable fields (inputs, text areas) keep their native paste. `e.target` is retargeted to the shadow host at
      // `document` (a dialog's field, e.g. the image dialog's URL input, would read as `se-image-import-dialog`), so take
      // the event's real origin.
      const t = e.composedPath()[0] as HTMLElement | null
      if (t && (t.isContentEditable || t.nodeName === 'INPUT' || t.nodeName === 'TEXTAREA')) return
      const text = e.clipboardData?.getData('image/svg+xml') || e.clipboardData?.getData('text/plain') || undefined
      // The system clipboard's text when the drawing can take it, else what this editor copied (a host's own copy can have
      // taken the shapes' JSON off the clipboard, or `writeText` was rejected): the paste command decides, as for every
      // paste source (roadmap R10). Nothing to paste leaves the event to the browser.
      const kind = classifyClipboardText(text)?.type ?? (!this.viewOnly && this.hasStoredClipboard() ? 'stored' : 'none')
      this.svgCanvas.logDebugEvent?.('clipboard-paste', { via: 'native', kind, types: Array.from(e.clipboardData?.types ?? []) })
      if (kind === 'none') return
      e.preventDefault()
      this.commands.tryRun('paste', { text }, 'keyboard')
    }
    document.addEventListener('paste', this.pasteHandler)

    // Native copy / cut (Cmd/Ctrl+C / X, or a host's Edit menu, which in Electron runs the browser's copy after the
    // keydown): when it is this drawing's, the clipboard gets the copied shapes, written synchronously on the event. Before,
    // only the async `writeText` in `copySelectedElements` did it, and the browser's own copy of whatever text happened to be
    // selected in the page could take the clipboard instead — so a paste in another drawing found no shapes.
    const onNativeCopy = (e: ClipboardEvent): void => {
      if (!e.clipboardData || !ownsInput(this, e.target)) return
      // this editor's own Cmd/Ctrl+C / X keydown just ran the copy / cut command (and a cut has already removed the selection)
      const fromKey = performance.now() - this.clipboardKeyAt < 1000
      this.clipboardKeyAt = -Infinity
      // text selected in the page outside the drawing (a note beside it) is what the user is copying
      if (pageTextSelectedOutside(this.$container)) return
      const hasSelection = this.svgCanvas.getSelectedElements().some(Boolean)
      if (e.type === 'copy') {
        if (!hasSelection) return // nothing selected: leave the browser's copy alone
        if (!fromKey) this.commands.tryRun('copy', {}, 'native-copy') // a host's menu Copy, not our hotkey
      } else if (!fromKey) {
        return // a menu Cut without our hotkey: the drawing was not cut, so there is nothing new to put on the clipboard
      }
      const data = this.storedClipboard()
      if (!data) return
      e.clipboardData.setData('text/plain', data)
      e.preventDefault()
      this.svgCanvas.logDebugEvent?.('clipboard-copy', { via: 'native', event: e.type, fromKey, bytes: data.length })
    }
    document.addEventListener('copy', onNativeCopy, { signal: this.listenerAbort.signal })
    document.addEventListener('cut', onNativeCopy, { signal: this.listenerAbort.signal })

    // Wheel navigation:
    //   plain wheel        → scroll the canvas up/down (native vertical scroll)
    //   Shift + wheel      → scroll the canvas left/right
    //   Ctrl/Cmd + wheel   → zoom in/out (handled by svgcanvas DOMMouseScrollEvent,
    //                         which zooms toward the pointer)
    this.workarea.addEventListener('wheel', (e) => {
      if (e.shiftKey && !e.ctrlKey && !e.metaKey) {
        e.preventDefault()
        this.workarea.scrollLeft += (e.deltaY || e.deltaX)
      }
      // plain wheel falls through to the browser's native vertical scroll
    }, { passive: false })

    // The browser undoes typed text in any field, focused or not (the Edit menu, a chord nothing is bound to). A field
    // rewound behind the user's back reports that old text and writes it onto the selection, so only the field being
    // typed in keeps its text history.
    this.$container.addEventListener('beforeinput', (e) => {
      if ((e as InputEvent).inputType.startsWith('history') && e.composedPath()[0] !== deepActiveElement()) e.preventDefault()
    }, { capture: true, signal: this.listenerAbort.signal })

    // Lets Space-pan go. A release that is never heard must not leave the hand on, so this does not ask where the key came
    // up, and losing the window ends the hold too (the key can go up in another one).
    const releaseSpace = (): void => {
      // A Space press an extension claimed in its keyDown hook (the shape-family
      // tools use it to move the shape being drawn) never armed pan, so there
      // is no tool to go back to; switching would end the drag in progress.
      this.svgCanvas.gesture.spaceKey = keypan = false
      if (spaceSwitched && this.svgCanvas.getMode() === 'ext-panning') this.svgCanvas.setMode(previousMode)
      spaceSwitched = false
    }
    document.addEventListener('keyup', (e) => {
      const owned = ownsInput(this, e.target)
      if (e.code.toLowerCase() === 'space') {
        if (keypan || owned) releaseSpace()
        if (owned) e.preventDefault()
      } else if (owned && (e.key.toLowerCase() === 'shift') && (this.svgCanvas.getMode() === 'zoom')) {
        this.workarea.style.cursor = zoomInIcon
        e.preventDefault()
      }
    }, { signal: this.listenerAbort.signal })
    window.addEventListener('blur', () => { if (keypan) releaseSpace() }, { signal: this.listenerAbort.signal })

    /** @function module:SVGthis.setPanning */
    this.setPanning = (active: boolean): void => {
      this.svgCanvas.gesture.spaceKey = keypan = active
    }
    let inp: HTMLElement | undefined
    const unfocus = (): void => {
      inp?.blur()
    }

    const liElems = this.$svgEditor.querySelectorAll('button, select, input:not(#text)')
    const self = this
    Array.prototype.forEach.call(liElems, function (el) {
      el.addEventListener('focus', (e: Event) => {
        inp = (e.currentTarget as HTMLElement)
        self.uiContext = 'toolbars'
        self.workarea.addEventListener('mousedown', unfocus)
      })
      el.addEventListener('blur', () => {
        self.uiContext = 'canvas'
        self.workarea.removeEventListener('mousedown', unfocus)
        // Go back to selecting text if in textedit mode
        if (self.svgCanvas.getMode() === 'textedit') {
          $req('text').focus()
        }
      })
    })
    // ref: https://stackoverflow.com/a/1038781
    function getWidth () {
      return Math.max(
        document.body.scrollWidth,
        document.documentElement.scrollWidth,
        document.body.offsetWidth,
        document.documentElement.offsetWidth,
        document.documentElement.clientWidth
      )
    }

    function getHeight () {
      return Math.max(
        document.body.scrollHeight,
        document.documentElement.scrollHeight,
        document.body.offsetHeight,
        document.documentElement.offsetHeight,
        document.documentElement.clientHeight
      )
    }
    const winWh = {
      width: getWidth(),
      height: getHeight()
    }

    window.addEventListener('resize', () => {
      Object.entries(winWh).forEach(([type, val]) => {
        const curval = (type === 'width') ? window.innerWidth - 15 : window.innerHeight
        this.workarea[('scroll' + (type === 'width' ? 'Left' : 'Top')) as 'scrollLeft' | 'scrollTop'] -= (curval - val) / 2
        winWh[type as 'width' | 'height'] = curval
      })
    }, { signal: this.listenerAbort.signal })

    this.workarea.addEventListener('scroll', () => {
      if (this.configObj.curConfig.showRulers) this.rulers.updateRulers()
    })

    $req('stroke_width').value = this.configObj.curConfig.initStroke.width
    $req('opacity').value = this.configObj.curConfig.initOpacity * 100
    const elements = document.getElementsByClassName('push_button')
    Array.from(elements).forEach(function (element) {
      element.addEventListener('mousedown', function (event) {
        if (!((event.currentTarget as Element)).classList.contains('disabled')) {
          ;(event.currentTarget as Element).classList.add('push_button_pressed')
          ;(event.currentTarget as Element).classList.remove('push_button')
        }
      })
      element.addEventListener('mouseout', function (event) {
        ;(event.currentTarget as Element).classList.add('push_button')
        ;(event.currentTarget as Element).classList.remove('push_button_pressed')
      })
      element.addEventListener('mouseup', function (event) {
        ;(event.currentTarget as Element).classList.add('push_button')
        ;(event.currentTarget as Element).classList.remove('push_button_pressed')
      })
    })

    this.rightPanel.populateLayers()

    const centerCanvas = () => {
      // this centers the canvas vertically in the this.workarea (horizontal handled in CSS)
      this.workarea.style.lineHeight = this.workarea.style.height
    }

    addListenerMulti(window, 'load resize', centerCanvas, { signal: this.listenerAbort.signal })

    // Prevent browser from erroneously repopulating fields
    const inputEles = this.$qa('input') // container-scoped (see constructor)
    Array.from(inputEles).forEach(function (inputEle) {
      inputEle.setAttribute('autocomplete', 'off')
    })
    const selectEles = this.$qa('select') // container-scoped (see constructor)
    Array.from(selectEles).forEach(function (inputEle) {
      inputEle.setAttribute('autocomplete', 'off')
    })

    $req('se-svg-editor-dialog').addEventListener('change', (evt) => {
      const e = evt as CustomEvent
      if (e?.detail?.copy === 'click') {
        this.cancelOverlays(e)
      } else if (e?.detail?.dialog === 'dynamic') {
        this.toggleDynamicOutput(e)
      } else if (e?.detail?.dialog === 'closed') {
        this.hideSourceEditor()
      } else {
        this.saveSourceEditor(e)
      }
    })
    $req('se-cmenu_canvas').addEventListener('change', (e) => {
      const action = (e as CustomEvent)?.detail?.trigger
      switch (action) {
        // the clipboard and delete run their commands, as the keys and the menus do (roadmap R10); Paste lands where the menu
        // was opened
        case 'delete':
          this.commands.tryRun('delete_selected', {}, 'context-menu')
          break
        case 'cut':
          this.commands.tryRun('cut', {}, 'context-menu')
          break
        case 'copy':
          this.commands.tryRun('copy', {}, 'context-menu')
          break
        case 'paste':
          this.commands.tryRun('paste', { at: 'pointer' }, 'context-menu')
          break
        case 'paste_in_place':
          this.commands.tryRun('paste_in_place', {}, 'context-menu')
          break
        case 'group':
        case 'group_elements':
          this.svgCanvas.groupSelectedElements()
          break
        case 'ungroup':
          this.svgCanvas.ungroupSelectedElement()
          break
        case 'move_front':
          this.svgCanvas.moveToTopSelectedElement()
          break
        case 'move_up':
          this.moveUpDownSelected('Up')
          break
        case 'move_down':
          this.moveUpDownSelected('Down')
          break
        case 'move_back':
          this.svgCanvas.moveToBottomSelectedElement()
          break
        case 'add_to_shape_library':
          this._addSelectedToShapeLibrary()
          break
      }
    })

    // Select given tool
    this.ready(() => {
      const preTool = $id(`tool_${this.configObj.curConfig.initTool}`)
      const regTool = $id(this.configObj.curConfig.initTool)
      const selectTool = $id('tool_select')
      const $editDialog = $req('se-edit-prefs')

      if (preTool) {
        preTool.click()
      } else if (regTool) {
        regTool.click()
      } else {
        selectTool?.click()
      }

      if (this.configObj.curConfig.wireframe) {
        $req('tool_wireframe').click()
      }

      if (this.configObj.curConfig.showRulers) {
        this.rulers.display(true)
      } else {
        this.rulers.display(false)
      }

      $editDialog.setAttribute('showrulers', this.configObj.curConfig.showRulers ? 'true' : 'false')

      if (this.configObj.curConfig.baseUnit) {
        $editDialog.setAttribute('baseunit', this.configObj.curConfig.baseUnit)
      }

      if (this.configObj.curConfig.dynamicOutput) {
        $editDialog.setAttribute('dynamicoutput', 'true')
      }
    })

    // zoom
    $req('zoom').value = (this.svgCanvas.getZoom() * 100).toFixed(1)
    this.canvMenu.setAttribute('disableallmenu', 'true')
    this.canvMenu.setAttribute('enablemenuitems', '#delete,#cut,#copy')

    this.enableOrDisableClipboard()

    window.addEventListener('storage', (e) => {
      if (e.key !== 'svgedit_clipboard') { return }

      this.enableOrDisableClipboard()
    }, { signal: this.listenerAbort.signal })

    // `storage` only fires in *other* tabs/windows, never the one that wrote
    // the key — so same-window instances need their own signal to re-check
    // Paste state after a copy/cut in a sibling instance (see copySelectedElements).
    document.addEventListener('svgedit:clipboardchange', () => {
      this.enableOrDisableClipboard()
    }, { signal: this.listenerAbort.signal })

    window.addEventListener('beforeunload', (e) => {
    // Suppress warning if page is empty
      if (undoMgr.getUndoStackSize() === 0) {
        this.showSaveWarning = false
      }

      // showSaveWarning is set to 'false' when the page is saved.
      if (!this.configObj.curConfig.no_save_warning && this.showSaveWarning) {
      // Browser already asks question about closing the page
        e.returnValue = this.i18next.t('notification.unsavedChanges') // Firefox needs this when beforeunload set by addEventListener (even though message is not used)
        return this.i18next.t('notification.unsavedChanges')
      }
      return true
    }, { signal: this.listenerAbort.signal })

    // Use HTML5 File API: http://www.w3.org/TR/FileAPI/
    // if browser has HTML5 File API support, then we will show the open menu item
    // and provide a file input to click. When that change event fires, it will
    // get the text contents of the file and send it to the canvas

    this.workarea.addEventListener('dragenter', this.onDragEnter)
    this.workarea.addEventListener('dragover', this.onDragOver)
    this.workarea.addEventListener('dragleave', this.onDragLeave)

    this.updateCanvas(true)
    // Load extensions
    this.extAndLocaleFunc()
    this.settleStartingDrawing()
    // run callbacks stored by this.ready
    await this.runCallbacks()
    // Signal readiness to same-document listeners (tests/debugging hooks)
    document.dispatchEvent(new CustomEvent('svgedit:ready', { detail: this }))
  }

  /** Handle "Add to Shape Library" context menu action (see addToShapeLibrary.js). */
  _addSelectedToShapeLibrary (): Promise<void> {
    return addSelectedToShapeLibrary(((this as unknown) as EditorInstance))
  }

  /**
   * @fires module:svgcanvas.SvgCanvas#event:ext_addLangData
   * @fires module:svgcanvas.SvgCanvas#event:ext_langReady
   * @fires module:svgcanvas.SvgCanvas#event:extensions_added
   */
  async extAndLocaleFunc (this: EditorInstance): Promise<void> {
    this.$svgEditor.style.visibility = 'visible'
    // Show the brand watermark on the initially-empty canvas.
    this.updateCanvasWatermark()
    try {
      // load standard extensions
      await Promise.all(
        (this.configObj.curConfig.extensions ?? []).map(async (extname: string) => {
          /**
           * @tutorial ExtensionDocs
           * @property {string} [name] Name of the extension. Used internally; no need for i18n. Defaults to extension name without beginning "ext-" or ending ".js".
           * @property {module:svgcanvas.ExtensionInitCallback} [init]
           */
          try {
            // Extensions are inlined into the bundle via extensionRegistry.js
            // (statically resolved), so no runtime fetch from extPath is needed.
            const imported = getExtension(extname) as { default?: { name?: string, init?: (editor: unknown) => unknown } } | undefined
            if (!imported) throw new Error(`Unknown extension: ${extname}`)
            if (!imported.default) throw new Error(`Extension ${extname} has no default export`)
            const { name = extname, init: initfn } = imported.default
            return this.addExtension(name, (initfn && (() => initfn(this))) as () => unknown, { langParam: 'en' }) /** @todo  change to current lng */
          } catch (err) {
            // Todo: Add config to alert any errors
            logError('Extension failed to load: ' + extname + '; ', err, 'EditorStartup')
            return undefined
          }
        })
      )
      this.svgCanvas.bind(
        'extensions_added',
        /** @listens module:SvgCanvas#event:extensions_added */
        (_win: Window, _data: unknown): void => {
          this.extensionsAdded = true
          this.setAll()
          // the key of each tool, drawn on its icon (all tools exist now; later ones are picked up by the observer)
          const toolColumn = this.$id('tools_left')
          if (toolColumn) this.toolShortcutBadges ??= initToolShortcutBadges(toolColumn, this.hotkeys)
          // the same for the top panel's buttons (frame, wireframe, node tools, clone, flip…)
          const topPanel = this.$id('tools_top')
          if (topPanel) this.topShortcutBadges ??= initToolShortcutBadges(topPanel, this.hotkeys)
          // the "?" docs button on each panel section a docs page covers (all sections exist now)
          addSectionHelpButtons(this as unknown as EditorInstance)
          // the actions under the selection (every command is registered now)
          this.actionBar ??= initActionBar(this as unknown as EditorInstance)
          this.toolHints?.refresh()
          // the extensions' sections are in the Properties panel now: fold them as the user left them
          this.rightPanel.sections?.sync()
          this.updateCanvas(true)
          this.settleStartingDrawing()

          this.messageQueue.forEach(
            /** @fires module:svgcanvas.SvgCanvas#event:message */
            (messageObj: unknown): void => {
              this.svgCanvas.call('message', messageObj)
            }
          )
        }
      )
      this.svgCanvas.call('extensions_added')
    } catch (err) {
      // Todo: Report errors through the UI
      logError('Failed to finish loading extensions', err, 'EditorStartup')
    }
  }

  /**
   * The drawing the editor starts with, as its startup bookkeeping left it (the viewBox, the first layer's id, what the
   * extensions add), is the reference for `documentChanged` and has nothing unsaved: that bookkeeping is no edit
   * (core/document-changes.ts). Only while nothing has been done: once a step is on the stack the drawing is the user's.
   */
  settleStartingDrawing (): void {
    if (this.svgCanvas.undoMgr.getUndoStackSize() !== 0) return
    this.svgCanvas.documentChanges?.reset()
    this.showSaveWarning = false
  }

  /** What this editor's copy put on its own clipboard (the shapes' JSON the menu's Paste reads), or null. */
  storedClipboard (): string | null {
    try {
      return sessionStorage.getItem(this.svgCanvas.getClipboardID())
    } catch {
      return null
    }
  }

  hasStoredClipboard (): boolean {
    return Boolean(this.storedClipboard())
  }

  /**
 * Listens to the mode change, listener is to be added on document
 * @param evt custom modeChange event
   */
  modeListener (evt: Event) {
    const { $id } = this // container-scoped lookup (see constructor)
    const mode = this.svgCanvas.getMode()

    this.setCursorStyle(mode)
    // The frame tool button lives in the top panel but acts like a drawing tool,
    // so keep its pressed state bound to the canvas mode (cleared when any other
    // tool is selected, by button/flyout/keyboard or the auto-return to select).
    const frameBtn = $id('tool_frame')
    if (frameBtn) frameBtn.pressed = mode === 'frame'
    this.topPanel.toggleImageCropMode(mode === 'imagecrop')
    refreshToolOptions(((this as unknown) as EditorInstance))
  }

  /** sets cursor styling for workarea depending on the current mode */
  setCursorStyle (mode: string) {
    // A torn-down editor whose listeners survived would reach here with no
    // workarea; bail rather than throw on `this.workarea.style` (defence in
    // depth — destroy() should already have removed those listeners).
    if (!this.workarea) return
    this.workarea.style.cursor = cursorForMode(mode, this.cursorHint)
  }

  /**
   * Listens for Esc key to be pressed to cancel active mode, sets mode to Select; in Select, ends a mask edit
   */
  cancelTool (this: EditorInstance) {
    const mode = this.svgCanvas.getMode()
    // Every tool exits to Select, except the modes that own their Escape (image crop
    // cancels its session) and text editing (the textarea has the keyboard).
    const keepModes = ['select', 'imagecrop', 'textedit']
    if (!keepModes.includes(mode)) {
      this.leftPanel.clickSelect()
    } else if (mode === 'select' && this.svgCanvas.clipMask.editedMask()) {
      // in Select, Escape leaves the mask being edited (core/mask-edit.ts)
      this.svgCanvas.clipMask.endMaskEdit()
    } else if (mode === 'select' && this.svgCanvas.drawInside.active()) {
      // and stops drawing inside a shape (core/draw-inside.ts)
      this.svgCanvas.drawInside.exit()
      this.topPanel.updateContextPanel()
    } else if (mode === 'select' && this.svgCanvas.getCurrentGroup()) {
      // and goes up one level out of an entered group (the breadcrumb's Exit)
      this.commands.run('object_exit_isolation')
    }
  }
}

export default EditorStartup
