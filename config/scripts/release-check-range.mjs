// The commits a release adds, read from git: the range since the last final lab tag, and the
// tickets and PR each squash subject names (ORCA-1339).
import { execFileSync } from 'node:child_process'

const TRAILER =
  /\s*\(((?:[A-Z][A-Z0-9]*-\d+)(?:\s*,\s*[A-Z][A-Z0-9]*-\d+)*)\)\s*(?:\(#(\d+)\))?\s*$/
const PR_ONLY = /\s*\(#(\d+)\)\s*$/
const CONVENTIONAL = /^([a-z]+)(?:\([^)]*\))?!?:\s*/

export function parseSubject(subject) {
  let rest = subject.trim()
  let tickets = []
  let pr = null
  const trailer = TRAILER.exec(rest)
  if (trailer) {
    tickets = trailer[1].split(',').map((one) => one.trim())
    pr = trailer[2] ? Number(trailer[2]) : null
    rest = rest.slice(0, trailer.index)
  } else {
    const prOnly = PR_ONLY.exec(rest)
    if (prOnly) {
      pr = Number(prOnly[1])
      rest = rest.slice(0, prOnly.index)
    }
  }
  const conventional = CONVENTIONAL.exec(rest)
  return {
    subject,
    type: conventional ? conventional[1] : null,
    title: conventional ? rest.slice(conventional[0].length) : rest,
    tickets,
    pr
  }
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

function git(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
}

/** @returns {{ from: string, to: string, entries: ReturnType<typeof parseSubject>[] }} */
export function readRange(cwd, { from, to = 'HEAD' } = {}) {
  const start =
    from ??
    lastFinalTag(
      git(cwd, ['tag', '--list', 'v*lab*', '--sort=-creatordate']).split('\n').filter(Boolean),
      to
    )
  if (!start) {
    throw new Error('No final lab tag to start from; pass --from <tag-or-sha>.')
  }
  const subjects = git(cwd, ['log', '--no-merges', '--pretty=%s', `${start}..${to}`]).split('\n')
  return { from: start, to, entries: rangeEntries(subjects) }
}
