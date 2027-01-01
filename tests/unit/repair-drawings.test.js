import { describe, expect, it } from 'vitest'
import LZString from 'lz-string'
import { REPAIRS, repairSvg, repairMarkdown } from '../../scripts/repair-drawings.mjs'
import { checkDrawing } from '../../packages/svgcanvas/core/drawing-invariants.ts'
import '../../packages/svgcanvas/core/draw-inside.ts' // registers checkDrawing's draw-inside rule
import { computeFxD, parseFxStack } from '../../packages/svgcanvas/core/live-effects.ts'
// registers the `paint-layers` check
import '../../packages/svgcanvas/core/paint-layers.ts'

const doc = (inner) => `<svg xmlns="http://www.w3.org/2000/svg" id="svgcontent"><g class="layer"><title>L</title>${inner}</g></svg>`

// The machinery is tested with a stand-in that has the shape of the old NaN-tspan repair.
const dropNaNTspanCoords = (source) =>
  source.replace(/<tspan\b[^>]*>/g, (tag) => tag.replace(/\s(?:x|y)="NaN"/g, ''))
const repairs = [{ name: 'NaN tspan coordinates', run: dropNaNTspanCoords }]

describe('repair-drawings: machinery', () => {
  it('ships only the current repairs (they are deleted once run)', () => {
    expect(REPAIRS.map((r) => r.name)).toEqual(['unquoted-font-family', 'duplicate-font-face', 'nan-opacity', 'undefined-element', 'stray-draw-inside-art', 'crop-box-leak', 'lost-text-rail', 'clip-content', 'editor-pointer-events', 'dimmed-leak', 'retraced-path', 'mask-feather-lost', 'fx-rounding-drift', 'identity-transform', 'editor-cursor-style', 'resource-in-layer', 'text-whitespace', 'layer-name-escaped', 'gradient-stop-value', 'duplicate-inner-id', 'repainted-paint-layer', 'dangling-marker', 'dangling-paint', 'null-marker-paint', 'zero-width-stroke', 'active-content', 'shared-effect-filter', 'brush-spine-shown', 'brush-leftover', 'shape-in-shape', 'text-in-shape', 'empty-id', 'collapsed-blur-region'])
    const any = doc('<rect/>')
    expect(repairSvg(any)).toEqual({ source: any, applied: [] })
  })

  it('applies each repair and reports which ones changed the file', () => {
    const bad = doc('<text><tspan x="NaN" y="NaN">a</tspan></text>')
    expect(repairSvg(bad, repairs)).toEqual({ source: doc('<text><tspan>a</tspan></text>'), applied: ['NaN tspan coordinates'] })
    const clean = doc('<text><tspan x="1">a</tspan></text>')
    expect(repairSvg(clean, repairs)).toEqual({ source: clean, applied: [] })
  })
})

describe('repair-drawings: plugin notes', () => {
  const bad = doc('<text x="1" y="2"><tspan x="NaN" y="NaN">a</tspan></text>')
  const fixed = doc('<text x="1" y="2"><tspan>a</tspan></text>')
  const note = (block) => `---\nsketch-editor-plugin: parsed\n---\nBody text\n\n%%\n# Sketch Editor Data\n\n## Drawing\n${block}\n%%\n`

  it('repairs a raw ```svg block and leaves the rest of the note byte-for-byte', () => {
    const before = note('```svg\n' + bad + '\n```')
    const out = repairMarkdown(before, repairs)
    expect(out.source).toBe(note('```svg\n' + fixed + '\n```'))
    expect(out.applied).toEqual(['NaN tspan coordinates'])
  })

  it('repairs a ```compressed-svg block (decompress, repair, recompress in 76-column lines)', () => {
    const wrap = (b64) => b64.match(/.{1,76}/g).join('\n')
    const before = note('```compressed-svg\n' + wrap(LZString.compressToBase64(bad)) + '\n```')
    const out = repairMarkdown(before, repairs)
    const payload = /```compressed-svg\n([\s\S]*?)\n```/.exec(out.source)[1]
    expect(LZString.decompressFromBase64(payload.replace(/\s+/g, ''))).toBe(fixed)
    expect(payload.split('\n').every((l) => l.length <= 76)).toBe(true)
    expect(out.source.startsWith('---\nsketch-editor-plugin: parsed\n---\nBody text')).toBe(true)
  })

  it('repairs the svg inside saved snapshots (raw and compressed)', () => {
    const snaps = JSON.stringify([{ id: 'a', name: 'v1', createdAt: 'now', svg: bad }])
    const raw = repairMarkdown('## Versions\n```versions-json\n' + snaps + '\n```\n', repairs)
    expect(JSON.parse(/```versions-json\n(.*)\n```/.exec(raw.source)[1])[0].svg).toBe(fixed)
    const comp = repairMarkdown('## Versions\n```compressed-versions-json\n' + LZString.compressToBase64(snaps) + '\n```\n', repairs)
    const json = LZString.decompressFromBase64(/```compressed-versions-json\n([\s\S]*?)\n```/.exec(comp.source)[1].replace(/\s+/g, ''))
    expect(JSON.parse(json)[0].svg).toBe(fixed)
  })

  it('leaves clean notes, unrelated code fences and unreadable payloads byte-identical', () => {
    const clean = note('```compressed-svg\n' + LZString.compressToBase64(doc('<rect/>')) + '\n```')
    expect(repairMarkdown(clean, repairs)).toEqual({ source: clean, applied: [] })
    const other = '```js\nconst a = "NaN"\n```\n```compressed-svg\n!!!not base64!!!\n```\n'
    expect(repairMarkdown(other, repairs)).toEqual({ source: other, applied: [] })
  })
})

describe('repair-drawings: dimmed-leak', () => {
  const dimmed = REPAIRS.find((r) => r.name === 'dimmed-leak')

  it('drops the leaked dimming and nothing else', () => {
    const bad = '<svg xmlns="http://www.w3.org/2000/svg"><defs opacity="0.33"/><title opacity="0.33">D</title>' +
      '<g class="layer" id="l" opacity="0.33"><title opacity="0.33">L</title><g id="g" opacity="0.33" transform="matrix(1 0 0 1 0 5)">' +
      '<rect fill-opacity="0.33" stroke-opacity="0.33" opacity="0.5"/></g><text id="t" opacity="0.33" x="1">0.33</text></g></svg>'
    const { source, applied } = repairSvg(bad, [dimmed])
    expect(applied).toEqual(['dimmed-leak'])
    expect(source).toBe('<svg xmlns="http://www.w3.org/2000/svg"><defs/><title>D</title>' +
      '<g class="layer" id="l"><title>L</title><g id="g" transform="matrix(1 0 0 1 0 5)">' +
      '<rect fill-opacity="0.33" stroke-opacity="0.33" opacity="0.5"/></g><text id="t" x="1">0.33</text></g></svg>')
  })
})

describe('repair-drawings: identity-transform', () => {
  const repair = REPAIRS.find((r) => r.name === 'identity-transform')

  it('drops the identity items, and a transform left empty, and nothing else', () => {
    const bad = doc('<g id="g" transform="matrix(1 0 0 1 0 0) matrix(0.790169 0 0 0.790169 97.9998 -45.3335)"><rect/></g>' +
      '<text id="t" transform="matrix(1,0,0,1,0,0)" x="1">a</text><rect id="r" transform="matrix(1 0 0 1 0 5)"/>' +
      '<rect id="s" transform="translate(0 0) rotate(15 1 1)"/>')
    const { source, applied } = repairSvg(bad, [repair])
    expect(applied).toEqual(['identity-transform'])
    expect(source).toBe(doc('<g id="g" transform="matrix(0.790169 0 0 0.790169 97.9998 -45.3335)"><rect/></g>' +
      '<text id="t" x="1">a</text><rect id="r" transform="matrix(1 0 0 1 0 5)"/>' +
      '<rect id="s" transform="rotate(15 1 1)"/>'))
  })
})

describe('repair-drawings: editor-cursor-style', () => {
  const repair = REPAIRS.find((r) => r.name === 'editor-cursor-style')

  it('drops the text edit\'s cursor from a <text>\'s style, and a style left empty, and nothing else', () => {
    const bad = doc('<text id="a" style="cursor: move;" x="1">a</text><text id="b" style="fill: red; cursor: text;">b</text>' +
      '<text id="c" style="cursor: pointer;">c</text><rect id="r" style="cursor: move;"/>')
    const { source, applied } = repairSvg(bad, [repair])
    expect(applied).toEqual(['editor-cursor-style'])
    expect(source).toBe(doc('<text id="a" x="1">a</text><text id="b" style="fill: red;">b</text>' +
      '<text id="c" style="cursor: pointer;">c</text><rect id="r" style="cursor: move;"/>'))
  })
})

describe('repair-drawings: retraced-path', () => {
  const retraced = REPAIRS.find((r) => r.name === 'retraced-path')

  it('opens a closed line that runs out and back over itself, relative or absolute', () => {
    const bad = doc('<path d="m449,472.9l-31.14,15.97l31.14,-15.97z" fill="none" id="p" stroke="#000"/><path d="M0 0 L10 5 Z" id="q"/>')
    expect(repairSvg(bad, [retraced])).toEqual({
      source: doc('<path d="M449,472.9 L417.86,488.87" fill="none" id="p" stroke="#000"/><path d="M0,0 L10,5" id="q"/>'),
      applied: ['retraced-path']
    })
  })

  it('leaves real shapes, open lines and curves alone', () => {
    const clean = doc('<path d="M0 0 L10 0 L10 10 Z"/><path d="M0 0 L10 5"/><path d="M0 0 C5 5 5 5 10 0 L0 0 Z"/><rect d="M0 0 L1 1 Z"/>')
    expect(repairSvg(clean, [retraced])).toEqual({ source: clean, applied: [] })
  })
})

describe('repair-drawings: mask-feather-lost', () => {
  const feather = REPAIRS.find((r) => r.name === 'mask-feather-lost')

  it('gives a feathered mask\'s direct children back the feather style, from the masked element\'s data-feather', () => {
    const bad = doc('<defs><mask id="m"><rect fill="#ffffff" id="s"/><g id="g" style="fill: red"><rect id="t"/></g></mask>' +
      '<mask id="n"><ellipse id="e"/></mask></defs><rect data-feather="-4" id="a" mask="url(#m)"/><rect id="b" mask="url(#n)"/>')
    const soft = 'fill-opacity: 1 !important; opacity: 1 !important; fill: #666666 !important; stroke: #ffffff !important; stroke-width: 4 !important; filter: blur(2.4px);'
    expect(repairSvg(bad, [feather])).toEqual({
      source: doc(`<defs><mask id="m"><rect fill="#ffffff" id="s" style="${soft}"/><g id="g" style="fill: red; ${soft}"><rect id="t"/></g></mask>` +
        '<mask id="n"><ellipse id="e"/></mask></defs><rect data-feather="-4" id="a" mask="url(#m)"/><rect id="b" mask="url(#n)"/>'),
      applied: ['mask-feather-lost']
    })
  })

  it('leaves a mask that kept its feather, and drawings with no feathered mask, alone', () => {
    const kept = doc('<defs><mask id="m"><rect id="s" style="fill: #ffffff !important; filter: blur(8px);"/></mask></defs><rect data-feather="8" id="a" mask="url(#m)"/>')
    expect(repairSvg(kept, [feather])).toEqual({ source: kept, applied: [] })
    const plain = doc('<rect id="a"/>')
    expect(repairSvg(plain, [feather])).toEqual({ source: plain, applied: [] })
  })
})

describe('repair-drawings: fx-rounding-drift', () => {
  const drift = REPAIRS.find((r) => r.name === 'fx-rounding-drift')
  const fx = 'freeDistort(topLeftX=0.125,topLeftY=-0.2,topRightX=1,topRightY=0,bottomRightX=1.25,bottomRightY=1.4,bottomLeftX=0,bottomLeftY=1)'
  const src = 'M60,60 L220,60 L220,160 L60,160 L60,60 Z'
  const path = (d) => doc(`<path d="${d}" fill="#8ecae6" id="free" se:fx="${fx}" se:fx-d="${src}"/>`)

  it('writes the effect output back over a d that drifted by rounding', () => {
    // the output, with an error that grows along the path as the old relative rounding made it (0.13 by the end)
    const out = computeFxD(src, parseFxStack(fx))
    let k = 0
    const drifted = out.replace(/-?\d*\.?\d+/g, (n) => (Number(n) + 0.13 * (k++ / 300)).toFixed(2))
    const { source, applied } = repairSvg(path(drifted), [drift])
    expect(applied).toEqual(['fx-rounding-drift'])
    const d = /\sd="([^"]*)"/.exec(source)[1]
    expect(d).not.toBe(drifted)
    expect(repairSvg(source, [drift]).applied).toEqual([]) // current now
  })

  it('leaves a path that was really edited, or that carries another stage, alone', () => {
    const edited = path('M10,10 L50,10 L50,50 Z')
    expect(repairSvg(edited, [drift])).toEqual({ source: edited, applied: [] })
    const stacked = doc(`<path d="M80,40 L180.12,60.05 Z" id="t" se:fx="${fx}" se:fx-d="${src}" se:taper-d="M0,0 L1,1"/>`)
    expect(repairSvg(stacked, [drift])).toEqual({ source: stacked, applied: [] })
  })
})

describe('repair-drawings: editor-pointer-events', () => {
  const repair = REPAIRS.find((r) => r.name === 'editor-pointer-events')

  it('drops the editor\'s pointer-events state and keeps the drawing\'s own style', () => {
    const bad = '<svg xmlns="http://www.w3.org/2000/svg"><g class="layer" style="pointer-events: all;"><title>L</title>' +
      '<rect style="fill: #fff !important; filter: blur(8px); pointer-events: inherit;"/><rect style="pointer-events:inherit"/>' +
      '<rect style="pointer-events: none"/><path style="stroke: red; pointer-events: none"/></g>' +
      '<g class="layer other" style="opacity: 0.5; pointer-events: none"><circle r="1"/></g></svg>'
    const { source, applied } = repairSvg(bad, [repair])
    expect(applied).toEqual(['editor-pointer-events'])
    expect(source).toBe('<svg xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>L</title>' +
      '<rect style="fill: #fff !important; filter: blur(8px);"/><rect/>' +
      '<rect/><path style="stroke: red; pointer-events: none"/></g>' +
      '<g class="layer other" style="opacity: 0.5;"><circle r="1"/></g></svg>')
  })

  it('leaves a clean drawing byte-for-byte', () => {
    const clean = '<svg xmlns="http://www.w3.org/2000/svg"><g class="layer"><rect style="fill: red"/></g></svg>'
    expect(repairSvg(clean, [repair])).toEqual({ source: clean, applied: [] })
  })
})

describe('repair-drawings: resource-in-layer', () => {
  const repair = REPAIRS.find((r) => r.name === 'resource-in-layer')

  it('drops the leftovers of an ungrouped Excalidraw paste from the layers', () => {
    const bad = '<svg xmlns="http://www.w3.org/2000/svg"><defs/><g class="layer"><title>L</title>\n  <!-- svg-source:excalidraw -->' +
      '\n  <path id="a" d="M0 0L1 1"/>\n  <metadata/>\n  <defs>\n   <style class="style-fonts"/>\n  </defs>\n  <mask/>\n  <mask></mask>' +
      '\n  <path id="b" d="M0 0L2 2"/>\n</g></svg>'
    const { source, applied } = repairSvg(bad, [repair])
    expect(applied).toEqual(['resource-in-layer'])
    expect(source).toBe('<svg xmlns="http://www.w3.org/2000/svg"><defs/><g class="layer"><title>L</title>\n  <!-- svg-source:excalidraw -->' +
      '\n  <path id="a" d="M0 0L1 1"/>\n  <path id="b" d="M0 0L2 2"/>\n</g></svg>')
  })

  it('leaves the root <defs>, and resources that something can use, alone', () => {
    const kept = '<svg xmlns="http://www.w3.org/2000/svg"><defs></defs><metadata/><g class="layer"><title>L</title>' +
      '<mask id="m"><rect width="1" height="1"/></mask><defs><style>.a{fill:red}</style></defs><metadata><rdf/></metadata></g></svg>'
    expect(repairSvg(kept, [repair])).toEqual({ source: kept, applied: [] })
  })
})

describe('repair-drawings: text-whitespace', () => {
  const repair = REPAIRS.find((r) => r.name === 'text-whitespace')

  it('drops the indentation between the rows of a text, and nothing else', () => {
    const bad = doc('\n  <text x="5" xml:space="preserve" text-anchor="middle">\n   <tspan x="5">Unresolved</tspan>\n   <tspan x="5">issues</tspan>\n   <tspan x="5">\n   </tspan>\n  </text>\n  <rect/>')
    expect(repair.run(bad)).toBe(doc('\n  <text x="5" xml:space="preserve" text-anchor="middle"><tspan x="5">Unresolved</tspan><tspan x="5">issues</tspan><tspan x="5"></tspan></text>\n  <rect/>'))
  })

  it('leaves text content, a one-line text, a self-closing text and <textPath> rows alone when already clean', () => {
    const clean = doc('<text x="1" xml:space="preserve">a b </text><text/>\n <rect/>\n <text>a <tspan>b</tspan> c</text><text><textPath href="#p">on a path</textPath></text>')
    expect(repair.run(clean)).toBe(clean)
  })
})

describe('repair-drawings: layer-name-escaped', () => {
  const titled = (name) => `<svg><g class="layer"><title>${name}</title><text>&amp;amp;</text></g></svg>`

  it('takes the extra escapes off a layer title, however many renames stacked them, and nothing else', () => {
    expect(repairSvg(titled('Tom&amp;#x27;s R&amp;amp;amp;D')))
      .toEqual({ source: titled('Tom&#x27;s R&amp;D'), applied: ['layer-name-escaped'] })
  })

  it('leaves a name escaped once, as the serializer writes it', () => {
    const clean = titled('R&amp;D &lt;1&gt;')
    expect(repairSvg(clean)).toEqual({ source: clean, applied: [] })
  })
})

describe('repair-drawings: gradient-stop-value', () => {
  const repair = REPAIRS.find((r) => r.name === 'gradient-stop-value')
  const gradient = (attrs, stops) => doc(`<defs><linearGradient id="g" ${attrs}>${stops}</linearGradient></defs><rect fill="url(#g)"/>`)
  const DIALOG = 'gradientUnits="objectBoundingBox" spreadMethod="pad"'
  const codes = (source) => checkDrawing(new DOMParser().parseFromString(source, 'image/svg+xml').documentElement).map((f) => f.code).filter((c) => c === 'gradient-stop-value')

  it('restores the colours and offsets the dialog broke, both as applied and as re-saved', () => {
    const bad = gradient(DIALOG,
      '<stop offset="0.0000" style="stop-color:#white;stop-opacity:1.0000"/>' +
      '<stop offset="50.0000" stop-color="#rgb(0, 0, 255)"/>' +
      '<stop offset="100" stop-color="#transparent"/>')
    const fixed = gradient(DIALOG,
      '<stop offset="0.0000" style="stop-color:white;stop-opacity:1.0000"/>' +
      '<stop offset="0.5" stop-color="rgb(0, 0, 255)"/>' +
      '<stop offset="1" stop-color="transparent"/>')
    expect(codes(bad)).toContain('gradient-stop-value')
    expect(repair.run(bad)).toBe(fixed)
    expect(codes(fixed)).toEqual([])
    expect(repair.run(fixed)).toBe(fixed)
  })

  it('leaves what another program may write alone', () => {
    for (const source of [
      gradient('', '<stop offset="50" stop-color="#f00"/><stop offset="100%" stop-color="#0f0a"/>'),
      gradient(DIALOG, '<stop offset="50%" stop-color="#aabbcc"/><stop offset="1.5" stop-color="blue"/><stop offset="200" style="stop-color: #AABBCCDD"/>'),
      doc('<defs><linearGradient id="a"/><linearGradient id="b" ' + DIALOG + '><stop offset="1" stop-color="#000000"/></linearGradient></defs>')
    ]) {
      expect(repair.run(source)).toBe(source)
      expect(codes(source)).toEqual([])
    }
  })
})

describe('repair-drawings: duplicate-inner-id', () => {
  const repair = REPAIRS.find((r) => r.name === 'duplicate-inner-id')

  it('keeps the first of a repeated stop or filter-primitive id and drops the rest', () => {
    const grad = (id, stop) => `<linearGradient id="${id}"><stop${stop} offset="0"/></linearGradient>`
    const bad = doc(`<defs>${grad('a', ' id="s"')}${grad('b', ' id="s"')}<filter id="f"><feFlood id="x"/></filter><filter id="g"><feFlood id="x"/></filter></defs>`)
    const fixed = doc(`<defs>${grad('a', ' id="s"')}${grad('b', '')}<filter id="f"><feFlood id="x"/></filter><filter id="g"><feFlood/></filter></defs>`)
    expect(repair.run(bad)).toBe(fixed)
    expect(repair.run(fixed)).toBe(fixed)
  })
})

describe('repair-drawings: repainted-paint-layer', () => {
  const repair = REPAIRS.find((r) => r.name === 'repainted-paint-layer')
  const wrap = (layers) => doc(`<g id="w" se:layers="1">${layers}<rect id="b" fill="#f00" width="1" height="1"/></g>`)
    .replace('id="svgcontent"', 'id="svgcontent" xmlns:se="http://svg-edit.googlecode.com"')
  const codes = (source) => checkDrawing(new DOMParser().parseFromString(source, 'image/svg+xml').documentElement).map((f) => f.code)

  it('takes back the paint Copy style wrote onto a generated layer', () => {
    const bad = wrap('<rect se:layer="stroke" fill="#00f" width="1" height="1"/><rect se:layer="stroke" stroke="#ff0" width="1"/><rect se:layer="fill" fill="#0f0" stroke="#000"/>')
    const fixed = wrap('<rect se:layer="stroke" fill="none" width="1" height="1"/><rect se:layer="stroke" stroke="#ff0" width="1" fill="none"/><rect se:layer="fill" fill="#0f0" stroke="none"/>')
    expect(codes(bad)).toContain('paint-layers')
    expect(repair.run(bad)).toBe(fixed)
    expect(codes(fixed)).not.toContain('paint-layers')
    expect(repair.run(fixed)).toBe(fixed)
  })
})

describe('repair-drawings: dangling-marker', () => {
  const repair = REPAIRS.find((r) => r.name === 'dangling-marker')

  it('drops an arrowhead reference whose marker is gone, and only that', () => {
    const kept = '<defs><marker id="mkr_end_b"/></defs><line id="b" marker-end="url(#mkr_end_b)"/><path marker-start="url(#imported)"/>'
    const bad = doc(`${kept}<line id="a" marker-end="url(#mkr_end_a)" stroke="#000"/>`)
    expect(repair.run(bad)).toBe(doc(`${kept}<line id="a" stroke="#000"/>`))
    expect(repair.run(repair.run(bad))).toBe(repair.run(bad))
  })

  it('zero-width-stroke keeps the outline of a width stroke that lost its width, and leaves the others', () => {
    const repair = REPAIRS.find((r) => r.name === 'zero-width-stroke')
    const lost = '<path id="a" d="M0,0 L1,1 z" fill="#000000" stroke="none" se:taper="100,0" se:taper-d="M0,0 L1,1" se:taper-style="0|#000000"/>'
    const kept = '<path id="b" d="M0,0 L1,1 z" se:taper-d="M0,0 L1,1" se:taper-style="0.5|#000000"/>'
    expect(repair.run(lost + kept)).toBe('<path id="a" d="M0,0 L1,1 z" fill="#000000" stroke="none"/>' + kept)
  })
})

describe('repair-drawings: clip-content', () => {
  const repair = REPAIRS.find((r) => r.name === 'clip-content')
  const codes = (source) => checkDrawing(new DOMParser().parseFromString(source, 'image/svg+xml').documentElement).map((f) => f.code)

  it('takes a group\'s shapes into the clip path under its transform, and boxes an image', () => {
    const clip = (content) => doc(`<defs><clipPath id="c">${content}</clipPath></defs><rect id="t" clip-path="url(#c)" width="9" height="9"/>`)
    const bad = clip('<g transform="translate(5 0)"><g><rect width="2" height="2"/></g><circle r="1" transform="scale(2)"></circle><text x="1"><tspan>a</tspan></text></g><image x="1" y="2" width="3" height="4" href="data:,"></image>')
    const fixed = clip('<rect width="2" height="2" transform="translate(5 0)"/><circle r="1" transform="translate(5 0) scale(2)"></circle><text x="1" transform="translate(5 0)"><tspan>a</tspan></text><rect x="1" y="2" width="3" height="4"/>')
    expect(codes(bad)).toContain('clip-content')
    expect(repair.run(bad)).toBe(fixed)
    expect(codes(fixed)).not.toContain('clip-content')
    expect(repair.run(fixed)).toBe(fixed)
  })
})

describe('repair-drawings: what an unsanitized import left behind', () => {
  const only = (name) => REPAIRS.filter((r) => r.name === name)
  const codes = (source) => checkDrawing(new DOMParser().parseFromString(source, 'image/svg+xml').documentElement).map((f) => f.code)

  it('drops scripts and event handlers, and no other attribute', () => {
    const bad = doc('<script><![CDATA[a("</script>")]]></script><rect onclick="x(\'>\')" font-family="a onb=\'c\'"/><image onerror="y()"/>')
    expect(codes(bad)).toContain('active-content')
    const fixed = repairSvg(bad, only('active-content')).source
    expect(fixed).toBe(doc('<rect font-family="a onb=\'c\'"/><image/>'))
    expect(codes(fixed)).not.toContain('active-content')
  })
})

describe('repair-drawings: lost-text-rail', () => {
  const repair = REPAIRS.find((r) => r.name === 'lost-text-rail')
  const codes = (source) => checkDrawing(new DOMParser().parseFromString(source, 'image/svg+xml').documentElement).map((f) => f.code)

  it('makes a text whose path is gone visible plain text, and leaves one that has its path', () => {
    const kept = '<path id="p" d="M0 0 L9 9"/><text id="a"><textPath href="#p">on</textPath></text>'
    const bad = doc(`${kept}<text id="b" font-size="40" xml:space="preserve"><title>Name</title><textPath href="#gone" startOffset="50%">lost words</textPath></text>`)
    const fixed = doc(`${kept}<text id="b" font-size="40" xml:space="preserve" x="0" y="40"><title>Name</title>lost words</text>`)
    expect(codes(bad)).toContain('dangling-ref')
    expect(repair.run(bad)).toBe(fixed)
    expect(codes(fixed)).not.toContain('dangling-ref')
    expect(repair.run(fixed)).toBe(fixed)
  })
})

describe('repair-drawings: null-marker-paint', () => {
  const head = (paint) => `<svg xmlns="http://www.w3.org/2000/svg" id="svgcontent"><defs><marker id="mkr_end_a" se_type="triangle"><path d="M0,0 L1,1" ${paint}/></marker></defs><g class="layer"><title>L</title><line marker-end="url(#mkr_end_a)"/></g></svg>`
  const parse = (svg) => new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement

  it('drops the paint written as "null", which checkDrawing reports', () => {
    const bad = head('fill="null" stroke="null"')
    expect(checkDrawing(parse(bad)).map((f) => f.code)).toContain('null-paint')
    const out = repairSvg(bad)
    expect(out.applied).toEqual(['null-marker-paint'])
    expect(checkDrawing(parse(out.source))).toEqual([])
    const good = head('fill="#000000" stroke="none"')
    expect(repairSvg(good)).toEqual({ source: good, applied: [] })
  })
})

describe('repair-drawings: shared-effect-filter', () => {
  const wrap = (defs, shapes) => `<svg xmlns="http://www.w3.org/2000/svg" id="svgcontent"><defs>${defs}</defs><g class="layer"><title>L</title>${shapes}</g></svg>`
  const filter = (id) => `<filter data-fx="1" filterUnits="userSpaceOnUse" height="91" id="${id}" width="141" x="179.5" y="129.5"><feDropShadow dx="4" dy="7"/></filter>`
  const rect = (id, worn) => `<rect id="${id}" filter="url(#${worn})" width="100" height="50"/>`
  const codes = (source) => checkDrawing(new DOMParser().parseFromString(source, 'image/svg+xml').documentElement).map((f) => f.code)

  it('gives every wearer after the first a copy of the effect filter', () => {
    const bad = wrap(filter('a_fx'), rect('r1', 'a_fx') + rect('r2', 'a_fx') + rect('r3', 'a_fx'))
    expect(codes(bad)).toContain('shared-effect-filter')
    const out = repairSvg(bad)
    expect(out.applied).toEqual(['shared-effect-filter'])
    expect(out.source).toBe(wrap(filter('a_fx') + filter('a_fx_2') + filter('a_fx_3'), rect('r1', 'a_fx') + rect('r2', 'a_fx_2') + rect('r3', 'a_fx_3')))
    expect(codes(out.source)).toEqual([])
    expect(repairSvg(out.source)).toEqual({ source: out.source, applied: [] })
  })

  it('leaves a clip made from the shape, whose filter draws nothing', () => {
    const clipped = wrap(`${filter('a_fx')}<clipPath id="c">${rect('r0', 'a_fx')}</clipPath>`, rect('r1', 'a_fx'))
    expect(codes(clipped)).toEqual([])
    expect(repairSvg(clipped)).toEqual({ source: clipped, applied: [] })
  })

  it('leaves a file\'s own shared filter, which is not the editor\'s', () => {
    const own = wrap('<filter id="soft"><feDropShadow dx="4" dy="4"/></filter>', rect('r1', 'soft') + rect('r2', 'soft'))
    expect(codes(own)).toEqual([])
    expect(repairSvg(own)).toEqual({ source: own, applied: [] })
  })

  it('removes the crop box Crop Image left in a drawing, and nothing else', () => {
    const crop = REPAIRS.find((r) => r.name === 'crop-box-leak')
    const circle = (n) => `\n   <circle cx="50" cy="${n}" fill="#3b82f6" id="svg_${n}" r="5" stroke="#fff"/>`
    const box = '\n  <g id="se-imagecrop-overlay">\n   <rect fill="transparent" height="10" stroke="#3b82f6" width="20" x="50" y="50"/>' +
      Array.from({ length: 8 }, (_, i) => circle(i)).join('') + '\n  </g>'
    const clean = (extra) => `<svg xmlns="http://www.w3.org/2000/svg">\n <g class="layer">\n  <image id="a"/>${extra}\n </g>\n</svg>`
    expect(crop.run(clean(box))).toBe(clean(''))
    // a group with blue dots of its own is not the box
    const own = '\n  <g><rect fill="transparent" stroke="#3b82f6"/><circle fill="#3b82f6" stroke="#fff"/></g>'
    expect(crop.run(clean(own))).toBe(clean(own))
  })

  it('takes the words typed into shapes out of them, and nothing else', () => {
    const clean = (inner) => `<svg xmlns="http://www.w3.org/2000/svg">\n <g class="layer">\n  <title>Layer 1</title>\n  ${inner}\n </g>\n</svg>`
    const broken = clean('<rect id="a" width="5">helloZ</rect><path id="b" d="M0 0"><title>name</title>one<tspan x="1">two</tspan></path><image id="c" href="a.png"><tspan>x</tspan></image>')
    const out = repairSvg(broken)
    expect(out.applied).toEqual(['text-in-shape'])
    expect(out.source).toBe(clean('<rect id="a" width="5"/><path id="b" d="M0 0"><title>name</title></path><image id="c" href="a.png"/>'))
    expect(codes(out.source)).toEqual([])
    const fine = clean('<rect id="a"/><rect id="b"><title>n</title>\n  </rect><text id="t"><tspan>a</tspan></text><ellipse id="e"><animate attributeName="rx"/></ellipse>')
    expect(repairSvg(fine)).toEqual({ source: fine, applied: [] })
  })
})

describe('repair-drawings: brush-leftover', () => {
  const run = (inner) => repairSvg(doc(inner), REPAIRS.filter((r) => r.name === 'brush-leftover'))
  const src = '<g display="none" se:art-src="1">\n <path d="M0,0 L1,1"/>\n </g>'
  const out = '<g se:art-out="1"><path d="M0,0 L2,2" id="a"/></g>'
  const spine = '<path d="M0,0 L9,9" id="s" opacity="0" se:art-spine="1"/>'
  const codes = (svg) => checkDrawing(new DOMParser().parseFromString(svg.replace('<svg ', '<svg xmlns:se="http://svg-edit.googlecode.com" '), 'image/svg+xml').documentElement).map((f) => f.code)

  it('removes what Ungroup set free and leaves the art', () => {
    const bad = `${src}${out}${spine}<rect/>`
    expect(codes(doc(bad))).toContain('brush-leftover')
    const { source, applied } = run(bad)
    expect(applied).toEqual(['brush-leftover'])
    expect(source).toBe(doc('<g><path d="M0,0 L2,2" id="a"/></g><rect/>'))
    expect(codes(source)).not.toContain('brush-leftover')
  })

  it('leaves a brushed group alone', () => {
    const fine = `<g se:art-brush="art()">${src}${out}${spine}</g>`
    expect(codes(doc(fine))).not.toContain('brush-leftover')
    expect(run(fine).applied).toEqual([])
  })

  it('keeps a spine that text runs along, without its mark', () => {
    const { source } = run(`${spine}<text><textPath href="#s">a</textPath></text>`)
    expect(source).toContain('<path d="M0,0 L9,9" id="s" opacity="0"/>')
  })
})

describe('repair-drawings: shape-in-shape', () => {
  const mask = (inner) => doc(`<defs><mask id="m">${inner}</mask></defs><rect mask="url(#m)" width="9" height="9"/>`)

  it('moves what a shape or a text holds out to just after it, into the mask', () => {
    const bad = mask('<rect x="1"><title>t</title><ellipse cx="2"/><g><path d="M0 0"/></g></rect><text>a<rect y="3"/></text>')
    const out = repairSvg(bad)
    expect(out.applied).toEqual(['shape-in-shape'])
    expect(out.source).toBe(mask('<rect x="1"><title>t</title></rect><ellipse cx="2"/><g><path d="M0 0"/></g><text>a</text><rect y="3"/>'))
    const parsed = new DOMParser().parseFromString(out.source, 'image/svg+xml').documentElement
    expect(checkDrawing(parsed).filter((p) => p.code === 'shape-in-shape')).toEqual([])
    const corrupt = new DOMParser().parseFromString(bad, 'image/svg+xml').documentElement
    expect(checkDrawing(corrupt).filter((p) => p.code === 'shape-in-shape')).toHaveLength(2)
  })

  it('takes a shape nested twice all the way out, and leaves a healthy drawing as it was', () => {
    expect(repairSvg(mask('<rect><rect x="1"><circle/></rect></rect>')).source).toContain('<rect></rect><rect x="1"></rect><circle/>')
    const clean = mask('<g><rect><title>t</title><animate/></rect><text><tspan>a</tspan></text></g>')
    expect(repairSvg(clean)).toEqual({ source: clean, applied: [] })
  })
})

describe('repair-drawings: stray-draw-inside-art', () => {
  const art = '<g id="art" se:draw-inside-art="1" clip-path="url(#c)"><rect width="5"/></g>'
  const file = (body) => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:se="http://svg-edit.googlecode.com"><defs><clipPath id="c"><rect width="9"/></clipPath></defs><g class="layer">${body}</g></svg>`
  const codes = (source) => checkDrawing(new DOMParser().parseFromString(source, 'image/svg+xml').documentElement).map((p) => p.code)

  it('takes the mark off art whose shape is gone, and keeps the clip', () => {
    const bad = file(`<g id="w">${art}</g>`)
    expect(codes(bad)).toContain('draw-inside')
    const out = repairSvg(bad)
    expect(out.applied).toEqual(['stray-draw-inside-art'])
    expect(out.source).toBe(file('<g id="w"><g id="art" clip-path="url(#c)"><rect width="5"/></g></g>'))
    expect(codes(out.source)).not.toContain('draw-inside')
  })

  it('leaves art in its group, and a copy inside a definition, as they are', () => {
    const fine = file(`<g se:draw-inside="1"><rect id="b" width="9"/>${art}</g><defs><g>${art.replace('id="art"', 'id="art2"')}</g></defs>`)
    expect(repairSvg(fine)).toEqual({ source: fine, applied: [] })
  })
})

describe('repair-drawings: undefined-element', () => {
  const file = (body) => `<svg xmlns="http://www.w3.org/2000/svg"><g class="layer">${body}</g></svg>`
  const codes = (source) => checkDrawing(new DOMParser().parseFromString(source, 'image/svg+xml').documentElement).map((p) => p.code)

  it('takes out what a pasted JSON array left behind', () => {
    const bad = file('<rect width="5"/>\n  <undefined id="svg_2"></undefined><undefined id="svg_3"/>')
    expect(codes(bad)).toEqual(['undefined-element', 'undefined-element'])
    const out = repairSvg(bad)
    expect(out.applied).toEqual(['undefined-element'])
    expect(out.source).toBe(file('<rect width="5"/>'))
    expect(codes(out.source)).toEqual([])
  })
})

describe('repair-drawings: nan-opacity', () => {
  it('drops an opacity that is no number, and nothing else', () => {
    const bad = doc('<rect id="a" opacity="NaN" fill-opacity="0.5"/><text opacity="0.5" data-note="opacity=NaN">NaN</text>')
    const fixed = doc('<rect id="a" fill-opacity="0.5"/><text opacity="0.5" data-note="opacity=NaN">NaN</text>')
    expect(checkDrawing(new DOMParser().parseFromString(bad, 'image/svg+xml').documentElement).map((v) => v.code)).toContain('bad-number')
    expect(repairSvg(bad)).toEqual({ source: fixed, applied: ['nan-opacity'] })
    expect(checkDrawing(new DOMParser().parseFromString(fixed, 'image/svg+xml').documentElement)).toEqual([])
  })
})

describe('repair-drawings: fonts', () => {
  const face = (family) => `@font-face{font-family:${family};font-style:normal;font-weight:normal;src:url(data:font/woff2;base64,AAAA);}`
  const codes = (source) => checkDrawing(new DOMParser().parseFromString(source, 'image/svg+xml').documentElement).map((v) => v.code)
  const style = (css) => `<style type="text/css">${css}</style>`

  it('quotes a family CSS drops, keeps one copy of an embedded font and drops the style left empty', () => {
    const file = (inner) => `<svg xmlns="http://www.w3.org/2000/svg" id="svgcontent">${inner.replace(/<text[\s\S]*/, '')}<g class="layer"><title>L</title>${inner.slice(inner.indexOf('<text'))}</g></svg>`
    const bad = file(`<defs>\n ${style(face('Exo 2'))}\n ${style(face('Exo 2') + face('Lobster'))}\n ${style(face('Lobster'))}\n </defs><text font-family="Exo 2">a</text>`)
    expect(codes(bad)).toEqual(['duplicate-font-face', 'duplicate-font-face', 'unquoted-font-family'])
    const out = repairSvg(bad)
    expect(out.applied).toEqual(['unquoted-font-family', 'duplicate-font-face'])
    expect(out.source).toBe(file(`<defs>\n ${style(face("'Exo 2'"))}\n ${style(face('Lobster'))}\n </defs><text font-family="'Exo 2'">a</text>`))
    expect(codes(out.source)).toEqual([])
  })

  it('leaves a quoted or plain family, and other style rules, as they are', () => {
    const good = doc(`<defs>${style(`${face('&#x27;Exo 2&#x27;')}.a{fill:red}`)}</defs><text font-family="&#x27;Exo 2&#x27;">a</text><text font-family="Times New Roman, serif">b</text>`)
    expect(repairSvg(good)).toEqual({ source: good, applied: [] })
  })
})

describe('repair-drawings: dangling-paint', () => {
  const repair = REPAIRS.find((r) => r.name === 'dangling-paint')

  it('turns an editor-made paint that is gone into none, and leaves the ones that paint', () => {
    const kept = '<defs><linearGradient id="svg_2"/></defs><rect id="a" fill="url(#svg_2)" stroke="url(#imported) red"/><rect fill="url(#theirs)"/>'
    const bad = doc(`${kept}<rect id="b" fill="url(#svg_90)" stroke="url(#svg_91)"/>`)
    expect(repair.run(bad)).toBe(doc(`${kept}<rect id="b" fill="none" stroke="none"/>`))
    expect(repair.run(repair.run(bad))).toBe(repair.run(bad))
  })
})

describe('repair-drawings: empty-id', () => {
  const findings = (svg) => checkDrawing(new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement)
    .filter((f) => f.code === 'empty-id')

  it('takes a blank id off and leaves every other one', () => {
    const bad = doc('<rect id="" width="1" data-x=\'id=""\'/><rect id="a" width="1"/>')
    expect(findings(bad)).toHaveLength(1)
    const out = repairSvg(bad)
    expect(out.applied).toEqual(['empty-id'])
    expect(out.source).toBe(doc('<rect width="1" data-x=\'id=""\'/><rect id="a" width="1"/>'))
    expect(findings(out.source)).toEqual([])
  })
})

describe('repair-drawings: collapsed-blur-region', () => {
  const findings = (svg) => checkDrawing(new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement)
    .filter((f) => f.code === 'collapsed-blur-region')
  const blur = (id, extra = '') => `<filter ${extra}id="${id}"><feGaussianBlur in="SourceGraphic" stdDeviation="2"/></filter>`

  it('gives the blur of a flat line, or of a group of them, a region of its own', () => {
    const bad = doc(`<line id="a" x1="10" y1="20" x2="110" y2="20" stroke="#000" stroke-width="4" filter="url(#a_blur)"/>
<g id="b" filter="url(#b_blur)"><title>g</title><path d="M50 10L50 90" stroke="#000"/></g>
<defs>${blur('a_blur')}${blur('b_blur')}</defs>`)
    expect(findings(bad)).toHaveLength(2)
    const out = repairSvg(bad)
    expect(out.applied).toEqual(['collapsed-blur-region'])
    expect(findings(out.source)).toEqual([])
    // 2 strokes' width and 3 deviations around the line
    expect(out.source).toContain('<filter id="a_blur" filterUnits="userSpaceOnUse" x="-4" y="6" width="128" height="28" data-blur="1">')
    expect(out.source).toContain('<filter id="b_blur" filterUnits="userSpaceOnUse" x="42" y="2" width="16" height="96" data-blur="1">')
    expect(repairSvg(out.source).applied).toEqual([])
  })

  it('leaves a blur that draws, and a filter that is not the editor\'s blur', () => {
    const good = doc(`<rect id="r" width="10" height="10" filter="url(#r_blur)"/>
<line x1="0" y1="5" x2="9" y2="5" filter="url(#theirs)"/>
<line id="l" x1="0" y1="5" x2="9" y2="9" filter="url(#l_blur)"/>
<defs>${blur('r_blur')}${blur('theirs')}${blur('l_blur')}</defs>`)
    expect(findings(good)).toEqual([])
    expect(repairSvg(good)).toEqual({ source: good, applied: [] })
  })
})

describe('repair-drawings: brush-spine-shown', () => {
  const run = (inner) => repairSvg(doc(inner), REPAIRS.filter((r) => r.name === 'brush-spine-shown'))
  const brushed = (spine) => `<g se:art-brush="art()"><g display="none" se:art-src="1"/><g se:art-out="1"/>${spine}</g>`
  const codes = (svg) => checkDrawing(new DOMParser().parseFromString(svg.replace('<svg ', '<svg xmlns:se="http://svg-edit.googlecode.com" '), 'image/svg+xml').documentElement).map((f) => f.code)

  it('hides the centre line again, whether its opacity was changed or removed', () => {
    for (const shown of ['<path d="M0,0 L9,9" opacity="0.5" se:art-spine="1"/>', '<path d="M0,0 L9,9" se:art-spine="1"/>']) {
      expect(codes(doc(brushed(shown)))).toContain('brush-spine-shown')
      const { source, applied } = run(brushed(shown))
      expect(applied).toEqual(['brush-spine-shown'])
      expect(source).toContain('opacity="0"')
      expect(source).not.toContain('opacity="0.5"')
      expect(codes(source)).not.toContain('brush-spine-shown')
    }
  })

  it('leaves a hidden centre line and other paths alone', () => {
    const fine = doc(brushed('<path d="M0,0 L9,9" opacity="0" se:art-spine="1"/>') + '<path d="M0,0" opacity="0.5"/>')
    expect(repairSvg(fine, REPAIRS.filter((r) => r.name === 'brush-spine-shown'))).toEqual({ source: fine, applied: [] })
  })
})
