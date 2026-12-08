// A rebuild deletes node-pty's build/Release for seconds; a PTY spawned then
// failed with a bare posix_spawn ENOENT that read as a shell problem (ORCA-634).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as LocalPtyUtils from '../providers/local-pty-utils'

const {
  spawnMock,
  isPwshAvailableMock,
  validateWorkingDirectoryMock,
  resolveUnixShellPathMock,
  resolveAgentForegroundProcessMock
} = vi.hoisted(() => ({
  spawnMock: vi.fn(),
  isPwshAvailableMock: vi.fn(),
  resolveUnixShellPathMock: vi.fn((shellPath: string) => shellPath),
  resolveAgentForegroundProcessMock: vi.fn(),
  validateWorkingDirectoryMock: vi.fn()
}))

vi.mock('node-pty', () => ({ spawn: spawnMock }))
vi.mock('../pwsh', () => ({ isPwshAvailable: isPwshAvailableMock }))

vi.mock('../providers/local-pty-utils', async (importOriginal) => {
  const actual = await importOriginal<typeof LocalPtyUtils>()
  return {
    ...actual,
    resolveUnixShellPath: resolveUnixShellPathMock,
    validateWorkingDirectory: validateWorkingDirectoryMock
  }
})

import { createPtySubprocess } from './pty-subprocess'
import { useDaemonPtySubprocessEnv } from './pty-subprocess-test-harness'

describe.skipIf(process.platform === 'win32')('createPtySubprocess spawn-helper ENOENT', () => {
  useDaemonPtySubprocessEnv({
    spawnMock,
    isPwshAvailableMock,
    resolveUnixShellPathMock,
    resolveAgentForegroundProcessMock,
    validateWorkingDirectoryMock
  })

  let nodePtyDir: string
  let helperPath: string
  let nodePtyError: string

  beforeEach(() => {
    nodePtyDir = mkdtempSync(join(tmpdir(), 'orca-node-pty-layout-'))
    const releaseDir = join(nodePtyDir, 'build', 'Release')
    mkdirSync(releaseDir, { recursive: true })
    helperPath = join(releaseDir, 'spawn-helper')
    writeFileSync(helperPath, '')
    nodePtyError = `node-pty: posix_spawn failed: ENOENT (errno 2, No such file or directory) - helper='${helperPath}'`
    spawnMock.mockImplementation(() => {
      throw new Error(nodePtyError)
    })
  })

  afterEach(() => {
    rmSync(nodePtyDir, { recursive: true, force: true })
  })

  function spawnSession(): void {
    createPtySubprocess({ sessionId: 'helper', cols: 80, rows: 24, env: { SHELL: '/bin/zsh' } })
  }

  it('names a removed or rebuilding native build when spawn-helper is gone', () => {
    rmSync(helperPath)

    expect(spawnSession).toThrow(
      `node-pty's spawn-helper is missing at ${helperPath}: its native build was removed or is being rebuilt`
    )
    expect(spawnSession).toThrow(nodePtyError)
  })

  it('keeps the original error when spawn-helper is still there', () => {
    expect(spawnSession).toThrow(new Error(nodePtyError))
  })
})
