import { createHash } from 'node:crypto'
import type { Plugin, Rollup } from 'vite'
import { DAEMON_BUNDLE_FINGERPRINT_PLACEHOLDER } from '../../src/main/daemon/daemon-bundle-fingerprint'

type OutputBundle = Rollup.OutputBundle
type OutputChunk = Rollup.OutputChunk

const DAEMON_ENTRY_NAME = 'daemon-entry'

/**
 * Hashes the code the daemon loads (its entry and every chunk it imports) and writes the hash
 * over the placeholder in every chunk. An update that leaves the daemon's code alone then keeps
 * the same fingerprint, so the app no longer calls the running daemon stale and asks for a
 * restart that closes every terminal (ORCA-1766). Null when the bundle has no daemon entry.
 */
export function stampDaemonBundleFingerprint(bundle: OutputBundle): string | null {
  const chunks = Object.values(bundle).filter((item): item is OutputChunk => item.type === 'chunk')
  const byFileName = new Map(chunks.map((chunk) => [chunk.fileName, chunk]))
  const entry = chunks.find((chunk) => chunk.isEntry && chunk.name === DAEMON_ENTRY_NAME)
  if (!entry) {
    return null
  }
  const graph = new Set<string>()
  const pending = [entry.fileName]
  while (pending.length > 0) {
    const fileName = pending.pop() as string
    const chunk = byFileName.get(fileName)
    if (!chunk || graph.has(fileName)) {
      continue
    }
    graph.add(fileName)
    pending.push(...chunk.imports, ...chunk.dynamicImports)
  }
  const hash = createHash('sha256')
  // Why the placeholder stays in what is hashed: the stamp must not feed back into the hash.
  for (const fileName of [...graph].sort()) {
    hash.update(fileName).update('\0').update(byFileName.get(fileName)!.code).update('\0')
  }
  const fingerprint = hash.digest('hex')
  for (const chunk of chunks) {
    if (chunk.code.includes(DAEMON_BUNDLE_FINGERPRINT_PLACEHOLDER)) {
      chunk.code = chunk.code.replaceAll(DAEMON_BUNDLE_FINGERPRINT_PLACEHOLDER, fingerprint)
    }
  }
  return fingerprint
}

export function createDaemonBundleFingerprintPlugin(): Plugin {
  return {
    name: 'orca-daemon-bundle-fingerprint',
    generateBundle(_options, bundle) {
      stampDaemonBundleFingerprint(bundle)
    }
  }
}
