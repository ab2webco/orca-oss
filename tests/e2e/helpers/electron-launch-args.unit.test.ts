import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { getOrcaElectronLaunchArgs } from './electron-launch-args'

describe('getOrcaElectronLaunchArgs', () => {
  it('launches the package root that owns the compiled main entry', () => {
    const root = join('workspace', 'orca')
    const mainPath = join(root, 'out', 'main', 'index.js')

    expect(getOrcaElectronLaunchArgs(mainPath, true).at(-1)).toBe(root)
    expect(getOrcaElectronLaunchArgs(mainPath, false).at(-1)).toBe(root)
  })

  it('pins the app to English before the app path, headful or headless', () => {
    const mainPath = join('workspace', 'orca', 'out', 'main', 'index.js')

    for (const headful of [true, false]) {
      const args = getOrcaElectronLaunchArgs(mainPath, headful)
      expect(args[0]).toBe('--lang=en-US')
      expect(args.filter((arg) => arg.startsWith('--lang='))).toHaveLength(1)
    }
  })

  it('keeps a spec own --lang instead of the English default', () => {
    const mainPath = join('workspace', 'orca', 'out', 'main', 'index.js')
    const args = getOrcaElectronLaunchArgs(mainPath, true, ['--lang=es', '--enable-logging'])

    expect(args.filter((arg) => arg.startsWith('--lang='))).toEqual(['--lang=es'])
    expect(args.slice(0, 2)).toEqual(['--lang=es', '--enable-logging'])
  })
})
