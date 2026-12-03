import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { GameLeadHandoffs } from '../../orchestrator-game-lead-handoffs'
import type { GameBoardCaller } from '../../orchestrator-game-board'
import type { OrcaRuntimeService } from '../../orca-runtime'
import { RpcDispatcher } from '../dispatcher'
import { ORCHESTRATOR_GAME_HANDOFF_METHODS } from './orchestrator-game-handoff'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

// Why a pane map: a restart re-mints the lead's handle on the same pane (ORCA-1221).
const PANES: Record<string, string> = { term_lead: 'pane-lead', term_lead_reminted: 'pane-lead' }

function orcaIn(dir: string, liveLead: string | null = null) {
  const handoffs = new GameLeadHandoffs({
    dirOf: () => join(dir, 'orchestrator-game-handoffs'),
    projectOf: (caller: GameBoardCaller) =>
      Promise.resolve({
        key: 'repo:r1',
        isMember: caller.terminalHandle === 'term_member',
        memberTicket: null,
        lead: null
      }),
    liveLeadOf: () => Promise.resolve(liveLead),
    paneOf: (handle: string) => PANES[handle] ?? null,
    now: () => new Date('2026-12-03T12:00:00Z')
  })
  const runtime = {
    getRuntimeId: () => 'runtime',
    getGameLeadHandoffs: () => handoffs
  } as unknown as OrcaRuntimeService
  const dispatcher = new RpcDispatcher({ runtime, methods: ORCHESTRATOR_GAME_HANDOFF_METHODS })
  return (params: unknown) =>
    dispatcher.dispatch({ id: 'r', authToken: 'test', method: 'game.handoffSave', params })
}

describe('game.handoffSave (ORCA-1338)', () => {
  it("keeps one file per project under the host's own data, and a later handoff replaces it", async () => {
    const dir = mkdtempSync(join(tmpdir(), 'orca-handoff-'))
    dirs.push(dir)
    const save = orcaIn(dir)

    const first = (await save({
      terminalHandle: 'term_old_lead',
      text: '# Lead handoff: one'
    })) as {
      result: { path: string; at: string }
    }
    const second = (await save({ terminalHandle: 'term_lead', text: '# Lead handoff: two' })) as {
      result: { path: string }
    }

    expect(first.result).toEqual({ path: second.result.path, at: '2026-12-03T12:00:00.000Z' })
    expect(dirname(second.result.path)).toBe(join(dir, 'orchestrator-game-handoffs'))
    expect(second.result.path).toMatch(/\.handoff\.md$/)
    expect(readFileSync(second.result.path, 'utf8')).toBe('# Lead handoff: two\n')
    expect(readdirSync(join(dir, 'orchestrator-game-handoffs'))).toHaveLength(1)
  })

  it('refuses a member and an empty text, writing nothing', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'orca-handoff-'))
    dirs.push(dir)
    const save = orcaIn(dir)

    await expect(save({ terminalHandle: 'term_member', text: 'x' })).resolves.toMatchObject({
      ok: false,
      error: { message: expect.stringContaining('Only the lead writes the handoff') }
    })
    await expect(save({ terminalHandle: 'term_lead', text: '  ' })).resolves.toMatchObject({
      ok: false
    })
    expect(() => readdirSync(join(dir, 'orchestrator-game-handoffs'))).toThrow()
  })

  it("refuses another pane of the project while its lead is live, and takes the lead's re-minted handle", async () => {
    const dir = mkdtempSync(join(tmpdir(), 'orca-handoff-'))
    dirs.push(dir)
    const save = orcaIn(dir, 'term_lead')

    await expect(save({ terminalHandle: 'term_side', text: '# side' })).resolves.toMatchObject({
      ok: false,
      error: { message: expect.stringContaining("The project's lead is term_lead") }
    })
    expect(() => readdirSync(join(dir, 'orchestrator-game-handoffs'))).toThrow()
    await expect(
      save({ terminalHandle: 'term_lead_reminted', text: '# lead' })
    ).resolves.toMatchObject({ ok: true })
  })
})
