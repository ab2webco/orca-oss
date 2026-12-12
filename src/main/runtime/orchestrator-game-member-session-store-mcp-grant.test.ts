import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { GameMemberSessionStore } from './orchestrator-game-member-session-store'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

function store(): GameMemberSessionStore {
  const dir = mkdtempSync(join(tmpdir(), 'orca-game-grant-'))
  dirs.push(dir)
  return new GameMemberSessionStore(() => dir)
}

describe("a ticket's MCP grant in the members store (ORCA-1669)", () => {
  it('writes, reads back by ticket in any case, and drops the grant', async () => {
    const members = store()
    await members.upsert('repo:1', { ticket: 'ORCA-7', runId: 'run_1', taskId: 'task_7' })
    await expect(members.mcpGrantOf('repo:1', 'ORCA-7')).resolves.toEqual({
      known: true,
      grant: null
    })

    await members.writeMcpGrant('repo:1', 'orca-7', ['plane'])
    await expect(members.mcpGrantOf('repo:1', 'ORCA-7')).resolves.toEqual({
      known: true,
      grant: ['plane']
    })

    await members.writeMcpGrant('repo:1', 'ORCA-7', null)
    await expect(members.mcpGrantOf('repo:1', 'ORCA-7')).resolves.toEqual({
      known: true,
      grant: null
    })
  })

  it('keeps a relaunch from dropping the grant, and a launch without one from keeping it', async () => {
    const members = store()
    await members.upsert('repo:1', {
      ticket: 'ORCA-7',
      runId: 'run_1',
      taskId: 'task_7',
      mcpGrant: ['plane']
    })
    await members.upsert('repo:1', { ticket: 'ORCA-7', dispatchId: 'ctx_2', lastState: 'ready' })
    expect((await members.mcpGrantOf('repo:1', 'ORCA-7')).grant).toEqual(['plane'])

    await members.upsert('repo:1', { ticket: 'ORCA-7', mcpGrant: null })
    expect((await members.mcpGrantOf('repo:1', 'ORCA-7')).grant).toBeNull()
  })

  it('refuses a ticket nobody launched, instead of keeping a grant no member would get', async () => {
    const members = store()
    await expect(members.writeMcpGrant('repo:1', 'ORCA-8', ['plane'])).rejects.toThrow(
      'No member is saved for ORCA-8 in this project'
    )
    await expect(members.mcpGrantOf('repo:1', 'ORCA-8')).resolves.toEqual({
      known: false,
      grant: null
    })
  })
})
