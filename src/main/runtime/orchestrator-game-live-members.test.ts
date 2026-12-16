import { afterEach, describe, expect, it } from 'vitest'
import { OrchestrationDb } from './orchestration/db'
import { liveMemberTerminalsOf } from './orchestrator-game-live-members'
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
