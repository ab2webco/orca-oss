import type { ParsedTerminalFileLink } from './terminal-links'

// Ported from upstream Orca's terminal link parser, which reads these as VS Code does.
// Python prints `File "path", line 42`, Gradle `Build file 'path' line: 6`, other tools `"path":12:4`.
// Why the lookahead: in compact JSON (`{"src/a.ts":95,"b"`) the number is a value, not a line.
const QUOTED_LINE_SUFFIX_REGEX =
  /["'](?:(?:, line | line: )(\d+)|:(\d+)(?::(\d+))?(?=[:,]?(?:[\s;)\]}]|$)))/y
const JSON_KEY_OPEN_PREFIX_REGEX = /[{,]\s*$/
const JSON_VALUE_AFTER_NUMBER_REGEX = /^\s*[,}]/

// .NET prints `Program.cs:line 12`, bash `a.sh: line 12`, Perl `a.pl line 12`, PHP `a.php on line 12`;
// Maven's javac prints `Foo.java:[12,5]`.
const TOOL_LINE_SUFFIX_REGEX = /(?:: ?| on | )line (\d+)(?!\w)|:\[(\d+)(?:,(\d+))?\]/y

function positiveOrNull(digits: string | undefined): number | null {
  const value = Number(digits)
  return Number.isSafeInteger(value) && value > 0 ? value : null
}

function withQuotedLineSuffix(
  link: ParsedTerminalFileLink,
  lineText: string
): ParsedTerminalFileLink {
  QUOTED_LINE_SUFFIX_REGEX.lastIndex = link.endIndex
  const match = QUOTED_LINE_SUFFIX_REGEX.exec(lineText)
  const line = match ? positiveOrNull(match[1] ?? match[2]) : null
  if (!match || line === null) {
    return link
  }
  const column = positiveOrNull(match[3])
  // Why: spaced JSON (`{"src/a.ts":95, "dist/b.js":4}`) has a single `:number` after `{` or `,`, not a file line.
  if (
    match[2] !== undefined &&
    column === null &&
    JSON_KEY_OPEN_PREFIX_REGEX.test(lineText.slice(0, Math.max(0, link.startIndex - 1))) &&
    JSON_VALUE_AFTER_NUMBER_REGEX.test(lineText.slice(QUOTED_LINE_SUFFIX_REGEX.lastIndex))
  ) {
    return link
  }
  return { ...link, line, column }
}

function withToolLineSuffix(
  link: ParsedTerminalFileLink,
  lineText: string
): ParsedTerminalFileLink {
  TOOL_LINE_SUFFIX_REGEX.lastIndex = link.endIndex
  const match = TOOL_LINE_SUFFIX_REGEX.exec(lineText)
  const line = match ? positiveOrNull(match[1] ?? match[2]) : null
  if (!match || line === null) {
    return link
  }
  return { ...link, line, column: positiveOrNull(match[3]) }
}

/** Reads the line a tool prints after a path (`, line 42`, ` on line 12`, `: line 7`) when the path carries none. */
export function withTerminalLinkLineSuffix(
  link: ParsedTerminalFileLink,
  lineText: string
): ParsedTerminalFileLink {
  if (link.line !== null) {
    return link
  }
  const quoted = withQuotedLineSuffix(link, lineText)
  return quoted.line !== null ? quoted : withToolLineSuffix(link, lineText)
}
