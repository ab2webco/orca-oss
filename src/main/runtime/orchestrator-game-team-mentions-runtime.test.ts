import { describe, expect, it, vi } from 'vitest'
import type { MessageRow } from './orchestration/types'
import type { GameBoardProject } from './orchestrator-game-board'
import type { GameInboxSource } from '../../shared/orchestrator-game-inbox'
import {
  GameTeamMentions,
  gameTeamMentionMembersOf,
  type GameTeamMentionsDeps
} from './orchestrator-game-team-mentions-runtime'
import { gameTeamMentionTargetsOf } from './orchestrator-game-team-mention-mail'

const MEMBERS = [
  { ticket: 'ORCA-1', name: 'Bramble', dispatchId: 'd1' },
  { ticket: 'ORCA-2', name: 'Nibbles', dispatchId: 'd2' },
  { ticket: 'ORCA-3', name: 'Pebble', dispatchId: 'd3' }
]
const SOURCE: GameInboxSource = {
  leadAddresses: ['term_lead', 'run:run_1'],
  members: [
    { ticket: 'ORCA-1', addresses: ['term_1', 'dispatch:d1'] },
    { ticket: 'ORCA-2', addresses: ['term_2', 'dispatch:d2'] }
  ],
  mail: []
}

const row = (over: Partial<MessageRow> = {}): MessageRow =>
  ({
    id: 'msg_1',
    from_handle: 'term_1',
    to_handle: 'term_lead',
    subject: 'Port',
    body: '@Nibbles which port do you use?',
    type: 'status',
    payload: null,
    run_id: 'run_1',
    ...over
  }) as MessageRow

function mentions() {
  const inserted: { to: string; from: string; payload: string | null; subject: string }[] = []
  const notify = vi.fn()
  const relayMail = vi.fn(async () => ({}))
  const db = {
    getRun: () => ({ id: 'run_1', coordinator_handle: 'term_lead' }),
    getCurrentRunForPane: () => ({ id: 'run_1' }),
    getFederatedDispatch: (id: string) => (id === 'd3' ? { dispatch_id: 'd3' } : undefined),
    getWorkerDispatch: () => ({ state: 'ready' }),
    insertMessage: (mail: {
      to: string
      from: string
      payload: string | null
      subject: string
    }) => {
      inserted.push(mail)
      return { id: `msg_${inserted.length + 10}`, to_handle: mail.to, type: 'status' }
    }
  }
  const deps = {
    db: () => db,
    mail: { notify, relayMail },
    projectOf: async () =>
      ({
        key: 'repo:r',
        isMember: false,
        memberTicket: null,
        lead: { handle: 'term_lead', paneKey: 'tab:1' }
      }) as GameBoardProject,
    membersOf: async () => MEMBERS,
    inboxSourceOf: () => SOURCE
  } as unknown as GameTeamMentionsDeps
  return { team: new GameTeamMentions(deps), inserted, notify, relayMail }
}

describe('gameTeamMentionTargetsOf (ORCA-1754)', () => {
  it('names the members a mail mentions, never its sender', () => {
    expect(
      gameTeamMentionTargetsOf(row({ body: '@Bramble @ORCA-2 ping' }), 'ORCA-1', MEMBERS).map(
        (one) => one.ticket
      )
    ).toEqual(['ORCA-2'])
  })

  // Why: two agents thanking each other would loop forever.
  it('copies no acknowledgement and no copy of a copy', () => {
    expect(gameTeamMentionTargetsOf(row({ body: 'Thanks @Nibbles!' }), 'ORCA-1', MEMBERS)).toEqual(
      []
    )
    expect(
      gameTeamMentionTargetsOf(
        row({ payload: JSON.stringify({ mentionOf: 'msg_0' }) }),
        'ORCA-1',
        MEMBERS
      )
    ).toEqual([])
  })

  it('reaches only live members with a dispatch', () => {
    expect(
      gameTeamMentionMembersOf([
        { ticket: 'A', name: 'a', dispatchId: 'd', lastState: 'ready' },
        { ticket: 'B', name: 'b', dispatchId: 'e', lastState: 'finished' },
        { ticket: 'C', name: 'c', dispatchId: null, lastState: 'ready' }
      ] as never)
    ).toEqual([{ ticket: 'A', name: 'a', dispatchId: 'd' }])
  })
})

describe('GameTeamMentions (ORCA-1754)', () => {
  it("copies a member's @mention to the lead to the named member, from the lead's run", async () => {
    const { team, inserted, notify } = mentions()

    team.copyMentions(row())
    await vi.waitFor(() => expect(inserted).toHaveLength(1))

    expect(inserted[0]).toMatchObject({ to: 'dispatch:d2', from: 'term_lead' })
    expect(JSON.parse(inserted[0]!.payload!)).toEqual({ mentionOf: 'msg_1', from: 'Bramble' })
    expect(notify).toHaveBeenCalledWith('dispatch:d2', 'status')
  })

  // Why: mail a paired-host member sends home lands from its dispatch to the lead's run.
  it("copies a paired-host member's imported mail, from its dispatch to the lead's run", async () => {
    const { team, inserted } = mentions()

    team.copyMentions(row({ from_handle: 'dispatch:d1', to_handle: 'run:run_1' }))
    await vi.waitFor(() => expect(inserted).toHaveLength(1))

    expect(inserted[0]).toMatchObject({ to: 'dispatch:d2', from: 'term_lead' })
  })

  it('copies no lifecycle mail', async () => {
    const { team, inserted } = mentions()
    team.copyMentions(row({ type: 'worker_done' }))
    team.copyMentions(row({ type: 'heartbeat' }))
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(inserted).toEqual([])
  })

  it('copies nothing for mail that does not go to the lead', async () => {
    const { team, inserted } = mentions()
    team.copyMentions(row({ to_handle: 'term_2' }))
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(inserted).toEqual([])
  })

  it("sends the person's @name words through the lead's run, relayed to a paired-host member", async () => {
    const { team, inserted, relayMail, notify } = mentions()
    const project = {
      key: 'repo:r',
      isMember: false,
      memberTicket: null,
      lead: { handle: 'term_lead', paneKey: 'tab:1' }
    }

    await expect(team.mentionMember(project, '@pebble', 'Hold the merge')).resolves.toEqual({
      id: 'msg_11',
      ticket: 'ORCA-3'
    })
    expect(relayMail).toHaveBeenCalledTimes(1)
    expect(notify).not.toHaveBeenCalled()
    expect(JSON.parse(inserted[0]!.payload!)).toEqual({
      from: 'owner',
      text: 'Hold the merge',
      ownerMention: true
    })
    await expect(team.mentionMember(project, 'Nobody', 'x')).rejects.toThrow(/not a member/)
  })

  // Why: a member the lead started with orchestration alone has no saved session, only its mail.
  it('reaches a ticket the lead mails but has not saved, by its newest dispatch', async () => {
    const { team, inserted } = mentions()
    const project = {
      key: 'repo:r',
      isMember: false,
      memberTicket: null,
      lead: { handle: 'term_lead', paneKey: 'tab:1' }
    }
    const source = {
      ...SOURCE,
      members: [{ ticket: 'ORCA-8', addresses: ['dispatch:old', 'term_8', 'dispatch:d8'] }]
    }
    ;(team as unknown as { deps: GameTeamMentionsDeps }).deps.inboxSourceOf = () => source

    await expect(team.mentionMember(project, 'orca-8', 'Hi')).resolves.toMatchObject({
      ticket: 'ORCA-8'
    })
    expect(inserted[0]).toMatchObject({ to: 'dispatch:d8' })
  })
})
