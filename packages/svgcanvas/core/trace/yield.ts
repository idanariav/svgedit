/**
 * Let the event loop run (paint, input) in the middle of a long computation, so a trace of a large picture
 * keeps the editor alive instead of freezing it.
 *
 * @module trace/yield
 * @license MIT
 */

/** Hand control back to the event loop once. */
export const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

/** A function to call in a hot loop: it yields when more than `ms` milliseconds have passed since it last did. */
export const slicer = (ms = 40): () => Promise<void> => {
  let start = performance.now()
  return async () => {
    if (performance.now() - start < ms) return
    await tick()
    start = performance.now()
  }
}
