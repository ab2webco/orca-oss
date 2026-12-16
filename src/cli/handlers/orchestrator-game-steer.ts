import type { CommandHandler } from '../dispatch'
import { printResult } from '../format'
import { RuntimeClientError } from '../runtime-client'
import { readCallerGameState } from './orchestrator-game-board-call'
import { agentOfRow } from './orchestrator-game-history-record'
import type { GameStopWorker } from './orchestrator-game-stop'
import { callFollowingRemoteMember, callOnHost } from './remote-member-terminal-send'
import { gameStopTargetsOf } from '../../shared/orchestrator-game-stop-targets'
import type { GameFleetRow } from '../../shared/orchestrator-game-fleet-verbs'
import type { GameSteerCall } from '../../shared/claude-model-rpc-driver'
import {
  gameSteerOutcomeText,
  runGameSteer,
  type GameSteerOutcome,
  type GameSteerRequest,
  type GameSteerState
} from '../../shared/orchestrator-game-steer'

type Client = Parameters<CommandHandler>[0]['client']

const CLIENT = { id: 'orca-cli', type: 'desktop' as const }

export type GameSteerResult = {
  member: { name: string; ticket: string | null; host: string | null }
  outcome: GameSteerOutcome
  line: string
}

const STATE_OF_PHASE: Partial<Record<GameFleetRow['phase'], GameSteerState>> = {
  working: 'working',
  'needs-you': 'waiting',
  idle: 'idle',
  limited: 'limited'
}

const text = (flags: Map<string, string | boolean>, name: string): string => {
  const value = flags.get(name)
  return typeof value === 'string' ? value : ''
}

/** The one live member of this lead's Run that `key` names; any other key is refused with why. */
async function steerTargetOf(client: Client, key: string) {
  if (!key.trim()) {
    throw new RuntimeClientError('invalid_argument', 'Name the member: its ticket, name or key.')
  }
  const response = await readCallerGameState(client)
  const state = response.result
  // Why: a dispatch id names its member only through the worker list.
  const { workers } = (
    await client.call<{ workers: GameStopWorker[] }>('orchestration.workerList', {})
  ).result
  const { targets, missing, ambiguous } = gameStopTargetsOf(state, [key.trim()], workers)
  if (missing.length > 0) {
    throw new RuntimeClientError(
      'invalid_argument',
      `${key} names no member of this lead's Run; \`orca game fleet\` lists them.`
    )
  }
  if (ambiguous.length > 0) {
    const keys = ambiguous[0].matches.map((one) => `${one.name} ${one.key}`).join(', ')
    throw new RuntimeClientError(
      'invalid_argument',
      `${key} names ${ambiguous[0].matches.length} members; use one key: ${keys}.`
    )
  }
  const { row } = targets[0]
  if (row.found) {
    throw new RuntimeClientError(
      'invalid_argument',
      `${row.name} is a session this lead did not launch, not a member of its Run; \`orca game adopt\` it first.`
    )
  }
  return { response, state, row }
}

/** `call`, bound to the runtime that holds the member's pane: this one, or its paired host's. */
function memberCallOf(
  client: Client,
  state: Awaited<ReturnType<typeof steerTargetOf>>['state'],
  row: GameFleetRow
): GameSteerCall {
  // Why (ORCA-976): a remote member's handle is a pane of its host, never of this home.
  const remote = client.isRemote ? undefined : agentOfRow(state, row)?.remote
  return async <T>(method: string, params: Record<string, unknown>) =>
    (remote
      ? await callOnHost<T>(
          { host: remote.host, environmentId: remote.environmentId ?? remote.host },
          method,
          params
        )
      : await callFollowingRemoteMember<T>(client, method, params)
    ).result
}

async function steer(
  { flags, client, json }: Parameters<CommandHandler>[0],
  request: GameSteerRequest
): Promise<void> {
  const { response, state, row } = await steerTargetOf(client, text(flags, 'member'))
  const outcome = await runGameSteer(
    memberCallOf(client, state, row),
    {
      state: STATE_OF_PHASE[row.phase] ?? 'gone',
      agentType: row.agent,
      terminalHandle: row.terminalHandle
    },
    request,
    CLIENT
  )
  // Why not an error for an idle member's interrupt: there was nothing to stop, and nothing was sent.
  if (!outcome.done && outcome.reason !== 'not-working') {
    process.exitCode = 1
  }
  const result: GameSteerResult = {
    member: { name: row.name, ticket: row.ticket, host: row.host },
    outcome,
    line: gameSteerOutcomeText(outcome, request)
  }
  printResult(
    { ...response, result },
    json,
    (value) =>
      `${value.member.name}${value.member.ticket ? ` (${value.member.ticket})` : ''}: ${value.line}`
  )
}

export const ORCHESTRATOR_GAME_STEER_HANDLERS: Record<string, CommandHandler> = {
  'game say': (context) => steer(context, { verb: 'say', text: text(context.flags, 'text') }),
  'game interrupt': (context) => steer(context, { verb: 'interrupt' }),
  'game model': (context) => {
    const effort = text(context.flags, 'effort')
    return steer(context, {
      verb: 'model',
      model: text(context.flags, 'model'),
      effort: effort || null
    })
  }
}
