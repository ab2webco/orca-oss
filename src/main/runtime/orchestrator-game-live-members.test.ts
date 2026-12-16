import { afterEach, describe, expect, it } from 'vitest'
import { OrchestrationDb } from './orchestration/db'
import {
  liveMemberTerminalsOf,
  memberSessionsOf,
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

    expect(liveMemberTerminalsOf(db)).toEqual([{ terminalHandle: 'term_remote', name: 'task_a' }])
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
