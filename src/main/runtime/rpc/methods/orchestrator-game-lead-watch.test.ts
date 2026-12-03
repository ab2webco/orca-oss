import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { GameLeadWatchCursors } from '../../orchestrator-game-lead-watch-cursor'
import type { OrcaRuntimeService } from '../../orca-runtime'
import { RpcDispatcher } from '../dispatcher'
import { ORCHESTRATOR_GAME_LEAD_WATCH_METHODS } from './orchestrator-game-lead-watch'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

function freshDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'orca-lead-watch-'))
  dirs.push(dir)
  return dir
}

/** The RPC on one Orca whose cursors live in `dir`; a second call on the same dir is that Orca restarted. */
function orcaIn(dir: string) {
  const cursors = new GameLeadWatchCursors(() => dir)
  const runtime = {
    getRuntimeId: () => 'runtime',
    readGameLeadWatchCursor: (key: string) => cursors.read(key),
    ackGameLeadWatch: (key: string, alerts: string[]) => cursors.ack(key, alerts)
  } as unknown as OrcaRuntimeService
  const dispatcher = new RpcDispatcher({ runtime, methods: ORCHESTRATOR_GAME_LEAD_WATCH_METHODS })
  return (method: string, params: unknown) =>
    dispatcher.dispatch({ id: 'r', authToken: 'test', method, params })
}

describe('game.leadWatchCursor and game.leadWatchAck (ORCA-1338)', () => {
  it('keeps what the lead was told through an Orca restart', async () => {
    const dir = freshDir()
    const before = orcaIn(dir)
    await expect(
      before('game.leadWatchAck', {
        key: 'pane-lead',
        alerts: ['idle-no-pr:CIN-1', 'merged:#42']
      })
    ).resolves.toMatchObject({ ok: true, result: { acked: true } })

    const after = orcaIn(dir)

    await expect(after('game.leadWatchCursor', { key: 'pane-lead' })).resolves.toMatchObject({
      ok: true,
      result: { cursor: { alerts: ['idle-no-pr:CIN-1', 'merged:#42'] } }
    })
    await expect(after('game.leadWatchCursor', { key: 'pane-other' })).resolves.toMatchObject({
      ok: true,
      result: { cursor: null }
    })
  })

  it('keeps each lead pane apart, and the last ack of one pane wins', async () => {
    const dir = freshDir()
    const orca = orcaIn(dir)
    await orca('game.leadWatchAck', { key: 'a', alerts: ['x'] })
    await orca('game.leadWatchAck', { key: 'b', alerts: ['y'] })
    await orca('game.leadWatchAck', { key: 'a', alerts: [] })

    const stored = JSON.parse(readFileSync(join(dir, 'lead-watch-cursors.json'), 'utf8'))

    expect(stored.a).toMatchObject({ alerts: [] })
    expect(stored.b).toMatchObject({ alerts: ['y'] })
  })

  it('reads an unreadable file as no cursor, and refuses an ack with no key', async () => {
    const dir = freshDir()
    writeFileSync(join(dir, 'lead-watch-cursors.json'), '{not json')
    const orca = orcaIn(dir)

    await expect(orca('game.leadWatchCursor', { key: 'a' })).resolves.toMatchObject({
      ok: true,
      result: { cursor: null }
    })
    await expect(orca('game.leadWatchAck', { key: '', alerts: [] })).resolves.toMatchObject({
      ok: false
    })
  })
})
