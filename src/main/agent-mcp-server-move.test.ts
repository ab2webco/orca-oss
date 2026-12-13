import { describe, expect, it, vi } from 'vitest'
import type { OrcaMcpServer } from '../shared/orca-mcp-servers'

vi.mock('./claude-accounts/claude-folder-trust', () => ({ claudeConfigFilePathOf: () => '/x' }))
const remote = vi.hoisted(() => ({
  fs: {
    readFile: vi.fn(),
    copy: vi.fn(),
    writeFile: vi.fn(),
    rename: vi.fn()
  } as Record<string, ReturnType<typeof vi.fn>> | null
}))
vi.mock('./providers/ssh-filesystem-dispatch', () => ({
  getSshFilesystemProvider: () => remote.fs
}))
vi.mock('./remote-agent-trust-presets', () => ({
  readRemoteTextFile: async () => '{}',
  resolveRemoteHome: async () => '/home/remote'
}))

import {
  agentConfigFileOf,
  moveAgentMcpServers,
  type AgentConfigFile
} from './agent-mcp-server-move'

const CONFIG = JSON.stringify({
  mcpServers: {
    plane: { command: 'npx', env: { KEY: 'sk-1' } },
    pinned: { command: 'node', cwd: '/srv' },
    taken: { command: 'y' }
  }
})

function fakeFile(contents: string[]) {
  const log: string[] = []
  let written = ''
  const reads = [...contents]
  const file: AgentConfigFile = {
    path: '/home/u/.claude.json',
    read: async () => {
      log.push('read')
      return reads.length > 1 ? reads.shift()! : reads[0]
    },
    copy: async (to) => {
      log.push(`copy ${to}`)
    },
    writeAtomic: async (content) => {
      log.push('write')
      written = content
    }
  }
  return { file, log, written: () => written }
}

const storeWith = (names: string[]) => {
  const saved: unknown[] = []
  return {
    saved,
    store: {
      list: async () => names.map((name) => ({ name }) as OrcaMcpServer),
      save: async (input: unknown) => {
        saved.push(input)
        return { ok: true as const, server: input as OrcaMcpServer }
      }
    }
  }
}

describe('moveAgentMcpServers', () => {
  it('saves first, then backs the config up next to itself, then rewrites the fresh file', async () => {
    // Why a second content: the agent rewrote its config between Orca's reads.
    const fresh = JSON.stringify({ numStartups: 9, mcpServers: JSON.parse(CONFIG).mcpServers })
    const { file, log, written } = fakeFile([CONFIG, fresh])
    const { store, saved } = storeWith(['taken'])

    const result = await moveAgentMcpServers({
      agent: 'claude',
      names: ['plane', 'pinned', 'taken', 'missing'],
      file,
      store,
      now: new Date(2026, 11, 11, 9, 5, 7)
    })

    expect(result.moved).toEqual(['plane'])
    expect(result.refused.map((one) => one.name)).toEqual(['pinned', 'taken', 'missing'])
    expect(result.backup).toBe('/home/u/.claude.json.orca-backup-20261211-090507')
    expect(saved).toEqual([expect.objectContaining({ name: 'plane', env: { KEY: 'sk-1' } })])
    expect(log).toEqual(['read', `copy ${result.backup}`, 'read', 'write'])
    const after = JSON.parse(written())
    expect(after.numStartups).toBe(9)
    expect(Object.keys(after.mcpServers)).toEqual(['pinned', 'taken'])
  })

  it('touches the config not at all when nothing could move', async () => {
    const { file, log } = fakeFile([CONFIG])
    const result = await moveAgentMcpServers({
      agent: 'claude',
      names: ['pinned'],
      file,
      store: storeWith([]).store
    })
    expect(result).toMatchObject({ moved: [], backup: null })
    expect(log).toEqual(['read'])
  })
})

describe('agentConfigFileOf over SSH', () => {
  it("backs up and rewrites the host's own file through its filesystem, via a temp file", async () => {
    const file = await agentConfigFileOf('codex', 'ssh-1')
    expect(file.path).toBe('/home/remote/.codex/config.toml')
    await file.copy(`${file.path}.orca-backup-x`)
    await file.writeAtomic('new')
    expect(remote.fs!.copy).toHaveBeenCalledWith(file.path, `${file.path}.orca-backup-x`)
    const temp = remote.fs!.writeFile.mock.calls[0][0] as string
    expect(temp.startsWith(`${file.path}.`)).toBe(true)
    expect(remote.fs!.writeFile).toHaveBeenCalledWith(temp, 'new')
    expect(remote.fs!.rename).toHaveBeenCalledWith(temp, file.path)
  })

  it('refuses when the SSH host is not connected', async () => {
    const saved = remote.fs
    remote.fs = null
    await expect(agentConfigFileOf('claude', 'ssh-1')).rejects.toThrow('not connected')
    remote.fs = saved
  })
})
