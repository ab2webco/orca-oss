import { app, clipboard, nativeImage } from 'electron'
import { open } from 'node:fs/promises'
import {
  assertClipboardImageByteLengthWithinLimit,
  assertClipboardImageDimensionsWithinLimit
} from '../../../shared/clipboard/clipboard-image'
import { readRasterImageDimensions } from '../../../shared/file-preview/raster-image-dimensions'
import {
  saveClipboardImageBufferAsTempFile,
  type SaveClipboardImageAsTempFileArgs
} from '../clipboard-image-temp-file'
import { saveClipboardImageBufferInRuntime } from '../clipboard-runtime-image-upload'
import { readWindowsClipboardImageFileAsPng } from '../clipboard-windows-image-file'
import { encodeClipboardNativeImagePng } from './clipboard-image-png-encode'
import { saveGeneratedNoteImage } from './generated-note-image-admission'

/** The native clipboard's image as PNG, or null when it holds none. */
export async function readNativeClipboardImagePng(): Promise<Buffer | null> {
  const image = clipboard.readImage()
  if (!image.isEmpty()) {
    assertClipboardImageDimensionsWithinLimit(image.getSize())
    return image.toPNG()
  }
  if (process.platform !== 'win32') {
    return null
  }
  return readWindowsClipboardImageFileAsPng(
    {
      fileNameW: clipboard.readBuffer('FileNameW'),
      shellIdListArray: clipboard.readBuffer('Shell IDList Array')
    },
    {
      createImageFromBuffer: (buffer) => nativeImage.createFromBuffer(buffer),
      openFile: (filePath) => open(filePath, 'r')
    }
  )
}

/** Upstream's rule: the paste event's own picture as PNG, or null so the native clipboard is read. */
export async function pasteEventImagePng(bytes: unknown): Promise<Buffer | null> {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0) {
    return null
  }
  assertClipboardImageByteLengthWithinLimit(bytes.byteLength)
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const dimensions = readRasterImageDimensions(buffer)
  if (dimensions) {
    assertClipboardImageDimensionsWithinLimit(dimensions)
  }
  const image = nativeImage.createFromBuffer(buffer)
  if (image.isEmpty()) {
    return null
  }
  assertClipboardImageDimensionsWithinLimit(image.getSize())
  return encodeClipboardNativeImagePng(image)
}

async function saveClipboardImageBufferForTarget(
  buffer: Buffer,
  target: SaveClipboardImageAsTempFileArgs
): Promise<string> {
  assertClipboardImageByteLengthWithinLimit(buffer.byteLength)
  const runtimeEnvironmentId = target.runtimeEnvironmentId?.trim()
  // Why: structured chats here run only on this machine; a paired server's chat stores its own pastes.
  if (runtimeEnvironmentId && target.agentSessionAttachment) {
    throw new Error('Pasted images for a paired server chat are not available in this build.')
  }
  if (runtimeEnvironmentId && !target.connectionId) {
    return saveClipboardImageBufferInRuntime(app.getPath('userData'), runtimeEnvironmentId, buffer)
  }
  return saveClipboardImageBufferAsTempFile(buffer, target)
}

/** The image a save request names: a drawn notes PNG, the paste event's picture, or the clipboard's. */
export async function saveRequestedClipboardImage(
  args: SaveClipboardImageAsTempFileArgs | undefined,
  readClipboardPng: () => Promise<Buffer | null> = readNativeClipboardImagePng
): Promise<string | null> {
  const { eventImageBytes, png: notesPng, ...target } = args ?? {}
  const save = (png: Buffer): Promise<string> => saveClipboardImageBufferForTarget(png, target)
  // Notes images arrive as bytes, so the user's clipboard is never read or overwritten.
  if (notesPng !== undefined) {
    return saveGeneratedNoteImage(notesPng, save)
  }
  // The paste event's picture wins: the clipboard may hold a newer image by now.
  const png = (await pasteEventImagePng(eventImageBytes)) ?? (await readClipboardPng())
  return png ? save(png) : null
}
