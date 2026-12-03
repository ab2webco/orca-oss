// A release's commits since the last final lab tag, with each squash subject's tickets and PR (ORCA-1339).
import { execFileSync } from 'node:child_process'

const TRAILER =
  /\s*\((?<tickets>[A-Z][A-Z0-9]*-\d+(?:\s*,\s*[A-Z][A-Z0-9]*-\d+)*)\)\s*(?:\(#(?<pr>\d+)\))?\s*$/
const PR_ONLY = /\s*\(#(?<pr>\d+)\)\s*$/
const CONVENTIONAL = /^([a-z]+)(?:\([^)]*\))?!?:\s*/

export function parseSubject(subject) {
  let rest = subject.trim()
  const trailer = TRAILER.exec(rest) ?? PR_ONLY.exec(rest)
  const tickets = trailer?.groups.tickets?.split(',').map((one) => one.trim()) ?? []
  const pr = trailer?.groups.pr ? Number(trailer.groups.pr) : null
  if (trailer) {
    rest = rest.slice(0, trailer.index)
  }
  const conventional = CONVENTIONAL.exec(rest)
  const title = conventional ? rest.slice(conventional[0].length) : rest
  return { subject, type: conventional?.[1] ?? null, title, tickets, pr }
}

const FINAL_LAB_TAG = /^v\d+\.\d+\.\d+-lab\.\d+$/

/** Newest final lab tag in `tagsNewestFirst`, skipping `exclude` (the tag being released). */
export function lastFinalTag(tagsNewestFirst, exclude = null) {
  return tagsNewestFirst.find((tag) => FINAL_LAB_TAG.test(tag) && tag !== exclude) ?? null
}

export function rangeEntries(subjects) {
  return subjects
    .filter((subject) => subject.trim() !== '' && !subject.startsWith('chore(release):'))
    .map(parseSubject)
}

export function readRange(cwd, { from, to = 'HEAD' } = {}) {
  const git = (args) => execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 1 << 26 })
  const tags = git(['tag', '--list', 'v*lab*', '--sort=-creatordate']).split('\n').filter(Boolean)
  const start = from ?? lastFinalTag(tags, to)
  if (!start) {
    throw new Error('No final lab tag to start from; pass --from <tag-or-sha>.')
  }
  const subjects = git(['log', '--no-merges', '--pretty=%s', `${start}..${to}`]).split('\n')
  return { from: start, to, entries: rangeEntries(subjects) }
}

/** Each PR whose squash commit is in `to`'s history, with the tickets its subject names. */
export function mergedPrTickets(cwd, to = 'HEAD') {
  const subjects = execFileSync('git', ['log', '--pretty=%s', to], {
    cwd,
    encoding: 'utf8',
    maxBuffer: 1 << 28
  })
  const merged = new Map()
  for (const { pr, tickets } of subjects.split('\n').map(parseSubject)) {
    if (pr !== null) {
      merged.set(pr, [...(merged.get(pr) ?? []), ...tickets])
    }
  }
  return merged
}
