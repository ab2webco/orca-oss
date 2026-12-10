import { afterEach, describe, expect, it, vi } from 'vitest'
import { OrchestrationDb } from './db'
import { Coordinator, type CoordinatorRuntime } from './coordinator'
import { openDecisionGateFromMessage } from './coordinator-decision-gates'
import { SUCCESS_ENVELOPE } from './worker-done-envelope-fixture'

const WORKER = 'term_a'

function createRuntime(): CoordinatorRuntime {
  return {
    async sendTerminalAgentPrompt(handle: string) {
      return { handle, accepted: true, bytesWritten: 0 }
    },
    async listTerminals() {
      return { terminals: [{ handle: WORKER, worktreeId: 'wt1', connected: true, writable: true }] }
    },
    async createTerminal() {
      throw new Error('no new terminals in this test')
    },
    async waitForTerminal(handle: string) {
      return { handle, condition: 'exit' }
    },
    async probeWorktreeDrift() {
      return null
    }
  }
}

type Malformed = {
  label: string
  type: 'decision_gate' | 'escalation'
  payload: (taskId: string, dispatchId: string) => string
  warning: RegExp
}

const MALFORMED: Malformed[] = [
  {
    label: 'a null decision_gate payload',
    type: 'decision_gate',
    payload: () => 'null',
    warning: /^Warning: decision_gate payload needs/
  },
  {
    label: 'a decision_gate with a numeric taskId',
    type: 'decision_gate',
    payload: (_taskId, dispatchId) => JSON.stringify({ taskId: 42, dispatchId, question: 'q' }),
    warning: /^Warning: decision_gate payload needs/
  },
  {
    label: 'a decision_gate with an object question',
    type: 'decision_gate',
    payload: (taskId, dispatchId) =>
      JSON.stringify({ taskId, dispatchId, question: { text: 'q' } }),
    warning: /^Warning: decision_gate payload needs/
  },
  {
    label: 'a decision_gate with a numeric dispatchId',
    type: 'decision_gate',
    payload: (taskId) => JSON.stringify({ taskId, dispatchId: 7, question: 'q' }),
    warning: /^Warning: decision_gate payload needs/
  },
  {
    label: 'a decision_gate for a task that does not exist',
    type: 'decision_gate',
    payload: (_taskId, dispatchId) =>
      JSON.stringify({ taskId: 'task_gone', dispatchId, question: 'q' }),
    warning: /^Rejected decision gate from term_a: Task task_gone does not exist/
  },
  {
    label: 'a null escalation payload',
    type: 'escalation',
    payload: () => 'null',
    warning: /^Warning: escalation from term_a has a payload that is not a JSON object/
  },
  {
    label: 'an escalation with an object taskId',
    type: 'escalation',
    payload: (_taskId, dispatchId) => JSON.stringify({ taskId: { id: 1 }, dispatchId }),
    warning: /^Warning: escalation from term_a needs a string taskId/
  },
  {
    label: 'an escalation with a numeric dispatchId',
    type: 'escalation',
    payload: (taskId) => JSON.stringify({ taskId, dispatchId: 7 }),
    warning: /^Warning: escalation from term_a needs a string taskId/
  }
]

describe('Coordinator with a malformed decision_gate or escalation (ORCA-1682)', () => {
  let db: OrchestrationDb | undefined

  afterEach(() => {
    db?.close()
    db = undefined
  })

  it.each(MALFORMED)('logs and ignores $label, and the run still completes', async (c) => {
    db = new OrchestrationDb(':memory:')
    const task = db.createTask({ spec: 'work that gets a malformed report' })
    const logs: string[] = []
    const coordinator = new Coordinator(db, createRuntime(), {
      spec: 'go',
      coordinatorHandle: 'coord',
      pollIntervalMs: 10,
      onLog: (line) => logs.push(line)
    })
    const run = coordinator.run()

    const dispatch = await vi.waitFor(() => {
      const active = db!.getDispatchContext(task.id)
      expect(active?.status).toBe('dispatched')
      return active!
    })
    db.insertMessage({
      from: WORKER,
      to: 'coord',
      subject: 'Malformed',
      type: c.type,
      payload: c.payload(task.id, dispatch.id)
    })
    db.insertMessage({
      from: WORKER,
      to: 'coord',
      subject: 'Done',
      type: 'worker_done',
      payload: JSON.stringify({
        taskId: task.id,
        dispatchId: dispatch.id,
        outcome: 'succeeded',
        envelope: SUCCESS_ENVELOPE
      }),
      senderPaneKey: dispatch.assignee_pane_key ?? undefined
    })

    const result = await run

    expect(result.status).toBe('completed')
    expect(db.getTask(task.id)?.status).toBe('completed')
    expect(db.listGates()).toEqual([])
    expect(db.getUnreadMessages('coord')).toEqual([])
    expect(logs.some((line) => c.warning.test(line))).toBe(true)
  })
})

describe('openDecisionGateFromMessage options (ORCA-1682)', () => {
  it.each([
    { label: 'a string array', options: ['Yes', 'No'], stored: '["Yes","No"]', coerced: false },
    { label: 'no options', options: undefined, stored: '[]', coerced: false },
    { label: 'a bare string', options: 'A or B', stored: '["A or B"]', coerced: true },
    {
      label: 'mixed entries',
      options: ['Yes', 2, null],
      stored: '["Yes","2","null"]',
      coerced: true
    }
  ])('opens the gate with $label as text labels', ({ options, stored, coerced }) => {
    const db = new OrchestrationDb(':memory:')
    try {
      const task = db.createTask({ spec: 'needs a decision' })
      const msg = db.insertMessage({
        from: WORKER,
        to: 'coord',
        subject: 'Proceed?',
        type: 'decision_gate',
        payload: JSON.stringify({ taskId: task.id, question: 'q', options })
      })
      const logs: string[] = []

      openDecisionGateFromMessage(db, msg, (line) => logs.push(line))

      expect(db.listGates()).toMatchObject([{ task_id: task.id, question: 'q', options: stored }])
      expect(db.getTask(task.id)?.status).toBe('blocked')
      expect(logs.some((line) => line.includes('not a string array'))).toBe(coerced)
    } finally {
      db.close()
    }
  })
})
