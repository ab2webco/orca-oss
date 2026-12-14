import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'

export const UPSTREAM_PIN_PATH = 'config/upstream-port/upstream-port-pin.json'
export const VERBATIM_MANIFEST_PATH = 'config/upstream-port/verbatim-paths.txt'
// Why chunk: Windows caps a command line near 32k characters, and the manifest lists thousands.
const PATHS_PER_GIT_CALL = 200
const GIT_TIMEOUT_MS = 120_000
const FETCH_TIMEOUT_MS = 300_000

function git(root, args, input) {
  return execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    input,
    maxBuffer: 256 * 1024 * 1024,
    stdio: ['pipe', 'pipe', 'pipe'],
    timeout: GIT_TIMEOUT_MS
  })
}

function chunks(items, size) {
  const out = []
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size))
  }
  return out
}

export function parseVerbatimManifest(text) {
  const paths = new Set()
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) {
      continue
    }
    const normalized = path.posix.normalize(line)
    if (path.posix.isAbsolute(normalized) || normalized.startsWith('..')) {
      throw new Error(`${VERBATIM_MANIFEST_PATH}: "${line}" must be a repo-relative path.`)
    }
    paths.add(normalized)
  }
  return [...paths]
}

export function readUpstreamPin(root) {
  const pin = JSON.parse(readFileSync(path.join(root, UPSTREAM_PIN_PATH), 'utf8'))
  if (!/^[0-9a-f]{40}$/.test(pin.commit ?? '') || !pin.repository) {
    throw new Error(`${UPSTREAM_PIN_PATH} needs a full commit id and a repository.`)
  }
  return pin
}

function hasCommit(root, commit) {
  return (
    spawnSync('git', ['cat-file', '-e', `${commit}^{tree}`], {
      cwd: root,
      timeout: GIT_TIMEOUT_MS
    }).status === 0
  )
}

// The proof reads the pinned tree from git itself, so a manifest line can never vouch for a file.
export function ensureUpstreamCommit(root, pin, { fetch = true } = {}) {
  if (hasCommit(root, pin.commit)) {
    return true
  }
  if (!fetch) {
    return false
  }
  // Why blob:none: the proof compares blob ids from trees, so blobs never need to download.
  spawnSync(
    'git',
    [
      'fetch',
      '--quiet',
      '--no-tags',
      '--depth=1',
      '--filter=blob:none',
      pin.repository,
      pin.commit
    ],
    { cwd: root, stdio: 'ignore', timeout: FETCH_TIMEOUT_MS }
  )
  return hasCommit(root, pin.commit)
}

export function upstreamBlobIds(root, commit, paths) {
  const ids = new Map()
  for (const group of chunks(paths, PATHS_PER_GIT_CALL)) {
    const out = git(root, ['ls-tree', '-r', '-z', '--full-tree', commit, '--', ...group])
    for (const entry of out.split('\0')) {
      const match = /^\d+ blob ([0-9a-f]+)\t(.+)$/s.exec(entry)
      if (match) {
        ids.set(match[2], match[1])
      }
    }
  }
  return ids
}

export function workingTreeBlobIds(root, paths) {
  const ids = new Map()
  const present = paths.filter((file) => existsSync(path.join(root, file)))
  for (const group of chunks(present, PATHS_PER_GIT_CALL)) {
    // Why with filters: on a CRLF checkout the clean filter restores the LF blob upstream stored.
    const out = git(root, ['hash-object', '--stdin-paths'], `${group.join('\n')}\n`)
    out
      .trim()
      .split(/\r?\n/)
      .forEach((id, index) => ids.set(group[index], id))
  }
  return ids
}

export function proveVerbatimPaths(root, { fetch = true } = {}) {
  const manifestFile = path.join(root, VERBATIM_MANIFEST_PATH)
  const paths = existsSync(manifestFile)
    ? parseVerbatimManifest(readFileSync(manifestFile, 'utf8'))
    : []
  /** @type {{ paths: string[], available: boolean, commit?: string, proven: Set<string>, mismatched: string[], missing: string[], notUpstream: string[] }} */
  const result = {
    paths,
    available: false,
    proven: new Set(),
    mismatched: [],
    missing: [],
    notUpstream: []
  }
  if (paths.length === 0) {
    return result
  }
  const pin = readUpstreamPin(root)
  result.commit = pin.commit
  result.available = ensureUpstreamCommit(root, pin, { fetch })
  if (!result.available) {
    return result
  }
  const upstream = upstreamBlobIds(root, pin.commit, paths)
  const local = workingTreeBlobIds(root, paths)
  for (const file of paths) {
    if (!upstream.has(file)) {
      result.notUpstream.push(file)
    } else if (!local.has(file)) {
      result.missing.push(file)
    } else if (local.get(file) !== upstream.get(file)) {
      result.mismatched.push(file)
    } else {
      result.proven.add(file)
    }
  }
  return result
}

export function main(root = process.cwd()) {
  const result = proveVerbatimPaths(root)
  if (result.paths.length === 0) {
    console.log('Upstream verbatim check: no verbatim paths listed.')
    return 0
  }
  if (!result.available) {
    console.error(
      `Upstream verbatim check could not read upstream commit ${result.commit}; fetch it and rerun.`
    )
    return 1
  }
  const problems = [
    ...result.mismatched.map(
      (file) => `${file}: differs from upstream; move the change to our own file`
    ),
    ...result.missing.map((file) => `${file}: listed but not in the working tree`),
    ...result.notUpstream.map((file) => `${file}: not in the upstream commit`)
  ]
  for (const problem of problems) {
    console.error(`::error file=${VERBATIM_MANIFEST_PATH}::${problem}`)
  }
  if (problems.length > 0) {
    console.error(
      `Upstream verbatim check failed: ${problems.length} of ${result.paths.length} path(s).`
    )
    return 1
  }
  console.log(
    `Upstream verbatim check passed: ${result.proven.size} path(s) byte-identical to ${result.commit.slice(0, 12)}.`
  )
  return 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main())
}
