import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeClient, launch, stateWith } from './orchestrator-game-launch-test-fixtures'
import type { RuntimeClient } from '../runtime-client'
import { gameKindEffortPlanOf } from '../../shared/orchestrator-game-effort-plan'
import {
  ORCHESTRATION_WORKER_LAUNCH_CHOSEN_BY_RUNTIME_CAPABILITY,
  ORCHESTRATION_WORKER_LAUNCH_PREFERENCES_RUNTIME_CAPABILITY
} from '../../shared/protocol-version'

// Why its own client: the shared fake advertises no capability, so no launch there picks a model.
function capableClient(): {
  client: RuntimeClient
  firstRecord: () => unknown
  workerStart: () => unknown
} {
  const fake = fakeClient(stateWith())
  const call = fake.client.call.bind(fake.client)
  fake.client.call = (async (method: string, params: unknown) =>
    method === 'status.get'
      ? {
          ok: true,
          result: {
            capabilities: [
              ORCHESTRATION_WORKER_LAUNCH_PREFERENCES_RUNTIME_CAPABILITY,
              ORCHESTRATION_WORKER_LAUNCH_CHOSEN_BY_RUNTIME_CAPABILITY
            ]
          }
        }
      : call(method, params as Record<string, unknown>)) as RuntimeClient['call']
  return {
    client: fake.client,
    firstRecord: () =>
      (fake.calls.find(([method]) => method === 'game.memberRecord')?.[1] as { member: unknown })
        ?.member,
    workerStart: () => fake.calls.find(([method]) => method === 'orchestration.workerStart')?.[1]
  }
}

describe("game launch seeds the ticket's effort plan (ORCA-1242)", () => {
  const saved = { ...process.env }
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    process.env.ORCA_WORKTREE_ID = 'wt1'
    process.env.ORCA_TERMINAL_HANDLE = 'h1'
    delete process.env.ORCA_GAME_LOCALE
  })
  afterEach(() => {
    vi.restoreAllMocks()
    process.env = { ...saved }
    process.exitCode = undefined
  })

  it('saves the kind plan with the member when the kind picked its model', async () => {
    const { client, firstRecord } = capableClient()
    await launch(client, 'cin-12', [['kind', 'review']])
    expect(firstRecord()).toEqual(
      expect.objectContaining({ ticket: 'CIN-12', effortPlan: gameKindEffortPlanOf('review') })
    )
  })

  // ORCA-1603: a pin no longer leaves the member planless; the plan names the pinned model.
  it('saves the kind plan on the pinned model when --model pinned the member', async () => {
    const { client, firstRecord } = capableClient()
    await launch(client, 'cin-12', [
      ['model', 'claude-haiku-5-5'],
      ['kind', 'audit']
    ])
    expect(firstRecord()).toEqual(
      expect.objectContaining({ effortPlan: gameKindEffortPlanOf('audit', 'claude-haiku-5-5') })
    )
  })

  it("hands a paired host the member's plan with its ticket, and a local start none", async () => {
    const remote = capableClient()
    await launch(remote.client, 'cin-12', [
      ['kind', 'review'],
      ['on', 'm1'],
      ['repo', 'name:cineco']
    ])
    expect(remote.workerStart()).toMatchObject({
      gameEffortPlan: { ticket: 'CIN-12', plan: gameKindEffortPlanOf('review') }
    })
    const local = capableClient()
    await launch(local.client, 'cin-12', [['kind', 'review']])
    expect(local.workerStart()).not.toHaveProperty('gameEffortPlan')
  })

  // ORCA-1603: the lead can give its own plan at launch; it replaces the kind default.
  it("saves the lead's --phase plan instead of the kind default, and refuses it for codex", async () => {
    const { client, firstRecord } = capableClient()
    await launch(client, 'cin-12', [
      ['kind', 'review'],
      ['phase', 'map:sonnet-5-5:medium:read the page']
    ])
    expect(firstRecord()).toEqual(
      expect.objectContaining({
        effortPlan: {
          source: 'lead',
          kind: null,
          phases: [
            { phase: 'map', model: 'claude-sonnet-5-5', effort: 'medium', why: 'read the page' }
          ]
        }
      })
    )
    const codex = capableClient()
    await expect(
      launch(codex.client, 'cin-12', [
        ['agent', 'codex'],
        ['phase', 'map:sonnet-5-5:medium:read']
      ])
    ).rejects.toThrow(/a codex member takes no plan/)
    await expect(
      launch(capableClient().client, 'cin-12', [['phase', 'nap:x:y:z']])
    ).rejects.toThrow(/Unknown phase "nap"/)
  })
})
