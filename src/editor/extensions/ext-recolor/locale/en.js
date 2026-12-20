export default {
  name: 'Recolor Artwork',
  panelTitle: 'Recolor',
  button: { title: 'Recolor artwork: change the colours of the selection (or of the whole drawing when nothing is selected) together' },
  selectFirst: 'Nothing to recolor',
  undo: 'Recolor artwork',
  dialog: {
    title: 'Recolor Artwork',
    method: 'Colour method',
    harmony: 'Harmony rule',
    harmonyNone: 'None (pick each colour)',
    reduce: 'Reduce to colours (0 = all)',
    hue: 'Turn hue',
    keepWhite: 'Keep white',
    keepBlack: 'Keep black',
    keepGrays: 'Keep grays',
    newColor: 'New colour',
    empty: 'No solid colours to recolor in the selection.',
    cancel: 'Cancel',
    ok: 'Recolor',
    limit: 'Limit to palette',
    noPalette: 'The palette has no colours',
    pickPalette: 'Pick from the palette',
    shuffle: 'Shuffle',
    randomize: 'Random saturation and brightness'
  }
}
