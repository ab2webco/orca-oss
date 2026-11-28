import type { CommandHandler } from '../dispatch'
import { printResult } from '../format'
import { RuntimeClientError } from '../runtime-client'
import { readCallerGameState, setGameAgentDropped } from './orchestrator-game-board-call'
import { isOurGameAgent, isOurGameAgentNamed } from './orchestrator-game-adopt'
import { STOPPABLE, dispatchOf, type GameStopWorker } from './orchestrator-game-stop'
import { remoteDispatchIdOf } from '../../shared/orchestrator-game-auto-release'
import type { GameAgent } from '../../shared/orchestrator-game-state'
import type { RuntimeTerminalSummary } from '../../shared/runtime-types'
import { openHostRuntimeClient } from './orchestrator-game-host-client'
import { gameDropTargetOf } from '../../shared/orchestrator-game-dropped-agents'
import {
  gameMemberKeyMatchesOf,
  gameRemoveKeyOf
} from '../../shared/orchestrator-game-remove-target'

export type GameDropResult = {
  name: string
  dropped: boolean
  already?: true
  host?: string
  dispatchId?: string
  /** The live dispatch it ended; the agent and its pane keep running (ORCA-943). */
  detached?: string
  refusal?: string
  /** Every agent the name matched, when it matched more than one; none was dropped (ORCA-1477). */
  matches?: { name: string; key: string; host: string | null }[]
}

/** The member's dispatch that still reports to the lead, if any; a found agent has none. */
function liveDispatchOf(
  agent: GameAgent,
  workers: GameStopWorker[],
  heldTerminals: ReadonlySet<string>
): string | null {
  if (agent.found) {
    return null
  }
  const remoteId = remoteDispatchIdOf(agent)
  const live = remoteId
    ? workers.find((worker) => worker.dispatchId === remoteId && STOPPABLE.has(worker.workerState))
    : dispatchOf(
        {
          row: { terminalHandle: agent.terminalHandle ?? null },
          worktreeId: agent.worktree?.id ?? null
        },
        workers,
        heldTerminals
      )
  return live?.dispatchId ?? null
}

/**
 * A remote member's sessions: its row here, and the found row its host lists once it is detached,
 * read from the host's terminal. Undefined when the host does not say, so the drop keeps the
 * worktree as before rather than let the detached agent come back (ORCA-1485).
 */
async function remoteMemberSessionsOf(agent: GameAgent): Promise<string[] | undefined> {
  const environmentId = agent.remote?.environmentId
  if (!environmentId || agent.found) {
    return [agent.paneKey]
  }
  const handle = agent.terminalHandle
  const worktreeId = agent.worktree?.id
  const listed =
    handle && worktreeId
      ? await openHostRuntimeClient(environmentId)
          .then((host) =>
            host.call<{ terminals: RuntimeTerminalSummary[] }>('terminal.list', {
              worktree: `id:${worktreeId}`
            })
          )
          .catch(() => null)
      : null
  const terminal = listed?.result.terminals.find((one) => one.handle === handle)
  return terminal
    ? [agent.paneKey, `remote-found:${environmentId}:${terminal.tabId}:${terminal.leafId}`]
    : undefined
}

export const formatGameDrop = (result: GameDropResult): string =>
  result.matches
    ? [
        `${result.name} names ${result.matches.length} agents; drop one by its key:`,
        ...result.matches.map(
          (one) => `  orca game drop ${one.key}   # ${one.name}${one.host ? ` on ${one.host}` : ''}`
        )
      ].join('\n')
    : result.refusal
      ? `${result.name} not dropped: ${result.refusal}`
      : result.already
        ? `${result.name} is already out of the fleet; orca game adopt ${result.name} brings it back`
        : `${result.name} dropped from the fleet${result.host ? ` (on ${result.host})` : ''}${result.detached ? `, its dispatch ${result.detached} ended` : ''}; its agent and worktree are untouched, and orca game adopt ${result.name} brings it back`

export const ORCHESTRATOR_GAME_DROP_HANDLERS: Record<string, CommandHandler> = {
  'game drop': async ({ flags, client, json }) => {
    const raw = flags.get('name')
    const name = typeof raw === 'string' ? raw.trim() : ''
    if (!name) {
      throw new RuntimeClientError('invalid_argument', 'Name the agent to drop, like ORCA-915.')
    }
    const response = await readCallerGameState(client)
    const state = response.result
    if (state.role !== 'lead') {
      throw new RuntimeClientError('invalid_argument', 'Only the lead drops agents from its fleet.')
    }
    const leadWorktreeId = state.worktree?.id ?? null
    // Why the host or the repo: a found row on this machine may be any project's (ORCA-948).
    const ours = (agent: GameAgent): boolean => isOurGameAgentNamed(agent, name, leadWorktreeId)
    const print = (result: GameDropResult): void => {
      if (!result.dropped) {
        process.exitCode = 1
      }
      printResult({ ...response, result }, json, formatGameDrop)
    }
    if (state.droppedAgents?.some(ours)) {
      return print({ name, dropped: true, already: true })
    }
    const { result: listed } = await client.call<{ workers: GameStopWorker[] }>(
      'orchestration.workerList',
      {}
    )
    const candidates = state.agents.filter((one) => isOurGameAgent(one, leadWorktreeId))
    const byKey = gameMemberKeyMatchesOf(candidates, name, listed.workers)
    const matches = byKey.length > 0 ? byKey : candidates.filter(ours)
    if (matches.length > 1) {
      return print({
        name,
        dropped: false,
        matches: matches.map((one) => ({
          name: one.displayName ?? one.paneKey,
          key: gameRemoveKeyOf(one.paneKey),
          host: one.remote?.host ?? null
        }))
      })
    }
    const agent = matches[0]
    if (!agent) {
      throw new RuntimeClientError(
        'invalid_argument',
        `No agent named ${name} is in this lead's fleet; see \`orca game fleet\`.`
      )
    }
    const host = agent.remote?.host
    const held = new Set(state.agents.flatMap((one) => one.terminalHandle ?? []))
    const live = liveDispatchOf(agent, listed.workers, held)
    const target = gameDropTargetOf(agent, leadWorktreeId)
    // Why: a host that no longer knows the member shows no worktree, so nothing places the drop.
    if (!target) {
      return print({
        name,
        dropped: false,
        ...(host ? { host } : {}),
        ...(live ? { dispatchId: live } : {}),
        refusal: `${host ?? 'its host'} no longer shows its worktree, so there is nothing to keep the drop by; \`orca game stop ${gameRemoveKeyOf(agent.paneKey)}\` ends it`
      })
    }
    const sessions = await remoteMemberSessionsOf(agent)
    if (live) {
      try {
        await client.call('orchestration.workerDetach', { dispatch: live })
      } catch (error) {
        // Why: the home refuses an old host by name, and a lost host answer leaves the member live (ORCA-1326).
        if (!host || !(error instanceof RuntimeClientError)) {
          throw error
        }
        return print({
          name,
          dropped: false,
          host,
          dispatchId: live,
          refusal: `its dispatch ${live} on ${host} is live and was not detached: ${error.message}`
        })
      }
    }
    const { worktreeId, environmentId } = target
    await setGameAgentDropped(
      client,
      agent,
      sessions ? { ...target, sessions } : { worktreeId, environmentId },
      name,
      true
    )
    print({ name, dropped: true, ...(host ? { host } : {}), ...(live ? { detached: live } : {}) })
  }
}
