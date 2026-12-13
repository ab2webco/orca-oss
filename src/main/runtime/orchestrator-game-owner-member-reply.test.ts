import { afterEach, describe, expect, it } from 'vitest'
import { OrchestrationDb } from './orchestration/db'
import { replyToMemberAsLead } from './orchestrator-game-owner-member-reply'

const LEAD_PANE = 'tab_lead:11111111-1111-4111-8111-111111111111'

let db: OrchestrationDb | undefined
afterEach(() => {
  db?.close()
  db = undefined
})

function project() {
  db = new OrchestrationDb(':memory:')
  const run = db.createRun({
    objective: 'Inbox replies',
    coordinatorHandle: 'term_lead',
    coordinatorPaneKey: LEAD_PANE
  })
  const task = db.createTask({ spec: 'ask', runId: run.id })
  const dispatch = db.createDispatchContext(task.id, 'term_member')
  const ask = (question: string) =>
    db!.createQuestion({
      runId: run.id,
      dispatchId: dispatch.id,
      askerHandle: 'term_member',
      question
    }).message.id
  const notified: string[] = []
  const reply = (id: string, text: string) =>
    replyToMemberAsLead(
      db!,
      {
        notify: (handle) => notified.push(handle),
        relayMail: async () => {
          throw new Error('no member here is on a paired host')
        },
        ensureRelay: () => {}
      },
      { handle: 'term_lead', paneKey: LEAD_PANE },
      { id, text }
    )
  return { db, run, dispatch, ask, reply, notified }
}

describe('replyToMemberAsLead', () => {
  it("answers a waiting question as the lead, so the member's ask returns the person's words", async () => {
    const { db, dispatch, ask, reply, notified } = project()
    const id = ask('Which port?')

    await expect(reply(id, '8080')).resolves.toEqual({
      mode: 'answered',
      question: 'Which port?'
    })

    expect(db.getQuestion(id)).toMatchObject({
      status: 'answered',
      answer_body: '8080'
    })
    expect(notified).toEqual([`dispatch:${dispatch.id}`])
  })

  it("marks the answer it records as the person's, so the Inbox never credits the lead (ORCA-1136)", async () => {
    const { db, ask, reply } = project()
    const id = ask('Which port?')

    await reply(id, '3000')

    const answer = db.getMessageById(db.getQuestion(id)!.answer_message_id!)
    expect(JSON.parse(answer!.payload ?? '{}')).toEqual({
      from: 'owner',
      replyTo: id,
      text: '3000'
    })
  })

  it("overrides an answered question with a follow-up on its thread that names the lead's answer", async () => {
    const { db, run, dispatch, ask, reply, notified } = project()
    const id = ask('Rebase?')
    db.answerQuestion({
      messageId: id,
      runId: run.id,
      consumerGeneration: run.consumer_generation,
      body: 'No'
    })

    await expect(reply(id, 'Yes, rebase onto main')).resolves.toEqual({
      mode: 'override',
      question: 'Rebase?'
    })

    const sent = db.getAllMessagesForHandle(`dispatch:${dispatch.id}`, 10)[0]
    expect(sent).toMatchObject({
      from_handle: 'term_lead',
      thread_id: id,
      priority: 'high'
    })
    expect(sent?.body).toContain('Yes, rebase onto main')
    expect(sent?.body).toContain('"No"')
    expect(db.getQuestion(id)).toMatchObject({ answer_body: 'No' })
    expect(notified).toEqual([`dispatch:${dispatch.id}`])
  })

  it("replies to a member's decision gate on its thread, from the lead", async () => {
    const { db, run, reply } = project()
    const gate = db.insertMessage({
      from: 'term_member',
      to: 'term_lead',
      subject: 'Ship now?',
      body: 'Ship in lab.111?',
      type: 'decision_gate',
      runId: run.id
    })

    await expect(reply(gate.id, 'Wait for lab.112')).resolves.toEqual({
      mode: 'reply',
      question: 'Ship in lab.111?'
    })
    expect(db.getAllMessagesForHandle('term_member', 10)[0]).toMatchObject({
      from_handle: 'term_lead',
      body: 'Wait for lab.112',
      thread_id: gate.id
    })
  })

  it('refuses a question whose member is gone, and mail outside the lead run', async () => {
    const { db, dispatch, ask, reply } = project()
    const id = ask('Still there?')
    db.closeQuestionsForDispatch(dispatch.id)

    await expect(reply(id, 'Yes')).rejects.toThrow(/member is gone/)
    await expect(reply('msg_missing', 'Yes')).rejects.toThrow(/not in this lead's run/)
  })
})

function pairedHostProject() {
  db = new OrchestrationDb(':memory:')
  const run = db.createRun({
    objective: 'Inbox replies on a paired host',
    coordinatorHandle: 'term_lead',
    coordinatorPaneKey: LEAD_PANE
  })
  const task = db.createTask({ spec: 'ask', runId: run.id })
  const { dispatch } = db.createStartingWorkerDispatch({
    taskId: task.id,
    startOptions: { worktree: 'current' },
    runtimeEpoch: 'runtime_1',
    federation: {
      environmentId: 'environment_1',
      environmentName: 'Linux box',
      peerFingerprint: 'peer_1',
      protocolVersion: 1
    },
    mutationReceipt: {
      callerFingerprint: 'caller_1',
      requestId: 'request_1',
      method: 'orchestration.workerStart',
      payloadHash: 'hash_1'
    }
  })
  const member = `dispatch:${dispatch.id}`
  const relayed: {
    dispatchId: string
    subject: string
    body: string
    runId: string
  }[] = []
  const started: string[] = []
  const notified: string[] = []
  const reply = (id: string, text: string) =>
    replyToMemberAsLead(
      db!,
      {
        notify: (handle) => notified.push(handle),
        relayMail: async (target, mail, runId) => {
          relayed.push({
            dispatchId: target.dispatch_id,
            subject: mail.subject,
            body: mail.body,
            runId
          })
        },
        ensureRelay: (runId) => started.push(runId)
      },
      { handle: 'term_lead', paneKey: LEAD_PANE },
      { id, text }
    )
  return { db, run, dispatch, member, reply, relayed, started, notified }
}

describe('replyToMemberAsLead to a member on a paired host (ORCA-1717)', () => {
  it("queues the person's answer to the member's host, as the lead's own reply does", async () => {
    const { db, run, dispatch, member, reply, started, notified } = pairedHostProject()
    const id = db.createQuestion({
      runId: run.id,
      dispatchId: dispatch.id,
      askerHandle: member,
      question: 'Which port?'
    }).message.id

    await reply(id, '8080')

    const queued = db.listPendingFederationRelay(dispatch.id, 'to_worker')
    expect(queued).toHaveLength(1)
    expect(queued[0]).toMatchObject({ kind: 'reply' })
    expect(JSON.parse(queued[0]!.payload)).toMatchObject({
      questionId: id,
      body: '8080'
    })
    expect(started).toEqual([run.id])
    expect(notified).toEqual([])
  })

  it("relays a reply to the member's gate to its host before recording it at home", async () => {
    const { db, run, dispatch, member, reply, relayed } = pairedHostProject()
    const gate = db.insertMessage({
      from: member,
      to: `run:${run.id}`,
      subject: 'Ship now?',
      body: 'Ship in lab.111?',
      type: 'decision_gate',
      runId: run.id
    })

    await reply(gate.id, 'Wait for lab.112')

    expect(relayed).toEqual([
      {
        dispatchId: dispatch.id,
        subject: 'Re: Ship now?',
        body: 'Wait for lab.112',
        runId: run.id
      }
    ])
    expect(db.getAllMessagesForHandle(member, 10)[0]).toMatchObject({
      from_handle: 'term_lead',
      thread_id: gate.id
    })
  })

  it('says why when the relay refuses, and records nothing at home', async () => {
    const { db, run, member } = pairedHostProject()
    const gate = db.insertMessage({
      from: member,
      to: `run:${run.id}`,
      subject: 'Ship now?',
      type: 'decision_gate',
      runId: run.id
    })
    const refusing = replyToMemberAsLead(
      db,
      {
        notify: () => {},
        relayMail: async () => {
          throw new Error('Federated Dispatch does not support coordinator control mail')
        },
        ensureRelay: () => {}
      },
      { handle: 'term_lead', paneKey: LEAD_PANE },
      { id: gate.id, text: 'Wait' }
    )

    await expect(refusing).rejects.toThrow(/does not support coordinator control mail/)
    expect(
      db.getAllMessagesForHandle(member, 10).filter((row) => row.from_handle === 'term_lead')
    ).toEqual([])
  })
})
