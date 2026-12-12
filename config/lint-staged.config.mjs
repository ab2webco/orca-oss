import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { VERBATIM_MANIFEST_PATH, parseVerbatimManifest } from './scripts/upstream-verbatim.mjs'

// Why: our oxfmt and oxlint differ from upstream's, so formatting a listed upstream copy on commit
// would break its byte identity; check:upstream-verbatim in CI is what vouches for those files.
function verbatimPaths(root) {
  const manifest = path.join(root, VERBATIM_MANIFEST_PATH)
  return existsSync(manifest)
    ? new Set(parseVerbatimManifest(readFileSync(manifest, 'utf8')))
    : new Set()
}

export function withoutVerbatimCopies(files, root = process.cwd()) {
  const listed = verbatimPaths(root)
  return files.filter((file) => !listed.has(path.relative(root, file).split(path.sep).join('/')))
}

function commandsFor(commands) {
  return (files) => {
    const kept = withoutVerbatimCopies(files)
    if (kept.length === 0) {
      return []
    }
    const args = kept.map((file) => JSON.stringify(file)).join(' ')
    return commands.map((command) => `${command} ${args}`)
  }
}

export default {
  '*.{ts,tsx,js,jsx,mjs,mts,cts}': commandsFor([
    'oxlint',
    'oxlint --config config/oxlint-react-doctor.json',
    'oxfmt --write'
  ]),
  '*.{json,css}': commandsFor(['oxfmt --write'])
}
