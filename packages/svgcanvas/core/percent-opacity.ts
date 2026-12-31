/**
 * The opacities of loaded content that a file writes as a percentage, restated as numbers: every reader (the Opacity
 * field, Ungroup's product of a group's opacity and its child's) reads a number.
 */
const OPACITY_ATTRIBUTES = ['opacity', 'fill-opacity', 'stroke-opacity']
const PERCENTAGE = /^\s*([+-]?(?:\d+\.?\d*|\.\d+))%\s*$/

export const restatePercentOpacity = (node: Element): void => {
  for (const name of OPACITY_ATTRIBUTES) {
    const percent = node.getAttribute(name)?.match(PERCENTAGE)
    if (percent) node.setAttribute(name, String(Number(percent[1]) / 100))
  }
}
