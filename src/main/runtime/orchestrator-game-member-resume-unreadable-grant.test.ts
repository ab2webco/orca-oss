import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { GameMemberSessionStore } from './orchestrator-game-member-session-store'
import { GameMemberResume } from './orchestrator-game-member-resume'
import type { GameMemberSession } from '../../shared/orchestrator-game-member-sessions'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

const member = (ticket: string, extra: Record<string, unknown> = {}) => ({
  ticket,
  name: `Merlin · ${ticket}`,
  runId: 'run_1',
  taskId: `task_${ticket}`,
  dispatchId: `ctx_${ticket}`,
  worktreeId: `wt-${ticket}`,
  branch: ticket.toLowerCase(),
  agent: 'claude',
  accountId: 'acct-1',
  account: 'ana@example.com',
  sessionId: `sess-${ticket}`,
  lastState: 'working',
  ...extra
})

async function setup(grant: unknown) {
  const dir = mkdtempSync(join(tmpdir(), 'orca-game-unreadable-grant-'))
  dirs.push(dir)
  const store = new GameMemberSessionStore(() => dir)
  await store.upsert('repo:a', member('ORCA-1'))
  const file = join(dir, readdirSync(dir)[0] as string)
  const saved = JSON.parse(readFileSync(file, 'utf8'))
  saved.members[0].mcpGrant = grant
  writeFileSync(file, JSON.stringify(saved))
  const resumed: GameMemberSession[] = []
  const resume = new GameMemberResume({
    store,
    statusOf: (taskId) => ({ task: 'ready', latestDispatch: 'failed', latestDispatchId: taskId }),
    worktreeOfTask: () => null,
    worktreeExists: async () => true,
    resumeSession: async (one) => {
      resumed.push(one)
      return `term-${one.ticket}`
    },
    terminalOfPane: () => null,
    runsAgent: async () => true,
    releasedDispatch: () => false
  })
  return { store, resume, resumed, file }
}

describe('a saved MCP grant this Orca cannot read (ORCA-1669)', () => {
  it.each([
    ['a list with a number in it', ['plane', 3]],
    ['21 names', Array.from({ length: 21 }, (_, i) => `server-${i}`)],
    ['a value that is no list', { only: 'plane' }]
  ])('refuses to resume a member whose grant is %s, and keeps its bytes', async (_why, grant) => {
    const { store, resume, resumed, file } = await setup(grant)

    const outcome = await resume.resume('repo:a', 'ORCA-1')

    expect(outcome).toMatchObject({ outcome: 'missing', ticket: 'ORCA-1' })
    expect((outcome as { reason: string }).reason).toContain('every server')
    expect(resumed).toEqual([])
    await expect(store.mcpGrantOf('repo:a', 'ORCA-1')).resolves.toEqual({
      known: true,
      grant: 'unreadable'
    })
    expect(JSON.parse(readFileSync(file, 'utf8')).members[0].mcpGrant).toEqual(grant)
  })

  it('still resumes a member whose grant is readable, empty, or null', async () => {
    for (const grant of [['plane'], [], null]) {
      const { resume } = await setup(grant)

      expect(await resume.resume('repo:a', 'ORCA-1')).toMatchObject({ outcome: 'resumed' })
    }
  })

  it('lets the lead replace an unreadable grant with a readable one, which then resumes', async () => {
    const { store, resume } = await setup(['plane', 3])

    await store.writeMcpGrant('repo:a', 'ORCA-1', ['plane'])

    await expect(store.mcpGrantOf('repo:a', 'ORCA-1')).resolves.toEqual({
      known: true,
      grant: ['plane']
    })
    expect(await resume.resume('repo:a', 'ORCA-1')).toMatchObject({ outcome: 'resumed' })
  })

  it('lets the lead allow every server again with null, which clears the unreadable bytes', async () => {
    const { store, file } = await setup(['plane', 3])

    await store.writeMcpGrant('repo:a', 'ORCA-1', null)

    await expect(store.mcpGrantOf('repo:a', 'ORCA-1')).resolves.toEqual({
      known: true,
      grant: null
    })
    expect(JSON.parse(readFileSync(file, 'utf8')).members[0]).not.toHaveProperty('mcpGrant')
  })
})
