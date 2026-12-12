// ORCA-1718 stand-in: upstream's tree-text helper; the block-size guards need the unported preview worker types.
import type { Nodes } from 'hast'

export function getMarkdownPreviewTreeText(node: Nodes, includeImageAlt = true): string {
  if (node.type === 'text') {
    return node.value
  }
  if (includeImageAlt && node.type === 'element' && node.tagName === 'img') {
    return String(node.properties.alt ?? '')
  }
  return 'children' in node
    ? node.children.map((child) => getMarkdownPreviewTreeText(child, includeImageAlt)).join('')
    : ''
}
