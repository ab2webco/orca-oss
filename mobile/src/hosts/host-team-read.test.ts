import { describe, expect, it, vi } from 'vitest'
import { MOBILE_TEAM_CONTROL_RUNTIME_CAPABILITY } from '../../../src/shared/protocol-version'
import { readHostLeads, readHostLeadStates, readHostTeamLine } from './host-team-read'

const LEAD_STATE = {
  role: 'lead',
  lead: { handle: 'term_a' },
  agents: [
    { name: 'Merlín', state: 'waiting' },
    { name: 'Arquera', state: 'working' }
  ]
}

function clientWith(answers: Record<string, { ok: boolean; result?: unknown }>) {
  const sendRequest = vi.fn(async (method: string) => answers[method] ?? { ok: false })
  return { client: { sendRequest } as never, sendRequest }
}

const LEADS = {
  leads: [{ handle: 'term_a', paneKey: 'tab:a', worktreeId: 'wt-a', project: 'web', since: 'x' }]
}

describe('readHostTeamLine', () => {
  it('reads nothing when the host does not advertise the team capability', async () => {
    const { client, sendRequest } = clientWith({ 'game.leads': { ok: true, result: LEADS } })

    await expect(readHostTeamLine(client, [])).resolves.toBeNull()
    expect(sendRequest).not.toHaveBeenCalled()
  })

  it('reads each live lead and adds up its team', async () => {
    const { client } = clientWith({
      'game.leads': { ok: true, result: LEADS },
      'game.state': { ok: true, result: LEAD_STATE }
    })

    await expect(
      readHostTeamLine(client, [MOBILE_TEAM_CONTROL_RUNTIME_CAPABILITY])
    ).resolves.toEqual({ members: 2, working: 1, needsYou: 1 })
  })

  it('counts what the Team badge counts: each open question plus each waiting member without one', async () => {
    const question = {
      id: 'q1',
      question: 'Ship?',
      askedAt: '2026-12-10T10:00:00Z',
      options: [],
      ticket: null,
      context: null,
      answer: null
    }
    const { client } = clientWith({
      'game.leads': { ok: true, result: LEADS },
      'game.state': {
        ok: true,
        result: {
          ...LEAD_STATE,
          agents: [
            {
              paneKey: 'tab:a',
              displayName: 'Lead',
              isLeader: true,
              state: 'working',
              agentType: 'claude'
            },
            {
              paneKey: 'tab:m',
              displayName: 'Merlín',
              isMember: true,
              state: 'waiting',
              agentType: 'claude'
            }
          ]
        }
      },
      'game.ownerQuestionsAll': {
        ok: true,
        result: {
          projects: [
            {
              repoId: 'r',
              repoName: 'web',
              worktreeId: 'wt-a',
              questions: [question, { ...question, id: 'q2' }]
            }
          ]
        }
      }
    })

    await expect(
      readHostTeamLine(client, [MOBILE_TEAM_CONTROL_RUNTIME_CAPABILITY])
    ).resolves.toEqual({ members: 1, working: 0, needsYou: 3 })
  })

  it('shows no line when the leads cannot be read, instead of failing the card', async () => {
    const { client } = clientWith({ 'game.leads': { ok: false } })

    await expect(
      readHostTeamLine(client, [MOBILE_TEAM_CONTROL_RUNTIME_CAPABILITY])
    ).resolves.toBeNull()
  })
})

describe('readHostLeadStates', () => {
  it("returns each live lead's game.state, and nothing from a host without the team capability", async () => {
    const { client } = clientWith({
      'game.leads': { ok: true, result: LEADS },
      'game.state': { ok: true, result: LEAD_STATE }
    })

    await expect(
      readHostLeadStates(client, [MOBILE_TEAM_CONTROL_RUNTIME_CAPABILITY])
    ).resolves.toEqual([LEAD_STATE])
    await expect(readHostLeadStates(client, [])).resolves.toBeNull()
  })
})

describe('readHostLeads', () => {
  it('says the host is unsupported, without asking it, when it does not advertise the team', async () => {
    const { client, sendRequest } = clientWith({ 'game.leads': { ok: true, result: LEADS } })

    await expect(readHostLeads(client, [])).resolves.toEqual({ status: 'unsupported' })
    expect(sendRequest).not.toHaveBeenCalled()
  })

  it('keeps each lead with the terminal that opens it and its project name', async () => {
    const { client } = clientWith({
      'game.leads': { ok: true, result: LEADS },
      'game.state': { ok: true, result: LEAD_STATE }
    })

    await expect(readHostLeads(client, [MOBILE_TEAM_CONTROL_RUNTIME_CAPABILITY])).resolves.toEqual({
      status: 'ok',
      leads: [
        {
          caller: { worktreeId: 'wt-a', terminalHandle: 'term_a', paneKey: 'tab:a' },
          project: 'web',
          state: LEAD_STATE
        }
      ]
    })
  })

  it('throws the host refusal, so the Team view can show it instead of an empty team', async () => {
    const sendRequest = vi.fn(async () => ({
      ok: false,
      error: { code: 'runtime_busy', message: 'The runtime is busy.' }
    }))

    await expect(
      readHostLeads({ sendRequest } as never, [MOBILE_TEAM_CONTROL_RUNTIME_CAPABILITY])
    ).rejects.toThrow('The runtime is busy.')
  })
})
