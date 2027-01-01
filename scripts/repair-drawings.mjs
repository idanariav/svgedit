#!/usr/bin/env node
/**
 * One-off repair of already-saved drawings: rewrites the .svg files themselves,
 * so the editor never has to carry a load-time sanitizer for old corruption.
 *
 *   node scripts/repair-drawings.mjs <file-or-dir>...          # dry run: lists what would change
 *   node scripts/repair-drawings.mjs --write <file-or-dir>...  # rewrite the files in place
 *
 * Handles plain `.svg` files and the Obsidian plugin's `.md` drawings (the ```svg
 * / ```compressed-svg block, and the saved "## Versions" snapshots).
 *
 * Each repair is a narrow text rewrite (the rest of the file is left byte-for-byte
 * as it was). When a repair has been run over every drawing you care about, delete
 * it from REPAIRS — this list is meant to shrink, not grow forever (it is empty when every drawing is clean).
 */
import { readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import LZString from 'lz-string'
import { retracedLine, withoutIdentityItems, unhashedColor, unscaledOffset, EDITOR_CURSOR_RE } from '../packages/svgcanvas/core/drawing-invariants.ts'
import { fxRoundingDrift } from '../packages/svgcanvas/core/live-effects.ts'
import { EMBEDDED_FACE_RE, cssFontFamily } from '../packages/svgcanvas/core/font-use.ts'
import { blurReach, blurRegion, collapsesBoxRegion, ownsBlurRegion, statedBox } from '../packages/svgcanvas/core/blur-region.ts'
import { init as liveEffectsDistortInit } from '../packages/svgcanvas/core/live-effects-distort.ts'
import { init as warpInit } from '../packages/svgcanvas/core/warp.ts'
import { init as distortInit } from '../packages/svgcanvas/core/distort.ts'
import { init as rotate3dInit } from '../packages/svgcanvas/core/rotate3d.ts'

// the live effects a drawing can name, registered as the canvas registers them
for (const init of [liveEffectsDistortInit, warpInit, distortInit, rotate3dInit]) init()

/** The element `markup` holds, as far as the `blur-region.ts` readers need one (Node has no DOM). */
const readTags = (markup) => {
  const top = { children: [] }
  const open = [top]
  for (const [, end, name, attrs, selfClosing] of markup.matchAll(/<(\/?)([a-zA-Z][\w:.-]*)((?:[^<>"'/]|"[^"]*"|'[^']*'|\/(?!>))*)(\/?)>/g)) {
    if (end) {
      if (open.length > 1) open.pop()
      continue
    }
    const own = new Map(Array.from(attrs.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g), (a) => [a[1], a[2] ?? a[3]]))
    const el = {
      localName: name,
      children: [],
      getAttribute: (key) => own.get(key) ?? null,
      hasAttribute: (key) => own.has(key),
      querySelectorAll: () => el.children.flatMap((c) => [c, ...c.querySelectorAll()])
    }
    open.at(-1).children.push(el)
    if (!selfClosing) open.push(el)
  }
  return top.children[0] ?? null
}

/**
 * Each entry is `{ name, run(source) => source }`, a narrow text rewrite of one SVG. The earlier
 * ones (NaN tspans, `undefined` text in <defs>, stacked translate(), empty <path> elements) ran
 * over the vault and were deleted; `git log -- scripts/repair-drawings.mjs` has them as templates.
 * @typedef {{name: string, run: (source: string) => string}} Repair
 * @type {Repair[]}
 */
export const REPAIRS = [
  {
    // The font library wrote a family as it was named, and CSS drops one with a digit-led word (`Press Start 2P`, `Exo 2`):
    // the text was drawn in another font, and so was an export's @font-face (checkDrawing's `unquoted-font-family`). Quotes it.
    name: 'unquoted-font-family',
    run: (source) => source
      .replace(/<[a-zA-Z](?:[^<>"']|"[^"]*"|'[^']*')*>/g, (tag) => tag.replace(/(\sfont-family=")([^"&]*)(")/, (whole, open, value, close) =>
        open + cssFontFamily(value) + close))
      .replace(EMBEDDED_FACE_RE, (rule, family) => family.includes('&') ? rule : rule.replace(family, cssFontFamily(family)))
  },
  {
    // Every export of a file that was exported and opened again added another copy of each embedded font (checkDrawing's
    // `duplicate-font-face`). Keeps the first copy of each, and drops a <style> left empty. Run after the quoting above.
    name: 'duplicate-font-face',
    run: (source) => {
      const seen = new Set()
      return source.replace(/(?:\n[ \t]*)?<style\b[^<>]*(?<!\/)>([\s\S]*?)<\/style>/g, (whole, css) => {
        const kept = css.replace(EMBEDDED_FACE_RE, (face) => seen.has(face) || !seen.add(face) ? '' : face)
        if (kept === css) return whole
        return kept.trim() ? whole.replace(css, () => kept) : ''
      })
    }
  },
  {
    // Ungroup (and Duplicate / Copy out of a group) multiplied an opacity written as a percentage by the text, leaving
    // `opacity="NaN"` (checkDrawing's `bad-number`). Every renderer ignores it, so dropping it leaves the picture as drawn.
    name: 'nan-opacity',
    run: (source) => source.replace(/<[a-zA-Z](?:[^<>"']|"[^"]*"|'[^']*')*>/g, (tag) => tag.replace(/\sopacity="NaN"/, ''))
  },
  {
    // Pasting text that was a JSON array but not the editor's clipboard (copied from a note) built an empty <undefined>
    // element per entry into the drawing (checkDrawing's `undefined-element`). Removes them.
    name: 'undefined-element',
    run: (source) => source.replace(/(?:\n[ \t]*)?<undefined\b[^<>]*?(?:\/>|>\s*<\/undefined>)/g, '')
  },
  {
    // Deleting, expanding or moving away the shape of a Draw Inside group left its art marked as Draw Inside art in what is now
    // a plain group (checkDrawing's `draw-inside`): Set Clip passes over it and copies stay inside it. Takes the mark off; the
    // art keeps its clip. Art in its group, and copies inside a clip, mask or other definition, are left alone.
    name: 'stray-draw-inside-art',
    run: (source) => {
      const above = []
      return source.replace(/<(\/?)([a-zA-Z][\w:-]*)((?:[^<>"']|"[^"]*"|'[^']*')*?)(\/?)>/g, (tag, end, name, attrs, selfClosing) => {
        if (end) { above.pop(); return tag }
        const stray = /\sse:draw-inside-art="/.test(attrs) && !above.at(-1)?.wrap && !above.some((a) => a.definition)
        if (!selfClosing) above.push({ wrap: /\sse:draw-inside="/.test(attrs), definition: /^(defs|clipPath|mask|symbol|pattern|marker)$/.test(name) })
        return stray ? tag.replace(/\sse:draw-inside-art="[^"]*"/, '') : tag
      })
    }
  },
  {
    // Crop Image drew its dashed box and eight handles beside the image, inside the drawing, and a save while cropping (or
    // any way out but Apply / Cancel) kept them (checkDrawing's `crop-box-leak`). Removes that group, with its line.
    name: 'crop-box-leak',
    run: (source) => source.replace(/(?:\n[ \t]*)?<g\b[^<>]*(?<!\/)>\s*<rect\b(?=[^<>]*\sfill="transparent")(?=[^<>]*\sstroke="#3b82f6")[^<>]*\/>(?:\s*<circle\b(?=[^<>]*\sfill="#3b82f6")(?=[^<>]*\sstroke="#fff")[^<>]*\/>){8}\s*<\/g>/g, '')
  },
  {
    // A boolean, a cut or a join took the path out from under a text on it (checkDrawing's `dangling-ref`): the text draws
    // nothing and cannot be clicked. It becomes plain text. Where it was is lost with the path, so it lands at the
    // drawing's top left, one line down, to be dragged back into place.
    name: 'lost-text-rail',
    run: (source) => {
      const ids = new Set(Array.from(source.matchAll(/\sid="([^"]*)"/g), (m) => m[1]))
      return source.replace(/(<text\b[^>]*(?<!\/)>)([\s\S]*?)(<\/text>)/g, (whole, open, content, close) => {
        const rail = /<textPath\b[^>]*?\s(?:xlink:)?href="#([^"]*)"/.exec(content)?.[1]
        if (rail === undefined || ids.has(rail)) return whole
        const size = parseFloat(/\sfont-size="([^"]*)"/.exec(open)?.[1] ?? '') || 24
        const placed = open.replace(/\s[xy]="[^"]*"/g, '').replace(/>$/, ` x="0" y="${size}">`)
        return placed + content.replace(/<textPath\b[^>]*?(?:\/>|>([\s\S]*?)<\/textPath>)/g, (tp, inner) => inner ?? '') + close
      })
    }
  },
  {
    // Set Clip copied a group or an image into the <clipPath> as it was, which clips everything away: the clipped object
    // vanished (checkDrawing's `clip-content`). The group's shapes go straight into the clip path, each under the group's
    // transform, and an image becomes the rectangle of its box.
    name: 'clip-content',
    run: (source) => source.replace(/(<clipPath\b[^>]*(?<!\/)>)([\s\S]*?)(<\/clipPath>)/g, (whole, open, content, close) => {
      if (!/<(?:g|a|image)\b/.test(content)) return whole
      const above = []
      let depth = 0
      const placed = (tag) => {
        const chain = above.filter(Boolean)
        if (!chain.length) return tag
        const own = /\stransform="([^"]*)"/.exec(tag)?.[1]
        const transform = ` transform="${[...chain, own].filter(Boolean).join(' ')}"`
        return own === undefined ? tag.replace(/(\s*\/?>)$/, `${transform}$1`) : tag.replace(/\stransform="[^"]*"/, transform)
      }
      const fixed = content.replace(/<(\/?)([a-zA-Z][\w:-]*)\b[^>]*?(\/?)>/g, (tag, end, name, selfClosing) => {
        if (name === 'g' || name === 'a') {
          if (end) above.pop()
          else if (!selfClosing) above.push(/\stransform="([^"]*)"/.exec(tag)?.[1])
          return ''
        }
        if (name === 'image') {
          if (end) return ''
          const kept = tag.match(/\s(?:id|x|y|width|height|transform)="[^"]*"/g)?.join('') ?? ''
          return placed(`<rect${kept}/>`)
        }
        if (end) { depth--; return tag }
        const top = depth === 0
        if (!selfClosing) depth++
        return top ? placed(tag) : tag
      })
      return open + fixed + close
    })
  },
  {
    // The editor kept its interaction state on the drawing until roadmap R11 (it is a sheet outside the drawing now), and
    // saving stripped it only at the head of a `style`: a `pointer-events: inherit` it appended after a shape's own
    // declarations was saved, as was a layer's `pointer-events: all / none` and the `pointer-events: none` that replaced a
    // dimmed sibling's style (checkDrawing's `editor-pointer-events`). Drops those declarations and a `style` left empty.
    // A drawing that set `pointer-events: none` as its whole style on purpose would lose it too: read the dry run.
    name: 'editor-pointer-events',
    run: (source) => source.replace(/<([a-zA-Z][\w:-]*)\b[^>]*\sstyle="[^"]*"[^>]*>/g, (tag, name) => {
      const layer = name === 'g' && /\sclass="(?:[^"]*\s)?layer(?:\s[^"]*)?"/.test(tag)
      return tag.replace(/\sstyle="([^"]*)"/, (attr, value) => {
        const decls = value.split(';').map((d) => d.trim()).filter(Boolean)
        const whole = decls.length === 1 && /^pointer-events\s*:\s*none$/i.test(decls[0])
        const kept = whole ? [] : decls.filter((d) => !(/^pointer-events\s*:\s*inherit$/i.test(d) || (layer && /^pointer-events\s*:/i.test(d))))
        if (kept.length === decls.length) return attr
        return kept.length ? ` style="${kept.join('; ')};"` : ''
      })
    })
  },
  {
    // An undo after editing inside a group brought back the dimming of the group's siblings (setContext's synthetic
    // `opacity="0.33"`), and it was saved: whole layers, groups and texts at 33% (checkDrawing's `dimmed-leak`). Drops an
    // `opacity` of exactly 0.33 from any element, and any `opacity` from a never-rendered one. A 33% opacity set on purpose
    // would go too, so read the dry run before writing.
    name: 'dimmed-leak',
    run: (source) => source.replace(/<([a-zA-Z][\w:-]*)\b[^>]*>/g, (tag, name) =>
      ['title', 'desc', 'metadata', 'defs', 'style'].includes(name)
        ? tag.replace(/\sopacity="[^"]*"/, '')
        : tag.replace(/\sopacity="0\.33"/, ''))
  },
  {
    // The Pen closed a path finished by a click on its last point (`M A L B L A Z`): the line it
    // was meant to be is `M A L B` (checkDrawing's `retraced-path`).
    name: 'retraced-path',
    run: (source) => source.replace(/<path\b[^>]*>/g, (tag) => tag.replace(/(\sd=")([^"]*)(")/, (whole, open, d, close) => {
      const line = retracedLine(d)
      const n = (v) => Number(v.toFixed(6))
      return line ? `${open}M${n(line[0][0])},${n(line[0][1])} L${n(line[1][0])},${n(line[1][1])}${close}` : whole
    }))
  },
  {
    // Saving dropped every `style` that began with the editor's `pointer-events` state, and a feathered mask's silhouette
    // keeps its feather in exactly such a style: the mask came back hard-edged (checkDrawing's `mask-feather-lost`). The
    // masked element still says how much (`data-feather`), so its mask's children get the style `applyFeatherTo`
    // (clip-mask.ts) gives them.
    name: 'mask-feather-lost',
    run: (source) => {
      const feathers = new Map()
      for (const [tag] of source.matchAll(/<[a-zA-Z][^>]*\sdata-feather="[^"]*"[^>]*>/g)) {
        const px = Number(/\sdata-feather="([^"]*)"/.exec(tag)[1])
        const id = /\smask="url\(\s*['"]?#([^'")\s]+)/.exec(tag)?.[1]
        if (id && px) feathers.set(id, px)
      }
      if (!feathers.size) return source
      return source.replace(/(<mask\b[^>]*>)([\s\S]*?)(<\/mask>)/g, (whole, open, content, close) => {
        const px = feathers.get(/\sid="([^"]*)"/.exec(open)?.[1])
        if (!px) return whole
        const a = Math.abs(px)
        const style = px < 0
          ? `fill-opacity: 1 !important; opacity: 1 !important; fill: #666666 !important; stroke: #ffffff !important; stroke-width: ${a} !important; filter: blur(${(a * 0.6).toFixed(1)}px);`
          : `fill: #ffffff !important; fill-opacity: 1 !important; opacity: 1 !important; stroke: none !important; filter: blur(${px}px);`
        let depth = 0
        const fixed = content.replace(/<(\/?)[a-zA-Z][^>]*?(\/?)>/g, (tag, end, selfClosing) => {
          if (end) { depth--; return tag }
          const direct = depth === 0
          if (!selfClosing) depth++
          if (!direct || /\sstyle="[^"]*blur\(/.test(tag)) return tag
          return /\sstyle="/.test(tag)
            ? tag.replace(/\sstyle="([^"]*)"/, (m, v) => ` style="${v.trim().replace(/;?$/, ';')} ${style}"`)
            : tag.replace(/(\/?>)$/, ` style="${style}"$1`)
        })
        return open + fixed + close
      })
    }
  },
  {
    // The saver wrote relative path commands rounding each delta on its own, so the error piled up along a long path; a
    // live-effect path whose `d` drifted that way read as edited and the next selection dropped the effect (checkDrawing's
    // `fx-rounding-drift`). Writes the effect's output back as `d` (2 decimals), for a path whose only stage is the
    // effect and whose drift stays within a unit.
    name: 'fx-rounding-drift',
    run: (source) => source.replace(/<path\b[^>]*>/g, (tag) => {
      const attr = (name) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1]
      const src = attr('se:fx-d')
      if (!src || /\sse:(?!fx-d)[\w-]+-d="/.test(tag)) return tag
      const out = fxRoundingDrift(src, attr('se:fx') ?? '', attr('d') ?? '')
      if (!out) return tag
      const d = out.replace(/-?\d*\.?\d+(?:e-?\d+)?/g, (n) => String(Number(Number(n).toFixed(2))))
      return tag.replace(/(\sd=")[^"]*(")/, `$1${d}$2`)
    })
  },
  {
    // A press on a shape that wobbled under the drag threshold still set the drag up and baked it: the drag's identity translate
    // was left in front of the shape's transform, `matrix(1 0 0 1 0 0) matrix(…)` (checkDrawing's `identity-transform`).
    // Drops the identity items of every transform, and a transform left empty.
    name: 'identity-transform',
    run: (source) => source.replace(/(\s)transform="([^"]*)"/g, (whole, space, value) => {
      const kept = withoutIdentityItems(value)
      if (kept === value.trim()) return whole
      return kept ? `${space}transform="${kept}"` : ''
    })
  },
  {
    // The text edit wrote its cursor on the <text> (`cursor: text` while editing, `cursor: move` after) and it was saved
    // (checkDrawing's `editor-cursor-style`). Drops that declaration from a <text>'s style, and a style left empty.
    name: 'editor-cursor-style',
    run: (source) => source.replace(/<text\b[^>]*\sstyle="[^"]*"[^>]*>/g, (tag) => tag.replace(/\sstyle="([^"]*)"/, (attr, value) => {
      if (!EDITOR_CURSOR_RE.test(value)) return attr
      const kept = value.split(';').map((d) => d.trim()).filter((d) => d && !EDITOR_CURSOR_RE.test(d))
      return kept.length ? ` style="${kept.join('; ')};"` : ''
    }))
  },
  {
    // Ungrouping a pasted SVG (an Excalidraw export) put the file's `<metadata>`, `<defs><style/></defs>` and id-less `<mask/>`s
    // in the layer as if they were shapes (checkDrawing's `resource-in-layer`; `hoist-resources.ts` keeps them out now). Drops
    // those that nothing can use, in the layers only: an empty `<metadata>`, a `<defs>` holding at most an empty `<style>`,
    // a `<mask>` with no attributes and no content. A resource with an id or content is left for checkDrawing to report.
    name: 'resource-in-layer',
    run: (source) => {
      const start = source.search(/<g\b[^>]*\sclass="(?:[^"]*\s)?layer(?:\s[^"]*)?"[^>]*>/)
      if (start < 0) return source
      const layers = source.slice(start)
        .replace(/\s*<metadata\b[^>]*?(?:\/>|>\s*<\/metadata>)/g, '')
        .replace(/\s*<mask\s*(?:\/>|>\s*<\/mask>)/g, '')
        .replace(/\s*<defs\b[^>]*?(?:\/>|>\s*(?:<style\b[^>]*?(?:\/>|>\s*<\/style>)\s*)?<\/defs>)/g, '')
      return source.slice(0, start) + layers
    }
  },
  {
    // The save layout indented the rows of a text, one <tspan> per line, inside `xml:space="preserve"`: every viewer but the
    // editor (whose loader trims it) rendered the indentation as spaces, so a centred label drifted left in the PNG export
    // and the note's embed (checkDrawing's `text-whitespace`). Drops whitespace-only text holding a line break between the tags inside
    // a <text>, which is what the editor's loader does; a space between two styled runs has none and stays.
    name: 'text-whitespace',
    run: (source) => source.replace(/(<text\b(?:[^>]*[^/>])?>)([\s\S]*?)(<\/text>)/g, (whole, open, content, close) =>
      /</.test(content) ? open + content.replace(/^\s*[\r\n]\s*(?=<)|(>)\s*[\r\n]\s*(?=<)|(>)\s*[\r\n]\s*$/g, '$1$2') + close : whole)
  },
  {
    // Renaming a layer escaped the name before storing it as the title's text, so `Tom's` became `Tom&#x27;s` (saved as
    // `Tom&amp;#x27;s`), once more on every later rename (checkDrawing's `layer-name-escaped`). Takes the extra levels off a
    // layer's title. A layer named with a literal `&amp;` on purpose would lose it: read the dry run.
    name: 'layer-name-escaped',
    run: (source) => source.replace(/(<g\b[^>]*\sclass="(?:[^"]*\s)?layer(?:\s[^"]*)?"[^>]*>\s*<title\b[^>]*>)([^<]*)(<\/title>)/g, (whole, open, name, close) => {
      let out = name
      for (let last; last !== out;) {
        last = out
        out = out.replace(/&amp;(amp|lt|gt|quot|#x27);/g, '&$1;')
      }
      return open + out + close
    })
  },
  {
    // The colour dialog read only six-digit hex colours and fractional offsets, so applying a loaded gradient saved `#blue`
    // (which paints black) and turned `offset="50%"` into `50` (checkDrawing's `gradient-stop-value`). Takes the `#` off a
    // name or function, and divides such an offset by 100 again. A stop opacity written as a percentage was lost for good.
    name: 'gradient-stop-value',
    run: (source) => source.replace(/<(linearGradient|radialGradient)\b((?:[^>]*[^/>])?)>([\s\S]*?)<\/\1>/g, (whole, tag, attrs, content) => {
      const attr = (name) => new RegExp(`\\s${name}="([^"]*)"`).exec(attrs)?.[1] ?? null
      const stops = content.replace(/<stop\b[^>]*>/g, (stop) => stop
        .replace(/(stop-color(?:="|\s*:\s*))([^";]+)/g, (m, head, color) => head + (unhashedColor(color) ?? color))
        .replace(/(\soffset=")([^"]*)/, (m, head, offset) => head + (unscaledOffset(offset, attr) ?? offset)))
      return `<${tag}${attrs}>${stops}</${tag}>`
    })
  },
  {
    // Copying a gradient or filter (the gradient tool, flip, recolor, the colour dialog) kept the ids of its stops and
    // primitives (checkDrawing's `duplicate-id`). The first element keeps the id, later ones drop it.
    name: 'duplicate-inner-id',
    run: (source) => {
      const seen = new Set()
      return source.replace(/<(?:stop|fe[A-Z]\w*)\b[^>]*>/g, (tag) => tag.replace(/\sid="([^"]*)"/, (attr, id) => {
        if (seen.has(id)) return ''
        seen.add(id)
        return attr
      }))
    }
  },
  {
    // The eyedropper's Copy style wrote the source's paint onto a layered object's generated layers as if they were shapes
    // of the group (checkDrawing's `paint-layers`): a stroke layer got a fill that covers what is under it, a fill or
    // outline layer got a border. Sets the property the layer does not paint back to `none`. The layer's own colour was
    // overwritten and cannot be recovered: check the object's Appearance rows after.
    name: 'repainted-paint-layer',
    run: (source) => source.replace(/<[a-zA-Z][\w:-]*\b[^>]*\sse:layer="(stroke|fill|outline)"[^>]*>/g, (tag, kind) => {
      const other = kind === 'stroke' ? 'fill' : 'stroke'
      const own = new RegExp(`(\\s${other}=")[^"]*(")`)
      return own.test(tag) ? tag.replace(own, '$1none$2') : tag.replace(/\s*(\/?>)$/, ` ${other}="none"$1`)
    })
  },
  {
    // Copy style between two elements sharing one arrowhead (a mirror twin and its source) removed the marker both pointed
    // at (checkDrawing's `dangling-ref`). Drops a reference to an editor-made marker that is not in the drawing: it already
    // draws nothing, so the picture is unchanged; pick the arrowhead again.
    name: 'dangling-marker',
    run: (source) => source.replace(/\smarker-(?:start|mid|end)="url\(#(mkr_(?:start|mid|end)_[^)"]+)\)"/g, (attr, id) =>
      source.includes(`id="${id}"`) ? attr : '')
  },
  {
    // A gradient or pattern left as the current paint was written on shapes drawn in a drawing that did not hold it (after
    // New or Open, or undoing the step that made it; checkDrawing's `dangling-ref`). The paint is lost and already draws
    // nothing, so it becomes `none`: the picture is unchanged, and the shape can be selected and painted again.
    name: 'dangling-paint',
    run: (source) => {
      const ids = new Set(Array.from(source.matchAll(/\sid="([^"]*)"/g), (m) => m[1]))
      return source.replace(/<[a-zA-Z](?:[^<>"']|"[^"]*"|'[^']*')*>/g, (tag) =>
        tag.replace(/(\s(?:fill|stroke)=")url\(#(svg_\d+)\)(")/g, (whole, open, id, close) => ids.has(id) ? whole : `${open}none${close}`))
    }
  },
  {
    // An arrowhead picked for a line that took its stroke from its group was painted fill="null" stroke="null"
    // (checkDrawing's `null-paint`). Both are ignored by every renderer, so dropping them leaves the picture unchanged; the
    // head takes the line's colour at the line's next edit.
    name: 'null-marker-paint',
    run: (source) => source.replace(/<marker\b[^>]*\sse_type="[^"]*"[\s\S]*?<\/marker>/g, (marker) =>
      marker.replace(/\s(?:fill|stroke)="null"/g, ''))
  },
  {
    // A turn baked into a width stroke scaled its width by the matrix's diagonal, which a quarter turn takes to zero
    // (checkDrawing's `se:taper-style` rule). The outline drawn is still right but the width is lost and the next edit
    // would draw it 1 unit wide: drops the live data and keeps the outline as a plain filled path.
    name: 'zero-width-stroke',
    run: (source) => source.replace(/<path\b[^>]*>/g, (tag) => /\sse:taper-style="0\|/.test(tag)
      ? tag.replace(/\sse:(?:taper|taper-d|taper-style|taper-dash|width-profile|nib|nib-c|orig-d|corner-radius|fx|fx-d)="[^"]*"/g, '')
      : tag)
  },
  {
    // The image dialog's editable SVG import put the file's elements in the drawing unsanitized, so its scripts and event
    // handlers were saved (checkDrawing's `active-content`). Drops them; opening the drawing does too, this is for the ones
    // only shown in notes.
    name: 'active-content',
    run: (source) => source
      .replace(/\s*<script\b(?:"[^"]*"|'[^']*'|[^'">])*?(?:\/>|>(?:<!\[CDATA\[[\s\S]*?\]\]>|[\s\S])*?<\/script>)/g, '')
      .replace(/<[a-zA-Z](?:"[^"]*"|'[^']*'|[^'">])*>/g, (tag) =>
        tag.replace(/(\s[\w:.-]+)\s*=\s*("[^"]*"|'[^']*')/g, (attr, name) => /^\son/i.test(name) ? '' : attr))
  },
  {
    // Split Into Grid gave every cell the shape's own effect filter, whose region is one element's: the other cells were
    // clipped or not drawn (checkDrawing's `shared-effect-filter`). Each wearer after the first gets a copy; the next
    // open sizes every region to its element.
    name: 'shared-effect-filter',
    run: (source) => {
      const ids = new Set(Array.from(source.matchAll(/\sid="([^"]*)"/g), (m) => m[1]))
      let out = source
      for (const [block] of source.matchAll(/<filter\b[^>]*\sdata-fx="[^"]*"[^>]*(?<!\/)>[\s\S]*?<\/filter>/g)) {
        const open = block.slice(0, block.indexOf('>'))
        const id = /\sid="([^"]*)"/.exec(open)?.[1]
        if (id === undefined || !open.includes('filterUnits="userSpaceOnUse"')) continue
        const worn = ` filter="url(#${id})"`
        const copies = []
        // a clip's shape draws with no filter; silhouettes that only copy one another in <defs> are no harm
        const within = (name) => Array.from(out.matchAll(new RegExp(`<${name}\\b[^>]*(?<!/)>[\\s\\S]*?</${name}>`, 'g')), (m) => [m.index, m.index + m[0].length])
        const [clips, defs] = [within('clipPath'), within('defs')]
        const inside = (ranges, at) => ranges.some(([from, to]) => at >= from && at < to)
        const drawn = Array.from(out.matchAll(/<[a-zA-Z][^>]*>/g)).filter((m) => m[0].includes(worn) && !inside(clips, m.index))
        if (drawn.length < 2 || drawn.every((m) => inside(defs, m.index))) continue
        const others = new Set(drawn.slice(1).map((m) => m.index))
        out = out.replace(/<[a-zA-Z][^>]*>/g, (tag, at) => {
          if (!others.has(at)) return tag
          let n = 2
          while (ids.has(`${id}_${n}`)) n++
          const copy = `${id}_${n}`
          ids.add(copy)
          copies.push(block.replace(` id="${id}"`, ` id="${copy}"`))
          return tag.replace(worn, ` filter="url(#${copy})"`)
        })
        if (copies.length) out = out.replace(block, () => block + copies.join(''))
      }
      return out
    }
  },
  {
    // Copy style onto a brushed path, and the opacity field after node editing one, wrote over the `opacity="0"` that hides
    // its centre line (checkDrawing's `brush-spine-shown`).
    name: 'brush-spine-shown',
    run: (source) => source.replace(/<path\b[^<>]*?\sse:art-spine="[^"]*"[^<>]*?>/g, (tag) => {
      if (/\sopacity="0"/.test(tag)) return tag
      return /\sopacity="[^"]*"/.test(tag)
        ? tag.replace(/\sopacity="[^"]*"/, ' opacity="0"')
        : tag.replace(/\s*(\/?)>$/, ' opacity="0"$1>')
    })
  },
  {
    // Ungroup on a brushed path set the brush's own machinery free beside its art: a hidden copy of the artwork and the
    // invisible spine (checkDrawing's `brush-leftover`). Both go, and the art's group loses its mark. One that was since
    // shown, or that something else points at, stays and only loses the mark.
    name: 'brush-leftover',
    run: (source) => {
      const open = [] // per open element: whether it is a brushed group
      let out = ''
      let kept = 0
      let dropping = 0 // depth inside an element being removed
      for (const m of source.matchAll(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<(\/?)([a-zA-Z][\w:.-]*)((?:\s+[^\s=/>]+="[^"]*")*)\s*(\/?)>/g)) {
        const [tag, end, name, attrs, selfClosing] = m
        if (!name) continue // a comment or CDATA
        const after = m.index + tag.length
        if (dropping) {
          if (end) dropping--
          else if (!selfClosing) dropping++
          if (!dropping) kept = after
          continue
        }
        if (end) {
          open.pop()
          continue
        }
        const part = /\sse:art-(src|out|spine)="/.exec(attrs)?.[1]
        if (part && !open.at(-1)) {
          const id = /\sid="([^"]*)"/.exec(attrs)?.[1]
          const unseen = part === 'src' ? /\sdisplay="none"/.test(attrs) : part === 'spine' && /\sopacity="0"/.test(attrs)
          if (unseen && !(id && source.includes(`#${id}"`))) {
            out += source.slice(kept, m.index).replace(/\n[ \t]*$/, '')
            kept = after
            if (!selfClosing) dropping = 1
            continue
          }
          out += source.slice(kept, m.index) + tag.replace(/\sse:art-(?:src|out|spine)="[^"]*"/, '')
          kept = after
        }
        if (!selfClosing) open.push(/\sse:art-brush="/.test(attrs))
      }
      return out + source.slice(kept)
    }
  },
  {
    // A double-click inside a mask made the shape or text under it the editing context, and what was drawn next went into
    // it, where nothing draws it (checkDrawing's `shape-in-shape`). Moves each such object out, to just after the shape that
    // holds it, so it counts in the mask (or group) again. It was drawn in the page's coordinates: under a moved or turned
    // object it comes back offset by that much, so look at the masked object after.
    name: 'shape-in-shape',
    // Before `text-in-shape`, whose pattern is for a shape holding no other shape.
    run: function lift (source) {
      const holds = /^(?:rect|circle|ellipse|line|polyline|polygon|path|image|use|text)$/
      const drawn = /^(?:rect|circle|ellipse|line|polyline|polygon|path|image|use|g|text|svg|foreignObject)$/
      const token = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<(\/?)([a-zA-Z][\w:.-]*)((?:\s+[^\s=/>]+="[^"]*")*)\s*(\/?)>/g
      const open = [] // the elements open here, outermost first: their tag names
      const moved = [] // what is waiting for the holder to close
      let holder = -1 // depth of the outermost shape that holds something
      let taking = null // the object being moved out: { from, depth }
      let out = ''
      let kept = 0
      for (const m of source.matchAll(token)) {
        const [tag, end, name, , selfClosing] = m
        if (!name) continue // a comment or CDATA
        const after = m.index + tag.length
        if (!end) {
          const parent = open.findIndex((t) => holds.test(t))
          if (!taking && parent >= 0 && drawn.test(name) && !open.includes('foreignObject') && !open.includes('metadata')) {
            taking = { from: m.index, depth: open.length }
            holder = parent
          }
          if (!selfClosing) open.push(name)
        } else {
          open.pop()
        }
        if (taking && open.length === taking.depth) {
          out += source.slice(kept, taking.from).replace(/\n[ \t]*$/, '')
          moved.push(source.slice(taking.from, after))
          kept = after
          taking = null
        }
        if (end && open.length === holder && !taking) {
          out += source.slice(kept, after) + moved.splice(0).join('')
          kept = after
          holder = -1
        }
      }
      out += source.slice(kept)
      return out === source ? out : lift(out) // what was moved out may hold something itself
    }
  },
  {
    // Typing while a command had moved the selection off the edited text wrote the words into the selected shapes (checkDrawing's
    // `text-in-shape`): nothing draws them. Takes the words and rows out of the shape, keeping its other children. A group
    // written to this way lost its contents (`stray-text`): take it back from File Recovery or the note's saved versions.
    name: 'text-in-shape',
    run: (source) => source.replace(/<(rect|circle|ellipse|line|polyline|polygon|path|image|use)\b((?:"[^"]*"|'[^']*'|[^'"<>/]|\/(?!>))*)>([\s\S]*?)<\/\1>/g, (whole, tag, attrs, content) => {
      const kept = content.replace(/<tspan\b[^>]*?(?:\/>|>[\s\S]*?<\/tspan>)/g, '')
      // the comments and child elements (a <title>, an <animate>) stay; what is left between them is the loose text
      const child = /<!--[\s\S]*?-->|<([\w:-]+)\b[^>]*?(?:\/>|>[\s\S]*?<\/\1>)/g
      if (kept === content && !kept.replace(child, '').trim()) return whole
      const children = kept.match(child)
      return children ? `<${tag}${attrs}>${children.join('')}</${tag}>` : `<${tag}${attrs}/>`
    })
  },
  {
    // Emptying the ID field wrote `id=""` onto the element (checkDrawing's `empty-id`). Takes the blank id off; the editor
    // names the element again when it needs to.
    name: 'empty-id',
    run: (source) => source.replace(/<[a-zA-Z](?:[^<>"']|"[^"]*"|'[^']*')*>/g, (tag) => tag.replace(/\sid=(?:""|'')/, ''))
  },
  {
    // A blur on a horizontal or vertical line took its region from the line's box, which is empty, so the line was not drawn
    // (checkDrawing's `collapsed-blur-region`). Gives the filter a region of its own around every flat shape that wears it.
    name: 'collapsed-blur-region',
    run: (source) => {
      return source.replace(/<filter\b[^<>]*(?<!\/)>[\s\S]*?<\/filter>/g, (block) => {
        const filter = readTags(block)
        const id = filter?.getAttribute('id')
        if (!id || filter.getAttribute('filterUnits') === 'userSpaceOnUse' || !ownsBlurRegion(filter)) return block
        const wearers = []
        for (const m of source.matchAll(/<([a-zA-Z][\w:-]*)\b(?:[^<>"']|"[^"]*"|'[^']*')*?(\/?)>/g)) {
          const [tag, name, selfClosing] = m
          if (!tag.includes(` filter="url(#${id})"`)) continue
          // a group is read whole, up to its own closing tag
          let end = m.index + tag.length
          if (!selfClosing) {
            const tags = new RegExp(`<(/?)${name}\\b(?:[^<>"']|"[^"]*"|'[^']*')*?(/?)>`, 'g')
            tags.lastIndex = end
            for (let depth = 1, t; depth && (t = tags.exec(source));) {
              depth += t[1] ? -1 : t[2] ? 0 : 1
              end = tags.lastIndex
            }
          }
          const el = readTags(source.slice(m.index, end))
          if (el) wearers.push(el)
        }
        if (!wearers.some(collapsesBoxRegion)) return block
        // room for the stroke (its miters and caps too) and for the blur
        const boxes = wearers.flatMap((el) => {
          const box = statedBox(el)
          const widths = [el, ...el.querySelectorAll('*')].map((s) => Number(s.getAttribute('stroke-width') ?? 1) || 0)
          return box ? [{ box, pad: 2 * Math.max(...widths) + blurReach(filter) }] : []
        })
        const region = Object.entries(blurRegion(boxes)).map(([key, value]) => ` ${key}="${value}"`).join('')
        const open = block.slice(0, block.indexOf('>')).replace(/\s(?:x|y|width|height|data-blur)="[^"]*"/g, '')
        return `${open}${region} data-blur="1"${block.slice(block.indexOf('>'))}`
      })
    }
  }
]

/**
 * @param {string} source
 * @param {Repair[]} [repairs]
 * @returns {{source: string, applied: string[]}}
 */
export const repairSvg = (source, repairs = REPAIRS) => {
  const applied = []
  let out = source
  for (const { name, run } of repairs) {
    const next = run(out)
    if (next !== out) applied.push(name)
    out = next
  }
  return { source: out, applied }
}

const BASE64_LINE_WIDTH = 76
const chunk = (text) => text.match(new RegExp(`.{1,${BASE64_LINE_WIDTH}}`, 'g'))?.join('\n') ?? ''
const fromBase64 = (payload) => LZString.decompressFromBase64(payload.replace(/\s+/g, ''))

/**
 * Repair the drawing data inside an Obsidian plugin note: the ```svg or
 * ```compressed-svg block and the "## Versions" snapshots. Everything else in the
 * note is left byte-for-byte.
 * @param {string} content
 * @param {Repair[]} [repairs]
 * @returns {{source: string, applied: string[]}}
 */
export const repairMarkdown = (content, repairs = REPAIRS) => {
  const applied = new Set()
  const note = (list) => list.forEach((n) => applied.add(n))
  const repairSnapshots = (json) => {
    let list
    try { list = JSON.parse(json) } catch { return json }
    if (!Array.isArray(list)) return json
    let changed = false
    for (const snap of list) {
      if (typeof snap?.svg !== 'string') continue
      const r = repairSvg(snap.svg, repairs)
      if (r.applied.length) { snap.svg = r.source; note(r.applied); changed = true }
    }
    return changed ? JSON.stringify(list) : json
  }
  const source = content.replace(/^(```(compressed-)?(svg|versions-json)\r?\n)([\s\S]*?)(\r?\n```)/gm,
    (all, open, compressed, kind, body, close) => {
      const isSvg = kind === 'svg'
      const raw = compressed ? fromBase64(body) : body
      if (!raw) return all
      let fixed
      if (isSvg) {
        const r = repairSvg(raw, repairs)
        note(r.applied)
        fixed = r.source
      } else {
        fixed = repairSnapshots(raw)
      }
      if (fixed === raw) return all
      return open + (compressed ? chunk(LZString.compressToBase64(fixed)) : fixed) + close
    })
  return { source, applied: [...applied] }
}

/**
 * Every SVG a plugin note holds: the ```svg / ```compressed-svg block and the "## Versions" snapshots.
 * Read-only counterpart of `repairMarkdown` (same blocks), for tools that check drawings.
 * @param {string} content
 * @returns {{where: string, svg: string}[]}
 */
export const drawingsIn = (content) => {
  const found = []
  for (const [, , compressed, kind, body] of content.matchAll(/^(```(compressed-)?(svg|versions-json)\r?\n)([\s\S]*?)(\r?\n```)/gm)) {
    const raw = compressed ? fromBase64(body) : body
    if (!raw) continue
    if (kind === 'svg') { found.push({ where: 'drawing', svg: raw }); continue }
    let list
    try { list = JSON.parse(raw) } catch { continue }
    if (Array.isArray(list)) list.forEach((snap, i) => { if (typeof snap?.svg === 'string') found.push({ where: `version ${i}`, svg: snap.svg }) })
  }
  return found
}

const repairFile = (file, text) => (file.endsWith('.md') ? repairMarkdown(text) : repairSvg(text))

const walk = async function * (target) {
  const info = await stat(target)
  if (!info.isDirectory()) {
    if (target.endsWith('.svg') || target.endsWith('.md')) yield target
    return
  }
  for (const entry of await readdir(target, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue
    yield * walk(join(target, entry.name))
  }
}

const main = async () => {
  const args = process.argv.slice(2)
  const write = args.includes('--write')
  const targets = args.filter((a) => a !== '--write')
  if (!targets.length) {
    console.error('usage: repair-drawings.mjs [--write] <file-or-dir>...')
    process.exit(2)
  }
  let changed = 0
  let scanned = 0
  for (const target of targets) {
    for await (const file of walk(target)) {
      scanned++
      const before = await readFile(file, 'utf8')
      const { source, applied } = repairFile(file, before)
      if (!applied.length) continue
      changed++
      console.log(`${write ? 'repaired' : 'would repair'} ${file}: ${applied.join(', ')}`)
      if (write) await writeFile(file, source)
    }
  }
  console.log(`${scanned} files scanned, ${changed} ${write ? 'repaired' : 'need repair (re-run with --write)'}`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main()
