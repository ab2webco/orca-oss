import { mkdirSync, mkdtempSync, existsSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AgentSessionTabInventory } from '../agent-session-adapter/agent-session-tab-inventory'
import { claudeProjectDirName } from './claude-transcripts-for-workspace'
import {
  deleteOrcaChatsForWorkspace,
  deleteWorkspaceHistory,
  pathExists,
  type WorkspaceHistoryCleanupInput
} from './delete-workspace-history'

let root: string
let claudeRoot: string
let codexRoot: string

const WS = '/work/proj/ws-a'

function claudeTranscript(workspacePath: string, id: string, cwd = workspacePath): string {
  const dir = join(claudeRoot, claudeProjectDirName(workspacePath))
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `${id}.jsonl`)
  writeFileSync(file, `${JSON.stringify({ type: 'user', cwd })}\n`)
  mkdirSync(join(dir, id, 'subagents'), { recursive: true })
  return file
}

function codexRollout(cwd: string, id: string, archived = false): string {
  const dir = join(codexRoot, archived ? 'archived_sessions' : 'sessions/2026/12/16')
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `rollout-2026-12-16T00-00-00-${id}.jsonl`)
  writeFileSync(file, `${JSON.stringify({ type: 'session_meta', payload: { cwd } })}\n{"x":1}\n`)
  return file
}

function run(overrides: Partial<WorkspaceHistoryCleanupInput> = {}, orcaChats = async () => 0) {
  return deleteWorkspaceHistory(
    {
      worktreeId: `repo::${WS}`,
      worktreePath: WS,
      onThisHost: true,
      deleteOrcaChats: true,
      deleteAgentTranscripts: true,
      ...overrides
    },
    {
      folderExists: async () => false,
      deleteOrcaChats: orcaChats,
      claudeProjectRoots: () => [claudeRoot],
      codexSessionRoots: () => [join(codexRoot, 'sessions'), join(codexRoot, 'archived_sessions')]
    }
  )
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ws-history-'))
  claudeRoot = join(root, 'claude')
  codexRoot = join(root, 'codex')
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('deleteWorkspaceHistory', () => {
  it('deletes the transcripts and rollouts of exactly that workspace, and keeps a sibling with the same prefix', async () => {
    const mine = claudeTranscript(WS, 's1')
    const prefixSibling = claudeTranscript(`${WS}b`, 's2')
    const dashSibling = claudeTranscript(`${WS}-2`, 's3')
    const child = claudeTranscript(`${WS}/sub`, 's4')
    const myRollout = codexRollout(WS, 'a')
    const myArchived = codexRollout(WS, 'b', true)
    const siblingRollout = codexRollout(`${WS}b`, 'c')
    const childRollout = codexRollout(`${WS}/sub`, 'd')

    const result = await run()

    expect(result).toEqual({
      outcome: 'deleted',
      orcaChats: 0,
      claudeTranscripts: 1,
      codexRollouts: 2
    })
    expect(existsSync(mine)).toBe(false)
    expect(existsSync(join(claudeRoot, claudeProjectDirName(WS)))).toBe(false)
    expect(existsSync(myRollout)).toBe(false)
    expect(existsSync(myArchived)).toBe(false)
    for (const kept of [prefixSibling, dashSibling, child, siblingRollout, childRollout]) {
      expect(existsSync(kept)).toBe(true)
    }
  })

  it('keeps a transcript whose cwd differs even when the folder name collides', async () => {
    // "/work/proj/ws a" and "/work/proj/ws-a" share one Claude project folder name.
    const other = claudeTranscript(WS, 'other', '/work/proj/ws a')
    const mine = claudeTranscript(WS, 'mine')
    await run()
    expect(existsSync(other)).toBe(true)
    expect(existsSync(mine)).toBe(false)
  })

  it('removes nothing for a switch that is off, and only what its own switch names', async () => {
    const claude = claudeTranscript(WS, 's1')
    const rollout = codexRollout(WS, 'a')
    expect(await run({ deleteOrcaChats: false, deleteAgentTranscripts: false })).toEqual({
      outcome: 'off'
    })
    expect(existsSync(claude) && existsSync(rollout)).toBe(true)

    const orca = await run({ deleteOrcaChats: true, deleteAgentTranscripts: false }, async () => 3)
    expect(orca).toMatchObject({ orcaChats: 3, claudeTranscripts: 0, codexRollouts: 0 })
    expect(existsSync(claude) && existsSync(rollout)).toBe(true)

    const cli = await run({ deleteOrcaChats: false }, async () => 9)
    expect(cli).toMatchObject({ orcaChats: 0, claudeTranscripts: 1, codexRollouts: 1 })
  })

  it('removes nothing for a workspace on another host', async () => {
    const claude = claudeTranscript(WS, 's1')
    const rollout = codexRollout(WS, 'a')
    expect(await run({ onThisHost: false })).toEqual({ outcome: 'not-on-this-host' })
    expect(existsSync(claude) && existsSync(rollout)).toBe(true)
  })

  it('keeps history while the folder still exists, such as a forgotten workspace or a shared folder', async () => {
    const claude = claudeTranscript(WS, 's1')
    const result = await deleteWorkspaceHistory(
      {
        worktreeId: `repo::${WS}`,
        worktreePath: root,
        onThisHost: true,
        deleteOrcaChats: true,
        deleteAgentTranscripts: true
      },
      {
        folderExists: pathExists,
        deleteOrcaChats: async () => 1,
        claudeProjectRoots: () => [claudeRoot],
        codexSessionRoots: () => []
      }
    )
    expect(result).toEqual({ outcome: 'kept-folder-exists' })
    expect(existsSync(claude)).toBe(true)
  })
})

describe('deleteOrcaChatsForWorkspace', () => {
  const record = (sessionId: string, worktreeId: string) => ({
    tabId: `tab-${sessionId}`,
    sessionId,
    worktreeId,
    worktreePath: worktreeId.split('::')[1],
    repoId: 'repo',
    agent: 'claude' as const,
    title: 'Claude',
    createdAt: 1
  })

  it('closes and forgets only the chats of that workspace id', async () => {
    const tabs = new AgentSessionTabInventory()
    tabs.add(record('a1', `repo::${WS}`))
    tabs.add(record('a2', `repo::${WS}`))
    tabs.add(record('b1', `repo::${WS}b`))
    const closed: string[] = []
    const removed = await deleteOrcaChatsForWorkspace(
      tabs,
      { close: async (id) => (closed.push(id), true) },
      `repo::${WS}`
    )
    expect(removed).toBe(2)
    expect(closed.sort()).toEqual(['a1', 'a2'])
    expect(tabs.saved().map((r) => r.sessionId)).toEqual(['b1'])
  })
})
