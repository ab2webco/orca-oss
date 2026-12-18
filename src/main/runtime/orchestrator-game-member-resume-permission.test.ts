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

const TICKET = 'ORCA-1-REVIEW'

async function setup(permission: unknown, sessionId: string | null = 'sess-1') {
  const dir = mkdtempSync(join(tmpdir(), 'orca-game-member-permission-'))
  dirs.push(dir)
  const store = new GameMemberSessionStore(() => dir)
  await store.upsert('repo:a', {
    ticket: TICKET,
    name: `Merlin · ${TICKET}`,
    runId: 'run_1',
    taskId: 'task_1',
    dispatchId: 'ctx_1',
    worktreeId: 'wt-1',
    branch: 'orca-1-review',
    agent: 'claude',
    accountId: 'acct-1',
    account: 'ana@example.com',
    sessionId,
    lastState: 'working'
  })
  const file = join(dir, readdirSync(dir)[0] as string)
  const saved = JSON.parse(readFileSync(file, 'utf8'))
  saved.members[0].permission = permission
  writeFileSync(file, JSON.stringify(saved))
  const resumed: GameMemberSession[] = []
  const resume = new GameMemberResume({
    store,
    statusOf: () => ({ task: 'ready', latestDispatch: 'failed', latestDispatchId: 'ctx_1' }),
    worktreeOfTask: () => null,
    worktreeExists: async () => true,
    resumeSession: async (one) => {
      resumed.push(one)
      return 'term-1'
    },
    terminalOfPane: () => null,
    runsAgent: async () => true,
    releasedDispatch: () => false
  })
  return { resume, resumed }
}

describe('a resumed member keeps its saved permission (ORCA-1670)', () => {
  it('reopens its conversation with the permission, and names it on the target', async () => {
    const { resume, resumed } = await setup('no-push')

    const outcome = await resume.resume('repo:a', TICKET)

    expect(resumed.map((one) => one.permission)).toEqual(['no-push'])
    expect(outcome).toMatchObject({ outcome: 'resumed', member: { permission: 'no-push' } })
  })

  it('relaunches a member with no conversation with the permission', async () => {
    const { resume } = await setup('no-push', null)

    expect(await resume.resume('repo:a', TICKET)).toMatchObject({
      outcome: 'relaunch',
      member: { permission: 'no-push' }
    })
  })

  it('refuses to resume a member whose saved permission it cannot read', async () => {
    const { resume, resumed } = await setup('read-only')

    const outcome = await resume.resume('repo:a', TICKET)

    expect(outcome).toMatchObject({ outcome: 'missing', ticket: TICKET })
    expect((outcome as { reason: string }).reason).toContain('push and merge')
    expect(resumed).toEqual([])
  })
})
