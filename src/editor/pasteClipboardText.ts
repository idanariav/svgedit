/**
 * pasteClipboardText.ts — shared parsing rule for pasted clipboard text.
 *
 * Both the native `paste` DOM event handler and the keydown fallback (see
 * pasteFallbackArmer.js) need to tell apart svgedit's own internal clipboard
 * payload (JSON mirrored onto the system clipboard by `copySelectedElements`)
 * from an external SVG document (e.g. "Copy as SVG" from another app). This
 * module is the single place that classification happens so the two paths
 * can't drift apart.
 *
 * @module pasteClipboardText
 */

/** @returns `null` when `text` isn't recognized as either kind of pasteable content. */
export const classifyClipboardText = (text: string | null | undefined): { type: 'internal', data: object[] } | { type: 'external-svg' } | null => {
  if (!text) return null
  try {
    const parsed = JSON.parse(text)
    // a list of elements, not any JSON array: a note's `["a", 1]` built <undefined> elements into the drawing
    if (Array.isArray(parsed) && parsed.length && parsed.every((e) => typeof e?.element === 'string')) return { type: 'internal', data: parsed }
  } catch { /* not internal JSON, fall through */ }
  if (/<svg[\s\S]*<\/svg>/i.test(text)) return { type: 'external-svg' }
  return null
}
