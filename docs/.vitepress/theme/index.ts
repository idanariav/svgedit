/**
 * index.ts — the user guide's VitePress theme: the default theme plus `<StepPlayer>`, the step-by-step picture
 * player a page uses as `<StepPlayer slug="<page>" />`.
 */
import DefaultTheme from 'vitepress/theme'
import type { Theme } from 'vitepress'
import StepPlayer from './StepPlayer.vue'

export default {
  extends: DefaultTheme,
  enhanceApp ({ app }) {
    app.component('StepPlayer', StepPlayer)
  }
} satisfies Theme
