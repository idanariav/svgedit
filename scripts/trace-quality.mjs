// Prints the image-trace quality table: every scene of tests/unit/helpers/trace-quality.js, drawn in each variant
// (anti-aliased, aliased, blurred, noisy), traced with each preset, measured against the art.
//   node scripts/trace-quality.mjs [scene ...]
// Columns are described in .claude/plans/vectorcraft-compare/image-tracing.md. After VectorCraft's
// `crates/trace/tests/quality` (https://github.com/storytold/vectorcraft, MIT OR Apache-2.0).
import { trace, PRESETS } from '../packages/svgcanvas/core/trace/trace.ts'
import { draw, measure, measureStrokes, SCENES } from '../tests/unit/helpers/trace-quality.js'

const wanted = process.argv.slice(2)
const scenes = Object.keys(SCENES).filter((s) => !wanted.length || wanted.includes(s))
console.log('| scene | variant | preset | ms | paths | anchors | × art | ΔE | odd colours | gap px | centre off | width off |')
console.log('|---|---|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|')
for (const scene of scenes) {
  const strokes = Boolean(SCENES[scene].lines)
  for (const variant of ['aa', 'aliased', 'blur', 'noise']) {
    // the auto palette cannot see a 1 px anti-aliased line (it has no flat colour), so `lines` is only run where it is meant to be used
    for (const preset of strokes ? (scene === 'lines' ? ['strokes'] : ['strokes', 'lines']) : ['auto', 'color', 'bw']) {
      if (!strokes && preset === 'bw' && scene !== 'letter') continue
      const img = draw(scene, variant)
      const t = performance.now()
      const result = await trace(img, PRESETS[preset])
      const ms = Math.round(performance.now() - t)
      const m = measure(scene, img, result)
      let off = '–'
      let widthOff = '–'
      if (strokes) {
        const s = measureStrokes(scene, result)
        off = (s.reduce((a, b) => a + b.off, 0) / s.length).toFixed(2)
        widthOff = (s.reduce((a, b) => a + b.widthOff, 0) / s.length).toFixed(2)
      }
      // a style with no fills leaves the wide areas out: its ΔE and gaps say nothing
      const drawn = PRESETS[preset].fills
      console.log(`| ${scene} | ${variant} | ${preset} | ${ms} | ${m.paths} | ${m.anchors} | ${m.xArt.toFixed(1)} | ${drawn ? m.dE.toFixed(2) : '–'} | ${m.oddColors} | ${drawn ? m.gapPx : '–'} | ${off} | ${widthOff} |`)
    }
  }
}
