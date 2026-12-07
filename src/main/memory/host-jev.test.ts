import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { jevConfigDirOf, jevRouterOf, readHostJev } from './host-jev'

describe('jevConfigDirOf (ORCA-1606)', () => {
  const home = path.join(path.sep, 'home', 'me')

  it("places Jev's folder as orca-supervisor does on each platform", () => {
    expect(jevConfigDirOf(home, 'darwin', {})).toBe(path.join(home, '.config', 'orca-supervisor'))
    expect(jevConfigDirOf(home, 'linux', { XDG_CONFIG_HOME: path.join(path.sep, 'xdg') })).toBe(
      path.join(path.sep, 'xdg', 'orca-supervisor')
    )
    expect(jevConfigDirOf(home, 'win32', { APPDATA: path.join(home, 'Roaming') })).toBe(
      path.join(home, 'Roaming', 'orca-supervisor')
    )
    expect(jevConfigDirOf(home, 'win32', {})).toBe(
      path.join(home, 'AppData', 'Roaming', 'orca-supervisor')
    )
    // Why only Linux: XDG is a Linux convention, and Jev ignores it on macOS.
    expect(jevConfigDirOf(home, 'darwin', { XDG_CONFIG_HOME: '/xdg' })).toBe(
      path.join(home, '.config', 'orca-supervisor')
    )
    expect(jevConfigDirOf(home, 'darwin', { ORCA_SUPERVISOR_CONFIG_DIR: '/cfg' })).toBe('/cfg')
  })
})

describe('jevRouterOf', () => {
  it("reads the model router's switch, and on where the file says nothing it can read", () => {
    expect(jevRouterOf('{"modules":{"model-router":"off"}}')).toBe('off')
    expect(jevRouterOf('{"modules":{"model-router":"shadow","gate":"off"}}')).toBe('shadow')
    expect(jevRouterOf('{"modules":{"gate":"off"}}')).toBe('active')
    expect(jevRouterOf('{"modules":{"model-router":"measure"}}')).toBe('active')
    expect(jevRouterOf('not json')).toBe('active')
    expect(jevRouterOf(null)).toBe('active')
  })
})

describe('readHostJev', () => {
  let home: string
  beforeEach(async () => {
    home = await mkdtemp(path.join(os.tmpdir(), 'host-jev-'))
  })
  afterEach(async () => {
    await rm(home, { recursive: true, force: true })
  })
  const install = () =>
    mkdir(path.join(home, '.claude', 'skills', 'orca-jev-mod-skills'), { recursive: true })
  const modules = async (body: string) => {
    const dir = path.join(home, 'cfg')
    await mkdir(dir, { recursive: true })
    await writeFile(path.join(dir, 'feature-modules.json'), body)
  }
  const env = () => ({ ORCA_SUPERVISOR_CONFIG_DIR: path.join(home, 'cfg') })

  it("is not installed without Jev's mod copy, even with its config left behind", async () => {
    await modules('{"modules":{"model-router":"active"}}')
    expect(await readHostJev(home, 'darwin', env())).toEqual({ installed: false })
  })

  it("reads the host's own router switch once Jev's mod is installed", async () => {
    await install()
    expect(await readHostJev(home, 'darwin', env())).toEqual({ installed: true, router: 'active' })
    await modules('{"modules":{"model-router":"off"}}')
    expect(await readHostJev(home, 'darwin', env())).toEqual({ installed: true, router: 'off' })
  })
})
