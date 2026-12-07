import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { advisorConfigDirOf, advisorRouterOf, readHostAdvisor } from './host-advisor'

describe('advisorConfigDirOf (ORCA-1606)', () => {
  const home = path.join(path.sep, 'home', 'me')

  it("places Advisor's folder as orca-supervisor does on each platform", () => {
    expect(advisorConfigDirOf(home, 'darwin', {})).toBe(
      path.join(home, '.config', 'orca-supervisor')
    )
    expect(advisorConfigDirOf(home, 'linux', { XDG_CONFIG_HOME: path.join(path.sep, 'xdg') })).toBe(
      path.join(path.sep, 'xdg', 'orca-supervisor')
    )
    expect(advisorConfigDirOf(home, 'win32', { APPDATA: path.join(home, 'Roaming') })).toBe(
      path.join(home, 'Roaming', 'orca-supervisor')
    )
    expect(advisorConfigDirOf(home, 'win32', {})).toBe(
      path.join(home, 'AppData', 'Roaming', 'orca-supervisor')
    )
    // Why only Linux: XDG is a Linux convention, and Jev ignores it on macOS.
    expect(advisorConfigDirOf(home, 'darwin', { XDG_CONFIG_HOME: '/xdg' })).toBe(
      path.join(home, '.config', 'orca-supervisor')
    )
    expect(advisorConfigDirOf(home, 'darwin', { ORCA_SUPERVISOR_CONFIG_DIR: '/cfg' })).toBe('/cfg')
  })
})

describe('advisorRouterOf', () => {
  it("reads the model router's switch, and on where the file says nothing it can read", () => {
    expect(advisorRouterOf('{"modules":{"model-router":"off"}}')).toBe('off')
    expect(advisorRouterOf('{"modules":{"model-router":"shadow","gate":"off"}}')).toBe('shadow')
    expect(advisorRouterOf('{"modules":{"gate":"off"}}')).toBe('active')
    expect(advisorRouterOf('{"modules":{"model-router":"measure"}}')).toBe('active')
    expect(advisorRouterOf('not json')).toBe('active')
    expect(advisorRouterOf(null)).toBe('active')
  })
})

const AGENT_HOOKS = JSON.stringify({
  hooks: {
    PreToolUse: [
      {
        matcher: 'Agent',
        hooks: [
          { type: 'command', command: 'node', args: ['/opt/jev/adapters/claude/agent-model.ts'] }
        ]
      }
    ]
  }
})

describe('readHostAdvisor', () => {
  let home: string
  beforeEach(async () => {
    home = await mkdtemp(path.join(os.tmpdir(), 'host-advisor-'))
  })
  afterEach(async () => {
    await rm(home, { recursive: true, force: true })
  })
  const install = () =>
    mkdir(path.join(home, '.claude', 'skills', 'orca-jev-mod-skills'), { recursive: true })
  const write = async (file: string, body: string) => {
    await mkdir(path.dirname(file), { recursive: true })
    await writeFile(file, body)
  }
  const modules = (body: string) => write(path.join(home, 'cfg', 'feature-modules.json'), body)
  const accountsRoot = () => path.join(home, 'userData', 'claude-accounts')
  const read = () =>
    readHostAdvisor({
      home,
      platform: 'darwin',
      env: { ORCA_SUPERVISOR_CONFIG_DIR: path.join(home, 'cfg') },
      accountsRoot: accountsRoot()
    })

  it('is nothing without its mod copy or hooks, even with its config left behind', async () => {
    await modules('{"modules":{"model-router":"off"}}')
    expect(await read()).toEqual({ installed: false, router: 'off', hooks: 'none' })
  })

  it("reads the host's own router switch with the mod and no hooks", async () => {
    await install()
    expect(await read()).toEqual({ installed: true, router: 'active', hooks: 'none' })
    await modules('{"modules":{"model-router":"off"}}')
    expect(await read()).toEqual({ installed: true, router: 'off', hooks: 'none' })
  })

  it('finds Agent hooks left in home settings with no mod copy', async () => {
    await modules('{"modules":{"model-router":"off"}}')
    await write(path.join(home, '.claude', 'settings.json'), AGENT_HOOKS)
    expect(await read()).toEqual({ installed: false, router: 'off', hooks: 'global' })
  })

  it("finds them in a managed account's settings too, and in both", async () => {
    await write(path.join(accountsRoot(), 'acct-1', 'auth', 'settings.json'), '{}')
    await write(path.join(accountsRoot(), 'acct-2', 'auth', 'settings.json'), AGENT_HOOKS)
    expect((await read()).hooks).toBe('accounts')
    await write(path.join(home, '.claude', 'settings.json'), AGENT_HOOKS)
    expect((await read()).hooks).toBe('both')
  })
})
