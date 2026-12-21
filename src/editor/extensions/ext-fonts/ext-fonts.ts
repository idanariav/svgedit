/**
 * @file ext-fonts.ts
 *
 * Wires the <se-font-library> Google Fonts browser into the text panel:
 *   - points it at the bundled catalog,
 *   - applies a picked font (adds it to the font-family dropdown, selects it,
 *     and sets it on the current text),
 *   - restores previously downloaded fonts on startup so they work offline and
 *     appear in the dropdown.
 *
 * The download/cache/embed plumbing lives in fontStore.js (accessed through the
 * <se-font-library> element so it is bundled exactly once) and core/svg-exec.js.
 *
 * @license MIT
 */

import { defineFeature } from '../defineFeature.ts'
import { outlineText } from './textOutlines.ts'
import type { FontQuery, OutlineFont } from './textOutlines.ts'

const name = 'fonts'

type LocalFont = { family: string, style: string, blob: () => Promise<Blob> }
type FontKit = { create: (bytes: Uint8Array) => unknown }

const fromBase64 = (b64: string): Uint8Array => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))

/** The face of `family` that best matches the asked weight and slant, from the installed fonts (Chromium's `queryLocalFonts`). */
const pickLocal = (faces: LocalFont[], { weight, italic }: FontQuery): LocalFont | null => {
  const rank = (f: LocalFont): number => {
    const bold = /bold|black|heavy/i.test(f.style)
    const light = /thin|light/i.test(f.style)
    const slanted = /italic|oblique/i.test(f.style)
    return (slanted === italic ? 0 : 4) + (bold === (weight >= 600) ? 0 : 2) + (light && weight >= 400 ? 1 : 0)
  }
  return faces.slice().sort((a, b) => rank(a) - rank(b))[0] ?? null
}

export default defineFeature({
  name,
  async init (svgEditor) {
    const canv = svgEditor.svgCanvas
    const { $id } = canv

    let fontkit: FontKit | null = null
    const parsed = new Map<string, OutlineFont | null>()
    const keyOf = (q: FontQuery): string => `${q.family}|${q.weight >= 600}|${q.italic}`
    const queryOf = (el: Element): FontQuery => {
      const cs = getComputedStyle(el)
      return { family: cs.fontFamily.split(',')[0].trim().replace(/^['"]|['"]$/g, ''), weight: Number.parseFloat(cs.fontWeight) || 400, italic: cs.fontStyle !== 'normal' }
    }

    /** The font file for a family: the library's embedded copy, else an installed font the browser lets us read. */
    const loadFont = async (query: FontQuery): Promise<OutlineFont | null> => {
      const key = keyOf(query)
      if (parsed.has(key)) return parsed.get(key) ?? null
      fontkit ??= (await import('fontkit')) as unknown as FontKit
      let bytes: Uint8Array | null = null
      const embedded = (canv.getEncodableFonts() as Record<string, string> | undefined)?.[query.family]
      if (embedded) bytes = fromBase64(embedded)
      else if (query.family) {
        const queryLocal = (window as unknown as { queryLocalFonts?: () => Promise<LocalFont[]> }).queryLocalFonts
        try {
          const all = (await queryLocal?.call(window)) ?? []
          const face = pickLocal(all.filter((f) => f.family === query.family), query)
          if (face) bytes = new Uint8Array(await (await face.blob()).arrayBuffer())
        } catch { /* no permission */ }
      }
      let font: OutlineFont | null = null
      try { font = bytes ? (fontkit.create(bytes) as OutlineFont) : null } catch { font = null }
      // a collection holds several fonts: take the first
      const fonts = (font as unknown as { fonts?: OutlineFont[] } | null)?.fonts
      if (fonts?.length) font = fonts[0]
      parsed.set(key, font)
      return font
    }

    /** Replace the selected text by its outlines, in one undo step. */
    const createOutlines = async (): Promise<void> => {
      const [text] = canv.getSelectedElements().filter(Boolean)
      if (text?.tagName !== 'text') return
      // read every font first (the asynchronous part), then shape synchronously
      const needed = new Map<string, OutlineFont | null>()
      for (const el of [text, ...text.querySelectorAll('tspan')]) {
        const query = queryOf(el)
        needed.set(keyOf(query), await loadFont(query))
      }
      const result = outlineText(text as SVGTextContentElement, (q) => needed.get(keyOf(q)) ?? null)
      if ('error' in result) {
        window.seAlert(result.error)
        return
      }
      canv.transact('Text to outlines', () => {
        const built = canv.buildElementFromJson({ ...result.json, attr: { ...result.json.attr, id: canv.getNextId() } } as never) as Element | null
        if (!built) return
        const { id } = text
        const parent = text.parentElement as Element
        const next = text.nextElementSibling
        canv.deleteSelectedElements()
        const [created] = canv.insertLooseElements([{ parent, el: built, before: next?.id ? next : null }])
        if (created) {
          created.id = id
          canv.selectOnly([created], true)
        }
      })
    }

    svgEditor.commands.register({
      id: 'tool_text_outlines',
      label: 'Create outlines (text to paths)',
      group: 'Text',
      icon: 'text_outlines.svg',
      pd: true,
      enabled: () => {
        const sel = canv.getSelectedElements().filter(Boolean)
        return sel.length === 1 && sel[0].tagName === 'text' ? true : 'Select a text'
      },
      run: createOutlines
    })

    return {
      callback () {
        const fontLib = $id('tool_font_library')
        const fontSelect = $id('tool_font_family')
        if (!fontLib || !fontSelect) return

        const extPath = svgEditor.configObj.curConfig.extPath
        fontLib.setAttribute('catalog', `${extPath}/ext-fonts/google-fonts-catalog.json`)

        // Apply a picked font to the selected text and surface it in the dropdown
        fontLib.addEventListener('font-pick', (e) => {
          const { family } = (e as CustomEvent).detail
          fontSelect.addOption(family, family)
          fontSelect.value = family
          canv.setFontFamily(family)
        })

        // A font that finishes loading may be the one a selected text was missing: look at the panel again
        document.fonts?.addEventListener?.('loadingdone', () => svgEditor.topPanel?.updateContextPanel(), { signal: svgEditor.listenerAbort.signal })

        // Re-register cached fonts (offline) and list them in the dropdown
        fontLib.restoreCachedFonts().then((families) => {
          families.forEach(f => fontSelect.addOption(f, f))
        })
      }
    }
  }
})
