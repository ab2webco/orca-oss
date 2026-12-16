import { describe, expect, it } from 'vitest'
import type { Rollup } from 'vite'
import { stampDaemonBundleFingerprint } from '../build-plugins/daemon-bundle-fingerprint'
import { DAEMON_BUNDLE_FINGERPRINT_PLACEHOLDER as STAMP } from '../../src/main/daemon/daemon-bundle-fingerprint'

type Chunk = {
  fileName: string
  name?: string
  isEntry?: boolean
  imports?: string[]
  code: string
}

function bundleOf(chunks: Chunk[]): Rollup.OutputBundle {
  return Object.fromEntries(
    chunks.map((chunk) => [
      chunk.fileName,
      {
        type: 'chunk',
        isEntry: false,
        imports: [],
        dynamicImports: [],
        ...chunk
      } as unknown as Rollup.OutputChunk
    ])
  )
}

function build(
  daemonCode: string,
  mainCode: string
): { fingerprint: string | null; bundle: Rollup.OutputBundle } {
  const bundle = bundleOf([
    {
      fileName: 'index.js',
      name: 'index',
      isEntry: true,
      imports: ['chunks/app.js'],
      code: `x("${STAMP}")`
    },
    { fileName: 'chunks/app.js', code: mainCode },
    {
      fileName: 'daemon-entry.js',
      name: 'daemon-entry',
      isEntry: true,
      imports: ['chunks/pty.js'],
      code: `y("${STAMP}")`
    },
    { fileName: 'chunks/pty.js', code: daemonCode }
  ])
  return { fingerprint: stampDaemonBundleFingerprint(bundle), bundle }
}

const codeOf = (bundle: Rollup.OutputBundle, fileName: string) =>
  (bundle[fileName] as Rollup.OutputChunk).code

describe('stampDaemonBundleFingerprint (ORCA-1766)', () => {
  it('stamps the same hash into the app and the daemon', () => {
    const { fingerprint, bundle } = build('pty()', 'app()')
    expect(fingerprint).toMatch(/^[0-9a-f]{64}$/)
    expect(fingerprint).toHaveLength(STAMP.length)
    expect(codeOf(bundle, 'index.js')).toBe(`x("${fingerprint}")`)
    expect(codeOf(bundle, 'daemon-entry.js')).toBe(`y("${fingerprint}")`)
  })

  it('keeps the hash when only app code outside the daemon changed', () => {
    expect(build('pty()', 'app()').fingerprint).toBe(build('pty()', 'app2()').fingerprint)
  })

  it('changes the hash when a chunk the daemon loads changed', () => {
    expect(build('pty()', 'app()').fingerprint).not.toBe(build('pty2()', 'app()').fingerprint)
  })

  it('stamps nothing in a bundle without the daemon entry', () => {
    const bundle = bundleOf([{ fileName: 'index.js', name: 'index', isEntry: true, code: STAMP }])
    expect(stampDaemonBundleFingerprint(bundle)).toBeNull()
    expect(codeOf(bundle, 'index.js')).toBe(STAMP)
  })
})
