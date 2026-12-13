import {
  openLocalRegularFile,
  readImageFileSignature
} from '../filesystem/local-file-io/local-regular-file-read'

/** An extensionless file's image type, read from its first bytes; undefined when it is no image. */
export async function imageMimeTypeBySignature(filePath: string): Promise<string | undefined> {
  const { handle } = await openLocalRegularFile(filePath)
  try {
    return (await readImageFileSignature(handle))?.mimeType
  } finally {
    await handle.close()
  }
}
