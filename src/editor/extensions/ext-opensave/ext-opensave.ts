// ext-opensave.ts — File open/save/import/append
/* globals seAlert, seConfirm */
/**
 * @file ext-opensave.ts
 *
 * @license MIT
 *
 * @copyright 2020 OptimistikSAS
 *
 */

import { fileOpen, fileSave } from 'browser-fs-access'
import { insertImageFromHref } from '../../dialogs/insertImage.ts'
import { error as logError } from '@svgedit/svgcanvas/common/logger.ts'
import { defineFeature, addFeatureLocale } from '../defineFeature.ts'

const name = 'opensave'

export default defineFeature({
  name,
  async init (svgEditor) {
    const { svgCanvas } = svgEditor
    const { $id, $req } = svgCanvas
    /** the file Save writes back to: the one this editor's current drawing was opened from or saved as */
    let handle: FileSystemFileHandle | null | undefined = null
    // another drawing (New Image, a file opened, a host's load) is not that file's
    svgCanvas.bind('documentReplaced', () => { handle = null })
    addFeatureLocale(svgEditor, name, import.meta.glob('./locale/*.js', { eager: true }) as Record<string, { default: object }>, 'translation')
    const importImage = (e: Event): void => {
      const target = e.target as HTMLInputElement | null
      const fileInput = (target && target.type === 'file') ? target : null
      const resetFileInput = () => {
        if (fileInput) {
          fileInput.value = ''
        }
      }
      // only import files
      const dataTransfer = (e as DragEvent).dataTransfer
      if (dataTransfer && !dataTransfer.types?.includes('Files')) return

      e.stopPropagation()
      e.preventDefault()
      const file = (e.type === 'drop') ? dataTransfer?.files[0] : (e.currentTarget as HTMLInputElement).files?.[0]
      // the drop bypasses the command registry, which is what refuses an import while view-only
      if (!file?.type.includes('image') || svgEditor.viewOnly) {
        resetFileInput()
        return
      }
      // shift is the menu entry's: a drop has none, and must not inherit the last import's
      const preserveDimension = e.type !== 'drop' && shiftKey

      $req('se-prompt-dialog').title = svgEditor.i18next.t('notification.loadingImage')
      $req('se-prompt-dialog').setAttribute('close', 'false')
      // Detected an image
      // svg handling
      let reader: FileReader
      if (file.type.includes('svg')) {
        reader = new FileReader()
        reader.onloadend = (ev) => {
          // the import and its centring are one undo step
          const newElement = svgCanvas.transact('Import SVG', () => {
            const imported = svgCanvas.importSvgString(String(ev.target?.result), preserveDimension)
            // nothing came in: the align below would move what was already selected
            if (!imported) return null
            svgCanvas.alignSelectedElements('m', 'page')
            svgCanvas.alignSelectedElements('c', 'page')
            return imported
          })
          // highlight imported element, otherwise we get strange empty selectbox
          if (newElement) svgCanvas.selectOnly([newElement])
          $req('se-prompt-dialog').setAttribute('close', 'true')
          resetFileInput()
        }
        reader.readAsText(file)
      } else {
        // bitmap handling
        reader = new FileReader()
        reader.onloadend = () => {
          insertImageFromHref(svgEditor, String(reader.result))
          $req('se-prompt-dialog').setAttribute('close', 'true')
          resetFileInput()
        }
        reader.readAsDataURL(file)
      }
    }
    // create an input with type file to open the filesystem dialog
    const imgImport = document.createElement('input')
    /** shift held on the menu entry: import keeps the file's own dimensions */
    let shiftKey = false
    imgImport.type = 'file'
    imgImport.addEventListener('change', importImage)
    // dropping a svg file will import it in the svg as well
    svgEditor.workarea.addEventListener('drop', importImage)

    const clickClear = async function () {
      const [x, y] = svgEditor.configObj.curConfig.dimensions
      const ok = await seConfirm(svgEditor.i18next.t('notification.QwantToClear'))
      if (ok === 'Cancel') {
        return
      }
      svgEditor.leftPanel.clickSelect()
      svgEditor.svgCanvas.clear()
      svgEditor.svgCanvas.setResolution(x, y)
      svgEditor.updateCanvas(true)
      svgEditor.zoomImage()
      svgEditor.rightPanel.populateLayers()
      svgEditor.topPanel.updateContextPanel()
      svgEditor.topPanel.updateTitle('untitled.svg')
    }

    /**
     * By default,  this.editor.svgCanvas.open() is a no-op. It is up to an extension
     *  mechanism (opera widget, etc.) to call `setCustomHandlers()` which
     *  will make it do something.
     */
    const clickOpen = async function (): Promise<void> {
      // ask user before clearing an unsaved SVG
      const response = await svgEditor.openPrep()
      if (response === 'Cancel') { return }
      try {
        const blob = await fileOpen({
          mimeTypes: ['image/*']
        })
        const svgContent = await blob.text()
        // The drawing is only replaced by a file that loads: a cancelled chooser or a bad file leaves it as it was.
        svgEditor.leftPanel.clickSelect()
        await svgEditor.loadSvgString(svgContent)
        svgEditor.updateCanvas()
        handle = blob.handle
        svgEditor.topPanel.updateTitle(blob.name)
        svgEditor.svgCanvas.call('onOpenedDocument', {
          name: blob.name,
          lastModified: blob.lastModified,
          size: blob.size,
          type: blob.type
        })
        svgEditor.rightPanel.populateLayers()
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          return logError('Failed to open file', err, 'ext-opensave')
        }
      }
    }
    const b64toBlob = (b64Data: string, contentType = '', sliceSize = 512) => {
      const byteCharacters = atob(b64Data)
      const byteArrays = []
      for (let offset = 0; offset < byteCharacters.length; offset += sliceSize) {
        const slice = byteCharacters.slice(offset, offset + sliceSize)
        const byteNumbers = new Array(slice.length)
        for (let i = 0; i < slice.length; i++) {
          byteNumbers[i] = slice.charCodeAt(i)
        }
        const byteArray = new Uint8Array(byteNumbers)
        byteArrays.push(byteArray)
      }
      const blob = new Blob(byteArrays, { type: contentType })
      return blob
    }

    const clickSave = async function (type: string): Promise<void> {
      const $editorDialog = $id('se-svg-editor-dialog')
      const editingsource = $editorDialog?.getAttribute('dialog') === 'open'
      if (editingsource) {
        // Save the source editor's text, as its own Save button does.
        const value = (($editorDialog as unknown) as import('../../dialogs/svgSourceDialog.ts').SeSvgSourceEditorDialog).$sourceTxt.value
        svgEditor.saveSourceEditor(new CustomEvent('change', { detail: { value, dialog: 'close' } }))
      } else {
        // In the future, more options can be provided here
        const saveOpts = {
          images: svgEditor.configObj.pref('img_save'),
          round_digits: 2
        }
        // remove the selected outline before serializing
        svgCanvas.clearSelection()
        // Update save options if provided
        if (saveOpts) {
          const saveOptions = svgCanvas.mergeDeep(svgCanvas.getSvgOption(), saveOpts)
          for (const [key, value] of Object.entries(saveOptions)) {
            svgCanvas.setSvgOption(key, value)
          }
        }
        svgCanvas.setSvgOption('apply', true)

        // no need for doctype, see https://jwatt.org/svg/authoring/#doctype-declaration
        const svg = '<?xml version="1.0"?>\n' + svgCanvas.svgCanvasToString()
        const b64Data = svgCanvas.encode64(svg)
        const blob = b64toBlob(b64Data, 'image/svg+xml')
        try {
          // with no file to write back to (and always for Save as), this asks for one, or downloads under the title
          handle = await fileSave(blob, {
            fileName: svgEditor.title,
            extensions: ['.svg']
          }, type === 'save' ? handle : null, false)
          if (handle) {
            svgEditor.topPanel.updateTitle(handle.name)
          }
        } catch (err) {
          if ((err as Error).name !== 'AbortError') {
            logError('Failed to save file', err, 'ext-opensave')
            seAlert(svgEditor.i18next.t('opensave.save_failed'))
          }
        }
      }
    }

    return {
      name: svgEditor.i18next.t(`${name}:name`),
      // The callback should be used to load the DOM with the appropriate UI items
      callback () {
        const buttonTemplate = `
        <se-menu-item id="tool_clear" command="tool_clear" label="opensave.new_doc" shortcut="N" src="new.svg"></se-menu-item>`
        svgCanvas.insertChildAtIndex($req('main_button'), buttonTemplate, 0)
        const openButtonTemplate = '<se-menu-item id="tool_open" command="tool_open" label="opensave.open_image_doc" src="open.svg"></se-menu-item>'
        svgCanvas.insertChildAtIndex($req('main_button'), openButtonTemplate, 1)
        const saveButtonTemplate = '<se-menu-item id="tool_save" command="tool_save" label="opensave.save_doc" shortcut="S" src="saveImg.svg"></se-menu-item>'
        svgCanvas.insertChildAtIndex($req('main_button'), saveButtonTemplate, 2)
        const saveAsButtonTemplate = '<se-menu-item id="tool_save_as" command="tool_save_as" label="opensave.save_as_doc" src="saveImg.svg"></se-menu-item>'
        svgCanvas.insertChildAtIndex($req('main_button'), saveAsButtonTemplate, 3)
        const importButtonTemplate = '<se-menu-item id="tool_import" command="tool_import" label="tools.import_doc" src="importImg.svg"></se-menu-item>'
        svgCanvas.insertChildAtIndex($req('main_button'), importButtonTemplate, 4)

        // The menu entries are views of these commands (`command=` above).
        const register = (id: string, label: string, run: () => void | Promise<void>, extra = {}) =>
          svgEditor.commands.register({ id, label, group: 'Tools', pd: true, run, ...extra })
        register('tool_clear', 'opensave.new_doc', () => clickClear.call(this), { group: 'File' })
        register('tool_open', 'opensave.open_image_doc', () => clickOpen.call(this), { interactive: true })
        register('tool_save', 'opensave.save_doc', () => clickSave.call(this, 'save'), { group: 'File' })
        register('tool_save_as', 'opensave.save_as_doc', () => clickSave.call(this, 'saveas'))
        // tool_import pressed with shiftKey will not scale the SVG: the menu entry's
        // click tells us whether shift was held; any other route (hotkey, commands.run) scales.
        let shiftHeld = false
        $req('tool_import').addEventListener('click', (ev) => { shiftHeld = ev.shiftKey }, { capture: true })
        register('tool_import', 'tools.import_doc', () => {
          shiftKey = shiftHeld
          shiftHeld = false
          imgImport.click()
        }, { interactive: true })
      }
    }
  }
})
