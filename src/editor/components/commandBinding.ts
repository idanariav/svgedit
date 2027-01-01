// @ts-check
/**
 * Lets a component act as a *view* of a registry command: with
 * `command="<id>"` a click runs `editor.commands.run(id)` instead of whatever
 * the host panel would otherwise bind, and the editor keeps the component's
 * `disabled` state in sync with the command (`CommandRegistry.refreshEnablement`).
 * A component that takes `command=` therefore implements `disabled` (shown, and
 * its click swallowed), or a refused command looks available and does nothing.
 * @module commandBinding
 */
import { ownerEditor } from '../domScope.ts'

export const onCommandClick = (el: HTMLElement): void => {
  const id = el.getAttribute('command')
  if (!id) return
  const commands = ownerEditor(el)?.commands
  const rec = commands?.get(id)
  // Never dispatch an adapter back to its own element (would loop).
  if (!rec || (rec.adapter && rec.el === el)) return
  commands?.tryRun(id, {}, 'button')
}
