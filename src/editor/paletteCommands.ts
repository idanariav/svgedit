/**
 * paletteCommands.ts — the palette as files: export the palette strip (or every colour the drawing uses) as a GIMP palette, a hex list or
 * JSON, and import one of those files as the palette. Thin wrappers over `core/palette-io.ts` and the `<se-palette>` strip, so a key, the
 * command picker, an agent and a host all mean the same thing. The palette is the user's, not the drawing's: it is not an undo step, and
 * Reset on the strip restores the defaults.
 * @module paletteCommands
 */
import type { CommandRegistry } from './commands.ts'
import { CommandError } from './commands.ts'
import { collectDocumentColors } from './documentColors.ts'
import { PALETTE_FORMATS, readPalette, writePalette } from '@svgedit/svgcanvas/core/palette-io.ts'
import type { PaletteFormat } from '@svgedit/svgcanvas/core/palette-io.ts'

type PaletteStrip = HTMLElement & { exportColors (): string[], replaceColors (hexes: string[]): number }

const stripOf = (editor: EditorInstance): PaletteStrip | null => editor.$container?.querySelector('se-palette') as PaletteStrip | null

/** Save `text` as a file named `name` (the browser's download; a host that owns saving may do better) */
const download = (text: string, name: string, mime: string): void => {
  const url = URL.createObjectURL(new Blob([text], { type: mime }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const FORMATS = PALETTE_FORMATS.map((f) => f.id)

/** Put `text` (a palette file's content) in the palette strip. Throws a CommandError with a message for the user when it is no palette. */
export const importPaletteText = (editor: EditorInstance, text: string, fileName = ''): { name: string, imported: number, total: number } => {
  const strip = stripOf(editor)
  if (!strip) throw new CommandError('disabled', 'palette_import_text', 'There is no palette to import into')
  let file
  try { file = readPalette(text, fileName) } catch (e) { throw new CommandError('badParams', 'palette_import_text', (e as Error).message) }
  const imported = strip.replaceColors(file.colors.map((c) => c.hex))
  return { name: file.name, imported, total: file.colors.length }
}

export const registerPaletteCommands = (commands: CommandRegistry): void => {
  commands.register({
    id: 'palette_export',
    label: 'Export palette',
    group: 'Style',
    interactive: true,
    params: {
      format: { type: 'enum', values: FORMATS, default: 'gpl' },
      source: { type: 'enum', values: ['palette', 'drawing'], default: 'palette' }
    },
    enabled: (editor) => (stripOf(editor) ? true : 'There is no palette'),
    run: (editor, params: { format?: PaletteFormat, source?: 'palette' | 'drawing' }) => {
      const format = params.format ?? 'gpl'
      const source = params.source ?? 'palette'
      const hexes = source === 'drawing'
        ? collectDocumentColors(editor.svgCanvas.getSvgContent(), Infinity)
        : stripOf(editor)?.exportColors() ?? []
      if (!hexes.length) throw new CommandError('disabled', 'palette_export', source === 'drawing' ? 'This drawing uses no solid colours' : 'The palette has no colours')
      const fmt = PALETTE_FORMATS.find((f) => f.id === format) ?? PALETTE_FORMATS[0]
      const text = writePalette({ name: source === 'drawing' ? 'Drawing colours' : 'Palette', colors: hexes.map((hex) => ({ hex })) }, fmt.id)
      download(text, `${source === 'drawing' ? 'drawing-colors' : 'palette'}.${fmt.extension}`, fmt.mime)
      return text
    }
  })
  commands.register({
    id: 'palette_import_text',
    label: 'Set palette from text',
    group: 'Style',
    palette: false,
    params: { text: { type: 'string', required: true }, name: { type: 'string', default: '' } },
    enabled: (editor) => (stripOf(editor) ? true : 'There is no palette'),
    run: (editor, { text, name }: { text: string, name?: string }) => importPaletteText(editor, text, name ?? '')
  })
  commands.register({
    id: 'palette_import',
    label: 'Import palette',
    group: 'Style',
    interactive: true,
    enabled: (editor) => (stripOf(editor) ? true : 'There is no palette'),
    run: (editor) => {
      const input = document.createElement('input')
      input.type = 'file'
      input.accept = '.gpl,.hex,.txt,.json,text/plain,application/json'
      input.addEventListener('change', async () => {
        const file = input.files?.[0]
        if (!file) return
        try {
          const { imported, total } = importPaletteText(editor, await file.text(), file.name)
          if (imported < total) seAlert(`The palette holds ${imported} colours; the other ${total - imported} in the file did not fit.`)
        } catch (e) {
          seAlert((e as Error).message)
        }
      })
      input.click()
    }
  })
}
