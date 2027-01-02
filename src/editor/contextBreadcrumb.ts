/**
 * The group breadcrumb: a pill over the top of the canvas that says which group is being edited (Layer 1 › Avatar › Arm),
 * jumps to any level on a click and leaves the group with its Exit button. It shows only inside an entered group, so the way
 * out of the isolation (the dimmed rest of the drawing) is always in sight, on touch as much as with a mouse.
 */
import { objectName } from '@svgedit/svgcanvas/core/object-state.ts'
import { t } from './locale.ts'

/** One step of the trail: the group it enters, or `null` for the layer (leaving the group). */
export interface Crumb { el: Element | null, label: string }

/** What a group is called in the trail: its name, else its id. */
const labelOf = (el: Element): string => objectName(el) || el.id || el.tagName

/** The group one level up from `context`, or `null` when it sits directly in its layer (or is outside any group). */
const parentContext = (context: Element, layer: Element): Element | null => {
  const up = context.parentElement
  return up && up !== layer && up.tagName === 'g' && up.id !== 'svgcontent' ? up : null
}

/** The layer `el` is on. In All Layers mode a group can be entered on a layer other than the current one. */
const layerOf = (el: Element): Element => {
  let layer = el
  while (layer.parentElement && layer.parentElement.id !== 'svgcontent') layer = layer.parentElement
  return layer
}

/**
 * End a text or node edit. Its own way out leaves every group, so it has to have run before the level is chosen: a
 * change of level made under a live edit is undone when the edit ends.
 */
export const endEditSession = (editor: EditorInstance): void => {
  const mode = editor.svgCanvas.getMode()
  if (mode === 'textedit' || mode === 'pathedit') editor.leftPanel.clickSelect()
}

/** Go to a level of the trail: into `group`, or out to the layer for `null`. */
export const goToLevel = (editor: EditorInstance, group: Element | null): void => {
  endEditSession(editor)
  if (group) editor.svgCanvas.setContext(group)
  else editor.svgCanvas.leaveContext()
}

/**
 * The trail from the layer to `context`, outermost first. Nothing for no context.
 * @param context the group being edited
 */
export const crumbTrail = (context: Element | null): Crumb[] => {
  if (!context) return []
  const layer = layerOf(context)
  const layerName = layer.querySelector(':scope > title')?.textContent ?? ''
  const groups: Crumb[] = []
  for (let g: Element | null = context; g; g = parentContext(g, layer)) groups.unshift({ el: g, label: labelOf(g) })
  return [{ el: null, label: layerName }, ...groups]
}

export interface ContextBreadcrumb {
  /** Draw the trail for the current group (on the next frame). */
  refresh (): void
}

/**
 * Create the breadcrumb in the editor root and keep it on the current group.
 * @param editor the owning editor
 */
export const initContextBreadcrumb = (editor: EditorInstance): ContextBreadcrumb => {
  const bar = document.createElement('nav')
  bar.className = 'context_crumb'
  bar.setAttribute('aria-label', t('context.group'))
  bar.hidden = true
  editor.$svgEditor.append(bar)

  const canvas = () => editor.svgCanvas
  const button = (cls: string, text: string, title: string, onClick: () => void): HTMLButtonElement => {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = cls
    b.textContent = text
    b.title = title
    b.addEventListener('click', onClick)
    return b
  }

  const draw = (): void => {
    const c = canvas()
    const context = c.getCurrentGroup()
    // Draw Inside and mask editing enter a group of their own and say so on the hint line (with a Done button)
    const owned = c.drawInside?.active() || c.clipMask?.editedMask()
    const trail = owned ? [] : crumbTrail(context)
    bar.hidden = !trail.length
    if (!trail.length) { bar.replaceChildren(); return }
    const parts: Node[] = []
    trail.forEach((crumb, i) => {
      if (i) parts.push(Object.assign(document.createElement('span'), { className: 'context_crumb_sep', textContent: '›' }))
      if (i === trail.length - 1) {
        parts.push(Object.assign(document.createElement('span'), { className: 'context_crumb_here', textContent: crumb.label }))
      } else {
        parts.push(button('context_crumb_step', crumb.label, t('context.go_to').replace('{{name}}', crumb.label), () => goToLevel(editor, crumb.el)))
      }
    })
    parts.push(button('context_crumb_exit', t('context.exit'), t('context.exit_title'), () => {
      // the trail ends with the current group: one level up is the entry before it
      goToLevel(editor, trail[trail.length - 2].el)
    }))
    bar.replaceChildren(...parts)
  }

  let frame = 0
  const refresh = (): void => {
    if (frame) return
    frame = requestAnimationFrame(() => { frame = 0; draw() })
  }
  const { signal } = editor.listenerAbort
  document.addEventListener('modeChange', refresh, { signal })
  canvas().bind('contextset', refresh)
  return { refresh }
}
