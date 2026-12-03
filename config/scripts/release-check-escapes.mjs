// Owner-found defects after a release, kept in Plane under one label, not in this public repo (ORCA-1339).
import { plainText } from './release-check-plan.mjs'
import { readAll, wait, withRetries } from './release-check-plane.mjs'

export const ESCAPE_LABEL = 'release-escape'
/** What a `Missed by:` line may name first: the check that should have caught the defect. */
export const ESCAPE_CHECKS = ['what-to-test', 'parity', 'smoke', 'e2e', 'unit', 'review', 'none']

const DONE_GROUPS = new Set(['completed', 'cancelled'])
const MISSED_BY = /^[\s>#*_-]*missed by\s*\**\s*:\s*\**\s*(.+?)\s*$/i

/** The first `Missed by: <check>: <which one>` line in `texts` (newest first), or null. */
export function missedBy(texts) {
  for (const text of texts) {
    for (const line of plainText(text).split('\n')) {
      const match = MISSED_BY.exec(line)
      if (match) {
        const kind = /^[\w-]+/.exec(match[1])?.[0].toLowerCase() ?? ''
        return { kind: ESCAPE_CHECKS.includes(kind) ? kind : null, text: match[1] }
      }
    }
  }
  return null
}

const errorLine = (error) => (error instanceof Error ? error.message.split('\n')[0] : String(error))

/**
 * Every ticket labelled `release-escape` in a project of `keys` that is open or was filed since
 * `since` (the date of ref `from`), with the check its comments say should have caught it;
 * `{ error }` when Plane does not answer.
 */
export async function readEscapes({
  runOrca,
  keys,
  from = null,
  since = null,
  concurrency = 4,
  sleep = wait
}) {
  let found
  try {
    const args = ['plane', 'search', `label = "${ESCAPE_LABEL}"`, '--json']
    found = JSON.parse(await withRetries(() => runOrca(args), sleep)).result ?? []
  } catch (error) {
    return { error: errorLine(error) }
  }
  // Why by key: the search spans every connected Plane project, and other projects reuse label names.
  const inProject = (item) => keys.length === 0 || keys.includes(item.identifier.split('-')[0])
  const sinceTime = since ? Date.parse(since) : null
  const escapes = found
    .filter((item) => inProject(item) && (item.labels ?? []).includes(ESCAPE_LABEL))
    .map((item) => ({
      id: item.identifier,
      title: item.title,
      state: item.state?.name ?? null,
      open: !DONE_GROUPS.has(item.state?.group),
      createdAt: item.createdAt
    }))
    .filter((item) => item.open || (sinceTime !== null && Date.parse(item.createdAt) >= sinceTime))
    .sort(
      (a, b) => Number(b.open) - Number(a.open) || a.id.localeCompare(b.id, 'en', { numeric: true })
    )
  const read = await readAll(
    escapes.map((item) => item.id),
    runOrca,
    concurrency,
    sleep
  )
  return {
    from,
    items: escapes.map((item) => {
      const ticket = read.get(item.id)
      return ticket.error
        ? { ...item, check: null, readError: ticket.error }
        : { ...item, check: missedBy(ticket.texts) }
    })
  }
}
