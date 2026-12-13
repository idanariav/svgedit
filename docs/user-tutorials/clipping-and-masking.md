# Clipping & Masking

*Show an object only through a shape you choose.*

<StepPlayer slug="clipping-and-masking" />

## Use case
Clipping and masking let one shape control what you can see of another. Crop a
photo into a circle, reveal artwork through letters, or fade an image at its edges.
A clip makes a hard cut; a mask allows soft, gradual fades. Feathering softens the
edge for a gentle vignette or glow.

## Relevant for
- Exactly two objects: the shape underneath is the window the object on top shows through.
- Cropping photos, framed reveals, and soft-edged effects.

## How to test it
1. Put the object to show (an image, a pattern, a gradient) on top of the shape that will be its "window".
2. Select both.
3. Click **Set Mask** in the Combine section of the Design tab — the top object now shows only through the shape
   below. **Set Clip** does the same with a hard cut.
4. In the Effects tab, raise **Feather** to soften the edge.
5. Click **Release** to take the clip or mask off again.

## Related properties
- **Set Clip** — hard crop to the bottom shape's outline.
- **Set Mask** — reveal through the bottom shape, which can fade (Feather) or, with **Luminance**, show by its brightness.
- **Invert** — show the object everywhere except through the shape.
- **Feather** — soften the edge (turns a clip into a mask automatically).
- **Release** — remove the clip or mask.
