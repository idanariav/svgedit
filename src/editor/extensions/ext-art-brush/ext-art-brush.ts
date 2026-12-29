/**
 * @file ext-art-brush.ts
 *
 * "Brush" section in Properties › Appearance: art brushes (one copy of some artwork stretched along a path)
 * and pattern brushes (a tile repeated along it). The geometry is `@svgedit/svgcanvas/core/art-brush.js`, the
 * elements and the canvas API (`makeArtBrush`, `applyArtBrush`, `setArtBrushOptions`, …) are in
 * `art-brush-canvas.js`.
 *
 * Workflow: select some artwork → New art / pattern brush (it joins the drawing's brush library, the picker) →
 * select a path → choose the brush. The path becomes a group that keeps the path itself (invisible, editable
 * with Edit path) and the generated art; the fit, width, spacing… options appear while it is selected.
 *
 * The generated art follows the path: when the path is edited (or an edit is undone) `elementChanged` asks
 * `refreshArtBrush` to regenerate it. That regeneration is not an undo step of its own (the edit that caused it
 * is), as ext-mirror's twins.
 *
 * @license Apache-2.0
 */

import { defineFeature, addFeatureLocale } from '../defineFeature.ts'
import { wireDisclosures, resetDisclosures, syncDisclosure } from '../fxDisclosure.ts'
import type { DocumentChangedDetail } from '@svgedit/svgcanvas/core/document-changes.ts'
import { placeSection } from '../../panels/panelSections.ts'

const name = 'art-brush'
const P = 'ext-art-brush'

export default defineFeature({
  name,
  async init (svgEditor) {
    addFeatureLocale(svgEditor, name, import.meta.glob('./locale/*.js', { eager: true }) as Record<string, { default: object }>)
    const { svgCanvas } = svgEditor
    const { $id, $req } = svgCanvas
    const tr = (key: string) => svgEditor.i18next.t(`${name}:${key}`)

    const selected = () => svgCanvas.getSelectedElements().filter(Boolean)
    const brushedSelection = () => {
      const [elem] = selected()
      return selected().length === 1 ? svgCanvas.getArtBrushGroup(elem) : null
    }
    const pickedBrush = () => $id(`${P}-pick`)?.value || ''

    /** Fill the picker from the drawing's library, keeping the choice when it still exists. */
    const refillPicker = () => {
      const pick = $id(`${P}-pick`)
      if (!pick) return
      const keep = pick.value
      pick.$select.replaceChildren()
      pick.addOption('', tr('pick'))
      for (const b of svgCanvas.getArtBrushLibrary()) {
        const uses = svgCanvas.getArtBrushUsage(b.id)
        pick.addOption(b.id, `${b.type === 'art' ? '◢' : '▦'} ${b.name}${uses ? ` (${uses})` : ''}`)
      }
      pick.value = svgCanvas.getArtBrushLibrary().some((b) => b.id === keep) ? keep : ''
    }

    const optionRow = (id: string, label: string, control: (label: string) => string) => `<div class="sidepanel_btn_row" id="${P}-row-${id}">${control(label)}</div>`
    const spin = (id: string, min: number, max: number, step: number, value = 100) => (label: string) =>
      `<se-spin-input id="${P}-${id}" label="${label}" min="${min}" max="${max}" step="${step}" value="${value}"></se-spin-input>`
    const check = (id: string) => (label: string) =>
      `<label class="ext-live-effects-check"><input type="checkbox" id="${P}-${id}"> ${label}</label>`
    const select = (id: string) => (label: string) => `<se-select id="${P}-${id}" label="${label}"></se-select>`

    /** The panel's native inputs, by their id suffix. */
    const field = (id: string) => ($req(`${P}-${id}`) as HTMLInputElement)

    const refresh = () => {
      const panel = $id(`${P}-panel`)
      if (!panel) return
      const elems = selected()
      const group = brushedSelection()
      const single = elems.length === 1 ? elems[0] : null
      const show = !!(group || (single && svgCanvas.canApplyArtBrush(single)) || svgCanvas.canMakeArtBrush() ||
        svgCanvas.getArtBrushLibrary().length)
      panel.style.display = show && svgCanvas.getMode() !== 'pathedit' ? '' : 'none'
      refillPicker()
      const brush = group ? svgCanvas.getArtBrush(group) : null
      // folded to its header unless the selection is brushed (fxDisclosure.ts)
      panel.toggleAttribute('data-off', !brush)
      syncDisclosure(panel)
      $req(`${P}-brushed`).style.display = brush ? '' : 'none'
      for (const type of ['art', 'pattern']) $req(`${P}-${type}-opts`).style.display = brush?.type === type ? '' : 'none'
      if (!brush) return
      const colour = brush.opts as { colorize: string, colorKey: string }
      field('colorize').value = colour.colorize
      field('colorKey').value = colour.colorKey || '#000000'
      $req(`${P}-row-colorKey`).style.display = colour.colorize === 'hueShift' ? '' : 'none'
      const o = brush.opts as { scale: number | string, width: number | string, dir: string, flipAlong: boolean, flipAcross: boolean, spacing: number | string, fit: string, outerSource: string, innerSource: string, guideStart: number, guideEnd: number, overlap: boolean }
      if (brush.type === 'art') {
        field('scale').value = String(o.scale)
        field('width').value = String(o.width)
        field('guideStart').value = String(o.guideStart)
        field('guideEnd').value = String(o.guideEnd)
        field('overlap').checked = o.overlap
        $req(`${P}-row-guideStart`).style.display = o.scale === 'guides' ? '' : 'none'
        $req(`${P}-row-guideEnd`).style.display = o.scale === 'guides' ? '' : 'none'
        field('dir').value = o.dir
        field('flipAlong').checked = o.flipAlong
        field('flipAcross').checked = o.flipAcross
      } else {
        field('tileScale').value = String(o.scale)
        field('spacing').value = String(o.spacing)
        field('fit').value = o.fit
        field('outerSource').value = o.outerSource
        field('innerSource').value = o.innerSource
        field('pflipAlong').checked = o.flipAlong
        field('pflipAcross').checked = o.flipAcross
      }
    }

    const set = (changes: Record<string, unknown>) => {
      svgCanvas.setArtBrushOptions(changes)
      refresh()
    }

    const needBrushed = () => (brushedSelection() ? true : tr('needBrushed'))

    /** the selection the panel was last shown for: another one closes a section opened to make or pick a brush */
    let shownFor = ''
    svgCanvas.bind('selectedChanged', (_win: Window) => {
      const key = selected().map((el) => el.id).join(' ')
      const panel = $id(`${P}-panel`)
      if (panel && key !== shownFor) resetDisclosures(panel)
      shownFor = key
      // Note what the selected brushed paths' art was made from, so an undo of an edit can put it back as it was.
      for (const el of selected()) svgCanvas.refreshArtBrush(el)
      refresh()
    })

    // The panel hides in path edit. (There is no `modeChange` extension hook: it is a document event.)
    document.addEventListener('modeChange', refresh, { signal: svgEditor.listenerAbort.signal })

    svgCanvas.bind('elementChanged', () => {
      if (brushedSelection()) refresh()
    })
    // The art follows its path (also after an undo of a path edit).
    svgCanvas.bind('documentChanged', (_win: Window, opts: DocumentChangedDetail) => {
      let changed = false
      for (const el of opts.elems) changed = svgCanvas.refreshArtBrush(el) || changed
      if (changed) refresh()
    })

    return {
      name: tr('name'),
      callback () {
        const template = document.createElement('template')
        template.innerHTML = `
          <div id="${P}-panel" class="sidepanel_section fx_section" style="display:none" data-off>
            <button type="button" class="sidepanel_section_label fx_disclosure" aria-expanded="false">${tr('label')}</button>
            <div class="fx_body">
            <div class="sidepanel_btn_row"><se-select id="${P}-pick" title="${tr('pick')}"></se-select></div>
            <div class="${P}-actions ext-live-effects-actions">
              <button type="button" id="${P}-new-art" class="ext-live-effects-btn" title="${tr('newArtTitle')}">${tr('newArt')}</button>
              <button type="button" id="${P}-new-pattern" class="ext-live-effects-btn" title="${tr('newPatternTitle')}">${tr('newPattern')}</button>
              <button type="button" id="${P}-redefine" class="ext-live-effects-btn" title="${tr('redefineTitle')}">${tr('redefine')}</button>
              <button type="button" id="${P}-update" class="ext-live-effects-btn" title="${tr('updateTitle')}">${tr('update')}</button>
              <button type="button" id="${P}-delete" class="ext-live-effects-btn" title="${tr('removeTitle')}">${tr('remove')}</button>
            </div>
            <div class="sidepanel_btn_row" id="${P}-row-slot"><se-select id="${P}-slot" title="${tr('slotTitle')}"></se-select></div>
            <div class="${P}-actions ext-live-effects-actions">
              <button type="button" id="${P}-tile-set" class="ext-live-effects-btn" title="${tr('tileSetTitle')}">${tr('tileSet')}</button>
              <button type="button" id="${P}-tile-clear" class="ext-live-effects-btn" title="${tr('tileClearTitle')}">${tr('tileClear')}</button>
            </div>
            <div id="${P}-brushed" style="display:none">
              <div id="${P}-art-opts" style="display:none">
                ${optionRow('scale', tr('scale'), select('scale'))}
                ${optionRow('guideStart', tr('guideStart'), spin('guideStart', 0, 100, 5, 20))}
                ${optionRow('guideEnd', tr('guideEnd'), spin('guideEnd', 0, 100, 5, 80))}
                ${optionRow('width', tr('width'), spin('width', 1, 1000, 5))}
                ${optionRow('dir', tr('direction'), select('dir'))}
                ${optionRow('flipAlong', tr('flipAlong'), check('flipAlong'))}
                ${optionRow('flipAcross', tr('flipAcross'), check('flipAcross'))}
                ${optionRow('overlap', tr('overlap'), check('overlap'))}
              </div>
              <div id="${P}-pattern-opts" style="display:none">
                ${optionRow('tileScale', tr('tileScale'), spin('tileScale', 5, 1000, 5))}
                ${optionRow('spacing', tr('spacing'), spin('spacing', 0, 1000, 5, 0))}
                ${optionRow('fit', tr('fit'), select('fit'))}
                ${optionRow('outerSource', tr('outerCorner'), select('outerSource'))}
                ${optionRow('innerSource', tr('innerCorner'), select('innerSource'))}
                ${optionRow('pflipAlong', tr('flipAlong'), check('pflipAlong'))}
                ${optionRow('pflipAcross', tr('flipAcross'), check('pflipAcross'))}
              </div>
              ${optionRow('colorize', tr('colorize'), select('colorize'))}
              <div class="sidepanel_btn_row" id="${P}-row-colorKey" style="display:none"><label class="ext-live-effects-check" title="${tr('colorKeyTitle')}">${tr('colorKey')} <input type="color" id="${P}-colorKey" value="#000000"></label><button type="button" id="${P}-colorKey-auto" class="ext-live-effects-btn" title="${tr('colorKeyAutoTitle')}">${tr('colorKeyAuto')}</button></div>
              <div class="${P}-actions ext-live-effects-actions">
                <button type="button" id="${P}-edit" class="ext-live-effects-btn" title="${tr('editPathTitle')}">${tr('editPath')}</button>
                <button type="button" id="${P}-expand" class="ext-live-effects-btn" title="${tr('expandTitle')}">${tr('expand')}</button>
                <button type="button" id="${P}-release" class="ext-live-effects-btn" title="${tr('releaseTitle')}">${tr('release')}</button>
              </div>
            </div>
            </div>
          </div>
        `
        // Properties › Appearance, after Stroke and Markers
        if (!placeSection($id('tab_properties'), template.content, 'appearance', 30)) $id('tools_top')?.appendChild(template.content)
        wireDisclosures($req(`${P}-panel`))

        // se-select options go in after the elements are in the document (they are upgraded on insertion).
        const fill = (id: string, pairs: string[][]) => pairs.forEach(([v, key]) => (($req(`${P}-${id}`) as unknown) as import('../../components/seSelect.ts').SeSelect).addOption(v, tr(key)))
        fill('scale', [['stretch', 'scaleStretch'], ['proportional', 'scaleProportional'], ['guides', 'scaleGuides']])
        fill('dir', [['ltr', 'dirLtr'], ['rtl', 'dirRtl'], ['ttb', 'dirTtb'], ['btt', 'dirBtt']])
        fill('fit', [['stretch', 'fitStretch'], ['addSpace', 'fitAddSpace'], ['approximate', 'fitApproximate']])
        const corners = [['none', 'cornerNone'], ['autoCentered', 'cornerCentered'], ['autoBetween', 'cornerBetween'], ['autoSliced', 'cornerSliced'], ['autoOverlap', 'cornerOverlap']]
        fill('colorize', [['none', 'colorizeNone'], ['tints', 'colorizeTints'], ['tintsShades', 'colorizeTintsShades'], ['hueShift', 'colorizeHueShift']])
        fill('outerSource', corners)
        fill('innerSource', corners)
        fill('slot', [['start', 'slotStart'], ['end', 'slotEnd'], ['outer', 'slotOuter'], ['inner', 'slotInner']])
        refillPicker()

        const onChange = (id: string, read: (t: HTMLInputElement) => Record<string, unknown>) => $req(`${P}-${id}`).addEventListener('change', (e) => set(read((e.target as HTMLInputElement))))
        onChange('scale', (t) => ({ scale: t.value }))
        onChange('guideStart', (t) => ({ guideStart: parseFloat(t.value) || 0 }))
        onChange('guideEnd', (t) => ({ guideEnd: parseFloat(t.value) || 0 }))
        onChange('overlap', (t) => ({ overlap: t.checked }))
        onChange('width', (t) => ({ width: parseFloat(t.value) || 100 }))
        onChange('dir', (t) => ({ dir: t.value }))
        onChange('flipAlong', (t) => ({ flipAlong: t.checked }))
        onChange('flipAcross', (t) => ({ flipAcross: t.checked }))
        onChange('tileScale', (t) => ({ scale: parseFloat(t.value) || 100 }))
        onChange('spacing', (t) => ({ spacing: parseFloat(t.value) || 0 }))
        onChange('fit', (t) => ({ fit: t.value }))
        onChange('colorize', (t) => ({ colorize: t.value }))
        onChange('colorKey', (t) => ({ colorKey: t.value }))
        $req(`${P}-colorKey-auto`).addEventListener('click', () => set({ colorKey: '' }))
        onChange('outerSource', (t) => ({ outerSource: t.value }))
        onChange('innerSource', (t) => ({ innerSource: t.value }))
        onChange('pflipAlong', (t) => ({ flipAlong: t.checked }))
        onChange('pflipAcross', (t) => ({ flipAcross: t.checked }))

        // Choosing a brush puts it on the selected path(s); with nothing to put it on it only becomes the choice.
        $req(`${P}-pick`).addEventListener('change', (e) => {
          const id = (e.target as HTMLInputElement).value
          if (!id) return
          // said before the brush goes on the rest of the selection
          if (selected().some(svgCanvas.carriesText)) svgEditor.toolHints?.notice(tr('textRail'), 8000)
          if (selected().some(svgCanvas.canApplyArtBrush)) {
            svgCanvas.applyArtBrush(id)
            refresh()
          }
        })

        const run = (id: string) => svgEditor.commands.run(id)
        $req(`${P}-new-art`).addEventListener('click', () => run('brush_new_art'))
        $req(`${P}-new-pattern`).addEventListener('click', () => run('brush_new_pattern'))
        $req(`${P}-delete`).addEventListener('click', () => run('brush_delete'))
        $req(`${P}-redefine`).addEventListener('click', () => run('brush_redefine'))
        $req(`${P}-update`).addEventListener('click', () => run('brush_update'))
        $req(`${P}-tile-set`).addEventListener('click', () => run('brush_tile_set'))
        $req(`${P}-tile-clear`).addEventListener('click', () => run('brush_tile_clear'))
        $req(`${P}-edit`).addEventListener('click', () => run('brush_edit_path'))
        $req(`${P}-expand`).addEventListener('click', () => run('brush_expand'))
        $req(`${P}-release`).addEventListener('click', () => run('brush_release'))

        const needArt = () => (svgCanvas.canMakeArtBrush() ? true : tr('needArt'))
        const make = (type: 'art' | 'pattern') => {
          const id = svgCanvas.makeArtBrush(type)
          refillPicker()
          if (id) $req(`${P}-pick`).value = id
          refresh()
        }
        const reg = (id: string, label: string, spec: Omit<import('../../commands.ts').CommandSpec, 'id' | 'label'>) => svgEditor.commands.register({ id, label: `${name}:${label}`, group: 'Tools', pd: true, ...spec })
        reg('brush_new_art', 'newArt', { enabled: needArt, run: () => make('art') })
        reg('brush_new_pattern', 'newPattern', { enabled: needArt, run: () => make('pattern') })
        reg('brush_redefine', 'redefine', {
          enabled: () => (!pickedBrush() ? tr('needBrush') : svgCanvas.canMakeArtBrush() ? true : tr('needArt')),
          run: () => { svgCanvas.redefineArtBrush(pickedBrush()); refresh() }
        })
        const pickedPattern = () => svgCanvas.getArtBrushLibrary().find((b) => b.id === pickedBrush())?.type === 'pattern'
        const slotValue = () => $req(`${P}-slot`).value as 'start' | 'end' | 'outer' | 'inner'
        reg('brush_tile_set', 'tileSet', {
          enabled: () => (!pickedPattern() ? tr('needPattern') : svgCanvas.canMakeArtBrush() ? true : tr('needArt')),
          run: () => { svgCanvas.setBrushTile(pickedBrush(), slotValue(), true); refresh() }
        })
        reg('brush_tile_clear', 'tileClear', {
          enabled: () => (pickedPattern() && svgCanvas.getBrushTiles(pickedBrush()).includes(slotValue()) ? true : tr('needTile')),
          run: () => { svgCanvas.setBrushTile(pickedBrush(), slotValue(), false); refresh() }
        })
        reg('brush_update', 'update', {
          enabled: () => {
            const id = pickedBrush()
            return (id ? svgCanvas.getArtBrushUsage(id) : brushedSelection()?.hasAttribute('se:brush-from')) ? true : tr('needLinked')
          },
          run: () => { svgCanvas.updateArtBrushFromLibrary(pickedBrush() || undefined); refresh() }
        })
        reg('brush_delete', 'remove', {
          enabled: () => (pickedBrush() ? true : tr('needBrush')),
          run: () => {
            svgCanvas.deleteArtBrush(pickedBrush())
            refillPicker()
          }
        })
        reg('brush_edit_path', 'editPath', {
          enabled: needBrushed,
          run: () => {
            const group = brushedSelection()
            const spine = group && [...group.children].find((c) => c.hasAttribute('se:art-spine'))
            if (!spine) return
            svgCanvas.selectOnly([spine], true)
            svgCanvas.pathActions.toEditMode(spine)
          }
        })
        reg('brush_expand', 'expandCommand', { enabled: needBrushed, run: () => { svgCanvas.expandArtBrush(); refresh() } })
        reg('brush_release', 'releaseCommand', { enabled: needBrushed, run: () => { svgCanvas.releaseArtBrush(); refresh() } })
      },
    }
  }
})
