import { afterEach, describe, expect, it } from 'vitest'
import { OrchestrationDb } from './db'

const LEAD_PANE = 'tab_lead:11111111-1111-4111-8111-111111111111'
const OTHER_PANE = 'tab_other:22222222-2222-4222-8222-222222222222'

const databases: OrchestrationDb[] = []

afterEach(() => {
  for (const database of databases.splice(0)) {
    database.close()
  }
})

function db(): OrchestrationDb {
  const one = new OrchestrationDb(':memory:')
  databases.push(one)
  return one
}

// Why (ORCA-1479): a retired lead's Run must stop naming it, so its members read as an earlier lead's.
describe('OrchestrationDb.unbindRetiredLeadRuns', () => {
  it("unbinds the retired lead's Run by its pane and leaves another lead's bound", () => {
    const orchestration = db()
    const mine = orchestration.createRun({
      objective: 'retired',
      coordinatorHandle: 'term_old',
      coordinatorPaneKey: LEAD_PANE
    })
    const other = orchestration.createRun({
      objective: 'live',
      coordinatorHandle: 'term_live',
      coordinatorPaneKey: OTHER_PANE
    })

    expect(orchestration.unbindRetiredLeadRuns({ paneKey: LEAD_PANE, handle: null })).toEqual([
      mine.id
    ])
    expect(orchestration.getRun(mine.id)).toMatchObject({
      coordinator_handle: null,
      coordinator_pane_key: null
    })
    expect(orchestration.getCurrentRunForPane(LEAD_PANE)).toBeUndefined()
    expect(orchestration.getRun(other.id)).toMatchObject({ coordinator_handle: 'term_live' })
  })

  it('unbinds by the handle when the roster kept no pane, and names nothing when none is bound', () => {
    const orchestration = db()
    const mine = orchestration.createRun({
      objective: 'retired',
      coordinatorHandle: 'term_old',
      coordinatorPaneKey: LEAD_PANE
    })

    expect(orchestration.unbindRetiredLeadRuns({ paneKey: null, handle: 'term_old' })).toEqual([
      mine.id
    ])
    expect(orchestration.unbindRetiredLeadRuns({ paneKey: LEAD_PANE, handle: 'term_old' })).toEqual(
      []
    )
  })
})
