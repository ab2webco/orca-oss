import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { installManagedHooks } from './managed-hook-runtime'

const homes: string[] = []

/** A login shell whose `claude --version` prints `version`, or fails when it is null. */
async function remoteHostWithClaude(version: string | null): Promise<string> {
  const home = await mkdtemp(join(process.platform === 'win32' ? tmpdir() : '/tmp', 'orca-p4c-'))
  homes.push(home)
  const shell = join(home, 'login-shell')
  const answer = version === null ? 'exit 127' : `echo "${version} (Claude Code)"`
  await writeFile(
    shell,
    `#!/bin/sh\ncase "$2" in\n  "claude --version"*) ${answer} ;;\nesac\nexit 0\n`,
    'utf8'
  )
  await chmod(shell, 0o755)
  vi.stubEnv('HOME', home)
  vi.stubEnv('SHELL', shell)
  return home
}

async function installedEvents(home: string): Promise<string[]> {
  const settings = JSON.parse(await readFile(join(home, '.claude', 'settings.json'), 'utf8'))
  return Object.keys(settings.hooks)
}

afterEach(async () => {
  vi.unstubAllEnvs()
  await Promise.all(homes.splice(0).map((home) => rm(home, { recursive: true, force: true })))
})

// Why: the relay runs this install on the SSH host itself, so the host's own claude decides the events.
describe.runIf(process.platform !== 'win32')(
  'relay install gates Claude events on the host version',
  () => {
    it('installs PostCompact on a host whose claude is 2.1.101 or later', async () => {
      const home = await remoteHostWithClaude('2.1.220')

      await installManagedHooks({ agents: ['claude'] })

      expect(await installedEvents(home)).toContain('PostCompact')
    })

    it.each([
      ['older than 2.1.101', '2.1.100'],
      ['missing', null]
    ])('keeps the base events when the host claude is %s', async (_label, version) => {
      const home = await remoteHostWithClaude(version)

      await installManagedHooks({ agents: ['claude'] })

      const events = await installedEvents(home)
      expect(events).toContain('Stop')
      expect(events).not.toContain('PostCompact')
    })
  }
)
