import { describe, expect, it, vi } from 'vitest'

// TopPanel.js imports `@svgedit/svgcanvas` only to destructure a few static
// helpers ($click/isValidUnit/getTypeMap/convertUnit), none of which
// `updateContextPanel()` touches. The real package resolves to the *built*
// dist bundle (packages/svgcanvas/dist/svgcanvas.js), which pulls in the real
// `paper` lib and needs a working Canvas 2D context this test env doesn't
// have — mock it out rather than drag that whole chain in.
vi.mock('@svgedit/svgcanvas', () => ({
  default: {
    $click: () => {},
    isValidUnit: () => true,
    getTypeMap: () => ({}),
    convertUnit: (v) => v
  }
}))

const { default: TopPanel } = await import('../../../src/editor/panels/TopPanel.ts')
const { CommandRegistry } = await import('../../../src/editor/commands.ts')
const { registerPanelCommands } = await import('../../../src/editor/panelCommands.ts')

/**
 * Builds the minimal set of DOM elements `TopPanel#updateContextPanel()`
 * unconditionally touches for a single-image selection and a multi-selection,
 * without pulling in the real TopPanel.html/RightPanel.html templates (which
 * would require registering every `se-*` custom element). Ids mirror the
 * real markup exactly; values are asserted, not the custom-element behavior.
 */
const buildContainer = () => {
  const container = document.createElement('div')
  const ids = [
    'se-cmenu_canvas', 'angle', 'blur', 'opacity', 'selected_x', 'selected_y', 'stroke_linejoin', 'stroke_linecap', 'stroke_width', 'stroke_style',
    'image_width', 'image_height',
    'tool_undo', 'tool_redo', 'selLayerNames', 'arrange_switch',
    'selection_bar', 'sb_x', 'sb_y', 'sb_w', 'sb_h'
  ]
  ids.forEach((id) => {
    const el = document.createElement('div')
    el.setAttribute('id', id)
    container.append(el)
  })
  const imagePanel = document.createElement('div')
  imagePanel.className = 'image_panel'
  imagePanel.append(container.querySelector('[id="image_width"]'))
  imagePanel.append(container.querySelector('[id="image_height"]'))
  container.append(imagePanel)
  document.body.append(container)
  return container
}

const makeTopPanel = (container, { elem = null, multiselected = false, selectedElements = [], isImageCropEligible = () => false } = {}) => {
  const $id = (id) => container.querySelector(`[id="${id}"]`)
  const $qa = (sel) => [...container.querySelectorAll(sel)]
  const editor = {
    $id,
    $req: $id,
    $qa,
    selectedElement: elem,
    multiselected,
    configObj: { curConfig: { baseUnit: 'px' } },
    svgCanvas: {
      getDrawnOpacity: () => 1,
      getRotationAngle: () => 0,
      getBlur: () => 0,
      getCurrentDrawing: () => ({ getCurrentLayerName: () => 'Layer 1' }),
      getMode: () => 'select',
      getSelectedElements: () => selectedElements,
      imageCrop: { isEligible: isImageCropEligible },
      getStrokedBBoxDefaultVisible: () => ({ x: 0, y: 0, width: 100, height: 50 }),
      hasVisibleStroke: () => false,
      undoMgr: { getUndoStackSize: () => 0, getRedoStackSize: () => 0 }
    }
  }
  const topPanel = new TopPanel(editor)
  return topPanel
}

const createImage = (attrs = {}) => {
  const image = document.createElementNS('http://www.w3.org/2000/svg', 'image')
  Object.entries(attrs).forEach(([k, v]) => image.setAttribute(k, String(v)))
  document.body.append(image)
  return image
}

// Crop is on the action bar, which offers a command only while it is enabled: the `tool_image_crop` gate decides.
describe('Image Crop: the command is enabled only for one croppable image', () => {
  const gate = (selected, eligible) => {
    const editor = { svgCanvas: { getSelectedElements: () => selected, imageCrop: { isEligible: eligible, isCropping: () => false } } }
    const commands = new CommandRegistry(editor)
    registerPanelCommands(commands)
    return commands.isEnabled('tool_image_crop')
  }

  it('one eligible image', () => {
    expect(gate([createImage({ x: 0, y: 0, width: 100, height: 50 })], () => true)).toBe(true)
  })

  it('a vault-linked or transformed image (not eligible), or two images', () => {
    const image = createImage({ x: 0, y: 0, width: 100, height: 50, transform: 'rotate(45)' })
    expect(gate([image], () => false)).not.toBe(true)
    expect(gate([image, createImage()], () => true)).not.toBe(true)
  })
})

describe('TopPanel: the image tray (crop Apply / Cancel)', () => {
  it('hides the whole image_panel tray when nothing is selected', () => {
    const container = buildContainer()
    const topPanel = makeTopPanel(container, { elem: null, multiselected: false })

    topPanel.updateContextPanel()

    expect(container.querySelector('.image_panel').style.display).toBe('none')
  })

  it('hides the whole image_panel tray for a multi-selection of images', () => {
    const container = buildContainer()
    const img1 = createImage({ x: 0, y: 0, width: 100, height: 50 })
    const img2 = createImage({ x: 0, y: 0, width: 100, height: 50 })
    const topPanel = makeTopPanel(container, {
      elem: null,
      multiselected: true,
      selectedElements: [img1, img2]
    })

    topPanel.updateContextPanel()

    expect(container.querySelector('.image_panel').style.display).toBe('none')
  })
})
