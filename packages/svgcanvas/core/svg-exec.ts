/**
 * SVG text in and out of the canvas: serializing the drawing (`svgToString`, `svgCanvasToString`), loading it (`setSvgString`), importing and inserting fragments, embedding images and fonts, and rasterising the result.
 * @module svg-exec
 * @license MIT
 * @copyright 2011 Jeff Schiller
 */

import { renderNode } from './model-render.ts'
import { setAttr } from './model/index.ts'
import * as history from './history.js'
import { error, warn as logWarn } from '../common/logger.ts'
import { text2xml, toXml, hashCode } from './encoding-utils.ts'
import { hasUnnamespacedSeAttr, declareMissingSeNamespace } from './se-namespace.ts'
import {
  cleanupElement,
  setHref,
  preventClickDefault
} from './dom-utils.ts'
import { getUnits } from './units.ts'
import { usesBlendModes } from './transparency.ts'
import type { RemovedContent } from './load-report.ts'
import { KEPT_DEFS_ATTR, unusedDefs, purgeUnusedDefs } from './svg-defs.ts'
import { foldTransformOrigins } from './transform-origin.ts'
import { PAGE_SCALE_ATTR, getPageScale, setPageScale, outputLength, shiftPage } from './page-frame.ts'
import { isGrayscaleRoot, GRAYSCALE_FILTER } from './grayscale-drawing.ts'
import { isGecko } from '../common/browser.ts'
import { isLayoutSpace } from './text-space.ts'
import { usedFontFamilies } from './font-use.ts'
import { NS, isForeignNS } from './namespaces.ts'
import * as draw from './draw.ts'
import { getParents, getClosest } from '../common/util.ts'
import type SvgCanvas from '../svgcanvas.ts'
import type { ImportEntry, RasterExportOptions, RasterExportResult } from '../svgcanvas.ts'
import type { Drawing } from './draw.ts'

/** The members `svg-exec.ts` gives its canvas. */
export interface SvgExecApi {
  setSvgString(xmlString: string, preventUndo?: boolean): boolean
  /** What the last load, import or insert dropped from its file; empty when it kept everything. */
  getLoadReport(): RemovedContent[]
  importSvgString(xmlString: string, preserveDimension?: boolean): Element | null
  /** The one door for another file's markup: sanitize the parsed document in place and say what that dropped. Every
   *  caller that puts foreign elements into the drawing goes through it (or through a method above, which does). */
  sanitizeIncoming(newDoc: XMLDocument): void
  // Content
  /** Insert raw SVG child markup into the current layer/group as one undoable
   *  step (selects it, fires `changed`). Returns the new elements, or null if
   *  the markup couldn't be parsed. */
  insertSvgFragment(xmlFragment: string): Element[] | null
  /** Serialise the content to an SVG string (without `getSvgString` wrapping). */
  svgCanvasToString(): string
  svgToString(elem: Element, indent: number, inline?: boolean): string
  embedImage(src: string): Promise<string | false>
  rasterExport(imgType?: string, quality?: number, windowName?: string, opts?: RasterExportOptions): Promise<RasterExportResult>
}

export const createSvgExec = (canvas: SvgCanvas): SvgExecApi => {
  const svgCanvas = canvas // per-instance; functions below are closed over it
  const { shortFloat, convertToNum } = getUnits(canvas)

  /**
   * A detached copy of the drawing, which every output is made from (the saved file and the exports). A preview a dialog
   * has not confirmed is on the DOM but not in the drawing, so it is left out (`transaction.ts`, `unconfirmedBase`;
   * VectorCraft saves and exports without a live preview the same way).
   */
  const drawingCopy = (): SVGSVGElement => {
    const live = svgCanvas.getSvgContent()
    const base = svgCanvas.unconfirmedBase()
    if (!base) return live.cloneNode(true) as SVGSVGElement
    // where the view has scrolled to is no part of a model; the outputs read the root as the DOM has it
    let root = base
    for (const name of ['x', 'y', 'width', 'height']) {
      const value = live.getAttribute(name)
      if (value !== null) root = setAttr(root, name, value)
    }
    return renderNode(live.ownerDocument, root) as SVGSVGElement
  }

  /**
 * Main function to set up the SVG content for output. It writes a copy: saving changes nothing in the drawing.
 * @returns The SVG image for output
 */
  const svgCanvasToString = (): string => {
    const currentMode = svgCanvas.getCurrentMode()

    // Tear down any in-progress path-edit session before serializing, except where it must survive a save:
    //  - the Pen's drawing in progress (mode 'path') is a `data-se-ephemeral` preview, which is never serialized; tearing
    //    its session down because a host's periodic autosave serializes mid-click would drop the points placed so far
    //    (Add Subpath, which also runs in mode 'path', keeps its node session the same way);
    //  - editing an *existing* path's nodes (mode 'pathedit'): pathActions.clear() calls toSelectMode(), silently exiting
    //    node-edit mid-drag just because a background save landed. Node moves already write straight into the path's
    //    live `d`, so the saved SVG is correct as-is.
    // Every save/export funnels through here, so a throw in the teardown must never abort the output (as in setMode()):
    // a path-edit session left in a bad state would make the drawing permanently unsaveable until reload.
    if (currentMode !== 'path' && currentMode !== 'pathedit') {
      try {
        svgCanvas.pathActions.clear(true)
      } catch (e) {
        logWarn('svgedit: pathActions.clear() failed during svgCanvasToString; continuing', e, 'svg-exec')
      }
    }

    const content = drawingCopy()
    purgeUnusedDefs(content)

    // Keep SVG-Edit comment on top
    const childNodesElems = content.childNodes as NodeListOf<ChildNode>
    childNodesElems.forEach((node, i) => {
      if (i && node.nodeType === 8 && (node as Comment).data.includes('Created with')) {
        (content.firstChild as ChildNode).before(node)
      }
    })

    // Unwrap gsvg if it has no special attributes (only id and style)
    content.querySelectorAll('g[data-gsvg]').forEach(element => {
      const significant = Array.from(element.attributes).filter(a => a.nodeName !== 'id' && a.nodeName !== 'style')
      if (!significant.length && element.firstChild) element.replaceWith(element.firstChild)
    })

    // Embed used custom fonts as @font-face in <defs> so the exported SVG is
    // self-contained. Only fonts actually referenced by text are embedded.
    if (svgCanvas.getSvgOptionApply()) embedUsedFonts(content)

    return svgCanvas.svgToString(content, 0)
  }

  /**
 * Build an @font-face <style> element for every embeddable font actually used by
 * text in the given SVG root and insert it into that root's <defs>. Returns the
 * inserted element (so it can be removed after serialization) or null if nothing
 * was embedded.
 *
 * Works on any root — the live document (SVG export) or a detached clone (raster
 * export, where text rendered by an <img> has no access to the document's
 * fonts and would otherwise fall back to a default family).
 * @param svgContent =svgCanvas.getSvgContent()] - The SVG root to embed into
 */
  const embedUsedFonts = (svgContent: SVGSVGElement = svgCanvas.getSvgContent()): SVGStyleElement | null => {
    const fonts = svgCanvas.getEncodableFonts()
    if (!fonts || !Object.keys(fonts).length) return null

    // Every family a text or run names, a stack's later entries too (`"Lobster", cursive` embeds Lobster)
    const used = new Set(usedFontFamilies(svgContent))

    const faces: string[] = []
    used.forEach(family => {
      const base64 = fonts[family]
      if (base64) {
      // Unquoted family name + no format() keeps the payload free of XML-special
      // characters (', ", <, >, &), so it survives serialization without entity
      // escaping and renders whether the SVG is opened standalone or inlined.
      // CSS permits multi-word unquoted family names and an optional format().
        faces.push(
        `@font-face{font-family:${family};font-style:normal;font-weight:normal;` +
        `src:url(data:font/woff2;base64,${base64});}`
        )
      }
    })
    if (!faces.length) return null

    // Find (or create) the <defs> within the supplied root, not the live document.
    let defs = svgContent.getElementsByTagNameNS(NS.SVG, 'defs')[0]
    if (!defs) {
      defs = svgContent.ownerDocument.createElementNS(NS.SVG, 'defs')
      svgContent.insertBefore(defs, svgContent.firstChild)
    }
    const style = svgContent.ownerDocument.createElementNS(NS.SVG, 'style')
    style.setAttribute('type', 'text/css')
    // base64 + CSS punctuation contain no XML-special chars, so a text node
    // serializes intact (createCDATASection is unsupported in HTML documents)
    style.textContent = faces.join('')
    defs.appendChild(style)
    return style
  }

  // the prefix each other app's namespace is written under, for the drawing being serialized
  let foreignPrefixes = new Map<string, string>()

  /** Give every namespace of another app under `root` a prefix of its own, its file's where that is free. */
  const collectForeignPrefixes = (root: Element): Map<string, string> => {
    const prefixes = new Map<string, string>()
    const taken = new Set(Object.values(svgCanvas.getNsMap()))
    for (const node of [root, ...root.querySelectorAll('*')].flatMap(el => [el, ...el.attributes])) {
      const uri = node.namespaceURI
      // (an element with no prefix says its namespace itself)
      if (!isForeignNS(uri) || prefixes.has(uri) || !node.prefix) continue
      let prefix = node.prefix
      for (let n = 1; taken.has(prefix); n++) prefix = `${node.prefix}${n}`
      taken.add(prefix)
      prefixes.set(uri, prefix)
    }
    return prefixes
  }

  /** An attribute of another app, written as it stands. */
  const foreignAttr = (attr: Attr): string => {
    const uri = attr.namespaceURI as string
    const known = foreignPrefixes.get(uri)
    const prefix = known ?? attr.prefix ?? 'ns'
    const declare = known ? '' : ` xmlns:${prefix}="${toXml(uri)}"`
    return `${declare} ${prefix}:${attr.localName}="${toXml(attr.value)}"`
  }

  /**
   * The style an output's root carries, whichever writer makes it (the saver, the image export): the drawing's blend modes
   * blend with the drawing only, not with the page a host shows it on, and a grayscale drawing
   * (core/grayscale-drawing.ts) shows grey in every viewer.
   */
  const outputRootStyle = (root: Element): Array<[string, string]> => [
    ...(usesBlendModes(root) ? [['isolation', 'isolate'] as [string, string]] : []),
    ...(isGrayscaleRoot(root) ? [['filter', GRAYSCALE_FILTER] as [string, string]] : [])
  ]

  /**
 * Sub function ran on each SVG element to convert it to a string as desired.
 * @param elem The SVG element to convert
 * @param indent Number of spaces to indent this tag
 * @param inline Write the tag with no added line breaks or indentation: inside a `<text>`, whitespace is content
 *   (`xml:space="preserve"` renders it as spaces, which shifts a centred or end-anchored row)
 * @returns The given element as an SVG tag
 */
  const svgToString = (elem: Element, indent: number, inline = false): string => {
    const curConfig = svgCanvas.getCurConfig()
    const nsMap = svgCanvas.getNsMap()
    const out = []
    const unit = curConfig.baseUnit as string
    const unitRe = new RegExp(`^-?[\\d\\.]+${unit}$`)

    if (elem) {
      // another app's element: its name keeps its prefix (or says its namespace), its attributes are not reformatted
      const uri = elem.namespaceURI
      const own = uri === NS.SVG || uri === NS.HTML || uri === NS.MATH
      const prefix = own || !uri || !elem.prefix ? '' : foreignPrefixes.get(uri) ?? elem.prefix
      const tagName = prefix ? `${prefix}:${elem.localName}` : elem.localName
      if (elem.id === 'svgcontent') foreignPrefixes = collectForeignPrefixes(elem)
      if (own) cleanupElement(elem)
      const attrs = [...elem.attributes]
      const childs = elem.childNodes
      attrs.sort((a, b) => {
        return a.name > b.name ? -1 : 1
      })

      if (!inline) out.push(' '.repeat(indent))
      out.push('<')
      out.push(tagName)
      if (!own) {
        if (prefix && !foreignPrefixes.has(uri as string)) out.push(` xmlns:${prefix}="${toXml(uri as string)}"`)
        else if (!prefix && elem.parentElement?.namespaceURI !== uri) out.push(` xmlns="${toXml(uri ?? '')}"`)
        for (const attr of Array.from(elem.attributes)) {
          if (attr.namespaceURI === NS.XMLNS) continue
          if (isForeignNS(attr.namespaceURI)) out.push(foreignAttr(attr))
          else out.push(` ${attr.name}="${toXml(attr.value)}"`)
        }
      } else if (elem.id === 'svgcontent') {
      // Process root element separately
        // The page is written in user units whatever the base unit is: that is how the panels read, not what the file is
        // (a rounded "6.67in" with no viewBox resizes the page, and a host reading the number gets 6.67 pixels)
        const res = svgCanvas.getResolution()

        let vb = ''
        if (curConfig.dynamicOutput) {
          vb = elem.getAttribute('viewBox') ?? ''
          if (!vb) {
            vb = [0, 0, res.w, res.h].join(' ')
          }
          out.push(` viewBox="${vb}" xmlns="${NS.SVG}"`)
        } else {
          // a file whose output size is not its page size keeps both: width/height for the one, viewBox for the other
          const scale = getPageScale(elem)
          if (scale.x !== 1 || scale.y !== 1) {
            vb = [0, 0, res.w, res.h].join(' ')
            res.w = outputLength(Number(res.w), scale.x)
            res.h = outputLength(Number(res.h), scale.y)
          }
          out.push(
            ' width="' + res.w + '" height="' + res.h + '"' + (vb ? ` viewBox="${vb}"` : '') + ' xmlns="' + NS.SVG + '"'
          )
        }

        const nsuris: Record<string, boolean> = {}

        // Check elements for namespaces, add if found
        const csElements = elem.querySelectorAll('*')
        const cElements: Element[] = Array.from(csElements)
        cElements.push(elem)
        cElements.forEach(el => {
        // const el = this;
        // for some elements have no attribute
          const uri = el.namespaceURI
          if (
            uri &&
          !nsuris[uri] &&
          nsMap[uri] &&
          nsMap[uri] !== 'xmlns' &&
          nsMap[uri] !== 'xml'
          ) {
            nsuris[uri] = true
            out.push(` xmlns:${nsMap[uri]}="${uri}"`)
          }
          if (el.attributes.length > 0) {
            for (const attr of Array.from(el.attributes)) {
              const u = attr.namespaceURI
              if (u && !nsuris[u] && nsMap[u] && nsMap[u] !== 'xmlns' && nsMap[u] !== 'xml') {
                nsuris[u] = true
                out.push(` xmlns:${nsMap[u]}="${u}"`)
              }
            }
          }
        })

        // `se:` attributes set without a namespace (corner radius, taper, …)
        // carry no namespaceURI, so the loop above can't see them — declare the
        // prefix anyway or the saved file uses an undeclared prefix and can't
        // be loaded again (see se-namespace.js).
        if (!nsuris[NS.SE] && hasUnnamespacedSeAttr(cElements)) {
          out.push(` xmlns:se="${NS.SE}"`)
        }

        const rootStyle = outputRootStyle(elem).map(([name, value]) => `${name}: ${value}`)
        if (rootStyle.length) out.push(` style="${rootStyle.join('; ')}"`)

        for (const [ns, name] of foreignPrefixes) out.push(` xmlns:${name}="${toXml(ns)}"`)

        let i = attrs.length
        const attrNames = [
          'width',
          'height',
          'xmlns',
          'x',
          'y',
          'viewBox',
          'id',
          'overflow',
          'style',
          PAGE_SCALE_ATTR,
          KEPT_DEFS_ATTR
        ]
        while (i--) {
          const attr = attrs[i]
          const attrVal = toXml(attr.value)

          // Namespaces have already been dealt with, so skip
          if (attr.nodeName.startsWith('xmlns:')) {
            continue
          }
          if (isForeignNS(attr.namespaceURI)) {
            out.push(foreignAttr(attr))
            continue
          }

          // a grayscale drawing's filter, as a reload turned it into an attribute: the style above carries it
          if (attr.localName === 'filter' && attr.value === GRAYSCALE_FILTER && isGrayscaleRoot(elem)) continue

          // only serialize attributes we don't use internally
          if (
            attrVal !== '' &&
          !attrNames.includes(attr.localName) &&
          (!attr.namespaceURI || nsMap[attr.namespaceURI])
          ) {
            out.push(' ')
            out.push(attr.nodeName)
            out.push('="')
            out.push(attrVal)
            out.push('"')
          }
        }
      } else {
      // Skip empty defs
        if (elem.nodeName === 'defs' && !elem.firstChild) {
          return ''
        }

        const mozAttrs = ['-moz-math-font-style', '_moz-math-font-style']
        for (let i = attrs.length - 1; i >= 0; i--) {
          const attr = attrs[i]
          let attrVal = toXml(attr.value)
          // remove bogus attributes added by Gecko
          if (mozAttrs.includes(attr.localName)) {
            continue
          }
          if (isForeignNS(attr.namespaceURI)) {
            out.push(foreignAttr(attr))
            continue
          }
          if (attrVal === 'null') {
            const styleName = attr.localName.replace(/-[a-z]/g, s =>
              s[1].toUpperCase()
            )
            if (Object.prototype.hasOwnProperty.call((elem as SVGElement).style, styleName)) {
              continue
            }
          }
          if (attrVal !== '') {
            if (attr.localName === 'class' && attrVal.startsWith('se_')) {
              continue
            }
            out.push(' ')
            if (attr.localName === 'd') {
              attrVal = svgCanvas.pathActions.convertPath((elem as SVGPathElement), true)
            }
            if (!isNaN(Number(attrVal))) {
              attrVal = String(shortFloat(attrVal))
            } else if (unitRe.test(attrVal)) {
              attrVal = shortFloat(attrVal) + unit
            }

            // Embed images when saving
            if (
              svgCanvas.getSvgOptionApply() &&
            elem.nodeName === 'image' &&
            attr.localName === 'href' &&
            svgCanvas.getSvgOptionImages() &&
            svgCanvas.getSvgOptionImages() === 'embed'
            ) {
              const img = svgCanvas.getEncodableImages(attrVal)
              if (img) {
                attrVal = img
              }
            }

            // map various namespaces to our fixed namespace prefixes
            // (the default xmlns attribute itself does not get a prefix)
            if (
              !attr.namespaceURI ||
            attr.namespaceURI === NS.SVG ||
            nsMap[attr.namespaceURI]
            ) {
              out.push(attr.nodeName)
              out.push('="')
              out.push(attrVal)
              out.push('"')
            }
          }
        }
      }

      if (elem.hasChildNodes()) {
        out.push('>')
        indent++
        const inText = inline || elem.localName === 'text' || elem.localName === 'foreignObject'
        let bOneLine = inText

        for (let i = 0; i < childs.length; i++) {
          const child = childs.item(i)
          switch (child.nodeType) {
            case 1: // element node
              // Scaffolding that is not part of the drawing (e.g. a live-effects
              // preview clone) must never reach a save, even mid-preview.
              if (history.isEphemeral(child)) break
              if (!inText) out.push('\n')
              out.push(svgCanvas.svgToString((child as Element), indent, inText))
              break
            case 3: {
            // text node
              // inside a <text> the spaces at a node's edges are content (core/text-space.ts)
              const raw = child.nodeValue ?? ''
              // (and in a <foreignObject>'s HTML every space may separate words)
              const str = elem.closest('foreignObject') ? raw : !inText ? raw.replace(/^\s+|\s+$/g, '') : isLayoutSpace(raw) ? '' : raw
              if (str !== '') {
                bOneLine = true
                out.push(String(toXml(str)))
              }
              break
            }
            case 4: // cdata node
              if (!inText) out.push('\n' + ' '.repeat(indent))
              out.push('<![CDATA[')
              out.push(child.nodeValue)
              out.push(']]>')
              break
            case 8: // comment
              if (!inText) out.push('\n' + ' '.repeat(indent))
              out.push('<!--')
              out.push((child as CharacterData).data)
              out.push('-->')
              break
          } // switch on node type
        }
        indent--
        if (!bOneLine) {
          out.push('\n')
          for (let i = 0; i < indent; i++) {
            out.push(' ')
          }
        }
        out.push('</')
        out.push(tagName)
        out.push('>')
      } else {
        out.push('/>')
      }
    }
    return out.join('')
  } // end svgToString()

  /**
   * Undo the document swap done by setSvgString() after it failed part-way:
   * drop the half-processed content and put the old one back.
   */
  const restorePreviousDocument = (previous: { content: Element, nextSibling: Node | null, drawing: Drawing, contentW: number, contentH: number }): void => {
    try {
      const failed = svgCanvas.getSvgContent()
      if (failed !== previous.content) failed.remove()
      svgCanvas.setSvgContent((previous.content as SVGSVGElement))
      svgCanvas.getSvgRoot().insertBefore(previous.content, previous.nextSibling)
      svgCanvas.current_drawing_ = previous.drawing
      svgCanvas.contentW = previous.contentW
      svgCanvas.contentH = previous.contentH
    } catch (restoreErr) {
      error('Could not restore the previous drawing after a failed load', restoreErr, 'svg-exec')
    }
  }

  // what the last file read lost, said with `contentRemoved` once it is in the drawing
  let loadReport: RemovedContent[] = []
  const reportRemoved = (removed: RemovedContent[]): void => {
    loadReport = removed
    if (removed.length) svgCanvas.call('contentRemoved', removed)
  }

  const sanitizeIncoming = (newDoc: XMLDocument): void => reportRemoved(svgCanvas.prepareSvg(newDoc))

  /**
 * This function sets the current drawing as the input SVG XML.
 * @param xmlString The SVG as XML text.
 * @param preventUndo =false] - Indicates if we want to do the
 * changes without adding them to the undo stack - e.g. for initializing a
 * drawing on page load.
 * @fires module:svgcanvas.SvgCanvas#event:setnonce
 * @fires module:svgcanvas.SvgCanvas#event:unsetnonce
 * @fires module:svgcanvas.SvgCanvas#event:changed
 * @returns This function returns `false` if the set was
 *     unsuccessful, `true` otherwise.
 */
  const setSvgString = (xmlString: string, preventUndo?: boolean): boolean => {
    const curConfig = svgCanvas.getCurConfig()
    const dataStorage = svgCanvas.getDataStorage()
    // The old document is swapped out before the repair/fixup passes below
    // run, so keep what's needed to put it back if any of them throws —
    // otherwise a failed load would leave a half-processed drawing on the canvas.
    let previous = null
    try {
    // convert string into XML document. Drawings saved by earlier versions can
      // use `se:` attributes without declaring the prefix, which doesn't parse.
      const newDoc = text2xml(declareMissingSeNamespace(xmlString))
      if (
        newDoc.firstElementChild &&
      newDoc.firstElementChild.namespaceURI !== NS.SVG
      ) {
        return false
      }

      const removed = svgCanvas.prepareSvg(newDoc)

      // while the outgoing drawing is still here
      svgCanvas.endEditSessions()

      // remove old svg document
      const { nextSibling } = svgCanvas.getSvgContent()

      svgCanvas.getSvgContent().remove()
      const oldzoom = svgCanvas.getSvgContent()
      previous = {
        content: oldzoom,
        nextSibling,
        drawing: svgCanvas.current_drawing_,
        contentW: svgCanvas.contentW,
        contentH: svgCanvas.contentH
      }

      // set new svg document
      // If DOM3 adoptNode() available, use it. Otherwise fall back to DOM2 importNode()
      if (svgCanvas.getDOMDocument().adoptNode) {
        svgCanvas.setSvgContent(
          svgCanvas.getDOMDocument().adoptNode(newDoc.documentElement) as unknown as SVGSVGElement
        )
      } else {
        svgCanvas.setSvgContent(
          svgCanvas.getDOMDocument().importNode(newDoc.documentElement, true) as unknown as SVGSVGElement
        )
      }

      // where the old one was, not last: the overlays in #svgroot (snap marks, ruler guides) stay above the drawing
      svgCanvas.getSvgRoot().insertBefore(svgCanvas.getSvgContent(), nextSibling)
      const content = svgCanvas.getSvgContent()
      foldTransformOrigins(content)

      svgCanvas.current_drawing_ = new draw.Drawing(
        svgCanvas.getSvgContent(),
        svgCanvas.getIdPrefix(),
        svgCanvas.randIdsMode
      )

      // retrieve or set the nonce
      const nonce = svgCanvas.getCurrentDrawing().getNonce()
      if (nonce) {
        svgCanvas.call('setnonce', nonce)
      } else {
        svgCanvas.call('unsetnonce')
      }

      // change image href vals if possible
      const elements = content.querySelectorAll('image')
      Array.prototype.forEach.call(elements, image => {
        preventClickDefault(image)
        const val = svgCanvas.getHref(image)
        if (val) {
          if (val.startsWith('data:')) {
          // Check if an SVG-edit data URI
            const m = val.match(/svgedit_url=(.*?);/)
            // const m = val.match(/svgedit_url=(?<url>.*?);/);
            if (m) {
              const url = decodeURIComponent(m[1])
              // const url = decodeURIComponent(m.groups.url);
              const iimg = new Image()
              iimg.addEventListener('load', () => {
              // Set the href attribute to the data URL
                setHref(image, val)
              })
              iimg.src = url
            }
          }
          // Add to encodableImages if it loads
          svgCanvas.embedImage(val)
        }
      })
      // Duplicate id replace changes
      const nodes = content.querySelectorAll('[id]')
      const ids: Record<string, number> = {}
      const totalNodes = nodes.length

      for (let i = 0; i < totalNodes; i++) {
        const currentId = nodes[i].id ? nodes[i].id : 'undefined'
        if (isNaN(ids[currentId])) {
          ids[currentId] = 0
        }
        ids[currentId]++
      }

      Object.entries(ids).forEach(([key, value]) => {
        if (value > 1) {
          const nodes = content.querySelectorAll(`[id="${key}"]`)
          for (let i = 1; i < nodes.length; i++) {
            nodes[i].setAttribute('id', svgCanvas.getNextId())
          }
        }
      })

      // Wrap child SVGs in group elements
      const svgElements = content.querySelectorAll('svg')
      Array.prototype.forEach.call(svgElements, element => {
      // Skip if it's in a <defs>
        if (getClosest(element.parentNode, 'defs')) {
          return
        }

        svgCanvas.uniquifyElems(element)

        // Check if it already has a gsvg group
        const pa = element.parentNode
        if (pa.childNodes.length === 1 && pa.nodeName === 'g') {
          dataStorage.put(pa, 'gsvg', element)
          pa.id = pa.id || svgCanvas.getNextId()
        } else {
          svgCanvas.groupSvgElem(element)
        }
      })

      // For Firefox: Put all paint elems in defs
      if (isGecko()) {
        const svgDefs = svgCanvas.findDefs()
        const findElems = content.querySelectorAll(
          'linearGradient, radialGradient, pattern'
        )
        Array.prototype.forEach.call(findElems, ele => {
          svgDefs.appendChild(ele)
        })
      }

      // Set ref element for <use> elements

      // TODO: This should also be done if the object is re-added through "redo"
      svgCanvas.setUseData(content)

      svgCanvas.convertGradients(content)
      svgCanvas.convertDropShadowFilters(content)

      const attrs: { id: string, overflow: string, width?: number, height?: number } = {
        id: 'svgcontent',
        overflow: curConfig.show_outside_canvas ? 'visible' : 'hidden'
      }

      let percs = false
      // where the file's page starts, and the size it asks to be shown at
      const origin = { x: 0, y: 0 }
      const outSize = (dim: 'width' | 'height'): number | undefined => {
        const val = content.getAttribute(dim)
        return val && !val.trim().endsWith('%') ? convertToNum(dim, val.trim()) : undefined
      }
      const [outW, outH] = [outSize('width'), outSize('height')]
      content.removeAttribute(PAGE_SCALE_ATTR)

      // determine proper size
      if (content.getAttribute('viewBox')) {
        const viBox = content.getAttribute('viewBox')
        const vb = (viBox as string).split(/[ ,]+/)
        const [vbX, vbY, vbWidth, vbHeight] = vb.map(Number) as [number, number, number, number]
        if (Number.isFinite(vbWidth)) {
          attrs.width = vbWidth
        }
        if (Number.isFinite(vbHeight)) {
          attrs.height = vbHeight
        }
        if (vbWidth > 0 && vbHeight > 0) {
          setPageScale(content, vbWidth, vbHeight, outW, outH)
          origin.x = vbX || 0
          origin.y = vbY || 0
        }
      // handle content that doesn't have a viewBox
      } else {
        ;(['width', 'height'] as const).forEach(dim => {
        // Set to 100 if not given
          const val = content.getAttribute(dim) || '100%'
          if (String(val).slice(-1) === '%') {
          // Use user units if percentage given
            percs = true
          } else {
            attrs[dim] = convertToNum(dim, val)
          }
        })
      }

      // identify layers
      svgCanvas.identifyLayers()

      // what the file holds that nothing uses is its author's, not the editor's leftovers
      const spare = unusedDefs(content).map(el => el.id).filter(Boolean)
      if (spare.length) content.setAttribute(KEPT_DEFS_ATTR, spare.join(' '))
      else content.removeAttribute(KEPT_DEFS_ATTR)

      // the editor's page starts at 0,0, on screen and in the file it saves
      if (origin.x || origin.y) {
        const layers = Array.from(content.children).filter(el => el.classList.contains('layer'))
        shiftPage(content, layers, -origin.x, -origin.y)
      }
      if (content.hasAttribute('viewBox')) content.setAttribute('viewBox', `0 0 ${attrs.width} ${attrs.height}`)

      // Give ID for any visible layer children missing one. Skip <defs> —
      // it holds silhouette clones (e.g. a clipPath/mask's clone made by
      // clip-mask.js's setClip()/setMask()) that are deliberately left
      // id-less since nothing is meant to reference them; this pass isn't
      // meant to reach into <defs> at all.
      const chiElems = content.children
      Array.prototype.forEach.call(chiElems, chiElem => {
        if (chiElem.tagName === 'defs') return
        const visElems = chiElem.querySelectorAll(svgCanvas.getVisElems())
        Array.prototype.forEach.call(visElems, elem => {
          if (!elem.id) {
            elem.id = svgCanvas.getNextId()
          }
        })
      })

      // Percentage width/height, so let's base it on visible elements
      if (percs) {
        const bb = svgCanvas.getStrokedBBoxDefaultVisible()
        if (bb && typeof bb === 'object') {
          attrs.width = bb.width + bb.x
          attrs.height = bb.height + bb.y
        } else {
          if (attrs.width === null || attrs.width === undefined) {
            attrs.width = 100
          }
          if (attrs.height === null || attrs.height === undefined) {
            attrs.height = 100
          }
        }
      }

      // Just in case negative numbers are given or
      // result from the percs calculation
      if (!Number.isFinite(attrs.width) || (attrs.width as number) <= 0) {
        attrs.width = 100
      }
      if (!Number.isFinite(attrs.height) || (attrs.height as number) <= 0) {
        attrs.height = 100
      }

      for (const [key, value] of Object.entries(attrs)) {
        content.setAttribute(key, String(value))
      }
      svgCanvas.contentW = attrs.width as number
      svgCanvas.contentH = attrs.height as number

      // reset zoom
      svgCanvas.setZoom(1)

      svgCanvas.clearSelection()
      svgCanvas.clearData()
      svgCanvas.getSvgRoot().append(svgCanvas.selectorManager.selectorParentGroup)

      if (!preventUndo) svgCanvas.undoMgr.record('Change Source')
      // a load brings another drawing; a source edit (recorded) is the same one, changed
      else svgCanvas.call('documentReplaced')
      svgCanvas.toolDocumentReplaced?.()
      svgCanvas.call('sourcechanged', [svgCanvas.getSvgContent()])
      reportRemoved(removed)
    } catch (e) {
      error('Error setting SVG string', e, 'svg-exec')
      if (previous) restorePreviousDocument(previous)
      return false
    }

    return true
  }

  /**
 * This function imports the input SVG XML as a `<symbol>` in the `<defs>`, then adds a
 * `<use>` to the current layer.
 * @param xmlString The SVG as XML text.
 * @param preserveDimension A boolean to force to preserve initial dimension of the imported svg (force svgEdit don't apply a transformation on the imported svg)
 * @fires module:svgcanvas.SvgCanvas#event:changed
 * @returns This function returns null if the import was unsuccessful, or the element otherwise.
 * @todo
 * - properly handle if namespace is introduced by imported content (must add to svgcontent
 * and update all prefixes in the imported node)
 * - properly handle recalculating dimensions, `recalculateDimensions()` doesn't handle
 * arbitrary transform lists, but makes some assumptions about how the transform list
 * was obtained
 */
  const importSvgString = (xmlString: string, preserveDimension: boolean): null | Element => {
    const dataStorage = svgCanvas.getDataStorage()
    let ts
    let useEl
    try {
    // Get unique ID
      const uid = hashCode(xmlString)

      let useExisting = false
      // Look for symbol and make sure symbol exists in image
      const imported = svgCanvas.getImportIds(uid)
      if (imported?.symbol) {
        const parents = getParents(imported.symbol, '#svgroot')
        if (parents?.length) {
          useExisting = true
        }
      }

      let symbol
      if (useExisting) {
        symbol = (imported as ImportEntry).symbol
        ts = (imported as ImportEntry).xform
      } else {
      // convert string into XML document
        let newDoc = text2xml(xmlString)
        // an <svg> copied out of a web page has no xmlns (HTML does not need one)
        if (newDoc.documentElement.localName === 'svg' && !newDoc.documentElement.namespaceURI) {
          newDoc = text2xml(xmlString.replace(/<svg(?![-\w:])/, `<svg xmlns="${NS.SVG}"`))
        }
        // text that is not an SVG would come in as the parser's error message
        if (newDoc.getElementsByTagName('parsererror').length || newDoc.documentElement.namespaceURI !== NS.SVG) return null

        sanitizeIncoming(newDoc)

        // import new svg document into our document
        // If DOM3 adoptNode() available, use it. Otherwise fall back to DOM2 importNode()
        const svg = svgCanvas.getDOMDocument().adoptNode
          ? svgCanvas.getDOMDocument().adoptNode(newDoc.documentElement)
          : svgCanvas.getDOMDocument().importNode(newDoc.documentElement, true)

        svgCanvas.uniquifyElems(svg)
        // measured where it is rendered, before its content moves into a <symbol>
        svgCanvas.getSvgRoot().append(svg)
        foldTransformOrigins(svg)
        svg.remove()

        const innerw = convertToNum('width', (svg.getAttribute('width') as string))
        const innerh = convertToNum('height', (svg.getAttribute('height') as string))
        const innervb = svg.getAttribute('viewBox')
        // if no explicit viewbox, create one out of the width and height
        const vb = (innervb ? innervb.split(/[ ,]+/) : [0, 0, innerw, innerh]).map(Number)

        // TODO: properly handle preserveAspectRatio
        // the page's height: the content element's own is in screen pixels, and grows with the zoom
        const rawCanvash = svgCanvas.getResolution().h
        const canvash =
        Number.isFinite(rawCanvash) && rawCanvash > 0
          ? rawCanvash
          : (Number(svgCanvas.getCurConfig().dimensions?.[1]) || 100)
        // imported content should be 1/3 of the canvas on its largest dimension

        const vbWidth = vb[2]
        const vbHeight = vb[3]
        const importW = Number.isFinite(vbWidth) && vbWidth > 0 ? vbWidth : (innerw > 0 ? innerw : 100)
        const importH = Number.isFinite(vbHeight) && vbHeight > 0 ? vbHeight : (innerh > 0 ? innerh : 100)
        const safeImportW = Number.isFinite(importW) && importW > 0 ? importW : 100
        const safeImportH = Number.isFinite(importH) && importH > 0 ? importH : 100
        ts =
        safeImportH > safeImportW
          ? 'scale(' + canvash / 3 / safeImportH + ')'
          : 'scale(' + canvash / 3 / safeImportW + ')'

        // Hack to make recalculateDimensions understand how to scale
        ts = `translate(0) ${ts} translate(0)`

        symbol = svgCanvas.getDOMDocument().createElementNS(NS.SVG, 'symbol')
        const defs = svgCanvas.findDefs()

        if (isGecko()) {
        // Move all gradients into root for Firefox, workaround for this bug:
        // https://bugzilla.mozilla.org/show_bug.cgi?id=353575
        // TODO: Make this properly undo-able.
          const elements = svg.querySelectorAll(
            'linearGradient, radialGradient, pattern'
          )
          Array.prototype.forEach.call(elements, el => {
            defs.appendChild(el)
          })
        }

        while (svg.firstChild) {
          const first = svg.firstChild
          symbol.append(first)
        }
        const attrs = svg.attributes
        for (const attr of attrs) {
        // Ok for `NamedNodeMap`
          symbol.setAttribute(attr.nodeName, attr.value)
        }
        symbol.id = svgCanvas.getNextId()

        // Store data
        svgCanvas.setImportIds(uid, {
          symbol,
          xform: ts
        })

        svgCanvas.findDefs().append(symbol)
      }

      useEl = svgCanvas.getDOMDocument().createElementNS(NS.SVG, 'use')
      useEl.id = svgCanvas.getNextId()
      svgCanvas.setHref(useEl, '#' + symbol.id)
      // never into a locked layer
      ;(
        svgCanvas.getCurrentGroup() ||
      svgCanvas.getCurrentDrawing().getTargetLayerGroup() as Element
      ).append(useEl)
      svgCanvas.clearSelection()

      // A <use> with no size draws a viewBox'd symbol at the symbol's width and height, else over the whole page: the
      // scale above is for one viewBox unit per unit, and a file kept at its own size draws at that
      const viewBox = symbol.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number)
      if (viewBox) {
        const [, , vbw, vbh] = viewBox
        const sized = symbol.hasAttribute('width') && symbol.hasAttribute('height')
        if ((!preserveDimension || !sized) && vbw! > 0 && vbh! > 0) {
          svgCanvas.assignAttributes(useEl, { width: vbw!, height: vbh! })
        }
      }

      if (!preserveDimension) {
        useEl.setAttribute('transform', ts)
        svgCanvas.recalculateDimensions(useEl)
      }
      dataStorage.put(useEl, 'symbol', symbol)
      dataStorage.put(useEl, 'ref', symbol)
      svgCanvas.addToSelection([useEl])

      // TODO: Find way to add this in a recalculateDimensions-parsable way
      // if (vb[0] !== 0 || vb[1] !== 0) {
      //   ts = 'translate(' + (-vb[0]) + ',' + (-vb[1]) + ') ' + ts;
      // }
      svgCanvas.undoMgr.record('Import Image')
      svgCanvas.call('changed', [svgCanvas.getSvgContent()])
    } catch (e) {
      error('Error importing SVG string', e, 'svg-exec')
      return null
    }

    // we want to return the element so we can automatically select it
    return useEl
  }
  /**
 * Insert raw SVG child markup (e.g. `<image .../>`, `<text>...</text>`) into
 * the current group/layer as a single undoable step, and select it. Unlike
 * `setSvgString` this is an incremental edit (selection, group context, zoom
 * and the rest of the history are left alone), and unlike `importSvgString` the
 * markup is inserted as-is, not wrapped in a `<symbol>` + `<use>` or rescaled.
 * The markup goes through the same sanitizer as any loaded document.
 * @param xmlFragment One or more SVG elements, no `<svg>` wrapper.
 * @fires module:svgcanvas.SvgCanvas#event:changed
 * @returns The inserted elements, or null if the markup could
 *   not be parsed or insertion failed (nothing is changed in that case).
 */
  const insertSvgFragment = (xmlFragment: string): null | Element[] => {
    try {
      const newDoc = text2xml(
        `<svg xmlns="${NS.SVG}" xmlns:xlink="${NS.XLINK}">${xmlFragment}</svg>`
      )
      if (newDoc.getElementsByTagName('parsererror').length) {
        return null
      }
      sanitizeIncoming(newDoc)
      const wrapper = svgCanvas.getDOMDocument().adoptNode
        ? svgCanvas.getDOMDocument().adoptNode(newDoc.documentElement)
        : svgCanvas.getDOMDocument().importNode(newDoc.documentElement, true)
      svgCanvas.uniquifyElems(wrapper)

      const parent = (
        svgCanvas.getCurrentGroup() ||
        svgCanvas.getCurrentDrawing().getCurrentLayer()
      ) as Element
      const inserted = []
      for (const child of [...wrapper.children]) {
        child.id = child.id || svgCanvas.getNextId()
        parent.append(child)
        foldTransformOrigins(child)
        inserted.push(child)
      }
      if (!inserted.length) {
        return inserted
      }

      svgCanvas.clearSelection()
      svgCanvas.addToSelection(inserted)
      svgCanvas.undoMgr.record('Insert Elements')
      svgCanvas.call('changed', inserted)
      return inserted
    } catch (e) {
      error('Error inserting SVG fragment', e, 'svg-exec')
      return null
    }
  }

  /**
 * Function to run when image data is found.
 * @param result Data URL
 */
  /**
 * Converts a given image file to a data URL when possible, then runs a given callback.
 * @param src The path/URL of the image
 * @returns Resolves to a Data URL (string|false)
 */
  const embedImage = (src: string): Promise<string | false> => {
  // Todo: Remove this Promise in favor of making an async/await `Image.load` utility
    return new Promise((resolve, reject) => {
    // load in the image and once it's loaded, get the dimensions
      const imgI = new Image()
      imgI.addEventListener('load', e => {
      // create a canvas the same size as the raster image
        const cvs = document.createElement('canvas')
        cvs.width = imgI.width
        cvs.height = imgI.height
        // load the raster image into the canvas
        const cvsCtx = cvs.getContext('2d') as CanvasRenderingContext2D
        cvsCtx.drawImage(imgI, 0, 0)
        // retrieve the data: URL
        try {
          let urldata = ';svgedit_url=' + encodeURIComponent(src)
          urldata = cvs.toDataURL().replace(';base64', urldata + ';base64')
          svgCanvas.setEncodableImages(src, urldata)
        } catch (e) {
          svgCanvas.setEncodableImages(src, false)
        }
        svgCanvas.setGoodImage(src)
        resolve((svgCanvas.getEncodableImages(src) as string | false))
      })
      imgI.addEventListener('error', e => {
        reject(
          new Error(
          `error loading image: ${imgI.getAttribute('src')}`
          )
        )
      })
      imgI.setAttribute('src', src)
    })
  }

  /**
 * Utility function to convert all external image links in an SVG element to Base64 data URLs.
 * @param svgElement The SVG element to process.
 * @returns The addresses that could not be read: those images are missing from a raster of this element.
 */
  const convertImagesToBase64 = async (svgElement: SVGElement): Promise<string[]> => {
    const failed: string[] = []
    const imageElements = svgElement.querySelectorAll('image')
    await Promise.all(Array.from(imageElements).map(async img => {
      const href = img.getAttribute('xlink:href') || img.getAttribute('href')
      if (!href || href.startsWith('data:')) return
      try {
        const response = await fetch(href)
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const blob = await response.blob()
        const data = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () => resolve(reader.result as string)
          reader.onerror = () => reject(reader.error)
          reader.readAsDataURL(blob)
        })
        setHref(img, data)
      } catch (err) {
        failed.push(href)
        error('Failed to fetch image', err, 'svg-exec')
      }
    }))
    return failed
  }

  /**
 * A copy of the drawing as an export shows it: no frames, comment layers, hidden layers or editor scaffolding, the used
 * fonts and the background inside, sized to what the saved file is shown at.
 * @param opts - `crop` narrows it to one region (a frame's bounds)
 */
  const exportClone = (opts: RasterExportOptions): { clone: SVGSVGElement, width: number, height: number } => {
    const clone = drawingCopy()

    // The editor's own `se:` attributes need their prefix declared, or the serialised XML is not well formed and the
    // image fails to load. The live root only has it when the drawing came with it (a file from another tool does
    // not); the saver adds it for the same reason. As a namespace declaration, not an attribute that only looks like one:
    // beside a namespaced `se:` attribute on the root (Grayscale drawing) the serialiser would declare the prefix again.
    clone.setAttributeNS(NS.XMLNS, 'xmlns:se', NS.SE)

    purgeUnusedDefs(clone)
    // Frames mark export regions and must never appear in an exported image; previews are not the drawing.
    clone.querySelectorAll(`[data-frame], [${history.EPHEMERAL_ATTR}]`).forEach(f => f.remove())

    // Comment layers (and so tracing templates) are notes, never output; a hidden layer is not on show.
    Array.from(clone.children).forEach(child => {
      const layer = child.classList.contains('layer')
      if (child.getAttributeNS(NS.SE, 'comment') === 'true' || (layer && child.getAttribute('display') === 'none')) child.remove()
    })

    // Inline used custom fonts as base64 @font-face. The clone is rendered via an
    // <img>, which has no access to the document's fonts, so without this the
    // text would rasterize with a default font instead of the chosen one.
    embedUsedFonts(clone)

    // When a crop region (a frame's bounds) is supplied, narrow the clone's
    // viewBox to it and set an explicit intrinsic size (Firefox renders nothing
    // from an SVG <img> without width/height) so only that region is shown.
    // The size is the one the saved file is shown at (core/page-frame.ts).
    const res = svgCanvas.getResolution()
    const page = opts.crop ?? { x: 0, y: 0, w: res.w, h: res.h }
    const pageScale = getPageScale(svgCanvas.getSvgContent())
    const width = outputLength(page.w, pageScale.x)
    const height = outputLength(page.h, pageScale.y)
    clone.setAttribute('viewBox', `${page.x} ${page.y} ${page.w} ${page.h}`)
    clone.setAttribute('width', String(width))
    clone.setAttribute('height', String(height))
    for (const [name, value] of outputRootStyle(clone)) clone.style.setProperty(name, value)

    // The canvas background goes into the image as its first shape. A gradient is not a CSS colour: its element comes too.
    if (opts.includeBg && opts.bgcolor && opts.bgcolor !== 'chessboard') {
      let fill = opts.bgcolor
      let gradient: Element | null | undefined
      if (opts.bgcolor === 'gradient') {
        // The bg gradient carries a per-application id (background_gradient_N), so
        // match it by tag rather than a fixed id.
        gradient = svgCanvas.getElement('canvasBackground')?.querySelector('defs > linearGradient, defs > radialGradient')
        fill = gradient ? 'url(#export_bg_gradient)' : ''
      }
      if (fill) {
        const bg = clone.ownerDocument.createElementNS(NS.SVG, 'rect')
        for (const [name, value] of Object.entries({ x: page.x, y: page.y, width: page.w, height: page.h, fill })) {
          bg.setAttribute(name, String(value))
        }
        clone.insertBefore(bg, clone.firstChild)
        if (gradient) {
          const defs = clone.ownerDocument.createElementNS(NS.SVG, 'defs')
          const copy = gradient.cloneNode(true) as Element
          copy.id = 'export_bg_gradient'
          defs.appendChild(copy)
          clone.insertBefore(defs, bg)
        }
      }
    }
    return { clone, width, height }
  }

  /**
 * Generates an image from the SVG content: a raster one (PNG, JPEG, etc.), or a standalone SVG file.
 * @param imgType ='PNG'] - The image type to generate.
 * @param quality =1.0] - The image quality (for JPEG).
 * @param windowName ='Exported Image'] - The window name.
 * @param opts ={}] - Additional options (`includeBg`, `bgcolor`, `crop`, `scale` — size multiplier, default 1).
 * @returns Resolves to an object containing export data.
 */
  const rasterExport = (
    imgType = 'PNG',
    quality = 1.0,
    windowName = 'Exported Image',
    opts: RasterExportOptions = {}
  ): Promise<RasterExportResult> => {
    return new Promise((resolve, reject) => {
      const mimeType = imgType === 'SVG' ? 'image/svg+xml' : `image/${imgType.toLowerCase()}`
      // Remove the selection outline before serializing.
      svgCanvas.clearSelection()
      // The export is rendered by the browser, so none of the CanVG-era limits (blur, dash arrays,
      // foreignObject, canvas text) apply any more; the fields stay on the event for hosts that read them.
      const issues: string[] = []
      const issueCodes: string[] = []
      const { clone: svgClone, width, height } = exportClone(opts)

      const finish = (datauri: string, blob: Blob, svg: string): void => {
        const exportObj = {
          datauri,
          bloburl: URL.createObjectURL(blob),
          svg,
          issues,
          issueCodes,
          type: imgType,
          mimeType,
          quality,
          windowName
        }
        if (!opts.avoidEvent) {
          svgCanvas.call('exported', exportObj)
        }
        resolve(exportObj)
      }

      convertImagesToBase64(svgClone)
        .then((missing) => {
          if (missing.length) {
            issueCodes.push('exportImageMissing')
            issues.push(`Images that could not be read are missing: ${missing.join(', ')}`)
          }
          const scale = Number(opts.scale) > 0 ? Number(opts.scale) : 1
          if (imgType === 'SVG') {
            // the file stands alone: the editor's own marks on the root stay behind
            for (const name of ['id', 'x', 'y', 'overflow', PAGE_SCALE_ATTR, KEPT_DEFS_ATTR]) svgClone.removeAttribute(name)
            svgClone.setAttribute('width', String(outputLength(width, scale)))
            svgClone.setAttribute('height', String(outputLength(height, scale)))
            const svg = new XMLSerializer().serializeToString(svgClone)
            finish(`data:${mimeType};charset=utf-8,${encodeURIComponent(svg)}`, new Blob([svg], { type: mimeType }), svg)
            return
          }

          const svgData = new XMLSerializer().serializeToString(svgClone)
          const svgBlob = new Blob([svgData], {
            type: 'image/svg+xml;charset=utf-8'
          })
          const url = URL.createObjectURL(svgBlob)

          const canvas = document.createElement('canvas')
          const ctx = canvas.getContext('2d')
          if (!ctx) {
            reject(new Error('Canvas 2D context not available'))
            return
          }

          const outW = Math.max(1, Math.round(width * scale))
          const outH = Math.max(1, Math.round(height * scale))
          canvas.width = outW
          canvas.height = outH

          const img = new Image()
          img.onload = () => {
            // JPEG has no transparency: what nothing is drawn on would come out black
            if (mimeType === 'image/jpeg') {
              ctx.fillStyle = '#fff'
              ctx.fillRect(0, 0, outW, outH)
            }
            ctx.drawImage(img, 0, 0, outW, outH)
            URL.revokeObjectURL(url)

            const datauri = canvas.toDataURL(mimeType, quality)
            canvas.toBlob(
              blob => {
                if (!blob) {
                  reject(new Error(`Could not encode a ${outW} × ${outH} px image`))
                  return
                }
                // a browser that cannot write the format writes a PNG instead, which is not what was asked for
                if (blob.type !== mimeType) {
                  reject(new Error(`This browser cannot write ${imgType} images`))
                  return
                }
                finish(datauri, blob, svgData)
              },
              mimeType,
              quality
            )
          }

          img.onerror = err => {
            error('Failed to load SVG into image element:', err, 'svg-exec')
            URL.revokeObjectURL(url)
            reject(new Error('The drawing could not be rendered as an image'))
          }

          img.src = url
        })
        .catch(reject)
    })
  }

  return {
    setSvgString,
    getLoadReport: () => loadReport.map(entry => ({ ...entry })),
    importSvgString,
    insertSvgFragment,
    sanitizeIncoming,
    svgCanvasToString, // Main function to set up the SVG content for output.
    svgToString, // Sub function ran on each SVG element to convert it to a string as desired.
    embedImage, // Converts a given image file to a data URL when possibl
    rasterExport // Generates a PNG (or JPG, WEBP, SVG) Data URL based on the current image
  }
}
