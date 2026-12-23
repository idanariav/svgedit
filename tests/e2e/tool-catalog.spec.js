import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'
import { TOOL_CATALOG, SHAPE_TOOLS } from '../../src/editor/toolCatalog.ts'

// Every left-column tool is declared once, in src/editor/toolCatalog.ts: this is what keeps one from being added without a
// category, a command or a hint, and the catalog from naming a tool that does not exist.
const listed = TOOL_CATALOG.flatMap((c) => c.slots.flat())

test('the column and the catalog name the same tools, each with a command and a hint', async ({ page }) => {
  await visitAndApproveStorage(page)
  await expect(page.locator('#tools_left #tool_blend')).toHaveCount(1)
  // the flyout containers are not tools
  const ids = await page.locator('#tools_left se-button, #tools_left se-shape-library').evaluateAll((els) => els.map((e) => e.id))
  const declared = [...listed, ...SHAPE_TOOLS.filter((t) => !t.tabletOnly)].map((t) => t.id).filter((id) => id !== 'tools_shapes')
  expect([...ids].sort()).toEqual(declared.sort())

  const { commandless, hintless } = await page.evaluate((tools) => {
    const ed = window.svgEditor
    return {
      // the shape library arms by the shape picked in it
      commandless: tools.filter((t) => t.id !== 'tool_shapelib' && !ed.commands.get(t.id)).map((t) => t.id),
      hintless: tools.filter((t) => t.mode && !ed.toolHints.get(t.mode)).map((t) => t.mode)
    }
  }, [...listed.filter((t) => t.id !== 'tools_shapes'), ...SHAPE_TOOLS.filter((t) => !t.tabletOnly)])
  expect(commandless).toEqual([])
  expect(hintless).toEqual([])
})
