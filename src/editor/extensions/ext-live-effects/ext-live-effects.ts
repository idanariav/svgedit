/**
 * @file ext-live-effects.ts
 *
 * UI glue for live (re-editable) path effects — the engine, `se:fx` format and
 * effect registry live in `@svgedit/svgcanvas/core/live-effects.js`. Injects a
 * "Distort" section into Properties › Effects: the current effect
 * stack as rows (name, edit, remove), an "Add effect" select, an "Expand"
 * button, and an inline parameter editor with live preview (preview without an
 * undo step, one undo step on Apply, nothing on Cancel).
 *
 * The section is hidden while no effect is registered, or when the selection
 * can't take effects (text, groups, taper/corner-radius paths, …). Parameter
 * forms are generated from each effect's `defaults` (+ optional `choices` /
 * `ranges`), so registering an effect is all a new effect needs.
 *
 * @license Apache-2.0
 */

import { defineFeature, addFeatureLocale } from '../defineFeature.ts'
import { placeSection } from '../../panels/panelSections.ts'

const name = 'live-effects'
const P = 'ext-live-effects'

/** `roughenSize` → `Roughen size`. */
const humanize = (key: string) => {
  const s = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase()
  return s.charAt(0).toUpperCase() + s.slice(1)
}

export default defineFeature({
  name,
  async init (svgEditor) {
    addFeatureLocale(svgEditor, name, import.meta.glob('./locale/*.js', { eager: true }) as Record<string, { default: object }>)
    const { svgCanvas } = svgEditor
    const { $id, $req } = svgCanvas
    type FxEntry = { name: string, params: Record<string, unknown> }

    type FxDef = ReturnType<typeof svgCanvas.listLiveEffects>[number]

    const tr = (key: string) => svgEditor.i18next.t(`${name}:${key}`)

    // `elem` and `fx` are what the editor's copy of the stack was read from
    let editing: { index: number, stack: FxEntry[], elem: Element | null, fx: string | null } | null = null

    const randomSeed = () => 1 + Math.floor(Math.random() * 1e9)

    const effectDef = (effectName: string) => svgCanvas.listLiveEffects().find((e) => e.name === effectName)

    const selectedElem = () => {
      const elems = svgCanvas.getSelectedElements().filter(Boolean)
      return elems.length === 1 ? elems[0] : null
    }

    const closeEditor = () => {
      editing = null
      $req(`${P}-editor`).replaceChildren()
      $req(`${P}-editor`).style.display = 'none'
    }

    const cancelEdit = () => {
      svgCanvas.cancelLiveEffectsPreview()
      closeEditor()
    }

    const renderRows = () => {
      const rows = $req(`${P}-rows`)
      const stack = svgCanvas.getLiveEffects()
      rows.replaceChildren(...stack.map((entry, index) => {
        const row = document.createElement('div')
        row.className = `${P}-row`
        const label = document.createElement('span')
        label.className = `${P}-row-label`
        label.textContent = effectDef(entry.name)?.label ?? entry.name
        const edit = document.createElement('button')
        edit.type = 'button'
        edit.className = `${P}-icon-btn`
        edit.title = tr('edit')
        edit.textContent = '✎'
        edit.addEventListener('click', () => openEditor(index, stack))
        const remove = document.createElement('button')
        remove.type = 'button'
        remove.className = `${P}-icon-btn`
        remove.title = tr('remove')
        remove.textContent = '✕'
        remove.addEventListener('click', () => {
          cancelEdit()
          svgCanvas.applyLiveEffects(stack.filter((_, i) => i !== index))
          refresh()
        })
        row.append(label, edit, remove)
        return row
      }))
      $req(`${P}-expand`).style.display = stack.length ? '' : 'none'
    }

    // --- parameter editor -------------------------------------------------
    const buildField = (def: FxDef, key: string, entry: FxEntry) => {
      const dflt = def.defaults[key]
      const onValue = (value: string | number | boolean) => {
        entry.params[key] = value
        if (editing) svgCanvas.previewLiveEffects(editing.stack)
      }
      if (typeof dflt === 'boolean') {
        const label = document.createElement('label')
        label.className = `${P}-check`
        const input = document.createElement('input')
        input.type = 'checkbox'
        input.checked = !!entry.params[key]
        input.addEventListener('change', () => onValue(input.checked))
        label.append(input, document.createTextNode(humanize(key)))
        return label
      }
      if (typeof dflt === 'number') {
        const range = def.ranges?.[key] ?? {}
        const field = document.createElement('se-spin-input')
        field.setAttribute('label', humanize(key))
        field.setAttribute('min', String(range.min ?? -10000))
        field.setAttribute('max', String(range.max ?? 10000))
        field.setAttribute('step', String(range.step ?? (Number.isInteger(dflt) ? 1 : 0.1)))
        field.setAttribute('value', String(entry.params[key]))
        field.addEventListener('change', () => {
          const v = Number(field.value)
          if (Number.isFinite(v)) onValue(v)
        })
        return field
      }
      const choices = def.choices?.[key]
      if (choices) {
        const field = document.createElement('se-select')
        field.setAttribute('label', humanize(key))
        choices.forEach((c: string) => field.addOption(c, humanize(c)))
        field.value = entry.params[key] as string
        field.addEventListener('change', () => onValue(field.value))
        return field
      }
      const input = document.createElement('input')
      input.type = 'text'
      input.value = String(entry.params[key])
      input.addEventListener('change', () => onValue(input.value))
      return input
    }

    const openEditor = (index: number, stack: FxEntry[]) => {
      const entry = stack[index]
      const def = entry && effectDef(entry.name)
      if (!def) return
      svgCanvas.cancelLiveEffectsPreview()
      // Work on a copy so Cancel leaves the element untouched.
      const elem = selectedElem()
      editing = { index, stack: stack.map((e) => ({ name: e.name, params: { ...e.params } })), elem, fx: elem?.getAttribute('se:fx') ?? null }
      const working = editing.stack[index]
      const host = $req(`${P}-editor`)
      const title = document.createElement('div')
      title.className = `${P}-editor-title`
      title.textContent = def.label
      const grid = document.createElement('div')
      grid.className = 'sidepanel_section_grid'
      const fields: Record<string, HTMLElement> = {}
      for (const key of Object.keys(def.defaults).filter((k) => !def.hidden?.includes(k))) {
        fields[key] = buildField(def, key, working)
        grid.append(fields[key])
      }
      const footer = document.createElement('div')
      footer.className = `${P}-editor-footer`
      const apply = document.createElement('button')
      apply.type = 'button'
      apply.className = `${P}-btn ${P}-btn-primary`
      apply.textContent = tr('apply')
      apply.addEventListener('click', () => {
        if (!editing) return
        const stackToApply = editing.stack
        closeEditor()
        svgCanvas.applyLiveEffects(stackToApply)
        refresh()
      })
      const cancel = document.createElement('button')
      cancel.type = 'button'
      cancel.className = `${P}-btn`
      cancel.textContent = tr('cancel')
      cancel.addEventListener('click', cancelEdit)
      footer.append(apply, cancel)
      if ('seed' in def.defaults) {
        // Seeded effects (Roughen, Tweak, Scribble): re-roll the jitter pattern.
        const randomize = document.createElement('button')
        randomize.type = 'button'
        randomize.className = `${P}-btn`
        randomize.textContent = tr('randomize')
        randomize.addEventListener('click', () => {
          working.params.seed = randomSeed()
          ;(fields.seed as unknown as { value: unknown }).value = working.params.seed
          if (editing) svgCanvas.previewLiveEffects(editing.stack)
        })
        footer.append(randomize)
      }
      host.replaceChildren(title, grid, footer)
      host.style.display = ''
      svgCanvas.previewLiveEffects(editing.stack)
    }

    const refillAddSelect = () => {
      const select = $req(`${P}-add`)
      select.addOption('', tr('addPlaceholder'))
      svgCanvas.listLiveEffects().filter((e) => !e.internal).forEach((e) => select.addOption(e.name, e.label))
      select.value = ''
    }

    const showPanel = (on: boolean) => {
      $req(`${P}-panel`).style.display = on ? '' : 'none'
    }

    /** Re-evaluate visibility and rows for the current selection. */
    function refresh () {
      const elem = selectedElem()
      if (elem?.hasAttribute('se:fx-d')) svgCanvas.reconcileLiveEffects(elem)
      const available = svgCanvas.listLiveEffects().length > 0
      const usable = !!elem && svgCanvas.getMode() !== 'pathedit' &&
        (svgCanvas.canApplyLiveEffect(elem) || elem.hasAttribute('se:fx-d'))
      // Text can't take effects (no glyph outlines without a font parser): say
      // so instead of silently hiding the section.
      const isText = elem?.tagName === 'text' && svgCanvas.getMode() !== 'pathedit'
      showPanel(available && (usable || isText))
      $req(`${P}-body`).style.display = usable ? '' : 'none'
      $req(`${P}-hint`).style.display = isText && !usable ? '' : 'none'
      // A stroke-output effect (Scribble) paints its own stroke, so it cannot go on a variable-width stroke.
      const noteShown = usable && elem.hasAttribute('se:taper-d') && svgCanvas.listLiveEffects().some((e) => e.strokeOutput)
      $req(`${P}-note`).style.display = noteShown ? '' : 'none'
      if (!editing) renderRows()
    }

    svgCanvas.bind('selectedChanged', (_win: Window) => {
      // Effects registered after startup (late extensions) show up here.
      refillAddSelect()
      if (editing) cancelEdit()
      refresh()
    })

    svgCanvas.bind('elementChanged', (_win: Window) => {
      // Undo/redo and canvas-side rewrites change the stack in place: the editor's copy is then stale. Any other change
      // (a move, a new paint) keeps it open, the preview following the element.
      if (editing && (selectedElem() !== editing.elem || (editing.elem?.getAttribute('se:fx') ?? null) !== editing.fx)) cancelEdit()
      if (!editing) refresh()
    })

    return {
      name: svgEditor.i18next.t(`${name}:name`),

      callback () {
        const panelTemplate = document.createElement('template')
        panelTemplate.innerHTML = `
          <div id="${P}-panel" class="sidepanel_section" style="display:none">
            <div class="sidepanel_section_label">${tr('label')}</div>
            <p id="${P}-hint" class="${P}-hint" style="display:none">${tr('textHint')}</p>
            <div id="${P}-body">
              <p id="${P}-note" class="${P}-hint" style="display:none">${tr('widthNote')}</p>
              <div id="${P}-rows"></div>
              <div id="${P}-editor" style="display:none"></div>
              <div class="${P}-actions">
                <se-select id="${P}-add" title="${tr('add')}"></se-select>
                <button type="button" id="${P}-expand" class="${P}-btn" style="display:none"
                  title="${tr('expandTitle')}">${tr('expand')}</button>
              </div>
            </div>
          </div>
        `
        if (!placeSection($id('tab_properties'), panelTemplate.content, 'effects', 20)) $req('tools_top').appendChild(panelTemplate.content)
        refillAddSelect()

        $req(`${P}-add`).addEventListener('change', (e) => {
          const effectName = (e.target as HTMLInputElement).value
          if (!effectName) return
          const def = effectDef(effectName)
          // se-select assigns its own value after dispatching 'change'; reset
          // to the placeholder once that has happened.
          setTimeout(() => { const add = $id(`${P}-add`); if (add) add.value = '' }, 0)
          if (!def) return
          // The note under the section says why: a variable-width stroke takes no stroke-output effect.
          if (def.strokeOutput && selectedElem()?.hasAttribute('se:taper-d')) return
          const stack = svgCanvas.getLiveEffects()
          // A fixed default seed would make every new object jitter identically.
          const params = { ...def.defaults, ...def.fresh }
          if ('seed' in params) params.seed = randomSeed()
          stack.push({ name: effectName, params })
          openEditor(stack.length - 1, stack)
        })
        $req(`${P}-expand`).addEventListener('click', () => {
          cancelEdit()
          svgCanvas.expandLiveEffects()
          refresh()
        })
      },
    }
  }
})
