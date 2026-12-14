import type { CommandHandler } from '../dispatch'
import { RuntimeClientError, type RuntimeClient } from '../runtime-client'
import { optionalText, readCallerGameState } from './orchestrator-game-board-call'
import {
  formatGameLeadSettles,
  gameLeadSettleKeyOf,
  gameLeadSubjectOf,
  gameLeadSubjectStatesOf,
  liveGameLeadSettlesOf,
  parseGameLeadSettles,
  type GameLeadSettle
} from '../../shared/orchestrator-game-lead-subjects'

/** `orca game settle`: the lead holds a ticket's or PR's alerts on purpose, until its state changes (ORCA-1740). */

const SUBJECTS_SHOWN = 12

// Why the watch's own key: the watch reads the holds of the pane it runs in.
const leadKeyOf = (): string => {
  const key = process.env.ORCA_PANE_KEY || process.env.ORCA_TERMINAL_HANDLE
  if (!key) {
    throw new RuntimeClientError(
      'invalid_argument',
      "game settle runs in the lead's Orca pane, where its watch runs: no Orca pane is known here."
    )
  }
  return key
}

async function readSettles(client: RuntimeClient, storeKey: string): Promise<GameLeadSettle[]> {
  type Stored = { cursor: { alerts: string[] } | null }
  try {
    const { result } = await client.call<Stored>('game.leadWatchCursor', {
      key: storeKey
    })
    return parseGameLeadSettles(result.cursor?.alerts ?? [])
  } catch (error) {
    if (error instanceof RuntimeClientError && error.code === 'method_not_found') {
      throw new RuntimeClientError(
        'unsupported',
        'This Orca host is too old to keep holds for the lead watch: update Orca to settle alerts.'
      )
    }
    throw error
  }
}

const settleLineOf = (one: GameLeadSettle): string =>
  `${one.subject}: ${one.reason} (since ${new Date(one.at).toISOString()})`

function print(json: boolean, result: unknown, text: string): void {
  console.log(json ? JSON.stringify(result, null, 2) : text)
}

export const ORCHESTRATOR_GAME_SETTLE_HANDLERS: Record<string, CommandHandler> = {
  'game settle': async ({ client, flags, json }) => {
    const storeKey = gameLeadSettleKeyOf(leadKeyOf())
    const states = gameLeadSubjectStatesOf((await readCallerGameState(client)).result)
    const live = liveGameLeadSettlesOf(await readSettles(client, storeKey), states)
    const save = (settles: GameLeadSettle[]) =>
      client.call('game.leadWatchAck', {
        key: storeKey,
        alerts: formatGameLeadSettles(settles)
      })
    if (flags.get('list') === true) {
      await save(live)
      const text = live.length
        ? live.map(settleLineOf).join('\n')
        : 'No alert is settled: the watch says each one.'
      return print(json, { settled: live }, text)
    }
    const raw = optionalText(flags, 'subject')
    const subject = raw === undefined ? null : gameLeadSubjectOf(raw)
    if (subject === null) {
      throw new RuntimeClientError(
        'invalid_argument',
        'Name a ticket (ORCA-1728) or a PR (#1907), or give --list.'
      )
    }
    const others = live.filter((one) => one.subject !== subject)
    if (flags.get('clear') === true) {
      await save(others)
      return print(
        json,
        { cleared: subject },
        `${subject} is no longer settled: the watch says its alerts again.`
      )
    }
    const reason = optionalText(flags, 'reason')
    if (reason === undefined) {
      throw new RuntimeClientError(
        'invalid_argument',
        'Missing required --reason: say why (held, waiting on X, by design until Y, done).'
      )
    }
    const state = states.get(subject)
    if (state === undefined) {
      const known = [...states.keys()].slice(0, SUBJECTS_SHOWN).join(', ') || 'none'
      throw new RuntimeClientError(
        'invalid_argument',
        `${subject} is no member's ticket, PR or merge-queue entry of this lead. Known now: ${known}.`
      )
    }
    const settle = { subject, reason, state, at: Date.now() }
    await save([...others, settle])
    print(
      json,
      { settled: settle },
      `Settled ${subject}: ${reason}. The watch keeps its alerts quiet until its head, merge, PR or member changes; undo with orca game settle ${subject} --clear.`
    )
  }
}
