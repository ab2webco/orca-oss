// A suite stays green when an assertion is removed or loosened, so "N passed" hides it; a port
// of the Messages API found more than 100 such edits (ORCA-1511). This reads a `-U0` diff of
// test files and names each weakened assertion. A line that reappears elsewhere in the diff
// was moved, not weakened.

const EXPECT = /\bexpect(?:\.soft)?\s*\(/
const MATCHER = /\.(not\.)?(to[A-Z]\w*)\s*\((\s*\))?/g
const WEAK_MATCHERS = new Set([
  'toBeDefined',
  'toBeTruthy',
  'toBeFalsy',
  'toBeGreaterThan',
  'toBeGreaterThanOrEqual',
  'toBeLessThan',
  'toBeLessThanOrEqual',
  'toHaveBeenCalled'
])
// Why only these under `.not.`: "not equal to X" accepts almost anything, while
// `.not.toHaveBeenCalled()` or `.not.toContain(x)` still pins the behaviour.
const WEAK_WHEN_NEGATED = new Set(['toBe', 'toEqual', 'toStrictEqual', 'toBeNull', 'toBeUndefined'])
const ANY_VALUE = /\bexpect\.(?:anything|any)\s*\(/
const SKIPPED = /\b(?:it|test|describe)\.(?:skip|todo|skipIf)\b|\b(?:xit|xtest|xdescribe)\s*\(/

const normalize = (line) => line.replace(/\s+/g, ' ').trim()

/** Parses `git diff -U0 --no-renames` into files with hunks of removed and added lines. */
export function parseUnifiedDiff(text) {
  const files = []
  let file = null
  let hunk = null
  for (const line of text.split('\n')) {
    if (line.startsWith('diff --git ')) {
      file = { path: '', status: 'M', hunks: [] }
      files.push(file)
      hunk = null
    } else if (file && hunk === null && line.startsWith('--- ')) {
      if (line === '--- /dev/null') {
        file.status = 'A'
      } else {
        file.path = line.slice(6).replace(/\t$/, '')
      }
    } else if (file && hunk === null && line.startsWith('+++ ')) {
      if (line === '+++ /dev/null') {
        file.status = 'D'
      } else {
        file.path = line.slice(6).replace(/\t$/, '')
      }
    } else if (file && line.startsWith('@@ ')) {
      const [, baseStart, headStart] = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line) ?? []
      hunk = { baseStart: Number(baseStart), headStart: Number(headStart), removed: [], added: [] }
      file.hunks.push(hunk)
    } else if (hunk && line.startsWith('-')) {
      hunk.removed.push(line.slice(1))
    } else if (hunk && line.startsWith('+')) {
      hunk.added.push(line.slice(1))
    }
  }
  return files
}

/** Strong matchers pin a value; weak ones accept many, as does an empty `toThrow()`. */
function matcherStrength(line) {
  let strong = 0
  let weak = 0
  for (const [, negated, name, emptyArgs] of line.matchAll(MATCHER)) {
    const isWeak = negated
      ? WEAK_WHEN_NEGATED.has(name)
      : WEAK_MATCHERS.has(name) || (name === 'toThrow' && emptyArgs)
    if (isWeak) {
      weak += 1
    } else {
      strong += 1
    }
  }
  return { strong, weak: weak + (ANY_VALUE.test(line) ? 1 : 0) }
}

function isLoosened(before, after) {
  const was = matcherStrength(before)
  const now = matcherStrength(after)
  return (
    (was.strong > 0 && now.strong === 0 && now.weak > 0) ||
    (!ANY_VALUE.test(before) && ANY_VALUE.test(after))
  )
}

/** Counts each line so a move consumes one copy, not every line that looks the same. */
function linePool(lines) {
  const pool = new Map()
  for (const line of lines) {
    const key = normalize(line)
    if (key !== '') {
      pool.set(key, (pool.get(key) ?? 0) + 1)
    }
  }
  return pool
}

function take(pool, line) {
  const key = normalize(line)
  const count = pool.get(key) ?? 0
  if (count === 0) {
    return false
  }
  pool.set(key, count - 1)
  return true
}

/** What `expect(...)` reads, so a rewrite of a different subject is not read as a loosening. */
function subjectOf(line) {
  const match = new RegExp(MATCHER.source).exec(line)
  return normalize(match ? line.slice(0, match.index) : line)
}

/** Pairs each removed expect with an added one on the same subject in the same hunk. */
function pairExpects(path, removed, replacements) {
  const loosened = []
  const unpaired = []
  const free = [...replacements]
  for (const before of removed) {
    const index = free.findIndex(({ text }) => subjectOf(text) === subjectOf(before.text))
    if (index === -1) {
      unpaired.push(before)
      continue
    }
    const [after] = free.splice(index, 1)
    if (isLoosened(before.text, after.text)) {
      loosened.push({ path, ...after, side: 'head', kind: 'loosened matcher' })
    }
  }
  return { loosened, unpaired, spare: free.length }
}

/**
 * @param {ReturnType<typeof parseUnifiedDiff>} files
 * @returns {{ findings: { path: string, line: number, side: 'base' | 'head', kind: string, text: string }[], deleted: string[] }}
 */
export function findWeakenedAssertions(files) {
  const allHunks = files.flatMap((file) => file.hunks)
  const addedPool = linePool(allHunks.flatMap((hunk) => hunk.added))
  const removedPool = linePool(allHunks.flatMap((hunk) => hunk.removed))
  const findings = []
  for (const file of files.filter((candidate) => candidate.status === 'M')) {
    const unpaired = []
    let spare = 0
    for (const hunk of file.hunks) {
      const removed = hunk.removed
        .map((text, index) => ({ text, line: hunk.baseStart + index }))
        .filter(({ text }) => EXPECT.test(text) && !take(addedPool, text))
      const added = hunk.added
        .map((text, index) => ({ text, line: hunk.headStart + index }))
        .filter(({ text }) => !take(removedPool, text))
      const paired = pairExpects(
        file.path,
        removed,
        added.filter(({ text }) => EXPECT.test(text))
      )
      findings.push(...paired.loosened)
      unpaired.push(...paired.unpaired)
      spare += paired.spare
      for (const entry of added.filter(({ text }) => SKIPPED.test(text))) {
        findings.push({ path: file.path, ...entry, side: 'head', kind: 'skipped or todo' })
      }
    }
    // Why per file: a rewrite often drops an expect in one hunk and adds its successor in
    // another, so only a file that ends with fewer expects lost one.
    for (const before of unpaired.slice(spare)) {
      findings.push({ path: file.path, ...before, side: 'base', kind: 'removed expect' })
    }
  }
  const deleted = files.filter((file) => file.status === 'D').map((file) => file.path)
  return {
    findings: findings.map((finding) => ({ ...finding, text: finding.text.trim() })),
    deleted
  }
}

export function formatWeakened({ findings, deleted }, exemption) {
  const lines = ['## Weakened assertions', '']
  if (findings.length === 0) {
    lines.push('None found in the changed test files.', '')
  } else {
    lines.push(
      exemption === null
        ? `Failed: ${findings.length} weakened assertion(s). Restore them, or add a \`Fix-proof exemption: <reason>\` line to the PR body.`
        : `Passed with ${findings.length} weakened assertion(s). Exempt: ${exemption}`,
      ''
    )
    for (const finding of findings) {
      const where = `${finding.path}:${finding.line}${finding.side === 'base' ? ' (base)' : ''}`
      lines.push(`- \`${where}\` ${finding.kind}: \`${finding.text}\``)
    }
    lines.push('')
  }
  if (deleted.length > 0) {
    lines.push(
      'Deleted test files (listed, not blocking):',
      ...deleted.map((path) => `- \`${path}\``),
      ''
    )
  }
  return lines.join('\n')
}
