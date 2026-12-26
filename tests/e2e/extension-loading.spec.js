import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// The extension loader (EditorStartup.extAndLocaleFunc) and what a host can ask it to load.

/** Mount a second editor, with `sabotage(editor)` (page code) applied before init, and report how start-up ended. */
const mountSecond = (page, { config = {}, broken = {} } = {}) => page.evaluate(async ({ config, broken }) => {
  const primary = window.svgEditor
  const host = document.createElement('div')
  host.style.cssText = 'width:800px;height:600px'
  document.body.append(host)
  const ed = new primary.constructor(host)
  ed.setConfig(config)
  const add = ed.addExtension.bind(ed)
  ed.addExtension = (name, initfn, args) => {
    if (broken[name] === 'init') return add(name, async () => { throw new Error(`broken init: ${name}`) }, args)
    if (broken[name] === 'callback') return add(name, async () => ({ callback () { throw new Error(`broken callback: ${name}`) } }), args)
    return add(name, initfn, args)
  }
  await ed.init()
  await new Promise(resolve => setTimeout(resolve, 500))
  const result = { extensionsAdded: ed.extensionsAdded, loaded: Object.keys(ed.svgCanvas.getExtensions()) }
  ed.destroy()
  host.remove()
  window.svgEditor = primary
  return result
}, { config, broken })

for (const where of ['init', 'callback']) {
  test(`an extension that fails in ${where} does not stop the rest of start-up`, async ({ page }) => {
    await visitAndApproveStorage(page)
    const result = await mountSecond(page, { broken: { grid: where } })
    expect(result.extensionsAdded).toBe(true)
    expect(result.loaded).toContain('connector')
    expect(result.loaded).toContain('magic-wand')
  })
}

test('an extension the host asks for is loaded on top of the defaults', async ({ page }) => {
  await visitAndApproveStorage(page)
  const result = await mountSecond(page, { config: { extensions: ['ext-theme-toggle', 'ext-grid'] } })
  expect(result.extensionsAdded).toBe(true)
  expect(result.loaded).toContain('theme_toggle')
  expect(result.loaded).toContain('grid')
})
