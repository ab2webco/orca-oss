import { createRichMarkdownMarkdownExtension } from './rich-markdown-markdown-extension'
import { createRichMarkdownEditorCodec } from './rich-markdown-source-transport'

export function createIsolatedMarkdownExtensionForTests() {
  return createRichMarkdownMarkdownExtension(createRichMarkdownEditorCodec().marked)
}
