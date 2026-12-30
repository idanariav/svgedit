import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// ext-opensave: the main menu's New / Open / Save / Import and the drop of a file on the canvas, against file pickers that
// behave as the File System Access API does (the pickers themselves are the browser's: they are stood in for).

const installPickers = () => {
  window.__disk = { open: 'a.svg', content: '', abort: false, failWrite: false, writes: [] }
  const handle = (name) => ({
    kind: 'file',
    name,
    getFile: async () => new File([window.__disk.content], name, { type: 'image/svg+xml' }),
    createWritable: async () => {
      if (window.__disk.failWrite) throw new DOMException('disk full', 'QuotaExceededError')
      const parts = []
      return new WritableStream({
        write: (chunk) => { parts.push(chunk) },
        close: async () => { window.__disk.writes.push([name, await new Blob(parts).text()]) }
      })
    }
  })
  window.showOpenFilePicker = async () => {
    if (window.__disk.abort) throw new DOMException('cancelled', 'AbortError')
    return [handle(window.__disk.open)]
  }
  window.showSaveFilePicker = async ({ suggestedName }) => handle(`picked-${suggestedName}`)
}

const svg = (body) => `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480">${body}</svg>`

const run = (page, id) => page.evaluate((id) => { window.svgEditor.commands.run(id) }, id)
const confirm = (page) => page.getByRole('button', { name: 'Ok' }).click()
const disk = (page) => page.evaluate(() => window.__disk)
const setDisk = (page, values) => page.evaluate((values) => Object.assign(window.__disk, values), values)
const addRect = (page, id) => page.evaluate((id) => {
  const c = window.svgEditor.svgCanvas
  c.transact('add', () => {
    c.selectOnly([c.addSVGElementsFromJson({ element: 'rect', attr: { id, x: 10, y: 10, width: 50, height: 40 } })])
  })
}, id)
const inDrawing = (page, id) => page.evaluate((id) => !!window.svgEditor.svgCanvas.getSvgContent().querySelector(`#${id}`), id)
const open = async (page, name) => {
  await setDisk(page, { open: name, content: svg('<rect id="opened" width="5" height="5"/>') })
  await run(page, 'tool_open')
  if (await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())) await confirm(page)
  await expect.poll(() => page.evaluate(() => window.svgEditor.title)).toBe(name)
}
const newImage = async (page) => {
  await run(page, 'tool_clear')
  await confirm(page)
  // the confirm resolves after the click: wait until the old drawing is gone
  await page.waitForFunction(() => !window.svgEditor.svgCanvas.getSvgContent().querySelector('#opened, #grp'))
}
const save = async (page) => {
  const before = (await disk(page)).writes.length
  await run(page, 'tool_save')
  await expect.poll(async () => (await disk(page)).writes.length).toBe(before + 1)
  return (await disk(page)).writes.at(-1)
}
const drop = (page, content, type, name) => page.evaluate(([content, type, name]) => {
  const dataTransfer = new DataTransfer()
  dataTransfer.items.add(new File([content], name, { type }))
  window.svgEditor.workarea.dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }))
}, [content, type, name])
const openDialogs = (page) => page.locator('dialog[open]')
/** A dropped file is read asynchronously: wait until the reader has had its turn. */
const settle = (page) => page.waitForTimeout(500)
const shapes = svg('<rect width="20" height="10"/>')

test.describe('New, Open and Save', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(installPickers)
    await visitAndApproveStorage(page)
  })

  test('Open keeps the drawing when the file chooser is cancelled', async ({ page }) => {
    await addRect(page, 'mine')
    await setDisk(page, { abort: true })
    await run(page, 'tool_open')
    await confirm(page)
    await settle(page)
    expect(await inDrawing(page, 'mine')).toBe(true)
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())).toBe(1)
  })

  test('Open keeps the drawing when the chosen file is not an SVG', async ({ page }) => {
    await addRect(page, 'mine')
    await setDisk(page, { content: 'not a drawing' })
    await run(page, 'tool_open')
    await confirm(page)
    await expect(openDialogs(page)).toHaveCount(1) // says the file could not be loaded
    await settle(page)
    expect(await inDrawing(page, 'mine')).toBe(true)
  })

  test('Save writes back to the opened file', async ({ page }) => {
    await open(page, 'precious.svg')
    expect((await save(page))[0]).toBe('precious.svg')
  })

  test('Save after New Image does not overwrite the file opened before', async ({ page }) => {
    await open(page, 'precious.svg')
    await newImage(page)
    await addRect(page, 'other')
    expect((await save(page))[0]).toBe('picked-untitled.svg')
  })

  test('Save after the host loads another drawing does not overwrite the file opened before', async ({ page }) => {
    await open(page, 'precious.svg')
    await page.evaluate((s) => window.svgEditor.loadFromString(s), svg('<rect id="hosted" width="9" height="9"/>'))
    expect((await save(page))[0]).not.toBe('precious.svg')
  })

  test('an edit in the source editor keeps the file Save writes to', async ({ page }) => {
    await open(page, 'precious.svg')
    await page.evaluate(() => window.svgEditor.topPanel.showSourceEditor())
    await page.locator('#svg_source_textarea').fill(svg('<rect id="typed" width="7" height="7"/>'))
    await page.locator('#tool_source_save').click()
    expect((await save(page))[0]).toBe('precious.svg')
  })

  test('a save that fails says so', async ({ page }) => {
    await open(page, 'precious.svg')
    await setDisk(page, { failWrite: true })
    await run(page, 'tool_save')
    await expect(openDialogs(page)).toHaveCount(1)
    await expect(page.locator('se-plain-alert-dialog')).toContainText('The drawing could not be saved.')
  })

  test('New Image from inside a group draws into the new drawing', async ({ page }) => {
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const g = c.addSVGElementsFromJson({ element: 'g', attr: { id: 'grp' } })
      g.append(c.addSVGElementsFromJson({ element: 'rect', attr: { id: 'inner', x: 1, y: 1, width: 5, height: 5 } }))
      c.setContext(g)
    })
    await newImage(page)
    await addRect(page, 'after')
    expect(await inDrawing(page, 'after')).toBe(true)
  })
})

test.describe('without the File System Access API', () => {
  test('Save downloads under the opened file\'s name', async ({ page }) => {
    await page.addInitScript(() => { delete window.showOpenFilePicker; delete window.showSaveFilePicker })
    await visitAndApproveStorage(page)
    const chooser = page.waitForEvent('filechooser')
    await run(page, 'tool_open')
    await (await chooser).setFiles({ name: 'precious.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(shapes) })
    await expect.poll(() => page.evaluate(() => window.svgEditor.title)).toBe('precious.svg')
    const download = page.waitForEvent('download')
    await run(page, 'tool_save')
    expect((await download).suggestedFilename()).toBe('precious.svg')
  })
})

test.describe('Import and drop', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
  })

  const uses = (page) => page.evaluate(() => [...window.svgEditor.svgCanvas.getSvgContent().querySelectorAll('use')].map((u) => u.getAttribute('transform')))

  for (const [what, content, type, name] of [
    ['an SVG', shapes, 'image/svg+xml', 'a.svg'],
    ['a bitmap', 'GIF89a', 'image/gif', 'a.gif'],
    ['a file that is no image', 'hello', 'text/plain', 'a.txt']
  ]) {
    test(`the loading dialog is gone after dropping ${what}`, async ({ page }) => {
      await drop(page, content, type, name)
      await settle(page)
      await expect(openDialogs(page)).toHaveCount(0)
    })
  }

  test('a file that cannot be imported leaves the selected shape where it is', async ({ page }) => {
    await addRect(page, 'mine')
    await drop(page, '<svg xmlns="http://www.w3.org/2000/svg"><rect', 'image/svg+xml', 'broken.svg')
    await settle(page)
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getSvgContent().querySelector('#mine').getAttribute('x'))).toBe('10')
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())).toBe(1)
  })

  test('a drop scales the import, whatever an earlier Shift+Import did', async ({ page }) => {
    const chooser = page.waitForEvent('filechooser')
    await page.locator('#main_button').click()
    await page.locator('#tool_import').click({ modifiers: ['Shift'] })
    await (await chooser).setFiles({ name: 'a.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(shapes) })
    await expect.poll(async () => (await uses(page)).length).toBe(1)
    await drop(page, svg('<rect width="30" height="10"/>'), 'image/svg+xml', 'b.svg')
    await expect.poll(async () => (await uses(page)).length).toBe(2)
    // how much each is drawn scaled, however its transform spells it
    const [kept, dropped] = await page.evaluate(() => [...window.svgEditor.svgCanvas.getSvgContent().querySelectorAll('use')].map((u) => u.transform.baseVal.consolidate()?.matrix.a ?? 1))
    expect(kept).toBe(1)
    expect(dropped).not.toBe(1)
  })

  test('a drop changes nothing while the editor is view-only', async ({ page }) => {
    await page.evaluate(() => { window.svgEditor.viewOnly = true })
    await drop(page, shapes, 'image/svg+xml', 'a.svg')
    await settle(page)
    expect(await uses(page)).toEqual([])
  })
})

test('two editors in one page each save to their own file', async ({ page }) => {
  await page.addInitScript(installPickers)
  await visitAndApproveStorage(page)
  // a second editor with the default features (the host harness is the plugin's configuration, which leaves opensave out)
  await page.evaluate(async () => {
    const container = document.createElement('div')
    container.style.cssText = 'width:900px;height:700px;position:relative'
    document.body.append(container)
    window.editors = [window.svgEditor, new window.svgEditor.constructor(container)]
    window.editors[1].setConfig({ no_save_warning: true })
    await window.editors[1].init()
  })
  await page.waitForFunction(() => window.editors[1].commands.has?.('tool_save') ?? window.editors[1].$id('tool_save'))
  const inEditor = (i, id) => page.evaluate(({ i, id }) => { window.editors[i].commands.run(id) }, { i, id })
  const title = (i) => page.evaluate((i) => window.editors[i].title, i)
  await setDisk(page, { open: 'first.svg', content: svg('<rect width="5" height="5"/>') })
  await inEditor(0, 'tool_open')
  await expect.poll(() => title(0)).toBe('first.svg')
  await setDisk(page, { open: 'second.svg' })
  await inEditor(1, 'tool_open')
  await expect.poll(() => title(1)).toBe('second.svg')
  await inEditor(0, 'tool_save')
  await expect.poll(async () => (await disk(page)).writes.map(([name]) => name)).toEqual(['first.svg'])
})
