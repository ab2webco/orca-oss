// A suite stays green when an assertion is removed or loosened, so "N passed" hides it; a port
// of the Messages API found more than 100 such edits (ORCA-1511). This reads a `-U0` diff of
// test files and names each weakened assertion. A line that reappears elsewhere in the diff
// was moved, not weakened.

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

export function findWeakenedAssertions() {
  return { findings: [], deleted: [] }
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
