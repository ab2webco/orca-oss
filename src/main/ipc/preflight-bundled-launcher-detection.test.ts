import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { appState, onPath, detectWslCommandsOnPathMock } = vi.hoisted(() => ({
  appState: { isPackaged: true, userDataPath: '' },
  onPath: new Set<string>(),
  detectWslCommandsOnPathMock: vi.fn()
}))

vi.mock('electron', () => ({
  ipcMain: { handle: vi.fn() },
  app: {
    get isPackaged() {
      return appState.isPackaged
    },
    getPath: (name: string) => {
      if (name !== 'userData') {
        throw new Error(`unexpected app.getPath(${name})`)
      }
      return appState.userDataPath
    }
  }
}))

vi.mock('./command-path-resolver', () => ({
  isCommandOnLocalPath: async (command: string) => onPath.has(command)
}))

vi.mock('./local-agent-install-dir-detection', () => ({
  detectCommandsInInstallDirs: () => new Set<string>()
}))

vi.mock('./preflight-wsl-agent-detection', () => ({
  detectWslCommandsOnPath: detectWslCommandsOnPathMock
}))

import { detectInstalledAgents } from './preflight'

function writeExecutable(path: string): void {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, '#!/bin/sh\n', 'utf8')
  chmodSync(path, 0o755)
}

describe('Agent Teams detection with only the app’s own Orca launcher (ORCA-698)', () => {
  const originalPlatform = process.platform
  const originalResourcesPath = process.resourcesPath
  let root: string
  let resourcesPath: string

  function setPlatform(platform: NodeJS.Platform): void {
    Object.defineProperty(process, 'platform', { configurable: true, value: platform })
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'orca-698-'))
    resourcesPath = join(root, 'Resources')
    appState.isPackaged = true
    appState.userDataPath = join(root, 'userData')
    Object.defineProperty(process, 'resourcesPath', {
      configurable: true,
      writable: true,
      value: resourcesPath
    })
    onPath.clear()
    detectWslCommandsOnPathMock.mockReset()
    setPlatform('darwin')
  })

  afterEach(() => {
    setPlatform(originalPlatform)
    Object.defineProperty(process, 'resourcesPath', {
      configurable: true,
      writable: true,
      value: originalResourcesPath
    })
    rmSync(root, { recursive: true, force: true })
  })

  it('reports Agent Teams on macOS when no orca is on PATH but the bundled launcher is on disk', async () => {
    writeExecutable(join(resourcesPath, 'bin', 'orca'))
    onPath.add('claude')

    await expect(detectInstalledAgents()).resolves.toEqual(['claude', 'claude-agent-teams'])
  })

  it('reports Agent Teams in a macOS dev build from its own dev launcher', async () => {
    appState.isPackaged = false
    writeExecutable(join(appState.userDataPath, 'cli', 'bin', 'orca-dev'))
    onPath.add('claude')

    await expect(detectInstalledAgents()).resolves.toEqual(['claude', 'claude-agent-teams'])
  })

  it('still requires the claude CLI when the bundled launcher is on disk', async () => {
    writeExecutable(join(resourcesPath, 'bin', 'orca'))

    await expect(detectInstalledAgents()).resolves.toEqual([])
  })

  it('does not report Agent Teams when the bundled launcher is missing on disk', async () => {
    onPath.add('claude')

    await expect(detectInstalledAgents()).resolves.toEqual(['claude'])
  })

  it('does not count the bundled launcher on Linux, whose panes launch orca-ide from PATH', async () => {
    setPlatform('linux')
    writeExecutable(join(resourcesPath, 'bin', 'orca-ide'))
    onPath.add('claude')

    await expect(detectInstalledAgents()).resolves.toEqual(['claude'])
  })

  it('keeps Agent Teams off native Windows even with the bundled launcher on disk', async () => {
    setPlatform('win32')
    writeExecutable(join(resourcesPath, 'bin', 'orca.exe'))
    onPath.add('claude')

    await expect(detectInstalledAgents()).resolves.toEqual(['claude'])
  })

  it('does not count the host app’s launcher for a WSL runtime', async () => {
    setPlatform('win32')
    writeExecutable(join(resourcesPath, 'bin', 'orca.exe'))
    detectWslCommandsOnPathMock.mockResolvedValue(new Set(['claude']))

    await expect(detectInstalledAgents({ wslDistro: 'Ubuntu' })).resolves.toEqual(['claude'])
  })
})
