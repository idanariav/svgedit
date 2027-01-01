import * as units from '../../packages/svgcanvas/core/units.ts'

describe('units', function () {
  let u
  /**
   * Set up tests, supplying mock data.
   * @returns {void}
   */
  beforeEach(() => {
    document.body.textContent = ''
    const anchor = document.createElement('div')
    anchor.id = 'anchor'
    anchor.style.visibility = 'hidden'

    const elementsContainer = document.createElement('div')
    elementsContainer.id = 'elementsContainer'

    const uniqueId = document.createElement('div')
    uniqueId.id = 'uniqueId'
    uniqueId.style.visibility = 'hidden'

    const nonUniqueId = document.createElement('div')
    nonUniqueId.id = 'nonUniqueId'
    nonUniqueId.style.visibility = 'hidden'

    elementsContainer.append(uniqueId, nonUniqueId)

    document.body.append(anchor, elementsContainer)

    u = units.createUnits(
      /**
      * @implements {module:units.ElementContainer}
      */
      {
        getBaseUnit () { return 'cm' },
        getHeight () { return 600 },
        getWidth () { return 800 },
        getRoundDigits () { return 4 },
        getElement (elementId) { return document.getElementById(elementId) }
      }
    )
  })

  it('Test svgedit.units package', function () {
    assert.ok(units)
    assert.equal(typeof units, typeof {})
  })

  it('Test svgedit.units.shortFloat()', function () {
    assert.ok(u.shortFloat)
    assert.equal(typeof u.shortFloat, typeof function () { /* empty fn */ })

    const { shortFloat } = u
    assert.equal(shortFloat(0.00000001), 0)
    assert.equal(shortFloat(1), 1)
    assert.equal(shortFloat(3.45678), 3.4568)
    assert.equal(shortFloat(1.23443), 1.2344)
    assert.equal(shortFloat(1.23455), 1.2346)
  })

  it('Test svgedit.units.isValidUnit()', function () {
    assert.ok(u.isValidUnit)
    assert.equal(typeof u.isValidUnit, typeof function () { /* empty fn */ })

    const { isValidUnit } = u
    assert.ok(isValidUnit('0'))
    assert.ok(isValidUnit('1'))
    assert.ok(isValidUnit('1.1'))
    assert.ok(isValidUnit('-1.1'))
    assert.ok(isValidUnit('.6mm'))
    assert.ok(isValidUnit('-.6cm'))
    assert.ok(isValidUnit('6000in'))
    assert.ok(isValidUnit('6px'))
    assert.ok(isValidUnit('6.3pc'))
    assert.ok(isValidUnit('-0.4em'))
    assert.ok(isValidUnit('-0.ex'))
    assert.ok(isValidUnit('40.123%'))

    assert.equal(isValidUnit('id', 'uniqueId', document.getElementById('uniqueId')), true)
    assert.equal(isValidUnit('id', 'newId', document.getElementById('uniqueId')), true)
    assert.equal(isValidUnit('id', 'uniqueId'), false)
    assert.equal(isValidUnit('id', 'uniqueId', document.getElementById('nonUniqueId')), false)
    // an id names the element in url(#id) and href: blank, spaced or bracketed ones cannot
    for (const bad of ['', 'my box', 'a)b', '1st', '#x']) assert.equal(isValidUnit('id', bad), false, bad)
    for (const good of ['_a', 'road-2.b', 'תיבה']) assert.equal(isValidUnit('id', good), true, good)
  })

  it('Test svgedit.units.convertUnit()', function () {
    assert.ok(u.convertUnit)
    assert.equal(typeof u.convertUnit, typeof function () { /* empty fn */ })
    // cm in default setup
    assert.equal(u.convertUnit(42), 1.1113)
    assert.equal(u.convertUnit(42, 'px'), 42)
  })

  it('Test svgedit.units.convertUnit() with mm', function () {
    assert.equal(u.convertUnit(42, 'mm'), 11.1125)
  })

  it('Test svgedit.units.convertUnit() with in', function () {
    assert.equal(u.convertUnit(96, 'in'), 1)
  })

  it('Test svgedit.units.convertUnit() with pt', function () {
    const result = u.convertUnit(72, 'pt')
    assert.ok(result > 0)
  })

  it('Test svgedit.units.convertUnit() with pc', function () {
    const result = u.convertUnit(96, 'pc')
    assert.ok(result > 0)
  })
})
