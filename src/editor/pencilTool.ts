/**
 * The Pencil's editor side: its settings (read from the stored preferences and the canvas config) and its options bar.
 * The tool itself, a registered tool over the corner-keeping fit, is `core/pencil-tool.ts`; this registers it as mode
 * `fhpath` with a translated options bar whose controls are stored as preferences, so the bar and Editor Preferences
 * (stabilisation, fidelity) stay one setting.
 */
import { t } from './locale.ts'
import { createPencilTool, DEFAULT_PENCIL, type PencilSettings } from '@svgedit/svgcanvas/core/pencil-tool.ts'

type Choice = number | string | boolean

/** The Pencil's registration in the editor. */
export const initPencilTool = (editor: EditorInstance): void => {
  const { svgCanvas, configObj } = editor

  const num = (key: string, fallback: number, min: number, max: number): number => {
    const v = parseFloat(String(configObj.pref(key)))
    return Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback
  }
  const flag = (key: string, fallback: boolean): boolean => {
    const v = String(configObj.pref(key))
    return v === 'true' ? true : v === 'false' ? false : fallback
  }

  /** The settings now: stabilisation and fidelity live on the canvas config (the preferences dialog writes both). */
  const settings = (): PencilSettings => {
    const cfg = configObj.curConfig
    return {
      fidelity: Number.isFinite(cfg.pencilFidelity) && cfg.pencilFidelity > 0 ? cfg.pencilFidelity : DEFAULT_PENCIL.fidelity,
      stabilization: Number.isFinite(cfg.pencilStabilization) ? cfg.pencilStabilization : DEFAULT_PENCIL.stabilization,
      liveFit: flag('pencil_live_fit', DEFAULT_PENCIL.liveFit),
      fill: flag('pencil_fill', DEFAULT_PENCIL.fill),
      keepSelected: flag('pencil_keep_selected', DEFAULT_PENCIL.keepSelected),
      closeWithin: num('pencil_close_within', DEFAULT_PENCIL.closeWithin, 0, 100),
      editWithin: num('pencil_edit_within', DEFAULT_PENCIL.editWithin, 0, 100),
      altSmooth: flag('pencil_alt_smooth', DEFAULT_PENCIL.altSmooth),
      pressure: flag('pencil_pressure', DEFAULT_PENCIL.pressure),
      smoothRadius: num('smooth_radius', DEFAULT_PENCIL.smoothRadius, 1, 200),
      smoothTolerance: num('smooth_tolerance', DEFAULT_PENCIL.smoothTolerance, 0.5, 20),
      smoothSmoothness: num('smooth_smoothness', DEFAULT_PENCIL.smoothSmoothness, 0, 100)
    }
  }

  const tool = createPencilTool(svgCanvas, settings)

  svgCanvas.registerTool({
    ...tool,
    options: () => {
      const s = settings()
      return [
        { id: 'fidelity', type: 'number', label: t('pencil.fidelity'), title: t('pencil.fidelity_title'), value: s.fidelity, min: 0.1, max: 100, step: 0.5, rank: 9 },
        { id: 'stabilization', type: 'number', label: t('pencil.smoothing'), title: t('pencil.smoothing_title'), value: Math.round(s.stabilization * 100), min: 0, max: 95, step: 5, rank: 8 },
        { id: 'liveFit', type: 'checkbox', label: t('pencil.live_fit'), title: t('pencil.live_fit_title'), value: s.liveFit, rank: 6 },
        { id: 'fill', type: 'checkbox', label: t('pencil.fill'), title: t('pencil.fill_title'), value: s.fill, rank: 5 },
        { id: 'keepSelected', type: 'checkbox', label: t('pencil.keep_selected'), title: t('pencil.keep_selected_title'), value: s.keepSelected, rank: 4 },
        { id: 'pressure', type: 'checkbox', label: t('pencil.pressure'), title: t('pencil.pressure_title'), value: s.pressure, detail: true },
        { id: 'closeWithin', type: 'number', label: t('pencil.close_within'), title: t('pencil.close_within_title'), value: s.closeWithin, min: 0, max: 100, step: 1, detail: true },
        { id: 'editWithin', type: 'number', label: t('pencil.edit_within'), title: t('pencil.edit_within_title'), value: s.editWithin, min: 0, max: 100, step: 1, detail: true },
        { id: 'smoothness', type: 'number', label: t('pencil.smoothness'), title: t('pencil.smoothness_title'), value: s.smoothSmoothness, min: 0, max: 100, step: 5, detail: true },
        { id: 'altSmooth', type: 'checkbox', label: t('pencil.alt_smooth'), title: t('pencil.alt_smooth_title'), value: s.altSmooth, detail: true }
      ]
    },
    setOption: (id: string, value: Choice) => {
      const n = Number(value)
      switch (id) {
        case 'fidelity':
          if (!(n > 0)) return
          configObj.curConfig.pencilFidelity = Math.min(100, n)
          configObj.pref('pencil_fidelity', configObj.curConfig.pencilFidelity, true)
          break
        case 'stabilization':
          if (!Number.isFinite(n)) return
          configObj.curConfig.pencilStabilization = Math.min(95, Math.max(0, n)) / 100
          configObj.pref('pencil_stabilization', Math.min(95, Math.max(0, n)), true)
          break
        case 'closeWithin':
          if (Number.isFinite(n)) configObj.pref('pencil_close_within', Math.min(100, Math.max(0, n)), true)
          break
        case 'editWithin':
          if (Number.isFinite(n)) configObj.pref('pencil_edit_within', Math.min(100, Math.max(0, n)), true)
          break
        case 'liveFit': configObj.pref('pencil_live_fit', Boolean(value), true); break
        case 'fill': configObj.pref('pencil_fill', Boolean(value), true); break
        case 'keepSelected': configObj.pref('pencil_keep_selected', Boolean(value), true); break
        case 'pressure': configObj.pref('pencil_pressure', Boolean(value), true); break
        case 'smoothness':
          if (Number.isFinite(n)) configObj.pref('smooth_smoothness', Math.min(100, Math.max(0, n)), true)
          break
        case 'altSmooth': configObj.pref('pencil_alt_smooth', Boolean(value), true); break
        default: break
      }
    }
  })
}
