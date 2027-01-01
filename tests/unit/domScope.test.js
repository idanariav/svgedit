import { describe, it, expect, afterEach } from 'vitest'
import { setActiveEditor, clearActiveEditor, isActiveEditor, ownsInput, unregisterEditorRoot, getActiveRoot, registerEditorRoot, ownerEditor, requireOwnerEditor, modalOpen, ownsKeyEvent as ownsKey } from '../../src/editor/domScope.ts'

/** A keydown as the editor's listeners get it. */
const key = (target = document.body) => ({ key: 'Delete', metaKey: false, ctrlKey: false, target })

describe('domScope active-editor tracking', () => {
  afterEach(() => {
    // activeEditor is module-level state; reset between tests.
    setActiveEditor(null)
  })

  it('isActiveEditor allows every editor when none has been activated yet', () => {
    const editorA = {}
    const editorB = {}
    expect(isActiveEditor(editorA)).toBe(true)
    expect(isActiveEditor(editorB)).toBe(true)
  })

  it('isActiveEditor only allows the activated editor once one is set', () => {
    const editorA = {}
    const editorB = {}
    setActiveEditor(editorA)
    expect(isActiveEditor(editorA)).toBe(true)
    expect(isActiveEditor(editorB)).toBe(false)
  })

  it('clearActiveEditor only clears if the given editor is the active one', () => {
    // Regression guard: Editor.destroy() used to call setActiveEditor(null)
    // unconditionally. With 3+ editors mounted, destroying a background
    // (non-active) editor would null out the active editor anyway, which
    // makes isActiveEditor() return true for every remaining editor (it
    // treats null as "unclaimed, all editors allowed") until the next
    // interaction -- a keyboard shortcut or paste in that window would fire
    // in every mounted editor instead of just the focused one.
    const editorA = {}
    const editorB = {}
    const editorC = {}
    setActiveEditor(editorA)

    clearActiveEditor(editorB) // destroying a non-active editor...
    expect(isActiveEditor(editorA)).toBe(true) // ...must not affect the active one
    expect(isActiveEditor(editorC)).toBe(false)

    clearActiveEditor(editorA) // destroying the actual active editor...
    expect(isActiveEditor(editorB)).toBe(true) // ...correctly reopens "no one is active"
    expect(isActiveEditor(editorC)).toBe(true)
  })

  describe('only a drawing on screen takes input', () => {
    const mounted = []
    const mount = ({ shown = true } = {}) => {
      const container = document.createElement('div')
      container.setAttribute('data-svgedit-root', '')
      container.checkVisibility = () => shown
      document.body.append(container)
      const editor = { $container: container }
      registerEditorRoot(container, editor)
      mounted.push(container)
      return editor
    }
    afterEach(() => {
      mounted.splice(0).forEach((c) => { unregisterEditorRoot(c); c.remove() })
    })

    it('a drawing that is not on screen takes none, even as the active one', () => {
      const hidden = mount({ shown: false })
      setActiveEditor(hidden)
      expect(isActiveEditor(hidden)).toBe(false)
      expect(ownsInput(hidden, key())).toBe(false)
    })

    it('with no editor active, the one drawing on screen takes it and hidden ones do not', () => {
      const hidden = mount({ shown: false })
      const shown = mount()
      expect(ownsInput(shown, key())).toBe(true)
      expect(ownsInput(hidden, key())).toBe(false)
    })

    it('with no editor active and two drawings on screen, neither takes it', () => {
      const a = mount()
      const b = mount()
      expect(isActiveEditor(a)).toBe(false)
      expect(isActiveEditor(b)).toBe(false)
    })

    it('a destroyed drawing no longer counts as one on screen', () => {
      const a = mount()
      const b = mount()
      unregisterEditorRoot(b.$container)
      expect(isActiveEditor(a)).toBe(true)
    })

    it('an event made outside the drawing is not its input', () => {
      const a = mount()
      const note = document.body.appendChild(document.createElement('p'))
      expect(ownsInput(a, key(), note)).toBe(false)
      expect(ownsInput(a, key(), a.$container)).toBe(true)
      note.remove()
    })
  })

  describe('live focus overrides a stale activeEditor pointer', () => {
    let containerA
    let containerB

    afterEach(() => {
      containerA?.remove()
      containerB?.remove()
    })

    const makeContainer = () => {
      const el = document.createElement('div')
      el.setAttribute('data-svgedit-root', '')
      el.setAttribute('tabindex', '-1')
      document.body.appendChild(el)
      return el
    }

    it('an editor whose container holds live focus is active even if a stale pointer names someone else', () => {
      containerA = makeContainer()
      containerB = makeContainer()
      const editorA = { $container: containerA }
      const editorB = { $container: containerB }

      // Regression guard: a background/leaked editor (or a host that moved
      // focus without a pointerdown/focusin landing in containerB) squats the
      // cached pointer on editorA, while the user is actually interacting
      // with editorB right now.
      setActiveEditor(editorA)
      containerB.focus()

      expect(isActiveEditor(editorB)).toBe(true)
      expect(isActiveEditor(editorA)).toBe(false)
    })

    it('falls back to the cached pointer when nothing inside any editor has focus', () => {
      containerA = makeContainer()
      const editorA = { $container: containerA }
      const editorB = { $container: makeContainer() }
      setActiveEditor(editorA)
      document.body.focus?.()

      expect(isActiveEditor(editorA)).toBe(true)
      expect(isActiveEditor(editorB)).toBe(false)
    })
  })

  describe('getActiveRoot', () => {
    let svgEditorA
    let svgEditorB

    afterEach(() => {
      svgEditorA?.remove()
      svgEditorB?.remove()
    })

    const makeMountedEditor = () => {
      const container = document.createElement('div')
      container.setAttribute('data-svgedit-root', '')
      const svgEditorEl = document.createElement('div')
      svgEditorEl.className = 'svg_editor'
      container.append(svgEditorEl)
      document.body.append(container)
      return { container, svgEditorEl }
    }

    it('prefers the active editor over the first .svg_editor in DOM order', () => {
      const a = makeMountedEditor()
      const b = makeMountedEditor()
      svgEditorA = a.container
      svgEditorB = b.container

      // Regression guard: themeUtil.applyTheme / uiMode.applyUiMode used to
      // default to `document.querySelector('.svg_editor')`, which always
      // resolves to `a` here regardless of which editor a host meant.
      setActiveEditor({ $container: b.container })

      expect(getActiveRoot()).toBe(b.svgEditorEl)
    })

    it('falls back to the first .svg_editor when no editor is active yet', () => {
      const a = makeMountedEditor()
      svgEditorA = a.container

      expect(getActiveRoot()).toBe(a.svgEditorEl)
    })
  })
})

describe('ownerEditor', () => {
  const mount = (editor) => {
    const root = document.createElement('div')
    root.setAttribute('data-svgedit-root', '')
    registerEditorRoot(root, editor)
    document.body.append(root)
    return root
  }
  afterEach(() => {
    setActiveEditor(null)
    delete window.svgEditor
    document.body.innerHTML = ''
  })

  it('resolves each element to its own container, not the active/global editor', () => {
    const a = { name: 'a' }
    const b = { name: 'b' }
    const rootA = mount(a)
    const rootB = mount(b)
    const inA = rootA.appendChild(document.createElement('span'))
    const inB = rootB.appendChild(document.createElement('span'))
    window.svgEditor = b
    setActiveEditor(b)
    expect(ownerEditor(inA)).toBe(a)
    expect(ownerEditor(inB)).toBe(b)
  })

  it('crosses shadow-DOM boundaries', () => {
    const a = { name: 'a' }
    window.svgEditor = { name: 'other' }
    const host = mount(a).appendChild(document.createElement('div'))
    const inner = host.attachShadow({ mode: 'open' }).appendChild(document.createElement('button'))
    expect(ownerEditor(inner)).toBe(a)
  })

  it('falls back to the active editor, then the global, for unattached elements', () => {
    const el = document.createElement('div')
    const g = { name: 'global' }
    const act = { name: 'active' }
    window.svgEditor = g
    expect(ownerEditor(el)).toBe(g)
    setActiveEditor(act)
    expect(ownerEditor(el)).toBe(act)
    expect(ownerEditor(null)).toBe(act)
  })

  it('falls back to the global for a tagged container that has no registered editor', () => {
    const root = document.createElement('div')
    root.setAttribute('data-svgedit-root', '')
    document.body.append(root)
    expect(ownerEditor(root)).toBeNull()
    window.svgEditor = { name: 'global' }
    expect(ownerEditor(root)).toBe(window.svgEditor)
  })

  it('requireOwnerEditor gives the editor, or throws an error that names the element', () => {
    const a = { name: 'a' }
    const inA = mount(a).appendChild(document.createElement('span'))
    expect(requireOwnerEditor(inA)).toBe(a)
    expect(() => requireOwnerEditor(document.createElement('se-spin-input'))).toThrow('No editor owns <se-spin-input>')
  })
})

describe('modalOpen', () => {
  const container = () => {
    document.body.textContent = ''
    const el = document.body.appendChild(document.createElement('div'))
    el.innerHTML = '<div id="svgcanvas"><div aria-modal="true"></div></div><se-thing></se-thing>'
    el.querySelector('se-thing').attachShadow({ mode: 'open' })
    return el
  }

  it('is false with nothing open, and never looks into the drawing', () => {
    expect(modalOpen(container())).toBe(false)
    expect(modalOpen(undefined)).toBe(false)
  })

  it('finds an open overlay or modal dialog in a shadow root, and takes the keyboard from the drawing', () => {
    const el = container()
    const shadow = el.querySelector('se-thing').shadowRoot
    expect(ownsKey(el, document.body)).toBe(true)
    shadow.innerHTML = '<div role="dialog" aria-modal="true"></div>'
    expect(modalOpen(el)).toBe(true)
    expect(ownsKey(el, document.body)).toBe(false)
    shadow.innerHTML = '<dialog></dialog>'
    expect(modalOpen(el)).toBe(false) // a closed <dialog> holds nothing
    shadow.querySelector('dialog').setAttribute('open', '')
    shadow.querySelector('dialog').matches = () => true // jsdom has no :modal
    expect(modalOpen(el)).toBe(true)
  })

  it('counts a component dialog appended to <body>, not the host page\'s own overlays', () => {
    const el = container()
    const hostOverlay = document.body.appendChild(document.createElement('div'))
    hostOverlay.setAttribute('aria-modal', 'true')
    expect(modalOpen(el)).toBe(false)
    const own = document.body.appendChild(document.createElement('se-alert'))
    own.attachShadow({ mode: 'open' }).innerHTML = '<div aria-modal="true"></div>'
    expect(modalOpen(el)).toBe(true)
  })
})
