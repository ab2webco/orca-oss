import { clipboard } from 'electron'
import { clipboardHtmlMayHaveLinks } from '../../../shared/clipboard/clipboard-link-html'
import {
  shouldProbeClipboardPasteImage,
  type ClipboardPasteContent,
  type ReadClipboardPasteContentOptions
} from '../../../shared/clipboard/clipboard-paste-content'
import { assertClipboardTextWithinLimitWithYield } from '../../../shared/clipboard/clipboard-text'
import { readClipboardCopiedFilePaths } from './clipboard-copied-file-paths'
import { readClipboardImageSource } from './clipboard-image-source'
import { readClipboardPlainText } from './clipboard-plain-text-read'

/** The clipboard formats upstream's readers ask for, read through Electron's synchronous clipboard. */
export type ClipboardPasteReader = {
  readText: () => Promise<string>
  readHtml: () => Promise<string>
  availableFormats: () => Promise<string[]>
  readBuffer: (format: string) => Promise<Buffer>
  has: (format: string) => Promise<boolean>
}

// Why not upstream's snapshot: it reads ClipboardItem through clipboard.read(), which this Electron lacks.
export function electronClipboardPasteReader(): ClipboardPasteReader {
  return {
    readText: async () => clipboard.readText(),
    readHtml: async () => clipboard.readHTML(),
    availableFormats: async () => clipboard.availableFormats(),
    readBuffer: async (format) => clipboard.readBuffer(format),
    has: async (format) => clipboard.has(format)
  }
}

/** Upstream's one read per paste: text, copied files, link HTML and whether an image is there. */
export async function readClipboardPasteContent(
  options: ReadClipboardPasteContentOptions = {},
  textOnly = false,
  reader: ClipboardPasteReader = electronClipboardPasteReader(),
  platform: NodeJS.Platform = process.platform
): Promise<ClipboardPasteContent> {
  const text = await assertClipboardTextWithinLimitWithYield(
    await readClipboardPlainText(reader, platform),
    options
  )
  if (textOnly) {
    return { text, filePaths: [], linkHtml: '', hasImage: null }
  }
  const filePaths = options.skipFilePaths
    ? []
    : await readClipboardCopiedFilePaths(reader, platform)
  const linkHtml = options.linkHtml
    ? await reader
        .readHtml()
        .then((html) => (clipboardHtmlMayHaveLinks(html) ? html : ''))
        .catch(() => '')
    : ''
  if (!shouldProbeClipboardPasteImage(options.imageProbe, text, filePaths, platform)) {
    return { text, filePaths, linkHtml, hasImage: null }
  }
  try {
    const hasImage = (await readClipboardImageSource(reader, platform)) !== null
    return { text, filePaths, linkHtml, hasImage }
  } catch (error) {
    const imageProbeError = error instanceof Error ? error.message : String(error)
    return { text, filePaths, linkHtml, hasImage: false, imageProbeError }
  }
}
