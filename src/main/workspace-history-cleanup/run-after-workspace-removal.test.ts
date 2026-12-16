import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type * as OsModule from 'node:os'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

let home: string
let userData: string

vi.mock('node:os', async (importOriginal) => ({
  ...(await importOriginal<typeof OsModule>()),
  homedir: () => home
}))
vi.mock('../claude-accounts/shared-transcript-store', () => ({
  getSharedClaudeTranscriptsRoot: () => join(userData, 'claude-transcripts', 'projects')
}))
vi.mock('../codex/codex-home-paths', () => ({
  resolveOrcaManagedCodexHomePath: () => join(userData, 'codex-runtime-home', 'home')
}))

import { claudeProjectDirName } from './claude-transcripts-for-workspace'
import { deleteHistoryOfRemovedWorkspace } from './run-after-workspace-removal'

function writeClaude(path: string): string {
  const dir = join(home, '.claude', 'projects', claudeProjectDirName(path))
  mkdirSync(dir, { recursive: true })
  const file = join(dir, 's1.jsonl')
  writeFileSync(file, `${JSON.stringify({ cwd: path })}\n`)
  return file
}

const on = { deleteOrcaChatsWithWorkspace: true, deleteAgentTranscriptsWithWorkspace: true }

function storeOf(settings: object, connectionId?: string) {
  return { getSettings: () => settings, getRepo: () => ({ connectionId }) as never }
}

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'ws-home-'))
  userData = join(home, 'userData')
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

describe('deleteHistoryOfRemovedWorkspace', () => {
  it("deletes a local git workspace's transcript once its folder is gone", async () => {
    const path = join(home, 'gone-worktree')
    const file = writeClaude(path)
    deleteHistoryOfRemovedWorkspace(storeOf(on), `repo::${path}`, 'local')
    await vi.waitFor(() => expect(existsSync(file)).toBe(false))
  })

  it("reads a folder workspace's real path, without its instance suffix", async () => {
    const path = join(home, 'plain-folder')
    const file = writeClaude(path)
    const id = `repo::${path}::workspace:11111111-1111-4111-8111-111111111111`
    deleteHistoryOfRemovedWorkspace(storeOf(on), id, undefined)
    await vi.waitFor(() => expect(existsSync(file)).toBe(false))
  })

  it('keeps everything for an SSH workspace, by repo connection or by host', async () => {
    const path = join(home, 'remote-path')
    const file = writeClaude(path)
    deleteHistoryOfRemovedWorkspace(storeOf(on, 'ssh-target'), `repo::${path}`, undefined)
    deleteHistoryOfRemovedWorkspace(storeOf(on), `repo::${path}`, 'ssh:target')
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(existsSync(file)).toBe(true)
  })

  it('keeps everything while both switches are off', async () => {
    const path = join(home, 'off-path')
    const file = writeClaude(path)
    deleteHistoryOfRemovedWorkspace(storeOf({}), `repo::${path}`, 'local')
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(existsSync(file)).toBe(true)
  })
})
