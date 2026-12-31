import { beforeAll } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import SvgCanvas from '../../packages/svgcanvas/svgcanvas.ts'
import { checkDrawing } from '../../packages/svgcanvas/core/drawing-invariants.ts'
import { declareMissingSeNamespace } from '../../packages/svgcanvas/core/se-namespace.ts'
import { computeFxD, parseFxStack } from '../../packages/svgcanvas/core/live-effects.ts'

const FIXTURES = path.resolve(__dirname, '../e2e/fixtures/roundtrip')
const parse = (xml) => new DOMParser().parseFromString(xml, 'image/svg+xml').documentElement
const codes = (svg) => checkDrawing(parse(svg)).map((f) => f.code)
const wrap = (inner, extra = '') => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:se="http://svg-edit.googlecode.com">${extra}<g class="layer"><title>L</title>${inner}</g></svg>`

describe('checkDrawing', () => {
  // Constructing a canvas runs every module's init, which registers the se:* validators.
  beforeAll(() => {
    document.body.innerHTML = '<div id="svgcanvas"></div>'
    new SvgCanvas(document.getElementById('svgcanvas'), { // eslint-disable-line no-new
      canvas_expansion: 3, dimensions: [10, 10], initFill: { color: 'FF0000', opacity: 1 }, initStroke: { width: 1, color: '000000', opacity: 1 }, initOpacity: 1, imgPath: '', langPath: '', extPath: '', extensions: [], initTool: 'select', wireframe: false
    })
  })

  it('reports nothing for a healthy drawing', () => {
    expect(codes(wrap('<rect id="a" x="1" y="2" width="3" height="4" fill="url(#g)"/>', '<defs><linearGradient id="g"/></defs>'))).toEqual([])
  })

  it('duplicate-id', () => {
    expect(codes(wrap('<rect id="a"/><rect id="a"/>'))).toEqual(['duplicate-id'])
  })

  it('dangling-ref: attributes, inline style and href', () => {
    expect(codes(wrap('<rect id="a" fill="url(#nope)"/>'))).toEqual(['dangling-ref'])
    expect(codes(wrap('<rect id="a" style="filter:url(#nope)"/>'))).toEqual(['dangling-ref'])
    expect(codes(wrap('<use id="u" href="#nope"/>'))).toEqual(['dangling-ref'])
    expect(codes(wrap('<use id="u" xlink:href="#nope"/>'))).toEqual(['dangling-ref'])
    expect(codes(wrap('<rect id="a" class="s"/>', '<defs><style>.s{fill:url(#nope)}</style></defs>'))).toEqual(['dangling-ref'])
  })

  it('does not flag external references or unused defs', () => {
    expect(codes(wrap('<image id="i" href="https://example.com/a.png"/><image id="j" xlink:href="vault/a.png"/>', '<defs><linearGradient id="unused"/></defs>'))).toEqual([])
  })

  it('stray-text-in-defs (the "undefined" corruption)', () => {
    expect(codes(wrap('<rect id="a"/>', '<defs>undefined</defs>'))).toEqual(['stray-text-in-defs'])
    expect(codes(wrap('<rect id="a"/>', '<defs>\n  </defs>'))).toEqual([])
  })

  it('text-in-shape (words typed into a shape)', () => {
    expect(codes(wrap('<rect id="a">hello</rect><path id="b" d="M0 0"><tspan>x</tspan></path>'))).toEqual(['text-in-shape', 'text-in-shape'])
    expect(codes(wrap('<rect id="a"><title>n</title>\n </rect><text id="t">a <tspan>b</tspan></text>'))).toEqual([])
  })

  it('text-whitespace (the save layout indented the rows of a text)', () => {
    expect(codes(wrap('<text id="t" xml:space="preserve">\n <tspan>a</tspan>\n <tspan>b</tspan>\n</text>'))).toEqual(['text-whitespace'])
    expect(codes(wrap('<text id="t"><tspan>a</tspan><tspan>b</tspan></text>'))).toEqual([])
    expect(codes(wrap('<text id="t"> </text><text id="u">a <tspan>b</tspan></text>'))).toEqual([])
  })

  it('stacked-translate (a nudge that was never consolidated)', () => {
    expect(codes(wrap('<g id="a" transform="translate(1 0) translate(1,0)"/>'))).toEqual(['stacked-translate'])
    expect(codes(wrap('<g id="a" transform="translate(1 0) rotate(5) translate(1 0)"/>'))).toEqual([])
    expect(codes(wrap('<g id="a" transform="translate(1 0)"/>'))).toEqual([])
  })

  it('identity-transform (the drag\'s translate left by a press that never became a drag)', () => {
    expect(codes(wrap('<g id="a" transform="matrix(1 0 0 1 0 0) matrix(0.79 0 0 0.79 98 -45)"/>'))).toEqual(['identity-transform'])
    expect(codes(wrap('<text id="t" transform="matrix(1,0,0,1,0,0)">a</text>'))).toEqual(['identity-transform'])
    expect(codes(wrap('<rect id="a" transform="translate(0 0)"/>'))).toEqual(['identity-transform'])
    expect(codes(wrap('<rect id="a" transform="rotate(15 1 1) translate(0)"/>'))).toEqual(['identity-transform'])
    expect(codes(wrap('<g id="a" transform="matrix(1 0 0 1 0 10) translate(0.5 0)"/>'))).toEqual([])
    expect(codes(wrap('<g id="a" transform="matrix(10 0 0 1 0 0)"/>'))).toEqual([])
  })

  it('css-transform (a style\'s CSS transform copied into the attribute)', () => {
    expect(codes(wrap('<text id="t" transform="translate(1 2) perspective(100px) rotateX(60deg) translate(-1 -2)">a</text>'))).toEqual(['css-transform'])
    expect(codes(wrap('<rect id="a" transform="rotate(45deg)"/>'))).toEqual(['css-transform'])
    expect(codes(wrap('<rect id="a" transform="rotate(45) matrix(1e-7 1 -1 1e-7 0 0) skewX(3) scale(2)"/>'))).toEqual([])
  })

  it('editor-cursor-style (the text edit\'s cursor saved on the <text>)', () => {
    expect(codes(wrap('<text id="t" style="cursor: move;">a</text>'))).toEqual(['editor-cursor-style'])
    expect(codes(wrap('<text id="t" style="fill: red; cursor:text">a</text>'))).toEqual(['editor-cursor-style'])
    expect(codes(wrap('<text id="t" style="cursor: pointer">a</text>'))).toEqual([])
    expect(codes(wrap('<rect id="a" style="cursor: move"/>'))).toEqual([])
  })

  it('creation-fade (a new shape\'s fade-in saved in the drawing)', () => {
    expect(codes(wrap('<path id="p" d="M0 0 L1 1" opacity="0.5"><animate attributeName="opacity" begin="indefinite" dur="0.2" fill="freeze" to="1"/></path>'))).toEqual(['creation-fade'])
    expect(codes(wrap('<rect id="a"><animate attributeName="opacity" begin="0s" dur="2s" values="0;1"/></rect>'))).toEqual([])
  })

  it('empty-path (a path with no d)', () => {
    expect(codes(wrap('<path/>'))).toEqual(['empty-path'])
    expect(codes(wrap('<path id="p" fill="none"/>'))).toEqual(['empty-path'])
    expect(codes(wrap('<path id="p" d="M0 0 L1 1"/>'))).toEqual([])
    expect(codes(wrap('<g data-se-ephemeral=""><path/></g>'))).toEqual([])
  })

  it('group-too-deep (groups nested past what the editor makes)', () => {
    const nest = (n) => '<g>'.repeat(n) + '<rect id="r"/>' + '</g>'.repeat(n)
    expect(codes(wrap(nest(32)))).toEqual([])
    expect(codes(wrap(nest(33)))).toEqual(['group-too-deep'])
    expect(codes(wrap(nest(40)))).toEqual(['group-too-deep']) // once, on the first group past the limit
  })

  it('retraced-path (a closed line that runs out and back over itself)', () => {
    expect(codes(wrap('<path id="p" d="M 434 391 L 403 407 L 434 391 Z"/>'))).toEqual(['retraced-path'])
    expect(codes(wrap('<path id="p" d="m449,472.9l-31.14,15.97l31.14,-15.97z"/>'))).toEqual(['retraced-path'])
    expect(codes(wrap('<path id="p" d="M0 0 L10 5 Z"/>'))).toEqual(['retraced-path'])
    expect(codes(wrap('<path id="p" d="M0 0 L10 0 L10 10 Z"/>'))).toEqual([])
    expect(codes(wrap('<path id="p" d="M0 0 L10 5"/>'))).toEqual([])
    expect(codes(wrap('<path id="p" d="M0 0 C5 5 5 5 10 0 L0 0 Z"/>'))).toEqual([])
  })

  it('mask-feather-lost (a feathered mask whose silhouette is not blurred)', () => {
    const masked = (style) => wrap('<rect id="a" mask="url(#m)" data-feather="8"/>', `<defs><mask id="m"><rect id="s"${style}/></mask></defs>`)
    expect(codes(masked(''))).toEqual(['mask-feather-lost'])
    expect(codes(masked(' style="fill: #ffffff"'))).toEqual(['mask-feather-lost'])
    expect(codes(masked(' style="fill: #ffffff !important; filter: blur(8px);"'))).toEqual([])
    expect(codes(wrap('<rect id="a" mask="url(#m)"/>', '<defs><mask id="m"><rect id="s"/></mask></defs>'))).toEqual([])
  })

  it('fx-rounding-drift (a live-effect path whose saved d drifted by rounding)', () => {
    const fx = 'freeDistort(topLeftX=0.125,topLeftY=-0.2,topRightX=1,topRightY=0,bottomRightX=1.25,bottomRightY=1.4,bottomLeftX=0,bottomLeftY=1)'
    const src = 'M60,60 L220,60 L220,160 L60,160 L60,60 Z'
    const out = computeFxD(src, parseFxStack(fx))
    let k = 0
    const drifted = out.replace(/-?\d*\.?\d+/g, (n) => (Number(n) + 0.13 * (k++ / 300)).toFixed(2))
    const path = (d) => wrap(`<path id="p" d="${d}" se:fx="${fx}" se:fx-d="${src}"/>`)
    expect(codes(path(drifted))).toEqual(['fx-rounding-drift'])
    expect(codes(path(out))).toEqual([])
    expect(codes(path('M0,0 L10,0 L10,10 Z'))).toEqual([]) // edited: the next selection drops the effect on purpose
  })

  it('dimmed-leak (the in-group dimming left on a never-rendered element)', () => {
    expect(codes(wrap('<rect id="a"/>').replace('<title>', '<title opacity="0.33">'))).toEqual(['dimmed-leak'])
    expect(codes(wrap('<rect id="a"/>', '<defs opacity="0.33"/>'))).toEqual(['dimmed-leak'])
    // the live dimming is in the interaction sheet (roadmap R11), so a never-rendered element is never dimmed on the drawing
    expect(codes(wrap('<rect id="a"/>').replace('<title>', '<title opacity="0.33" style="fill: red">'))).toEqual(['dimmed-leak'])
    expect(codes(wrap('<rect id="a" opacity="0.33"/>'))).toEqual([])
  })

  it('editor-pointer-events (the editor\'s interaction state saved as the drawing\'s, roadmap R11)', () => {
    expect(codes(wrap('<rect id="a" style="fill: red; pointer-events: inherit;"/>'))).toEqual(['editor-pointer-events'])
    expect(codes(wrap('<rect id="a" style="pointer-events:none"/>'))).toEqual(['editor-pointer-events'])
    expect(codes(wrap('<rect id="a"/>').replace('class="layer"', 'class="layer" style="pointer-events: all"'))).toEqual(['editor-pointer-events'])
    // the drawing's own: a pointer-events among other declarations, on a shape
    expect(codes(wrap('<rect id="a" style="stroke: red; pointer-events: none"/>'))).toEqual([])
    expect(codes(wrap('<rect id="a" style="fill: red"/>'))).toEqual([])
  })

  it('bad-number in geometry', () => {
    expect(codes(wrap('<rect id="a" x="NaN" y="1" width="undefined" height="2"/>'))).toEqual(['bad-number', 'bad-number'])
    expect(codes(wrap('<path id="p" d="M 0 0 L Infinity 5"/>'))).toEqual(['bad-number'])
    expect(codes(wrap('<tspan id="t" x="NaN" y="NaN"/>'))).toEqual(['bad-number', 'bad-number'])
  })

  it('bad-path-data: a segment with too few numbers', () => {
    expect(codes(wrap('<path id="p" d="M 100 100 C     200 100 L 200 200"/>'))).toEqual(['bad-path-data'])
    expect(codes(wrap('<path id="p" d="M100,100c1,2 3,4 5,6z"/>'))).toEqual([])
    expect(codes(wrap('<path id="p" d=""/>'))).toEqual([])
  })

  it('layer-name-duplicate', () => {
    const layer = (name) => `<g class="layer"><title>${name}</title></g>`
    expect(codes(`<svg xmlns="http://www.w3.org/2000/svg">${layer('A')}${layer('B')}</svg>`)).toEqual([])
    expect(codes(`<svg xmlns="http://www.w3.org/2000/svg">${layer('A')}${layer('A')}</svg>`)).toEqual(['layer-name-duplicate'])
    // layers without a title are tolerated (an external file's)
    expect(codes('<svg xmlns="http://www.w3.org/2000/svg"><g class="layer"/><g class="layer"/></svg>')).toEqual([])
  })

  it('layer-shape', () => {
    expect(codes('<svg xmlns="http://www.w3.org/2000/svg"><rect id="loose"/></svg>')).toEqual(['layer-shape'])
    // an unnamed layer is fine: external SVGs have them and the editor loads them
    expect(codes('<svg xmlns="http://www.w3.org/2000/svg"><g class="layer"><rect id="a"/></g></svg>')).toEqual([])
  })

  it('resource-in-layer', () => {
    expect(codes(wrap('<metadata/><defs><style/></defs><mask/><rect id="r"/>'))).toEqual(['resource-in-layer', 'resource-in-layer', 'resource-in-layer'])
    // in a group, or in the root's <defs>, a resource is where it belongs
    expect(codes(wrap('<g id="g"><defs><clipPath id="c"/></defs><rect id="r" clip-path="url(#c)"/></g>', '<defs><mask id="m"/></defs>'))).toEqual([])
  })

  it('se-attr-parse: validates attributes through their owning module', () => {
    expect(codes(wrap('<path id="p" d="M 0 0 L 1 1" se:taper="x,y"/>'))).toEqual(['se-attr-parse'])
    expect(codes(wrap('<path id="p" d="M 0 0 L 1 1" se:fx="bogusEffect()" se:fx-d="M 0 0 L 1 1"/>'))).toEqual(['se-attr-parse'])
    expect(codes(wrap('<path id="p" d="M 0 0 L 1 1" se:orig-d="garbage" se:corner-radius="8"/>'))).toEqual(['se-attr-parse'])
    expect(codes(wrap('<path id="p" d="M 0 0 L 1 1" se:orig-d="M 0 0 L 1 1" se:corner-radius="8:c,4:i,0"/>'))).toEqual([])
  })

  it('findings carry the offending element id', () => {
    expect(checkDrawing(parse(wrap('<rect id="r1" x="NaN"/>')))[0]).toMatchObject({ code: 'bad-number', id: 'r1' })
  })

  // Baseline: the round-trip fixtures are the project's reference drawings.
  // Each finding here is either real corruption (fix the data + add a repair)
  // or a wrong check (fix the check) -- never an allowlist.
  describe('round-trip fixtures are healthy', () => {
    for (const name of fs.readdirSync(FIXTURES).filter((f) => f.endsWith('.svg'))) {
      it(name, () => {
        // as a load reads it: some leave the `se:` prefix undeclared, which alone does not parse
        const root = parse(declareMissingSeNamespace(fs.readFileSync(path.join(FIXTURES, name), 'utf8')))
        expect(root.localName, 'the fixture parses').toBe('svg')
        expect(checkDrawing(root)).toEqual([])
      })
    }
  })
})

describe('checkDrawing: what a load or import must not leave', () => {
  const codes = (inner) => checkDrawing(new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg">${inner}</svg>`, 'image/svg+xml').documentElement).map((f) => f.code).filter((c) => c !== 'layer-shape')

  it('reports text loose in a group or the root, and none that is drawn or data', () => {
    expect(codes('words')).toEqual(['stray-text'])
    expect(codes('<g><![CDATA[y()]]><rect/></g>')).toEqual(['stray-text'])
    expect(codes('<text><tspan>a</tspan> b</text><g><title>t</title><desc>d</desc></g><metadata><g>m</g></metadata>' +
      '<style>.a { fill: red }</style><foreignObject><div xmlns="http://www.w3.org/1999/xhtml">h</div></foreignObject>')).toEqual([])
  })

  it('reports a script or an event handler', () => {
    expect(codes('<rect onclick="x()"/>')).toEqual(['active-content'])
    expect(codes('<script/>')).toEqual(['active-content'])
  })
})
