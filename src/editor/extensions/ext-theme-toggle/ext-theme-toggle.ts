/**
 * @file ext-theme-toggle.ts
 *
 * Adds a theme-toggle button to the top panel (#theme_panel) that lets users
 * quickly switch between light and dark themes.
 *
 * Icon convention:
 *   - theme is dark  → show light_theme.svg  (clicking switches TO light)
 *   - theme is light → show dark_theme.svg   (clicking switches TO dark)
 *
 * @license MIT
 */

import { applyTheme, themeOf } from '../../themeUtil.ts'
import { defineFeature } from '../defineFeature.ts'

const name = 'theme_toggle'

export default defineFeature({
  name,
  async init (svgEditor) {
    const { svgCanvas } = svgEditor
    const { $id, $click } = svgCanvas

    const getTheme = () => themeOf(svgEditor.$svgEditor)

    const iconFor = (theme: string) => theme === 'dark' ? 'light_theme.svg' : 'dark_theme.svg'
    const titleFor = (theme: string) => theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'

    const updateButton = () => {
      const btn = $id('tool_theme_toggle')
      if (!btn) return
      const theme = getTheme()
      btn.setAttribute('src', iconFor(theme))
      btn.setAttribute('title', titleFor(theme))
    }

    const clickThemeToggle = () => {
      const current = getTheme()
      const next = current === 'dark' ? 'light' : 'dark'
      svgEditor.configObj.pref('theme', next)
      applyTheme(next, svgEditor.$svgEditor)
    }

    return {
      name,
      callback () {
        const buttonTemplate = document.createElement('template')
        const theme = getTheme()
        buttonTemplate.innerHTML = `
          <se-button id="tool_theme_toggle" title="${titleFor(theme)}" src="${iconFor(theme)}"></se-button>`
        $id('theme_panel')?.append(buttonTemplate.content.cloneNode(true))
        const toggle = $id('tool_theme_toggle')
        if (toggle) $click(toggle, clickThemeToggle)
        // The Preferences dialog and the host set the class too: the button follows it.
        const observer = new MutationObserver(updateButton)
        observer.observe(svgEditor.$svgEditor, { attributeFilter: ['class'] })
        svgEditor.listenerAbort.signal.addEventListener('abort', () => observer.disconnect())
      }
    }
  }
})
