import { describe, expect, it } from 'vitest'
import type { Rollup } from 'vite'
import { stampDaemonBundleFingerprint } from '../build-plugins/daemon-bundle-fingerprint'
import { DAEMON_BUNDLE_FINGERPRINT_PLACEHOLDER as STAMP } from '../../src/main/daemon/daemon-bundle-fingerprint'

const ROOT = '/repo'
type Modules = Record<string, { code: string | null; imports?: string[] }>

/**
 * The app and the daemon share one chunk, as in a real build: it holds the daemon's pty module and
 * an app-only module side by side, so its code changes whenever that app module does.
 */
function build(modules: Modules, root = ROOT) {
  const at = (id: string) => `${root}/${id}`
  const chunk = (fileName: string, code: string, extra: object = {}) =>
    ({
      type: 'chunk',
      fileName,
      isEntry: false,
      imports: [],
      dynamicImports: [],
      code,
      ...extra
    }) as unknown as Rollup.OutputChunk
  const bundle: Rollup.OutputBundle = {
    'index.js': chunk('index.js', `x("${STAMP}")`, { isEntry: true, name: 'index' }),
    'daemon-entry.js': chunk('daemon-entry.js', `y("${STAMP}")`, {
      isEntry: true,
      name: 'daemon-entry',
      facadeModuleId: at('src/daemon-entry.ts'),
      imports: ['chunks/shared.js']
    }),
    'chunks/shared.js': chunk(
      'chunks/shared.js',
      [modules['src/pty.ts']?.code, modules['src/app-capabilities.ts']?.code].join('\n')
    )
  }
  const moduleOf = (id: string) => {
    const module = modules[id.slice(root.length + 1)]
    return module
      ? {
          code: module.code,
          importedIds: (module.imports ?? []).map((name) =>
            name.startsWith('src/') ? at(name) : name
          ),
          dynamicallyImportedIds: []
        }
      : null
  }
  const fingerprint = stampDaemonBundleFingerprint(bundle, moduleOf, (id) => id, root)
  return { fingerprint, bundle }
}

const daemonModules = (pty = 'spawnPty()', app = 'export const CAPS = 1'): Modules => ({
  'src/daemon-entry.ts': { code: 'main()', imports: ['src/pty.ts', 'node-pty'] },
  'src/pty.ts': { code: pty },
  'src/app-capabilities.ts': { code: app }
})

const codeOf = (bundle: Rollup.OutputBundle, fileName: string) =>
  (bundle[fileName] as Rollup.OutputChunk).code

describe('stampDaemonBundleFingerprint (ORCA-1766)', () => {
  it('stamps the same hash into the app and the daemon', () => {
    const { fingerprint, bundle } = build(daemonModules())
    expect(fingerprint).toMatch(/^[0-9a-f]{64}$/)
    expect(fingerprint).toHaveLength(STAMP.length)
    expect(codeOf(bundle, 'index.js')).toBe(`x("${fingerprint}")`)
    expect(codeOf(bundle, 'daemon-entry.js')).toBe(`y("${fingerprint}")`)
  })

  it('keeps the hash when only app code in a chunk shared with the daemon changed', () => {
    const before = build(daemonModules('spawnPty()', 'export const CAPS = 1'))
    const after = build(daemonModules('spawnPty()', 'export const CAPS = 2'))
    expect(codeOf(before.bundle, 'chunks/shared.js')).not.toBe(
      codeOf(after.bundle, 'chunks/shared.js')
    )
    expect(after.fingerprint).toBe(before.fingerprint)
  })

  it('changes the hash when a module the daemon runs changed', () => {
    expect(build(daemonModules('spawnPty(2)')).fingerprint).not.toBe(
      build(daemonModules()).fingerprint
    )
  })

  it('changes the hash when an external package the daemon loads changed', () => {
    const bundleOf = (ptyVersion: string) => {
      const modules = daemonModules()
      const at = (id: string) => `${ROOT}/${id}`
      const bundle = {
        'daemon-entry.js': {
          type: 'chunk',
          fileName: 'daemon-entry.js',
          isEntry: true,
          name: 'daemon-entry',
          facadeModuleId: at('src/daemon-entry.ts'),
          code: ''
        }
      } as unknown as Rollup.OutputBundle
      return stampDaemonBundleFingerprint(
        bundle,
        (id) => {
          const module = modules[id.slice(ROOT.length + 1)]
          return module
            ? {
                code: module.code,
                importedIds: (module.imports ?? []).map((n) => (n.startsWith('src/') ? at(n) : n)),
                dynamicallyImportedIds: []
              }
            : null
        },
        (id) => (id === 'node-pty' ? `node-pty@${ptyVersion}` : id),
        ROOT
      )
    }
    expect(bundleOf('1.1.0')).not.toBe(bundleOf('1.2.0'))
  })

  it('gives the same hash for the same source built from another checkout', () => {
    expect(build(daemonModules(), '/elsewhere/checkout').fingerprint).toBe(
      build(daemonModules()).fingerprint
    )
  })

  it('stamps nothing in a bundle without the daemon entry', () => {
    const bundle = {
      'index.js': { type: 'chunk', fileName: 'index.js', isEntry: true, name: 'index', code: STAMP }
    } as unknown as Rollup.OutputBundle
    expect(stampDaemonBundleFingerprint(bundle, () => null)).toBeNull()
    expect(codeOf(bundle, 'index.js')).toBe(STAMP)
  })
})
