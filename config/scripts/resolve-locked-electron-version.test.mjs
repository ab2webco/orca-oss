import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { resolveLockedElectronVersion } from './resolve-locked-electron-version.mjs'

const scriptPath = fileURLToPath(new URL('./resolve-locked-electron-version.mjs', import.meta.url))
const repoRoot = fileURLToPath(new URL('../../', import.meta.url))

const lockfile = (rootImporter, otherImporter = '') =>
  [
    "lockfileVersion: '9.0'",
    '',
    'importers:',
    '',
    otherImporter,
    '  .:',
    '    devDependencies:',
    ...rootImporter,
    '',
    'packages:',
    '',
    '  electron@1.0.0:',
    '    resolution: {}'
  ].join('\n')

describe('resolve-locked-electron-version', () => {
  it('reads the version the root importer locks', () => {
    const text = lockfile([
      '      electron-builder:',
      '        specifier: ^26.0.0',
      '        version: 26.0.0',
      '      electron:',
      '        specifier: ^43.8.1',
      '        version: 43.8.6'
    ])
    expect(resolveLockedElectronVersion(text)).toBe('43.8.6')
  })

  it('ignores electron locked by another importer', () => {
    const other = [
      '  mobile:',
      '    devDependencies:',
      '      electron:',
      '        specifier: ^1.0.0',
      '        version: 1.0.0',
      ''
    ].join('\n')
    const text = lockfile(
      ['      electron:', '        specifier: ^43.8.1', '        version: 43.8.6'],
      other
    )
    expect(resolveLockedElectronVersion(text)).toBe('43.8.6')
  })

  it('fails when the root importer does not lock electron', () => {
    expect(() =>
      resolveLockedElectronVersion(
        lockfile(['      vite:', '        specifier: ^7.0.0', '        version: 7.0.0'])
      )
    ).toThrow(/does not lock electron/)
  })

  it('prints the version locked in the repository lockfile, matching node_modules/electron', () => {
    const result = spawnSync(process.execPath, [scriptPath], { encoding: 'utf8' })
    expect(result.status, result.stderr).toBe(0)
    const locked = resolveLockedElectronVersion(
      readFileSync(join(repoRoot, 'pnpm-lock.yaml'), 'utf8')
    )
    expect(result.stdout.trim()).toBe(locked)
    const installed = JSON.parse(
      readFileSync(join(repoRoot, 'node_modules/electron/package.json'), 'utf8')
    )
    expect(locked).toBe(installed.version)
  })
})
