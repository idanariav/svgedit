/**
 * The group breadcrumb: a pill over the top of the canvas that says which group is being edited (Layer 1 › Avatar › Arm),
 * jumps to any level on a click and leaves the group with its Exit button. It shows only inside an entered group, so the way
 * out of the isolation (the dimmed rest of the drawing) is always in sight, on touch as much as with a mouse.
 */
import { t } from './locale.ts'

/** One step of the trail: the group it enters, or `null` for the layer (leaving the group). */
export interface Crumb { el: Element | null, label: string }

/** What a group is called in the trail: its name (`data-name`), else its id. */
const labelOf = (el: Element): string => el.getAttribute('data-name') || el.id || el.tagName

/** The group one level up from `context`, or `null` when it sits directly in its layer (or is outside any group). */
export const parentContext = (context: Element, layer: Element | null): Element | null => {
  const up = context.parentElement
  return up && up !== layer && up.tagName === 'g' && !up.classList.contains('layer') && up.id !== 'svgcontent' ? up : null
}

/**
 * The trail from the layer to `context`, outermost first. Nothing for no context.
 * @param context the group being edited
 * @param layer the current layer's element, which the trail starts from
 * @param layerName what the layer is called
 */
export const crumbTrail = (context: Element | null, layer: Element | null, layerName: string): Crumb[] => {
  if (!context) return []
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
    const drawing = c.getCurrentDrawing()
    const trail = owned ? [] : crumbTrail(context, drawing.getCurrentLayer(), drawing.getCurrentLayerName())
    bar.hidden = !trail.length
    if (!trail.length) { bar.replaceChildren(); return }
    const parts: Node[] = []
    trail.forEach((crumb, i) => {
      if (i) parts.push(Object.assign(document.createElement('span'), { className: 'context_crumb_sep', textContent: '›' }))
      if (i === trail.length - 1) {
        parts.push(Object.assign(document.createElement('span'), { className: 'context_crumb_here', textContent: crumb.label }))
      } else {
        parts.push(button('context_crumb_step', crumb.label, t('context.go_to').replace('{{name}}', crumb.label), () => {
          if (crumb.el) c.setContext(crumb.el)
          else c.leaveContext()
        }))
      }
    })
    parts.push(button('context_crumb_exit', t('context.exit'), t('context.exit_title'), () => {
      const up = context && parentContext(context, drawing.getCurrentLayer())
      if (up) c.setContext(up)
      else c.leaveContext()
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
