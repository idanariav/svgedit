// SePlainAlertDialog.ts — Native-`<dialog>` choice-prompt base class (`se-plain-alert-dialog`) — renders light-DOM content + one button per `choices` entry, resolves via `whenClosed()`
import { syncDialogTheme } from '../themeUtil.ts'
import { dialogSkin } from './dialogSkin.css.js'

const template = document.createElement('template')
template.innerHTML = `
  <style>
    ${dialogSkin('dialog')}
    dialog {
      width: 340px;
      max-width: 92vw;
    }
    #se-content-alert {
      max-height: 40vh;
      min-height: 48px;
      overflow: auto;
      text-align: left;
      line-height: 1.45;
    }
    #choiceButtonContainer {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
      margin-top: 16px;
    }
  </style>
  <dialog>
    <div id="se-content-alert">
      <slot></slot>
    </div>
    <div id="choiceButtonContainer"></div>
  </dialog>
`

/**
 * @class SePlainAlertDialog
 * A single-question modal: shows the host element's light-DOM content and a
 * row of choice buttons (one per string in `choices`), resolving via
 * `whenClosed()` to `{ choice }` — the clicked button's label or the choice
 * matching a pressed first-letter key, and no choice when it is dismissed
 * (Escape, a back button, `close()`). `choices`/`open()`/`close()`/`opened`/
 * `whenClosed()` are the public surface its four consumers
 * (seAlertDialog, seConfirmDialog, sePromptDialog, seSelectDialog) use.
 */
export default class SePlainAlertDialog extends HTMLElement {
  _shadowRoot: ShadowRoot
  $dialog: HTMLDialogElement
  $buttonContainer: HTMLDivElement
  _choices: string[]
  _pendingResult: { choice: string; } | undefined
  _autoAttached: boolean
  _closeResolvers: ((value: { choice?: string; } | PromiseLike<{ choice?: string; }>) => void)[]

  constructor () {
    super()
    this._shadowRoot = this.attachShadow({ mode: 'open' })
    this._shadowRoot.append(template.content.cloneNode(true))
    this.$dialog = (this._shadowRoot.querySelector('dialog') as HTMLDialogElement)
    this.$buttonContainer = (this._shadowRoot.querySelector('#choiceButtonContainer') as HTMLDivElement)
    this._choices = ['OK']
    this._pendingResult = undefined
    this._autoAttached = false
    this._closeResolvers = []

    // Lets the user pick a choice by its initial letter. A chord (Cmd/Ctrl+O is Open), a key held since before the
    // dialog opened or an input method's key is no answer: these dialogs guard what throws the drawing away.
    this.$dialog.addEventListener('keydown', (e) => {
      if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault() // nor may it press the focused button
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return
      const key = e.key.length === 1 && e.key.toLowerCase()
      if (!key) return
      const choice = this._choices.find(c => c[0]?.toLowerCase() === key)
      if (!choice) return
      // closing gives the focus back at once: without this the letter is typed into the field that takes it
      e.preventDefault()
      this.close({ choice })
    })

    this.$buttonContainer.addEventListener('click', (e) => {
      const button = e.target
      if (button instanceof HTMLButtonElement) {
        this.close({ choice: button.textContent })
      }
    })

    this.$dialog.addEventListener('close', () => {
      const result = this._pendingResult ?? {}
      this._pendingResult = undefined
      const resolvers = this._closeResolvers
      this._closeResolvers = []
      resolvers.forEach(resolve => resolve(result))
      if (this._autoAttached) {
        this._autoAttached = false
        this.remove()
      }
    })
  }

  get choices () {
    return this._choices
  }

  set choices (choices) {
    this._choices = choices
    this.$buttonContainer.replaceChildren(
      ...choices.map((choice, i) => {
        const btn = document.createElement('button')
        if (i === 0) btn.className = 'dlg-primary'
        btn.textContent = choice
        return btn
      })
    )
  }

  get opened () {
    return this.$dialog.open
  }

  /**
   * Opens the dialog, auto-attaching it to the end of `document.body` if it
   * isn't already in the document (a convenience for callers that construct
   * this element ad hoc); if auto-attached, it's removed again on close.
   */
  open (): void {
    this._pendingResult = undefined
    if (!this.isConnected) {
      document.body.appendChild(this)
      this._autoAttached = true
    }
    syncDialogTheme(this)
    this.$dialog.showModal()
  }

  close (result?: { choice: string }): void {
    this._pendingResult = result
    if (this.$dialog.open) this.$dialog.close()
  }

  /**
 * @returns Resolves with the close result
once the dialog closes (immediately if already closed).
   */
  whenClosed (): Promise<{ choice?: string }> {
    if (!this.$dialog.open) return Promise.resolve(this._pendingResult ?? {})
    return new Promise(resolve => this._closeResolvers.push(resolve))
  }
}

customElements.define('se-plain-alert-dialog', SePlainAlertDialog)
