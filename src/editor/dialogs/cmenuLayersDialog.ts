// cmenuLayersDialog.ts — `<se-cmenu-layers>` — right-click menu of the Layers panel
import cMenuLayersDialog from './cmenuLayersDialog.html'
import { contextMenuCss } from './contextMenu.css.js'
import { dismissContextMenu, positionContextMenu } from './positionContextMenu.ts'
import { closestRoot, ownerEditor } from '../domScope.ts'
import { syncDialogTheme } from '../themeUtil.ts'
import { $click } from '@svgedit/svgcanvas/core/dom-utils.ts'

const template = document.createElement('template')
const swatchCss = `
  .layer-colors { display: flex; gap: 4px; padding: 4px 8px; }
  .layer-colors a.swatch { display: inline-block; width: 14px; height: 14px; border-radius: 50%; padding: 0; line-height: 13px; text-align: center; font-size: 11px; border: 1px solid var(--chrome-border, #888); }
  .layer-colors a.swatch.none { background: transparent; color: var(--fg, inherit); }`
template.innerHTML = `<style>${contextMenuCss}</style><style>${swatchCss}</style>${cMenuLayersDialog}`
/**
 * @class SeCMenuLayerDialog
 */
export class SeCMenuLayerDialog extends HTMLElement {
  _shadowRoot: ShadowRoot
  source: string
  _workarea: HTMLElement | null | undefined
  _listeners: AbortController | undefined
  $dialog: HTMLUListElement
  $renameLink: HTMLAnchorElement
  $duplicateLink: HTMLAnchorElement
  $deleteLink: HTMLAnchorElement
  $mergeDownLink: HTMLAnchorElement
  $mergeAllLink: HTMLAnchorElement

  /**
    * @function constructor
    */
  constructor () {
    super()
    // create the shadowDom and insert the template
    this._shadowRoot = this.attachShadow({ mode: 'open' })
    this._shadowRoot.append(template.content.cloneNode(true))
    this.source = ''
    // Resolved in connectedCallback once attached (see domScope.js); the
    // element isn't in the DOM yet at construction time.
    this._workarea = undefined
    this.$dialog = (this._shadowRoot.querySelector('#cmenu_layers') as HTMLUListElement)
    this.$renameLink = (this._shadowRoot.querySelector('#se-layer-rename') as HTMLAnchorElement)
    this.$duplicateLink = (this._shadowRoot.querySelector('#se-dupe') as HTMLAnchorElement)
    this.$deleteLink = (this._shadowRoot.querySelector('#se-layer-delete') as HTMLAnchorElement)
    this.$mergeDownLink = (this._shadowRoot.querySelector('#se-merge-down') as HTMLAnchorElement)
    this.$mergeAllLink = (this._shadowRoot.querySelector('#se-merge-all') as HTMLAnchorElement)
  }

  /** @function init */
  init (i18next: import('i18next').i18n): void {
    this.setAttribute('layers-rename', i18next.t('layers.rename'))
    this.setAttribute('layers-dupe', i18next.t('layers.dupe'))
    this.setAttribute('layers-del', i18next.t('layers.del'))
    this.setAttribute('layers-merge_down', i18next.t('layers.merge_down'))
    this.setAttribute('layers-merge_all', i18next.t('layers.merge_all'))
    // Command items and colour swatches carry their locale key in the markup
    this._shadowRoot.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => {
      el.textContent = i18next.t(el.dataset.i18n as string)
    })
    this._shadowRoot.querySelectorAll<HTMLElement>('[data-i18n-title]').forEach((el) => {
      el.title = i18next.t(el.dataset.i18nTitle as string)
    })
  }

  /**
   * @function observedAttributes
 * @returns observed
   */
  static get observedAttributes (): string[] {
    return ['value', 'leftclick', 'layers-rename', 'layers-dupe', 'layers-del', 'layers-merge_down', 'layers-merge_all']
  }

  /** @function attributeChangedCallback */
  attributeChangedCallback (name: string, oldValue: string, newValue: string): void {
    if (oldValue === newValue) return
    switch (name) {
      case 'value':
        this.source = newValue
        // The DOM lookup is deferred to connectedCallback (the menu element may
        // not be attached yet, and a global getElementById would pick another
        // editor's element when several are open).
        if (this.isConnected && newValue !== '' && newValue !== undefined) {
          this._workarea = (closestRoot(this).querySelector(`[id="${CSS.escape(this.source)}"]`) as HTMLElement | null)
        }
        break
      case 'layers-rename':
        this.$renameLink.textContent = newValue
        break
      case 'layers-dupe':
        this.$duplicateLink.textContent = newValue
        break
      case 'layers-del':
        this.$deleteLink.textContent = newValue
        break
      case 'layers-merge_down':
        this.$mergeDownLink.textContent = newValue
        break
      case 'layers-merge_all':
        this.$mergeAllLink.textContent = newValue
        break
      default:
      // super.attributeChangedCallback(name, oldValue, newValue);
        break
    }
  }

  /** @function get */
  get value (): string | null {
    return this.getAttribute('value')
  }

  /** @function set */
  set value (value: string | number) {
    this.setAttribute('value', String(value))
  }

  /** @function get */
  get leftclick (): string | null {
    return this.getAttribute('leftclick')
  }

  /** @function set */
  set leftclick (value: string | number) {
    this.setAttribute('leftclick', String(value))
  }

  /**
   * Grey what would do nothing now, asked as the menu opens (VectorCraft enables each Layers menu row the same way,
   * crates/ui-egui/src/panels/layers/controls.rs). A command says so itself; the four older entries go by the layers.
   */
  _grey (): void {
    const editor = ownerEditor(this)
    if (!editor) return
    const drawing = editor.svgCanvas.getCurrentDrawing()
    const count = drawing.getNumLayers()
    const bottom = drawing.getCurrentLayerName() === drawing.getLayerName(0)
    const set = (link: HTMLAnchorElement, off: boolean) => link.parentElement?.classList.toggle('disabled', off)
    set(this.$deleteLink, count < 2)
    set(this.$mergeAllLink, count < 2)
    set(this.$mergeDownLink, bottom)
    this.$dialog.querySelectorAll<HTMLAnchorElement>('a[data-command]:not(.swatch)').forEach((link) => {
      set(link, editor.commands.isEnabled(link.dataset.command as string, link.dataset.params ? JSON.parse(link.dataset.params) : {}) !== true)
    })
  }

  disconnectedCallback (): void {
    this._listeners?.abort()
  }

  /** @function connectedCallback */
  connectedCallback (): void {
    const current = this
    // Now attached: resolve this editor's own elements (see domScope.js).
    if (this.source) {
      this._workarea = (closestRoot(this).querySelector(`[id="${CSS.escape(this.source)}"]`) as HTMLElement | null)
    }
    const onMenuOpenHandler = (e: MouseEvent) => {
      e.preventDefault()
      syncDialogTheme(current)
      current._grey()
      positionContextMenu(current.$dialog, e.clientX, e.clientY, -126)
    }
    this._listeners = new AbortController()
    dismissContextMenu(this, this.$dialog, this._listeners.signal)
    const onMenuClickHandler = (e: Event, action: string, id: string) => {
      const triggerEvent = new CustomEvent('change', {
        detail: {
          trigger: action,
          source: id
        }
      })
      this.dispatchEvent(triggerEvent)
      current.$dialog.style.display = 'none'
    }
    // a greyed row does nothing and leaves the menu open
    this.$dialog.addEventListener('click', (e) => {
      if ((e.target as Element).closest('li.disabled')) { e.stopPropagation(); e.preventDefault() }
    }, { capture: true, signal: this._listeners.signal })
    if (this._workarea !== undefined) {
      this._workarea?.addEventListener('contextmenu', onMenuOpenHandler)
      if (this.getAttribute('leftclick') === 'true') {
        if (this._workarea) $click(this._workarea, (onMenuOpenHandler as EventListener))
      }
    }
    $click(this.$renameLink, (evt) => onMenuClickHandler(evt, 'rename', this.source))
    $click(this.$duplicateLink, (evt) => onMenuClickHandler(evt, 'dupe', this.source))
    $click(this.$deleteLink, (evt) => onMenuClickHandler(evt, 'delete', this.source))
    $click(this.$mergeDownLink, (evt) => onMenuClickHandler(evt, 'merge_down', this.source))
    $click(this.$mergeAllLink, (evt) => onMenuClickHandler(evt, 'merge_all', this.source))
    // The batch layer commands (layerCommands.ts): an entry names a registry command (and, for a colour swatch, its params)
    this.$dialog.querySelectorAll<HTMLAnchorElement>('a[data-command]').forEach((link) => {
      $click(link, (evt) => {
        this.dispatchEvent(new CustomEvent('change', {
          detail: { trigger: 'command', command: link.dataset.command, params: link.dataset.params ? JSON.parse(link.dataset.params) : {}, source: this.source }
        }))
        this.$dialog.style.display = 'none'
        evt.preventDefault()
      })
    })
  }
}

// Register
customElements.define('se-cmenu-layers', SeCMenuLayerDialog)
