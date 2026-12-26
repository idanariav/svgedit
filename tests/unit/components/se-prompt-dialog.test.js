import { describe, it, expect, beforeAll, afterEach } from 'vitest'

beforeAll(async () => {
  // jsdom has no modal dialogs
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true }
  window.HTMLDialogElement.prototype.close = function () {
    this.open = false
    this.dispatchEvent(new window.Event('close'))
  }
  await import('../../../src/editor/dialogs/sePromptDialog.ts')
})

describe('se-prompt-dialog', () => {
  afterEach(() => { document.body.textContent = '' })

  it('opens on a title, stays open for close="false" and closes on close="true"', () => {
    const el = document.createElement('se-prompt-dialog')
    document.body.append(el)

    el.title = 'Loading'
    el.setAttribute('close', 'false')
    expect(el.dialog.opened).toBe(true)
    el.setAttribute('close', 'true')
    expect(el.dialog.opened).toBe(false)
    el.setAttribute('close', 'true')
    expect(el.dialog.opened).toBe(false)
  })
})
