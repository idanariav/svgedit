import { NS } from '../../packages/svgcanvas/core/namespaces.ts'
import * as sanitize from '../../packages/svgcanvas/core/sanitize.ts'

describe('sanitize', function () {
  /** @type {HTMLDivElement} */
  let container
  /** @type {SVGSVGElement} */
  let svg
  let originalWarn

  const createSvgElement = (name) => document.createElementNS(NS.SVG, name)

  beforeEach(() => {
    originalWarn = console.warn
    console.warn = () => {}
    container = document.createElement('div')
    svg = /** @type {SVGSVGElement} */ (createSvgElement('svg'))
    container.append(svg)
    document.body.append(container)
  })

  afterEach(() => {
    container.remove()
    console.warn = originalWarn
  })

  it('sanitizeSvg() strips ws from style attr', function () {
    const rect = createSvgElement('rect')
    rect.setAttribute('style', 'stroke: blue ;\t\tstroke-width :\t\t40; vector-effect: non-scaling-stroke;')
    // sanitizeSvg() requires the node to have a parent and a document.
    svg.append(rect)
    sanitize.sanitizeSvg(rect)

    assert.equal(rect.getAttribute('stroke'), 'blue')
    assert.equal(rect.getAttribute('stroke-width'), '40')
    assert.equal(rect.hasAttribute('style'), false)
    assert.equal(rect.getAttribute('vector-effect'), 'non-scaling-stroke')
  })

  it('sanitizeSvg() leaves `!important` out of the attributes a style becomes (a mask silhouette\'s forced paint)', function () {
    const rect = createSvgElement('rect')
    rect.setAttribute('style', 'fill: rgb(255, 255, 255) !important; opacity: 1 !IMPORTANT; filter: blur(8px);')
    svg.append(rect)
    sanitize.sanitizeSvg(rect)

    assert.equal(rect.getAttribute('fill'), 'rgb(255, 255, 255)')
    assert.equal(rect.getAttribute('opacity'), '1')
    assert.equal(rect.getAttribute('filter'), 'blur(8px)')
  })

  it('sanitizeSvg() keeps a blend mode and a group\'s isolation as CSS (no attribute form), the rest as attributes', function () {
    const rect = createSvgElement('rect')
    rect.setAttribute('style', 'fill: red; mix-blend-mode: Multiply; isolation: isolate')
    const g = createSvgElement('g')
    g.setAttribute('style', 'mix-blend-mode: normal; isolation: isolate !important; opacity: .5')
    svg.append(rect, g)
    sanitize.sanitizeSvg(rect)
    sanitize.sanitizeSvg(g)

    assert.equal(rect.getAttribute('fill'), 'red')
    assert.equal(rect.getAttribute('style'), 'mix-blend-mode: multiply') // isolation is a group's
    assert.equal(g.getAttribute('opacity'), '.5')
    assert.equal(g.getAttribute('style'), 'isolation: isolate') // normal is the default: not kept
  })

  it('sanitizeSvg() keeps the hidden stroke of a paint-layers base: the real colour stays in the attribute', function () {
    const wrap = createSvgElement('g')
    wrap.setAttributeNS(NS.SE, 'se:layers', '1')
    const base = createSvgElement('rect')
    base.setAttribute('stroke', '#000000')
    base.setAttribute('style', 'stroke: none; mix-blend-mode: multiply')
    const plain = createSvgElement('rect')
    plain.setAttribute('stroke', '#000000')
    plain.setAttribute('style', 'stroke: none')
    wrap.append(base)
    svg.append(wrap, plain)
    sanitize.sanitizeSvg(base)
    sanitize.sanitizeSvg(plain)

    assert.equal(base.getAttribute('stroke'), '#000000')
    assert.equal(base.getAttribute('style'), 'mix-blend-mode: multiply; stroke: none')
    // outside a wrapper a style is an ordinary style: it becomes the attribute
    assert.equal(plain.getAttribute('stroke'), 'none')
    assert.equal(plain.hasAttribute('style'), false)
  })

  it('sanitizeSvg() drops an unknown blend mode', function () {
    const rect = createSvgElement('rect')
    rect.setAttribute('style', 'mix-blend-mode: plus-lighter; stroke: blue')
    svg.append(rect)
    sanitize.sanitizeSvg(rect)

    assert.equal(rect.hasAttribute('style'), false)
    assert.equal(rect.getAttribute('stroke'), 'blue')
  })

  it('sanitizeSvg() removes disallowed attributes but keeps data-*', function () {
    const rect = createSvgElement('rect')
    rect.setAttribute('onclick', 'alert(1)')
    rect.setAttribute('data-note', 'safe')
    svg.append(rect)

    sanitize.sanitizeSvg(rect)

    assert.equal(rect.hasAttribute('onclick'), false)
    assert.equal(rect.getAttribute('data-note'), 'safe')
  })

  it('sanitizeSvg() mirrors xlink:href to href', function () {
    const image = createSvgElement('image')
    image.setAttributeNS(NS.XLINK, 'xlink:href', 'http://example.com/test.png')
    svg.append(image)

    sanitize.sanitizeSvg(image)

    assert.equal(image.getAttribute('href'), 'http://example.com/test.png')
    assert.equal(image.hasAttributeNS(NS.XLINK, 'href'), false)
  })

  it('sanitizeSvg() drops non-local hrefs on local-only elements', function () {
    const gradient = createSvgElement('linearGradient')
    gradient.setAttribute('href', 'http://example.com/grad')
    svg.append(gradient)

    sanitize.sanitizeSvg(gradient)

    assert.equal(gradient.hasAttribute('href'), false)
  })

  it('sanitizeSvg() removes <use> without href', function () {
    const use = createSvgElement('use')
    svg.append(use)

    sanitize.sanitizeSvg(use)

    assert.equal(use.parentNode, null)
    assert.equal(svg.querySelector('use'), null)
  })

  it('sanitizeSvg() keeps <use> with a local href', function () {
    const symbol = createSvgElement('symbol')
    symbol.id = 'icon'
    symbol.setAttribute('viewBox', '0 0 200 100')
    svg.append(symbol)

    const use = createSvgElement('use')
    use.setAttribute('href', '#icon')
    svg.append(use)

    sanitize.sanitizeSvg(use)

    assert.equal(use.parentNode, svg)
    assert.equal(use.getAttribute('href'), '#icon')
    assert.equal(use.hasAttribute('width'), false)
    assert.equal(use.hasAttribute('height'), false)
  })

  it('sanitizeSvg() removes non-local url() paint references', function () {
    const rect = createSvgElement('rect')
    rect.setAttribute('fill', 'url(http://example.com/pat)')
    svg.append(rect)

    sanitize.sanitizeSvg(rect)

    assert.equal(rect.hasAttribute('fill'), false)
  })

  it('sanitizeSvg() trims and removes text nodes', function () {
    const text = createSvgElement('text')
    text.append(document.createTextNode('  Hello  '), document.createTextNode('   '))
    svg.append(text)

    sanitize.sanitizeSvg(text)

    assert.equal(text.textContent, 'Hello')
  })

  it('sanitizeSvg() removes unsupported elements but keeps children', function () {
    const unknown = createSvgElement('foo')
    const rect = createSvgElement('rect')
    unknown.append(rect)
    svg.append(unknown)

    sanitize.sanitizeSvg(unknown)

    assert.equal(svg.querySelector('foo'), null)
    assert.equal(rect.parentNode, svg)
  })

  it('sanitizeSvg() handles element with id attribute', function () {
    const rect = createSvgElement('rect')
    rect.setAttribute('id', 'myRect')
    rect.setAttribute('x', '10')
    rect.setAttribute('y', '20')
    svg.append(rect)

    sanitize.sanitizeSvg(rect)

    assert.equal(rect.getAttribute('id'), 'myRect')
  })

  it('sanitizeSvg() handles comment nodes', function () {
    const g = createSvgElement('g')
    const comment = document.createComment('This is a comment')
    g.append(comment)
    svg.append(g)

    sanitize.sanitizeSvg(g)
    assert.ok(true)
  })

  it('sanitizeSvg() handles nested groups', function () {
    const g1 = createSvgElement('g')
    const g2 = createSvgElement('g')
    const rect = createSvgElement('rect')
    g2.append(rect)
    g1.append(g2)
    svg.append(g1)

    sanitize.sanitizeSvg(g1)

    assert.ok(svg.querySelector('rect'))
  })

  const styled = (name, attrs) => {
    const el = createSvgElement(name)
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value)
    svg.append(el)
    sanitize.sanitizeSvg(el)
    return el
  }

  it('sanitizeSvg() keeps a 3D CSS transform as CSS, with its origin, and leaves the attribute alone', function () {
    const style = 'transform:perspective(100px) rotateX(60deg);transform-origin:165px 77px;backface-visibility:hidden'
    const text = styled('text', { transform: 'rotate(20 180 80)', style })
    expect(text.getAttribute('transform')).toBe('rotate(20 180 80)')
    expect(text.hasAttribute('transform-origin')).toBe(false)
    expect(text.getAttribute('style').replace(/:\s*/g, ':').replace(/;\s*/g, ';').replace(/;$/, '')).toBe(style)
  })

  it('sanitizeSvg() moves an origin attribute into the style with the CSS transform it places', function () {
    for (const attrs of [
      { 'transform-origin': '5px 6px', style: 'transform: rotateY(30deg)' },
      { style: 'transform: rotateY(30deg)', 'transform-origin': '5px 6px' }
    ]) {
      const rect = styled('rect', attrs)
      expect(rect.hasAttribute('transform-origin')).toBe(false)
      expect(rect.getAttribute('style')).toContain('transform-origin: 5px 6px')
      expect(rect.getAttribute('style')).toContain('transform: rotateY(30deg)')
    }
  })

  it('sanitizeSvg() drops a transform-box attribute, which browsers ignore, and keeps the CSS one', function () {
    expect(styled('rect', { 'transform-box': 'fill-box' }).hasAttribute('transform-box')).toBe(false)
    expect(styled('rect', { style: 'transform-box: fill-box' }).getAttribute('transform-box')).toBe('fill-box')
  })

  it('sanitizeSvg() writes a flat CSS transform in the attribute\'s syntax, over the attribute it overrides', function () {
    const rect = styled('rect', { transform: 'translate(1 2)', style: 'transform: rotate(45deg); fill: red' })
    expect(rect.getAttribute('transform')).toBe('rotate(45)')
    expect(rect.getAttribute('fill')).toBe('red')
    expect(rect.hasAttribute('style')).toBe(false)
    expect(styled('rect', { style: 'transform: none', transform: 'translate(1 2)' }).hasAttribute('transform')).toBe(false)
  })

  it('sanitizeSvg() reads a percentage opacity as a number, from the attribute or the style', function () {
    const rect = styled('rect', { opacity: '50%', 'stroke-opacity': ' 100% ', style: 'fill-opacity: 25%' })
    expect(rect.getAttribute('opacity')).toBe('0.5')
    expect(rect.getAttribute('stroke-opacity')).toBe('1')
    expect(rect.getAttribute('fill-opacity')).toBe('0.25')
    expect(styled('rect', { opacity: '0.4' }).getAttribute('opacity')).toBe('0.4')
  })
})
