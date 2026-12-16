import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { isBuiltin } from 'node:module'
import { isAbsolute, relative, resolve } from 'node:path'
import type { Plugin, Rollup } from 'vite'
import { DAEMON_BUNDLE_FINGERPRINT_PLACEHOLDER } from '../../src/main/daemon/daemon-bundle-fingerprint'

type OutputBundle = Rollup.OutputBundle
type OutputChunk = Rollup.OutputChunk
type ModuleOf = (id: string) => {
  code: string | null
  importedIds: readonly string[]
  dynamicallyImportedIds: readonly string[]
} | null

const DAEMON_ENTRY_NAME = 'daemon-entry'

/**
 * Hashes the modules the daemon runs (its entry and every module it imports, by source, plus the
 * external packages it loads) and writes the hash over the placeholder in every chunk. Chunks are
 * not hashed whole: one the daemon shares with the app also carries app-only code. An update that
 * leaves the daemon's modules alone then keeps the fingerprint, so the app no longer calls the
 * running daemon stale and asks for a restart that closes every terminal (ORCA-1766).
 * Null, with nothing stamped, when the bundle has no daemon entry or an external package cannot be
 * fingerprinted: the app then compares app versions, as before, instead of trusting a hash that
 * misses a package.
 */
export function stampDaemonBundleFingerprint(
  bundle: OutputBundle,
  moduleOf: ModuleOf,
  externalOf: (id: string) => string | null = (id) => id,
  root = process.cwd()
): string | null {
  const chunks = Object.values(bundle).filter((item): item is OutputChunk => item.type === 'chunk')
  const entry = chunks.find((chunk) => chunk.isEntry && chunk.name === DAEMON_ENTRY_NAME)
  if (!entry?.facadeModuleId) {
    return null
  }
  const parts = new Map<string, string>()
  const pending = [entry.facadeModuleId]
  while (pending.length > 0) {
    const id = pending.pop() as string
    if (parts.has(id)) {
      continue
    }
    const module = moduleOf(id)
    const external = module?.code == null ? externalOf(id) : null
    if (module?.code == null && external === null) {
      return null
    }
    parts.set(id, module?.code == null ? `external:${external}` : module.code)
    if (module) {
      pending.push(...module.importedIds, ...module.dynamicallyImportedIds)
    }
  }
  const hash = createHash('sha256')
  const named = [...parts].map(([id, part]) => [
    isAbsolute(id) ? relative(root, id).replaceAll('\\', '/') : id,
    part
  ])
  for (const [name, part] of named.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    hash.update(name).update('\0').update(part).update('\0')
  }
  const fingerprint = hash.digest('hex')
  for (const chunk of chunks) {
    if (chunk.code.includes(DAEMON_BUNDLE_FINGERPRINT_PLACEHOLDER)) {
      chunk.code = chunk.code.replaceAll(DAEMON_BUNDLE_FINGERPRINT_PLACEHOLDER, fingerprint)
    }
  }
  return fingerprint
}

/**
 * An external package the daemon loads, by installed version and pnpm patch (node-pty). Null when
 * its version or patch cannot be read, so the build stamps nothing rather than a hash that ignores it.
 */
export function externalPackageFingerprint(id: string, root: string): string | null {
  if (isBuiltin(id) || id.startsWith('.') || isAbsolute(id)) {
    return id
  }
  const name = id.startsWith('@') ? id.split('/').slice(0, 2).join('/') : id.split('/')[0]
  try {
    const { version } = JSON.parse(
      readFileSync(resolve(root, 'node_modules', name, 'package.json'), 'utf8')
    ) as { version?: string }
    if (!version) {
      return null
    }
    const manifest = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as {
      pnpm?: { patchedDependencies?: Record<string, string> }
    }
    const patch = manifest.pnpm?.patchedDependencies?.[`${name}@${version}`]
    const patchHash = patch
      ? createHash('sha256')
          .update(readFileSync(resolve(root, patch)))
          .digest('hex')
      : ''
    return `${id}@${version}#${patchHash}`
  } catch {
    return null
  }
}

export function createDaemonBundleFingerprintPlugin(): Plugin {
  return {
    name: 'orca-daemon-bundle-fingerprint',
    generateBundle(_options, bundle) {
      const root = process.cwd()
      stampDaemonBundleFingerprint(
        bundle,
        (id) => this.getModuleInfo(id),
        (id) => externalPackageFingerprint(id, root),
        root
      )
    }
  }
}
