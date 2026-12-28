/**
 * Character and paragraph styles in Properties › Paragraph & Type: a picker per kind, "new from selection", "update the
 * style from the selection" (every text using it follows, except where it was overridden) and "clear overrides". The
 * definitions live in the class library (`kind` on the preset, so the host's storage adapter keeps them); the link a text
 * carries (`data-text-style` on characters, `data-para-style` on the text) and the logic are in `core/text-style.ts`.
 * @module textStyles
 * @license MIT
 */
import { getClass, getTextStyles, saveClass } from '../classLibrary.ts'
import type { TextStyleDef } from '@svgedit/svgcanvas/core/text-style.ts'

type Kind = TextStyleDef['kind']

const KINDS: Array<{ kind: Kind, select: string, prefix: string, label: string }> = [
  { kind: 'character', select: 'tool_char_style', prefix: 'tool_char_style', label: 'character style' },
  { kind: 'paragraph', select: 'tool_para_style', prefix: 'tool_para_style', label: 'paragraph style' }
]

const defOf = (name: string, kind: Kind): TextStyleDef | null => {
  const preset = getClass(name)
  return preset && preset.kind === kind ? { name, kind, attrs: preset.attrs } : null
}

/** Rebuild the pickers from the library and select the style the selection has. */
export const refreshTextStyles = (editor: EditorInstance): void => {
  const canvas = editor.svgCanvas
  for (const { kind, select } of KINDS) {
    const el = editor.$id(select) as unknown as { setAttribute: (n: string, v: string) => void, addOption: (v: string, t?: string) => void, value: string } | null
    if (!el) continue
    el.setAttribute('options', '')
    el.addOption('', 'None')
    for (const preset of getTextStyles(kind)) el.addOption(preset.name)
    const name = canvas.textStyleName(kind)
    el.value = name ?? ''
  }
}

/** Register the commands and listen to the pickers. */
export const initTextStyles = (editor: EditorInstance): void => {
  const canvas = editor.svgCanvas
  const needText = (): true | string => canvas.getSelectedElements().some((el) => el?.tagName === 'text') ? true : 'Select a text'

  for (const { kind, select, prefix, label } of KINDS) {
    const named = (): TextStyleDef | null => {
      const name = canvas.textStyleName(kind)
      return name ? defOf(name, kind) : null
    }

    editor.commands.register({
      id: `${prefix}_new`,
      label: `New ${label} from selection`,
      group: 'Text',
      enabled: needText,
      run: async () => {
        const name = (await window.sePrompt(`Name of the new ${label}:`, '', { title: `New ${label}` }, editor.$container))?.trim()
        if (!name) return
        // The library is keyed by name: saving would replace that class or style (Redefine is what updates a style).
        if (getClass(name)) {
          window.seAlert(`A class or style named "${name}" already exists.`)
          return
        }
        const def = canvas.captureTextStyle(kind, name)
        saveClass({ name, scope: 'text', kind, attrs: def.attrs })
        canvas.applyTextStyle(def)
        refreshTextStyles(editor)
      }
    })

    editor.commands.register({
      id: `${prefix}_update`,
      label: `Redefine ${label} from selection`,
      group: 'Text',
      enabled: () => named() ? true : `The selection has no ${label}`,
      run: () => {
        const before = named()
        if (!before) return
        const after = canvas.captureTextStyle(kind, before.name)
        saveClass({ name: before.name, scope: 'text', kind, attrs: after.attrs })
        canvas.updateTextStyleUsers(before, after)
        refreshTextStyles(editor)
      }
    })

    editor.commands.register({
      id: `${prefix}_clear`,
      label: `Clear ${label} overrides`,
      group: 'Text',
      enabled: () => {
        const def = named()
        return def && canvas.textStyleOverrides(def).length ? true : `Nothing overrides the ${label}`
      },
      run: () => {
        const def = named()
        if (def) canvas.clearTextStyleOverrides(def)
        refreshTextStyles(editor)
      }
    })

    editor.$req(select).addEventListener('change', (evt) => {
      const name = String((evt as CustomEvent).detail?.value ?? (evt.target as HTMLSelectElement).value ?? '')
      if (!name) {
        // None: the values stay, the link goes
        if (kind === 'character') canvas.setTextStyle({ 'data-text-style': null }, 'Remove character style')
        else canvas.removeParagraphStyleLink()
      } else {
        const def = defOf(name, kind)
        if (def) canvas.applyTextStyle(def)
      }
      editor.topPanel.updateContextPanel()
    })
  }
}
