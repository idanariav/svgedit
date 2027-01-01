import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { installMockSvgEditor, uninstallMockSvgEditor, mountElement } from './components/testUtils.js'
import '../../src/editor/components/sePalette.ts'
import { CommandRegistry, CommandError } from '../../src/editor/commands.ts'
import { registerPaletteCommands, importPaletteText } from '../../src/editor/paletteCommands.ts'

vi.mock('../../src/editor/locale.ts', () => ({ t: (key) => key }))

const STORAGE_KEY = 'svg-edit-custom-palette'
const NS = 'http://www.w3.org/2000/svg'

describe('palette export / import', () => {
  let editor
  let strip
  let content
  beforeEach(() => {
    installMockSvgEditor()
    localStorage.removeItem(STORAGE_KEY)
    strip = mountElement('se-palette')
    content = document.createElementNS(NS, 'svg')
    content.innerHTML = '<rect fill="#ff0000"/><rect fill="#00ff00" stroke="#0000ff"/>'
    editor = { $container: document.body, svgCanvas: { getSvgContent: () => content } }
    editor.commands = new CommandRegistry(editor)
    registerPaletteCommands(editor.commands)
    URL.createObjectURL = vi.fn(() => 'blob:x')
    URL.revokeObjectURL = vi.fn()
  })
  afterEach(() => {
    uninstallMockSvgEditor()
    localStorage.removeItem(STORAGE_KEY)
    document.body.innerHTML = ''
  })

  it('registers its commands in the Style group, the file ones as interactive', () => {
    const byId = Object.fromEntries(editor.commands.list().map((c) => [c.id, c]))
    expect(byId.palette_export.group).toBe('Style')
    expect(byId.palette_import.group).toBe('Style')
    expect(editor.commands.get('palette_export').interactive).toBe(true)
    expect(editor.commands.get('palette_import_text').interactive).toBeFalsy()
  })

  it('the strip lists its solid colours, leaving out "none" and removed swatches', () => {
    const colors = strip.exportColors()
    expect(colors[0]).toBe('#111827')
    expect(colors).toHaveLength(41)
    strip._setRemoved(1, true)
    expect(strip.exportColors()[0]).toBe('#4b5563')
  })

  it('exports the palette as text in each format and starts a download', () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const gpl = editor.commands.run('palette_export', { format: 'gpl' })
    expect(gpl.startsWith('GIMP Palette')).toBe(true)
    expect(click).toHaveBeenCalledTimes(1)
    expect(editor.commands.run('palette_export', { format: 'hex' }).split('\n')[0]).toBe('111827')
    expect(JSON.parse(editor.commands.run('palette_export', { format: 'json' })).colors).toHaveLength(41)
    click.mockRestore()
  })

  it('exports every colour the drawing uses, fills and strokes', () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const text = editor.commands.run('palette_export', { format: 'hex', source: 'drawing' })
    expect(text.trim().split('\n').sort()).toEqual(['0000ff', '00ff00', 'ff0000'])
    click.mockRestore()
  })

  it('refuses to export a drawing with no colours', () => {
    content.innerHTML = '<rect fill="none"/>'
    expect(() => editor.commands.run('palette_export', { source: 'drawing' })).toThrow(CommandError)
  })

  it('imports a palette: the colours take the slots in order and the rest are taken out', () => {
    const r = editor.commands.run('palette_import_text', { text: 'GIMP Palette\nName: Mine\n#\n255 0 0 Red\n0 0 255 Blue\n', name: 'mine.gpl' })
    expect(r).toEqual({ name: 'Mine', imported: 2, total: 2 })
    expect(strip.exportColors()).toEqual(['#ff0000', '#0000ff'])
    expect(strip.getColor(0)).toBe('none')
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY))[1]).toBe('#ff0000')
  })

  it('a slot it takes out keeps its colour, and announces no change', () => {
    strip._changeColors(() => { strip._overrides[20] = '#123456' })
    const changes = []
    strip.addEventListener('slots-change', (e) => changes.push(...e.detail.changes))
    importPaletteText(editor, 'ff0000\n00ff00')
    expect(strip.isRemoved(20)).toBe(true)
    expect(strip.getColor(20)).toBe('#123456')
    expect(changes.map((c) => c.id)).toEqual(['p1', 'p2'])
    expect(strip.exportColors()).toEqual(['#ff0000', '#00ff00'])
  })

  it('tells linked objects the slots changed, once, with the old and the new colour', () => {
    const changes = []
    strip.addEventListener('slots-change', (e) => changes.push(...e.detail.changes))
    importPaletteText(editor, 'ff0000\n00ff00')
    expect(changes.find((c) => c.id === 'p1')).toEqual({ id: 'p1', from: '#111827', to: '#ff0000' })
  })

  it('keeps as many as fit and says how many were left over', () => {
    const many = Array.from({ length: 50 }, (_, i) => '#' + (i + 1).toString(16).padStart(6, '0')).join('\n')
    expect(importPaletteText(editor, many)).toMatchObject({ imported: 41, total: 50 })
    expect(strip.exportColors()).toHaveLength(41)
  })

  it('round-trips: what is exported imports back to the same palette', () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const before = strip.exportColors()
    const text = editor.commands.run('palette_export', { format: 'gpl' })
    importPaletteText(editor, text, 'palette.gpl')
    expect(strip.exportColors()).toEqual(before)
    click.mockRestore()
  })

  it('a file that is no palette is refused with a message and changes nothing', () => {
    const before = strip.exportColors()
    expect(() => importPaletteText(editor, 'not a palette')).toThrow(/No colours/)
    expect(strip.exportColors()).toEqual(before)
  })

  it('Reset on the strip brings the defaults back after an import', () => {
    importPaletteText(editor, 'ff0000')
    strip._resetAll()
    expect(strip.exportColors()).toHaveLength(41)
  })
})
