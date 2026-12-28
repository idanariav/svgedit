import ConfigObj, { regexEscape } from '../../src/editor/ConfigObj.ts'

describe('ConfigObj', () => {
  const stubEditor = () => ({
    storage: {
      map: new Map(),
      getItem (k) { return this.map.get(k) },
      setItem (k, v) { this.map.set(k, v) }
    },
    loadFromDataURI: vi.fn(),
    loadFromString: vi.fn(),
    loadFromURL: vi.fn()
  })

  it('escapes regex characters', () => {
    expect(regexEscape('a+b?')).toBe('a\\+b\\?')
  })

  it('seeds the rulers and the unit from a choice made in Preferences, and leaves a host\'s config alone otherwise', () => {
    const cfg = new ConfigObj(stubEditor())
    cfg.setupCurConfig()
    cfg.curConfig.showRulers = true
    cfg.curConfig.baseUnit = 'mm'
    cfg.seedRulerConfigFromPrefs()
    expect(cfg.curConfig).toMatchObject({ showRulers: true, baseUnit: 'mm' })
    cfg.pref('show_rulers', false, true)
    cfg.pref('base_unit', 'in', true)
    cfg.seedRulerConfigFromPrefs()
    expect(cfg.curConfig).toMatchObject({ showRulers: false, baseUnit: 'in' })
  })

  it('seeds the pencil config from the stored preferences, clamped, and keeps defaults when none', () => {
    const cfg = new ConfigObj(stubEditor())
    cfg.setupCurConfig()
    cfg.seedPencilConfigFromPrefs()
    expect(cfg.curConfig.pencilStabilization).toBe(0.3)
    expect(cfg.curConfig.pencilFidelity).toBe(2)

    cfg.pref('pencil_stabilization', '55', true)
    cfg.pref('pencil_fidelity', '4.5', true)
    cfg.seedPencilConfigFromPrefs()
    expect(cfg.curConfig.pencilStabilization).toBe(0.55)
    expect(cfg.curConfig.pencilFidelity).toBe(4.5)

    cfg.pref('pencil_stabilization', '400', true)
    cfg.pref('pencil_fidelity', '0', true)
    cfg.seedPencilConfigFromPrefs()
    expect(cfg.curConfig.pencilStabilization).toBe(0.95)
    expect(cfg.curConfig.pencilFidelity).toBe(0.5)
  })

  it('seeds the undo limits from the stored preferences, keeping the defaults for a missing or unusable value', () => {
    const cfg = new ConfigObj(stubEditor())
    cfg.setupCurConfig()
    cfg.seedHistoryConfigFromPrefs()
    expect(cfg.curConfig.historySteps).toBe(500)
    expect(cfg.curConfig.historyMemoryMB).toBe(192)
    cfg.pref('history_steps', '40', true)
    cfg.pref('history_memory_mb', '16', true)
    cfg.seedHistoryConfigFromPrefs()
    expect(cfg.curConfig.historySteps).toBe(40)
    expect(cfg.curConfig.historyMemoryMB).toBe(16)
    // 0 is "no limit", a negative or non-number keeps what was there
    cfg.pref('history_steps', '0', true)
    cfg.pref('history_memory_mb', 'lots', true)
    cfg.seedHistoryConfigFromPrefs()
    expect(cfg.curConfig.historySteps).toBe(0)
    expect(cfg.curConfig.historyMemoryMB).toBe(16)
    cfg.pref('history_steps', '-3', true)
    cfg.seedHistoryConfigFromPrefs()
    expect(cfg.curConfig.historySteps).toBe(0)
  })

  it('seeds the Pen auto add / delete switch: on unless the stored pref is false', () => {
    const cfg = new ConfigObj(stubEditor())
    cfg.setupCurConfig()
    cfg.seedPenConfigFromPrefs()
    expect(cfg.curConfig.penAutoEdit).toBe(true)
    cfg.pref('pen_auto_edit', 'false', true)
    cfg.seedPenConfigFromPrefs()
    expect(cfg.curConfig.penAutoEdit).toBe(false)
    expect(cfg.curConfig.penReadout).toBe(true)
    cfg.pref('pen_readout', 'false', true)
    cfg.seedPenConfigFromPrefs()
    expect(cfg.curConfig.penReadout).toBe(false)
  })

  it('seeds the snap options from the stored preferences, coercing types and keeping defaults for junk', () => {
    const cfg = new ConfigObj(stubEditor())
    cfg.setupCurConfig()
    cfg.seedSnapConfigFromPrefs()
    expect(cfg.curConfig).toMatchObject({ snapTolerance: 8, snapPoints: true, snapPaths: false, snapAngles: '90-45', pixelSnapping: false, alignBounds: 'visual' })

    cfg.pref('snap_tolerance', '14', true)
    cfg.pref('snap_paths', 'true', true)
    cfg.pref('snap_edges', 'false', true)
    cfg.pref('snap_angles', '30-60', true)
    cfg.pref('pixel_snapping', 'true', true)
    cfg.pref('pixel_snap_move', 'false', true)
    cfg.pref('align_bounds', 'geometric', true)
    cfg.seedSnapConfigFromPrefs()
    expect(cfg.curConfig).toMatchObject({
      snapTolerance: 14, snapPaths: true, snapEdges: false, snapAngles: '30-60', pixelSnapping: true, pixelSnapMove: false, pixelSnapDraw: true, alignBounds: 'geometric'
    })

    cfg.pref('snap_angles', 'bogus', true)
    cfg.pref('snap_tolerance', 'x', true)
    cfg.seedSnapConfigFromPrefs()
    expect(cfg.curConfig.snapAngles).toBe('30-60')
    expect(cfg.curConfig.snapTolerance).toBe(14)
  })

  it('reads back a stored pref that has no default entry, such as an extension\'s own setting', () => {
    const editor = stubEditor()
    new ConfigObj(editor).pref('curvature_comb', 'true', true)
    // the next session: a new ConfigObj over the same storage
    const cfg = new ConfigObj(editor)
    cfg.loadContentAndPrefs()
    cfg.setupCurPrefs()
    expect(cfg.pref('curvature_comb')).toBe('true')
    expect(cfg.pref('never_written')).toBeUndefined()
    // a session-only key is never read from storage
    editor.storage.setItem('svg-edit-bkgd_color', '#123456')
    expect(cfg.pref('bkgd_color')).not.toBe('#123456')
  })

  describe('explicit extensions', () => {
    it('are added to the defaults, each name once', () => {
      const cfg = new ConfigObj(stubEditor())
      cfg.setConfig({ extensions: ['ext-theme-toggle', 'ext-grid'] })
      cfg.setupCurConfig()
      expect(cfg.curConfig.extensions).toEqual([...cfg.defaultExtensions, 'ext-theme-toggle'])
    })

    it('are listed once without the defaults too, however often they were asked for', () => {
      const cfg = new ConfigObj(stubEditor())
      cfg.setConfig({ noDefaultExtensions: true, extensions: ['ext-grid'] })
      cfg.setConfig({ extensions: ['ext-grid', 'ext-shapes'] })
      cfg.setupCurConfig()
      expect(cfg.curConfig.extensions).toEqual(['ext-grid', 'ext-shapes'])
    })
  })

  describe('disabledFeatures', () => {
    it('leaves the named built-ins out of the defaults, with or without the ext- prefix', () => {
      const cfg = new ConfigObj(stubEditor())
      cfg.setConfig({ disabledFeatures: ['opensave', 'ext-grid'] })
      cfg.setupCurConfig()
      expect(cfg.curConfig.extensions).not.toContain('ext-opensave')
      expect(cfg.curConfig.extensions).not.toContain('ext-grid')
      expect(cfg.curConfig.extensions).toContain('ext-connector')
      expect(cfg.curConfig.extensions.length).toBe(cfg.defaultExtensions.length - 2)
    })

    it('keeps every default when nothing is disabled, and ignores names that are not built in', () => {
      const cfg = new ConfigObj(stubEditor())
      cfg.setupCurConfig()
      expect(cfg.curConfig.extensions).toEqual(cfg.defaultExtensions)
      const other = new ConfigObj(stubEditor())
      other.setConfig({ disabledFeatures: ['nope'] })
      other.setupCurConfig()
      expect(other.curConfig.extensions).toEqual(other.defaultExtensions)
    })

    it('also removes the names from an explicit extensions list', () => {
      const cfg = new ConfigObj(stubEditor())
      cfg.setConfig({ noDefaultExtensions: true, extensions: ['ext-grid', 'ext-shapes'], disabledFeatures: ['shapes'] })
      cfg.setupCurConfig()
      expect(cfg.curConfig.extensions).toEqual(['ext-grid'])
    })
  })

  it('passes a change after start-up on to the canvas, which keeps its own copy of the config', () => {
    const editor = stubEditor()
    const cfg = new ConfigObj(editor)
    cfg.setupCurConfig()
    cfg.setConfig({ gridSnapping: false }) // before the canvas exists: nothing to tell
    editor.svgCanvas = { setConfig: vi.fn() }
    cfg.setConfig({ gridSnapping: true, snappingStep: 10 })
    expect(editor.svgCanvas.setConfig).toHaveBeenCalledWith(expect.objectContaining({ gridSnapping: true, snappingStep: 10 }))
  })

  it('merges defaults and respects allowInitialUserOverride', () => {
    const editor = stubEditor()
    const cfg = new ConfigObj(editor)
    cfg.setConfig({ gridSnapping: true })
    cfg.setupCurConfig()

    expect(cfg.curConfig.gridSnapping).toBe(true)
    expect(cfg.curConfig.extensions).toContain('ext-grid')

    cfg.setConfig({ lang: 'fr' }, { allowInitialUserOverride: true })
    expect(cfg.defaultPrefs.lang).toBe('fr')
  })

  it('takes the legacy boolean tabletMode as the uiMode pref', () => {
    const cfg = new ConfigObj(stubEditor())
    cfg.setConfig({ tabletMode: true })
    expect(cfg.pref('uiMode')).toBe('tablet')
    cfg.setConfig({ tabletMode: false })
    expect(cfg.pref('uiMode')).toBe('desktop')
    cfg.setConfig({ uiMode: 'mobile' })
    expect(cfg.pref('uiMode')).toBe('mobile')
  })

  it('carries a saved tabletMode over to uiMode, unless a uiMode is saved', () => {
    const legacy = stubEditor()
    legacy.storage.setItem('svg-edit-tabletMode', 'true')
    const cfg = new ConfigObj(legacy)
    cfg.loadContentAndPrefs()
    expect(cfg.pref('uiMode')).toBe('tablet')

    const both = stubEditor()
    both.storage.setItem('svg-edit-tabletMode', 'true')
    both.storage.setItem('svg-edit-uiMode', 'mobile')
    const cfg2 = new ConfigObj(both)
    cfg2.loadContentAndPrefs()
    expect(cfg2.pref('uiMode')).toBe('mobile')
  })

  it('does not read configuration or content from the page URL', () => {
    const editor = stubEditor()
    const cfg = new ConfigObj(editor)
    const before = window.location.href
    window.history.replaceState({}, '', '/?extensions=ext-x&dimensions=1,2&bkgd_color=ff0000&source=%3Csvg%2F%3E&url=a.svg')
    try {
      cfg.load()
    } finally {
      window.history.replaceState({}, '', before)
    }
    expect(cfg.curConfig.extensions).not.toContain('ext-x')
    expect(cfg.curConfig.dimensions).toEqual([640, 480])
    expect(cfg.pref('bkgd_color')).not.toBe('#ff0000')
    expect(editor.loadFromString).not.toHaveBeenCalled()
    expect(editor.loadFromDataURI).not.toHaveBeenCalled()
    expect(editor.loadFromURL).not.toHaveBeenCalled()
  })

  it('ignores the retired URL-fencing options', () => {
    const cfg = new ConfigObj(stubEditor())
    cfg.setConfig({ preventAllURLConfig: true, lockExtensions: true, allowedOrigins: ['*'] })
    expect(cfg.curConfig).not.toHaveProperty('preventAllURLConfig')
    expect(cfg.curConfig).not.toHaveProperty('lockExtensions')
    expect(cfg.curConfig).not.toHaveProperty('allowedOrigins')
  })
})
