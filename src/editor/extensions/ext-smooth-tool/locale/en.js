export default {
  name: 'Smooth tool',
  radius: 'Radius',
  radiusTitle: 'Brush radius in screen pixels: anchors this close to the drag are smoothed',
  smoothness: 'Smoothness',
  smoothnessTitle: 'How strongly the part under the brush is blurred along its length before it is refit (0 only refits). Sharp turns stay corners',
  tolerance: 'Tolerance',
  toleranceTitle: 'How far, in screen pixels, the smoothed curve may stray from the original',
  buttons: [
    {
      title: 'Smooth tool'
    }
  ]
}
