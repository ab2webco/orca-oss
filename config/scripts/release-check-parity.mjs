// The parity table: what each feature's port has of its original, and what changed in a release (ORCA-1339).
import { execFileSync } from 'node:child_process'

export const PARITY_DOC = 'docs/reference/release-parity.md'

const cellsOf = (line) =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim())

const isDivider = (cells) => cells.every((cell) => /^:?-+:?$/.test(cell))

/**
 * Each `## <pair>` section's table rows: `Behaviour | Original | Port | Ticket`. A port cell
 * starts with yes, partial or no; any other value is kept as `invalid` so a test can refuse it.
 */
export function parseParity(markdown) {
  const pairs = []
  let pair = null
  let header = null
  for (const line of String(markdown ?? '').split(/\r?\n/)) {
    const heading = /^##\s+(.+?)\s*$/.exec(line)
    if (heading) {
      pair = { pair: heading[1], rows: [] }
      pairs.push(pair)
      header = null
      continue
    }
    if (!pair || !line.trim().startsWith('|')) {
      header = null
      continue
    }
    const cells = cellsOf(line)
    if (!header) {
      header = cells.map((cell) => cell.toLowerCase())
    } else if (!isDivider(cells) && header[0] === 'behaviour') {
      const [behaviour, original, port, ticket = ''] = cells
      const state = /^(yes|partial|no)\b/i.exec(port)?.[1].toLowerCase() ?? 'invalid'
      pair.rows.push({ behaviour, original, port, state, ticket })
    }
  }
  return pairs.filter((one) => one.rows.length > 0)
}

const keyOf = (pair, row) => `${pair}\u0000${row.behaviour.toLowerCase()}`

/** Rows added, or whose port cell changed, between two versions of the table. */
export function changedRows(before, after) {
  const old = new Map(before.flatMap((one) => one.rows.map((row) => [keyOf(one.pair, row), row])))
  return after.flatMap(({ pair, rows }) =>
    rows.flatMap((row) => {
      const was = old.get(keyOf(pair, row))
      if (was && was.port === row.port) {
        return []
      }
      return [{ pair, behaviour: row.behaviour, from: was?.port ?? null, to: row.port }]
    })
  )
}

/** Every gap (port partial or no) by pair, and the rows that changed in the range. */
export function parityReport({ before, after }) {
  if (after === null) {
    return null
  }
  const pairs = parseParity(after).map(({ pair, rows }) => ({
    pair,
    rows: rows.length,
    gaps: rows.filter((row) => row.state !== 'yes')
  }))
  const changed = changedRows(parseParity(before ?? ''), parseParity(after))
  return { pairs, changed }
}

/** The table at a ref, or null when that ref has none. */
export function readParityAt(cwd, ref) {
  try {
    return execFileSync('git', ['show', `${ref}:${PARITY_DOC}`], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    })
  } catch {
    return null
  }
}
