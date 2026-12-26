import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CommandRegistry } from '../../src/editor/commands.ts'
import { registerPanelCommands } from '../../src/editor/panelCommands.ts'

describe('panel commands', () => {
  let editor
  let commands
  let state

  beforeEach(() => {
    state = { mode: 'select', stroke: '#000', fill: '#f00', text: false, canDeleteNodes: true, selected: [], layers: 3, layer: 1 }
    const spyOn = (...names) => Object.fromEntries(names.map((n) => [n, vi.fn()]))
    editor = {
      svgCanvas: {
        clipMask: { canClip: () => true },
        getMode: () => state.mode,
        getColor: (k) => state[k],
        getSelectedElements: () => state.selected,
        hasVisibleStroke: (el) => el.getAttribute('stroke') !== 'none',
        imageCrop: {
          cancel: vi.fn(),
          isEligible: (el) => el.tagName === 'image',
          isCropping: () => state.cropping
        },
        getCurrentDrawing: () => ({ getNumLayers: () => state.layers }),
        indexCurrentLayer: () => state.layer,
      },
      leftPanel: spyOn('clickSelect', 'clickFHPath', 'clickText', 'clickPath', 'clickLine', 'clickRect', 'clickEllipse', 'clickImage'),
      topPanel: {
        ...spyOn('clickFrame', 'clickWireframe', 'convertToPath', 'strokeToPath', 'clickFlipHorizontal', 'smoothPathNode',
          'clonePathNode', 'deletePathNode', 'opencloseSubPath', 'addSubPath', 'linkControlPoints', 'clickBold', 'clickItalic',
          'clickTextDecoration', 'makeHyperlink', 'clickGroup', 'applyImageCrop'),
        get anyTextSelected () { return state.text },
        path: { get canDeleteNodes () { return state.canDeleteNodes } }
      },
      rightPanel: spyOn('newLayer', 'deleteLayer', 'moveLayer', 'layerRename', 'openTraceDialog'),
      mainMenu: spyOn('clickTabletMode', 'showPreferences')
    }
    commands = new CommandRegistry(editor)
    editor.commands = commands
    registerPanelCommands(commands)
  })

  it('registers real commands (not button adapters) for the migrated ids', () => {
    for (const id of ['tool_select', 'tool_rect', 'tool_topath', 'tool_flip_h', 'layer_new', 'tool_bold', 'tool_export', 'tool_trace_image', 'tool_clone_multi']) {
      expect(commands.get(id), id).toBeTruthy()
      expect(commands.get(id).adapter, id).toBe(false)
    }
  })

  it('delegates to the panel method that used to be the click handler', () => {
    commands.run('tool_rect')
    expect(editor.leftPanel.clickRect).toHaveBeenCalledTimes(1)
    state.selected = [document.createElementNS('http://www.w3.org/2000/svg', 'rect')]
    commands.run('tool_topath')
    expect(editor.topPanel.convertToPath).toHaveBeenCalledTimes(1)
    commands.run('layer_down')
    expect(editor.rightPanel.moveLayer).toHaveBeenCalledWith(1)
    commands.run('layer_up')
    expect(editor.rightPanel.moveLayer).toHaveBeenCalledWith(-1)
    commands.run('tool_editor_prefs')
    expect(editor.mainMenu.showPreferences).toHaveBeenCalledTimes(1)
  })

  it('text decorations pass their CSS value', () => {
    state.text = true
    commands.run('tool_text_decoration_linethrough')
    expect(editor.topPanel.clickTextDecoration).toHaveBeenCalledWith('line-through')
  })

  it('node commands are disabled outside the path editor, and delete also needs enough nodes', () => {
    expect(commands.isEnabled('tool_node_clone')).not.toBe(true)
    expect(() => commands.run('tool_node_clone')).toThrow(/Edit a path/)
    expect(editor.topPanel.clonePathNode).not.toHaveBeenCalled()
    state.mode = 'pathedit'
    expect(commands.isEnabled('tool_node_clone')).toBe(true)
    commands.run('tool_node_clone')
    expect(editor.topPanel.clonePathNode).toHaveBeenCalledTimes(1)
    state.canDeleteNodes = false
    expect(commands.isEnabled('tool_node_delete')).not.toBe(true)
    state.canDeleteNodes = true
    expect(commands.isEnabled('tool_node_delete')).toBe(true)
  })

  it('Convert to Path needs one shape that is not already a path, text, image or group', () => {
    const shape = (tag, attrs = {}) => {
      const el = document.createElementNS('http://www.w3.org/2000/svg', tag)
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
      return el
    }
    expect(commands.isEnabled('tool_topath')).not.toBe(true)
    state.selected = [shape('rect')]
    expect(commands.isEnabled('tool_topath')).toBe(true)
    for (const tag of ['path', 'text', 'image', 'g', 'use']) {
      state.selected = [shape(tag)]
      expect(commands.isEnabled('tool_topath'), tag).not.toBe(true)
    }
    state.selected = [shape('rect'), shape('circle')]
    expect(commands.isEnabled('tool_topath')).not.toBe(true)
    expect(() => commands.run('tool_topath')).toThrow(/Select one shape/)
  })

  it('Stroke to Path needs one shape (a path too) with a visible stroke', () => {
    const el = (tag, attrs = {}) => {
      const e = document.createElementNS('http://www.w3.org/2000/svg', tag)
      for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v)
      return e
    }
    state.selected = [el('rect', { stroke: '#000' })]
    expect(commands.isEnabled('tool_stroke_to_path')).toBe(true)
    state.selected = [el('rect', { stroke: 'none' })]
    expect(commands.isEnabled('tool_stroke_to_path')).not.toBe(true)
    state.selected = [el('path', { stroke: '#000' })]
    expect(commands.isEnabled('tool_stroke_to_path')).toBe(true)
    state.selected = [el('path', { stroke: 'none' })]
    expect(commands.isEnabled('tool_stroke_to_path')).not.toBe(true)
    state.selected = []
    expect(commands.isEnabled('tool_stroke_to_path')).not.toBe(true)
  })

  it('text commands need selected text', () => {
    expect(commands.isEnabled('tool_bold')).not.toBe(true)
    state.text = true
    expect(commands.isEnabled('tool_bold')).toBe(true)
  })

  it('tool buttons follow the stroke / fill gating the bottom panel applies', () => {
    state.stroke = 'none'
    expect(commands.isEnabled('tool_line')).not.toBe(true)
    expect(commands.isEnabled('tool_fhpath')).not.toBe(true)
    expect(commands.isEnabled('tool_text')).toBe(true) // a fill is enough
    state.fill = 'none'
    expect(commands.isEnabled('tool_text')).not.toBe(true)
    expect(commands.isEnabled('tool_path')).not.toBe(true)
    expect(commands.isEnabled('tool_select')).toBe(true)
  })

  it('Export is taken over by a host that owns exporting', () => {
    editor.$id = vi.fn(() => ({ setAttribute: vi.fn() }))
    window.svgEditHost = { exportDrawing: vi.fn() }
    try {
      commands.run('tool_export')
      expect(window.svgEditHost.exportDrawing).toHaveBeenCalledTimes(1)
      expect(editor.$id).not.toHaveBeenCalled()
    } finally {
      delete window.svgEditHost
    }
  })

  it('the multi-selection twins run the same command', () => {
    commands.register({ id: 'tool_clone', label: 'x', run: vi.fn() })
    commands.run('tool_clone_multi')
    expect(commands.get('tool_clone').run).toHaveBeenCalledTimes(1)
  })
  describe('selection and layer gates', () => {
    const el = (tag, attrs = {}) => {
      const e = document.createElementNS('http://www.w3.org/2000/svg', tag)
      for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v)
      return e
    }

    it('selection commands say what to select', () => {
      for (const id of ['tool_flip_h', 'tool_flip_v', 'tool_match_strokes', 'tool_make_link']) {
        expect(commands.isEnabled(id), id).toBe('Select something first')
      }
      state.selected = [el('rect')]
      for (const id of ['tool_flip_h', 'tool_flip_v', 'tool_match_strokes', 'tool_make_link']) {
        expect(commands.isEnabled(id), id).toBe(true)
      }
    })

    it('Clip and Mask need exactly two shapes; Release needs a clipped or masked one', () => {
      state.selected = [el('rect')]
      expect(commands.isEnabled('tool_clip_set')).not.toBe(true)
      expect(commands.isEnabled('tool_mask_set')).not.toBe(true)
      state.selected = [el('rect'), el('circle')]
      expect(commands.isEnabled('tool_clip_set')).toBe(true)
      expect(commands.isEnabled('tool_mask_set')).toBe(true)
      expect(commands.isEnabled('clipmask_release')).not.toBe(true)
      state.selected = [el('rect', { 'clip-path': 'url(#c)' })]
      expect(commands.isEnabled('clipmask_release')).toBe(true)
      state.selected = [el('rect', { mask: 'url(#m)' })]
      expect(commands.isEnabled('clipmask_release')).toBe(true)
    })

    it('Unlink needs one group, hyperlink or linked copy', () => {
      state.selected = [el('rect')]
      expect(commands.isEnabled('tool_unlink_use')).not.toBe(true)
      state.selected = [el('use')]
      expect(commands.isEnabled('tool_unlink_use')).toBe(true)
      state.selected = [el('g'), el('g')]
      expect(commands.isEnabled('tool_unlink_use')).not.toBe(true)
    })

    it('Crop and Trace need one image', () => {
      state.selected = [el('rect')]
      expect(commands.isEnabled('tool_image_crop')).not.toBe(true)
      expect(commands.isEnabled('tool_trace_image')).not.toBe(true)
      state.selected = [el('image')]
      expect(commands.isEnabled('tool_image_crop')).toBe(true)
      expect(commands.isEnabled('tool_trace_image')).toBe(true)
    })

    it('crop Apply / Cancel exist only while a crop session is open', () => {
      expect(commands.isEnabled('tool_image_crop_apply')).toBe('Start cropping an image first')
      expect(commands.isEnabled('tool_image_crop_cancel')).not.toBe(true)
      state.cropping = true
      expect(commands.isEnabled('tool_image_crop_apply')).toBe(true)
      expect(commands.isEnabled('tool_image_crop_cancel')).toBe(true)
    })

    it('layer commands follow the current layer’s place in the stack', () => {
      expect(commands.isEnabled('layer_delete')).toBe(true)
      expect(commands.isEnabled('layer_up')).toBe(true)
      expect(commands.isEnabled('layer_down')).toBe(true)
      state.layer = 2
      expect(commands.isEnabled('layer_up')).toBe('Already the top layer')
      state.layer = 0
      expect(commands.isEnabled('layer_down')).toBe('Already the bottom layer')
      state.layers = 1
      expect(commands.isEnabled('layer_delete')).not.toBe(true)
    })
  })
})
