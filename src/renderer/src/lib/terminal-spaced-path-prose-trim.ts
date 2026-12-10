import { LINE_HASH_FRAGMENT_PATTERN } from '../../../shared/file-link-location'
import type { DetectedTerminalFileLinkRange } from './terminal-file-link-detection-ranges'

const EXTENSION_PREFIX_SOURCE = String.raw`\.[A-Za-z0-9_+-]+(?::\d+)?(?::\d+)?(?:${LINE_HASH_FRAGMENT_PATTERN})?(?<colon>:?)(?=\s+|$)`
const SPACED_PATH_EXTENSION_END_REGEX = new RegExp(
  String.raw`\.[A-Za-z0-9_+-]+(?::\d+)?(?::\d+)?(?:${LINE_HASH_FRAGMENT_PATTERN})?$`
)

export function hasSpacedPathExtension(text: string): boolean {
  const trimmedRange = trimSpacedPathTrailingProse({
    text,
    startIndex: 0,
    endIndex: text.length
  })
  const trimmedText = trimmedRange.text.trimEnd()
  return /\s/.test(trimmedText) && SPACED_PATH_EXTENSION_END_REGEX.test(trimmedText)
}

export function trimSpacedPathTrailingProse(
  range: DetectedTerminalFileLinkRange
): DetectedTerminalFileLinkRange {
  // Why: keep one extension-terminated path, but drop trailing prose or a
  // second unrelated path that the broad spaced-path scan also captured. A
  // line-end extension token only extends the span when the added segment is
  // path-like (contains a separator) — "v1.2 reports/result.json" extends,
  // prose like "failed to start app.py" must not be swallowed.
  let selected: string | null = null
  const extensionPrefixPattern = new RegExp(EXTENSION_PREFIX_SOURCE, 'g')
  let match: RegExpExecArray | null
  while ((match = extensionPrefixPattern.exec(range.text)) !== null) {
    // Why: bash prints `./a.sh: line 7: …`; the `:` that opens the message is not part of the path.
    const end = match.index + match[0].length - (match.groups?.colon ? 1 : 0)
    const text = range.text.slice(0, end)
    if (countPathStarts(text) > 1) {
      continue
    }
    if (
      end < range.text.length ||
      selected === null ||
      /[\\/]/.test(range.text.slice(selected.length, end))
    ) {
      selected = text
    }
  }
  if (!selected) {
    return range
  }
  return {
    text: selected,
    startIndex: range.startIndex,
    endIndex: range.startIndex + selected.length
  }
}

function countPathStarts(text: string): number {
  let count = 0
  for (const match of text.matchAll(/(?:^|\s)(?:~[\\/]|[\\/]|\.{1,2}[\\/]|[A-Za-z]:[\\/])/g)) {
    void match
    count += 1
  }
  return count
}
