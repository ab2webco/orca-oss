import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import type { ClaudeSdkUserContent } from '../claude/claude-sdk-connection'

type SendBlock =
  | { type: 'text'; text: string }
  | { type: 'image-ref'; path?: string; url?: string; alt?: string }

const IMAGE_MEDIA_TYPES = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp'
} as const

type ContentBlock = Exclude<ClaudeSdkUserContent, string>[number]

/** A send body as the text the journal shows and the content blocks Claude receives. */
export async function claudeSendContent(
  blocks: readonly SendBlock[],
  read: (path: string) => Promise<Buffer> = readFile
): Promise<{ text: string; content: ContentBlock[] }> {
  const content: ContentBlock[] = []
  const shown: string[] = []
  for (const block of blocks) {
    if (block.type === 'text') {
      content.push({ type: 'text', text: block.text })
      shown.push(block.text)
      continue
    }
    const mediaType = block.path
      ? IMAGE_MEDIA_TYPES[extname(block.path).toLowerCase() as keyof typeof IMAGE_MEDIA_TYPES]
      : undefined
    if (!block.path || !mediaType) {
      // Why: a URL or unknown format reaches Claude as its reference, never silently dropped.
      const reference = block.path ?? block.url ?? ''
      content.push({ type: 'text', text: `[image: ${reference}]` })
      shown.push(`[image: ${block.alt ?? reference}]`)
      continue
    }
    const data = (await read(block.path)).toString('base64')
    content.push({ type: 'image', source: { type: 'base64', media_type: mediaType, data } })
    shown.push(`[image: ${block.alt ?? block.path}]`)
  }
  return { text: shown.join('\n'), content }
}
