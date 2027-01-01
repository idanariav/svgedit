import { test, expect } from './fixtures.js'
import { visitAndApproveStorage, openMainMenu } from './helpers.js'

// The theme is the class on `.svg_editor`: the Preferences dialog and the toggle read it (a host may set it itself), and
// whatever is mounted outside that element is given its tokens when it opens.

/** What a host does (CLAUDE.md "Light / Dark themes"): the class, no dialog and no stored preference. */
const hostGoesDark = (page) => page.evaluate(() => window.svgEditor.$svgEditor.classList.replace('theme-light', 'theme-dark'))

const drawRect = (page) => page.evaluate(() => {
  const canv = window.svgEditor.svgCanvas
  const el = canv.addSVGElementsFromJson({
    element: 'rect', attr: { x: 10, y: 10, width: 80, height: 80, fill: '#ff0000', id: canv.getNextId() }
  })
  canv.selectOnly([el])
  return el.id
})

/** The dark `--chrome-bg` of the editor, as a computed background reads. */
const darkChrome = (page) => page.evaluate(() => {
  const probe = document.createElement('div')
  probe.style.background = getComputedStyle(window.svgEditor.$svgEditor).getPropertyValue('--chrome-bg')
  document.body.append(probe)
  const color = getComputedStyle(probe).backgroundColor
  probe.remove()
  return color
})

test.beforeEach(async ({ page }) => {
  await visitAndApproveStorage(page)
  await page.waitForFunction(() => window.svgEditor.extensionsAdded)
})

test('the eyedropper menu is dark in a dark editor', async ({ page }) => {
  const id = await drawRect(page)
  await hostGoesDark(page)
  await page.evaluate(() => window.svgEditor.commands.run('tool_eyedropper'))
  await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'click', x: 50, y: 50, space: 'doc' }]))
  expect(id).toBeTruthy()
  await expect(page.locator('se-eyedropper-menu .contextMenu')).toHaveCSS('background-color', await darkChrome(page))
})

test('the Add to Shape Library dialog is dark in a dark editor', async ({ page }) => {
  await drawRect(page)
  await hostGoesDark(page)
  await page.evaluate(() => window.svgEditor.commands.run('add_to_shape_library'))
  const dialog = page.locator('body > dialog', { hasText: 'Add to Shape Library' })
  await expect(dialog).toHaveCSS('background-color', await darkChrome(page))
  // the dark accent is light: its button takes dark text, as the other dialogs' primary button does
  await expect(dialog.locator('#_asl_ok')).toHaveCSS('color', 'rgb(27, 31, 36)')
})

test('Preferences shows the theme on screen, and choosing the other applies it', async ({ page }) => {
  await hostGoesDark(page)
  await openMainMenu(page)
  await page.locator('#tool_editor_prefs').click()
  const select = page.locator('se-edit-prefs-dialog #theme_select')
  await expect(select).toHaveValue('dark')
  await select.selectOption('light')
  await page.locator('se-edit-prefs-dialog #tool_prefs_save').click()
  await expect(page.locator('.svg_editor')).toHaveClass(/theme-light/)
})

test('the theme toggle follows a host that sets the class, and switches on the first click', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const primary = window.svgEditor
    const host = document.createElement('div')
    host.style.cssText = 'width:1200px;height:800px'
    document.body.append(host)
    const ed = new primary.constructor(host)
    ed.setConfig({ extensions: ['ext-theme-toggle'] })
    await ed.init()
    while (!host.querySelector('#tool_theme_toggle')) await new Promise(resolve => setTimeout(resolve, 50))
    const button = host.querySelector('#tool_theme_toggle')
    ed.$svgEditor.classList.replace('theme-light', 'theme-dark')
    await new Promise(resolve => setTimeout(resolve, 0))
    const title = button.getAttribute('title')
    button.click()
    const light = ed.$svgEditor.classList.contains('theme-light')
    ed.destroy()
    host.remove()
    window.svgEditor = primary
    return { title, light }
  })
  expect(result).toEqual({ title: 'Switch to light theme', light: true })
})
