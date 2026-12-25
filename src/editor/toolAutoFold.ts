/**
 * toolAutoFold.ts — fold the left column's last tools into "Additional tools" while the pane is too short
 * to show them all, and bring them back when it grows.
 *
 * The fold is *temporary*: a folded tool carries `data-auto-folded` and is never saved as an overflow tool
 * (`withoutFold` puts it back at the end of the main list before the order is persisted), so shrinking the
 * window and growing it again leaves the user's own order untouched. A folded tool the user arranges inside the
 * drawer stops being folded (`release`).
 *
 * @module toolAutoFold
 */

const FOLDED = 'data-auto-folded'

/**
 * A saved order with the auto-folded tools counted as main tools again (they were the tail of the main list).
 * @param order as read from the DOM
 * @param folded ids of the tools folded by `toolAutoFold`, in their main-row order
 */
export const withoutFold = ({ main, overflow }: { main: string[], overflow: string[] }, folded: string[]): { main: string[], overflow: string[] } => ({
  main: [...main, ...folded],
  overflow: overflow.filter((id) => !folded.includes(id))
})

export const initToolAutoFold = ({ container, overflowHost, onFold }: { container: HTMLElement, overflowHost: HTMLElement, onFold?: () => void }): { fit: () => void, folded: () => string[], release: (el: Element) => void, destroy: () => void } => {
  // the folded tools in their main-row order, kept here: the drawer shows (and holds) them by category
  let tail: HTMLElement[] = []
  const held = () => (tail = tail.filter((el) => el.parentElement === overflowHost && el.hasAttribute(FOLDED)))
  const overflows = () => container.scrollHeight > container.clientHeight + 1

  const fold = (el: HTMLElement) => {
    el.setAttribute(FOLDED, '')
    overflowHost.insertBefore(el, overflowHost.firstChild)
    tail.unshift(el)
  }

  const unfold = (): HTMLElement => {
    const el = tail.shift() as HTMLElement
    el.removeAttribute(FOLDED)
    container.insertBefore(el, overflowHost)
    return el
  }

  const fit = () => {
    // A tool the user dragged out of "Additional tools" is theirs again.
    Array.from(container.querySelectorAll(`[${FOLDED}]`))
      .filter((el) => el.parentElement !== overflowHost)
      .forEach((el) => el.removeAttribute(FOLDED))
    // The first folded tool is the next of the main row, so taking it back restores the order.
    while (held().length) {
      const el = unfold()
      if (overflows()) {
        fold(el)
        break
      }
    }
    // Fold the last main tool until the column fits (or nothing is left to fold).
    while (overflows()) {
      const main = Array.from(container.children).filter((el) => el !== overflowHost && el.id)
      const el = main[main.length - 1] as HTMLElement | undefined
      if (!el) break
      if (el.tabIndex === 0) { el.tabIndex = -1; overflowHost.tabIndex = 0 }
      fold(el)
    }
    onFold?.()
  }

  let queued = 0
  const later = () => {
    if (queued) return
    queued = requestAnimationFrame(() => { queued = 0; fit() })
  }
  const observer = new ResizeObserver(later)
  observer.observe(container)
  later()

  return {
    fit,
    folded: () => held().map((el) => el.id),
    // a folded tool the user arranged within the drawer is theirs: it stays there, and is saved there
    release: (el) => el.removeAttribute(FOLDED),
    destroy () {
      observer.disconnect()
      if (queued) cancelAnimationFrame(queued)
      while (held().length) unfold()
    }
  }
}
