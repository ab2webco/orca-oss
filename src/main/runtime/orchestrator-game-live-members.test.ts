import { afterEach, describe, expect, it } from 'vitest'
import { OrchestrationDb } from './orchestration/db'
import {
  liveMemberTerminalsOf,
  memberSessionsOf,
  namedByWorktree,
  onlyLiveSessions
} from './orchestrator-game-live-members'
import { sqliteOf } from './orchestrator-game-remote-members'

const databases: OrchestrationDb[] = []
afterEach(() => {
  for (const db of databases.splice(0)) {
    db.close()
  }
})

function memberOf(db: OrchestrationDb, runId: string, title: string, handle: string): string {
  const task = db.createTask({ spec: title, taskTitle: title, runId })
  return db.createDispatchContext(task.id, handle).id
}

describe('liveMemberTerminalsOf (ORCA-1766)', () => {
  function home() {
    const db = new OrchestrationDb(':memory:')
    databases.push(db)
    const run = db.createRun({
      objective: 'lead',
      coordinatorHandle: 'term_lead',
      coordinatorPaneKey: 'tab-1:11111111-1111-4111-8111-111111111111'
    })
    return { db, run }
  }

  it('names the terminal of each member whose dispatch is still open', () => {
    const { db, run } = home()
    memberOf(db, run.id, 'ORCA-1766', 'term_a')
    memberOf(db, run.id, 'ORCA-1770', 'term_b')

    expect(liveMemberTerminalsOf(db)).toEqual([
      { terminalHandle: 'term_a', name: 'ORCA-1766' },
      { terminalHandle: 'term_b', name: 'ORCA-1770' }
    ])
  })

  it('leaves out a member whose dispatch has ended, so its terminal is not counted', () => {
    const { db, run } = home()
    memberOf(db, run.id, 'ORCA-1766', 'term_a')
    const done = memberOf(db, run.id, 'ORCA-1770', 'term_b')
    sqliteOf(db).prepare(`UPDATE dispatch_contexts SET status = 'completed' WHERE id = ?`).run(done)

    expect(liveMemberTerminalsOf(db).map((member) => member.terminalHandle)).toEqual(['term_a'])
  })

  it('lists a terminal once, and none when nothing was dispatched', () => {
    const { db, run } = home()
    expect(liveMemberTerminalsOf(db)).toEqual([])
    memberOf(db, run.id, 'ORCA-1766', 'term_a')
    expect(liveMemberTerminalsOf(db)).toHaveLength(1)
  })
})

describe('a member launched from another machine (ORCA-1766)', () => {
  const lead = () => {
    const db = new OrchestrationDb(':memory:')
    databases.push(db)
    const run = db.createRun({
      objective: 'l',
      coordinatorHandle: 'term_l',
      coordinatorPaneKey: 'p'
    })
    return { db, run }
  }
  const attach = (db: OrchestrationDb, id: string, state: string, handle: string | null) =>
    sqliteOf(db)
      .prepare(
        `INSERT INTO remote_dispatch_attachments (dispatch_id, task_id, home_peer_fingerprint, runtime_epoch, state, terminal_handle)
         VALUES (?, ?, 'fp', 'epoch', ?, ?)`
      )
      .run(id, `task_${id}`, state, handle)

  it('lists a live host-side attachment, and leaves out an ended one or one with no terminal', () => {
    const db = new OrchestrationDb(':memory:')
    databases.push(db)
    attach(db, 'a', 'ready', 'term_remote')
    attach(db, 'b', 'stopped', 'term_stopped')
    attach(db, 'c', 'ready', null)

    expect(liveMemberTerminalsOf(db).map((m) => m.terminalHandle)).toEqual(['term_remote'])
  })

  it('names it by its worktree when the host knows one, else by its task id', () => {
    const named = namedByWorktree(
      [
        { terminalHandle: 'a', name: 'task_a', worktreeId: 'wt_1' },
        { terminalHandle: 'b', name: 'task_b', worktreeId: 'wt_missing' },
        { terminalHandle: 'c', name: 'ORCA-1', worktreeId: null }
      ],
      (id) => (id === 'wt_1' ? 'ORCA-1766 fix' : undefined)
    )
    expect(named.map((m) => m.name)).toEqual(['ORCA-1766 fix', 'task_b', 'ORCA-1'])
  })

  it('lists a terminal once when a dispatch and an attachment name it', () => {
    const { db, run } = lead()
    memberOf(db, run.id, 'ORCA-1', 'term_same')
    attach(db, 'a', 'ready', 'term_same')
    expect(liveMemberTerminalsOf(db)).toHaveLength(1)
  })

  it.each([
    ['stopped', 'accepted'],
    ['abandoned', 'accepted'],
    ['failed', 'accepted'],
    ['ready', 'released']
  ])('leaves out a member whose worker is %s at stage %s', (state, stage) => {
    const { db, run } = lead()
    const id = memberOf(db, run.id, 'ORCA-1', 'term_a')
    sqliteOf(db)
      .prepare(`INSERT INTO worker_dispatches (dispatch_id, state, stage) VALUES (?, ?, ?)`)
      .run(id, state, stage)
    expect(liveMemberTerminalsOf(db)).toEqual([])
  })

  it('leaves out a legacy Run', () => {
    const { db, run } = lead()
    memberOf(db, run.id, 'ORCA-1', 'term_a')
    sqliteOf(db).prepare(`UPDATE runs SET legacy = 1`).run()
    expect(liveMemberTerminalsOf(db)).toEqual([])
  })
})

describe('memberSessionsOf and onlyLiveSessions (ORCA-1766)', () => {
  it('maps each terminal handle to the daemon session this runtime holds it under', () => {
    const held = new Map([['pty_1', 'term_a']])
    expect(
      memberSessionsOf(
        [
          { terminalHandle: 'term_a', name: 'A' },
          { terminalHandle: 'term_unheld', name: 'B' }
        ],
        held
      )
    ).toEqual([{ sessionId: 'pty_1', name: 'A' }])
  })

  it('keeps only the sessions the daemon still runs', () => {
    const members = [
      { sessionId: 's1', name: 'A' },
      { sessionId: 's2', name: 'B' }
    ]
    expect(onlyLiveSessions(members, new Set(['s2']))).toEqual([{ sessionId: 's2', name: 'B' }])
  })
})
