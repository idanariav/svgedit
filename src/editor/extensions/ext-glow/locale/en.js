export default {
  name: 'Glow',
  outer: 'Outer glow',
  inner: 'Inner glow',
  feather: 'Feather',
  grayscale: 'Grayscale',
  contextTools: {
    blur: { title: 'Glow blur (px) — 0 = no glow' },
    opacity: { title: 'Glow opacity (%)' },
    spread: { title: 'Outer glow spread (px) — grows the glow before it is blurred, so it is larger and denser; 0 = off' },
    color: { title: 'Glow color' },
    feather: { title: 'Feather radius (px) — softens the edges inward; 0 = off' },
    grayscale: { title: 'Grayscale (%) — desaturates the object, its glow and shadow; 0 = off, 100 = fully grey' },
    source: { title: 'Inner glow source: from the edge inward, or from the centre outward' },
    edge: 'Edge',
    centre: 'Centre',
    remove: { title: 'Remove glow, feather and grayscale' },
    grayscaleToggle: { title: 'Grayscale: turn the selected objects grey, or back to colour (a rough draft without the colour question)' }
  }
}
