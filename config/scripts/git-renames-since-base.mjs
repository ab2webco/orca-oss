import { execFileSync } from 'node:child_process'

/** Parses `git diff --name-status -z -M` output; a rename entry carries its score and both paths. */
export function parseRenameStatus(output) {
  const fields = output.split('\0')
  const renames = []
  for (let index = 0; index < fields.length; ) {
    const status = fields[index]
    if (!status) {
      break
    }
    if (status.startsWith('R') || status.startsWith('C')) {
      if (status.startsWith('R')) {
        renames.push({
          score: Number.parseInt(status.slice(1), 10),
          from: fields[index + 1],
          to: fields[index + 2]
        })
      }
      index += 3
    } else {
      index += 2
    }
  }
  return renames
}

// Why: a moved file is not new code; an exact move has nothing to measure, and a partial one is
// measured against its old path, so only the lines the move edited count as changed.
export function renamesSinceBase(root, base) {
  const output = execFileSync('git', ['diff', '--name-status', '-z', '-M', base, '--'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: 120_000
  })
  const exact = new Set()
  const partial = new Map()
  for (const { score, from, to } of parseRenameStatus(output)) {
    if (score === 100) {
      exact.add(to)
    } else {
      partial.set(to, from)
    }
  }
  return { exact, partial }
}
