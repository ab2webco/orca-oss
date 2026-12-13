export type ParsedFileLinkLocation = {
  pathText: string
  line: number | null
  column: number | null
}

export function parseFileLinkLocation(value: string): ParsedFileLinkLocation | null {
  const match = /^(.*?)(?::(\d+))?(?::(\d+))?$/.exec(value)
  const pathText = match?.[1]
  if (!pathText) {
    return null
  }
  const line = match[2] ? Number.parseInt(match[2], 10) : null
  const column = match[3] ? Number.parseInt(match[3], 10) : null
  if ((line !== null && line < 1) || (column !== null && column < 1)) {
    return null
  }
  return { pathText, line, column }
}

/** The text after `#` in `#L10`, `#L10C5`, or a `#L10-L20` / `#L10-20` / `#L10C5-L20C2` range; captures the first line and column. */
export const LINE_HASH_FRAGMENT_SOURCE = String.raw`[Ll](\d+)(?:[Cc](\d+))?(?:-[Ll]?\d+(?:[Cc]\d+)?)?`
const LINE_HASH_FRAGMENT_REGEX = new RegExp(`^#${LINE_HASH_FRAGMENT_SOURCE}$`)
/** A whole `#L10` fragment inside a longer pattern; the lookahead keeps `#L10abc` or `#L10/x` out. */
export const LINE_HASH_FRAGMENT_PATTERN = String.raw`#${LINE_HASH_FRAGMENT_SOURCE}(?![A-Za-z0-9_\\/-])`

function parsePosition(digits: string | undefined): number | null {
  const position = Number(digits)
  return Number.isSafeInteger(position) && position > 0 ? position : null
}

/** Splits a trailing `#L10` fragment off a plain path, opening a range at its first line; other `#` stay filename characters. */
export function splitPathLineHash(pathText: string): ParsedFileLinkLocation | null {
  const hashIndex = pathText.lastIndexOf('#')
  const match = hashIndex > 0 ? LINE_HASH_FRAGMENT_REGEX.exec(pathText.slice(hashIndex)) : null
  if (!match) {
    return null
  }
  const line = parsePosition(match[1])
  return {
    pathText: pathText.slice(0, hashIndex),
    line,
    column: line === null ? null : parsePosition(match[2])
  }
}
