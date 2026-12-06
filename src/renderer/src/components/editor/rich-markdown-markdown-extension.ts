import { Markdown } from '@tiptap/markdown'
import type { marked } from 'marked'

type TextEscapingManager = { escapeMarkdownSyntax: (text: string) => string }

const RichMarkdownMarkdown = Markdown.extend({
  onBeforeCreate(event) {
    this.parent?.(event)
    // Why: since 3.30 Tiptap backslash-escapes \ ` * _ [ ] ~ in every text node,
    // which rewrites authored [[...]] and [12] text on save; Orca keeps
    // ambiguous source in literal transport nodes instead.
    const manager = this.storage.manager as unknown as TextEscapingManager
    if (typeof manager.escapeMarkdownSyntax !== 'function') {
      throw new Error('Tiptap MarkdownManager no longer exposes escapeMarkdownSyntax')
    }
    manager.escapeMarkdownSyntax = (text) => text

    // Why: Tiptap leaves an empty parse as the '' string, which createDoc then
    // reads as HTML and needs a window for; fill the doc the way DOMParser would.
    const { options, schema } = this.editor
    if (
      this.editor.markdown === this.storage.manager &&
      options.contentType === 'markdown' &&
      typeof options.content === 'string'
    ) {
      options.content = schema.topNodeType.createAndFill()?.toJSON() ?? options.content
    }
  }
})

export function createRichMarkdownMarkdownExtension(markedInstance: typeof marked) {
  return RichMarkdownMarkdown.configure({
    marked: markedInstance,
    markedOptions: { gfm: true }
  })
}
