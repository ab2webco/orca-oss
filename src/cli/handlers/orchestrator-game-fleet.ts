import type { CommandHandler } from '../dispatch'
import { gameFleetDroppedOf } from './orchestrator-game-fleet-dropped'
import { printResult } from '../format'
import { RuntimeClientError } from '../runtime-client'
import {
  formatFleet,
  formatHeldStop,
  formatPush,
  formatSweep,
  formatWave,
  type GamePushResult,
  type GameSweepResult,
  type GameWaveResult
} from './orchestrator-game-fleet-format'
import { launchGameMember, readCallerGameState } from './orchestrator-game-launch'
import { isLaunchUnderway, launchNotStartedError } from './orchestrator-game-launch-result'
import { gameLaunchChoiceOf, parseGameLaunchFlags } from './orchestrator-game-launch-options'
import { DEFAULT_GAME_LEAD } from '../../shared/orchestrator-game-lead'
import { memberRosterOf } from '../../shared/orchestrator-game-member-names'
import { formatStop, stopGameMembers } from './orchestrator-game-stop'
import { gamePushMembersOf } from './orchestrator-game-push-targets'
import { agentOfRow, recordFreedMember } from './orchestrator-game-history-record'
import {
  gameFleetReportOf,
  gameWavePlanOf,
  localGameFreeOf
} from '../../shared/orchestrator-game-fleet-verbs'
import { gamePushPlanOf } from '../../shared/orchestrator-game-push-plan'
import { gameSweepOf, gameSweepReadyOf } from '../../shared/orchestrator-game-sweep'
import { openPrWarningOf } from '../../shared/orchestrator-game-open-prs'
import { sendFollowingRemoteMember, sendOnHost } from './remote-member-terminal-send'
import { observedGameEventsOf } from '../../shared/orchestrator-game-observed-events'
import { postGameEvents } from './orchestrator-game-board-call'
import {
  holdGameStop,
  readStopNow,
  refuseWhileStopped,
  tellStillRunning
} from './orchestrator-game-hold'
import { gameStopRefusal } from '../../shared/orchestrator-game-stop-state'
import {
  closeFinished,
  sweepFreed,
  sweptDispatchOf,
  type SweepWorkerRow
} from './orchestrator-game-sweep-close'

const TICKET = /^[A-Z0-9][A-Z0-9_-]{0,39}$/

const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

export function ticketsOf(flags: Map<string, string | boolean>): string[] {
  const raw = flags.get('tickets')
  const tickets =
    typeof raw === 'string'
      ? raw
          .toUpperCase()
          .split(/[\s,]+/)
          .filter(Boolean)
      : []
  const bad = tickets.find((ticket) => !TICKET.test(ticket))
  if (bad) {
    throw new RuntimeClientError('invalid_argument', `${bad} is not a ticket id like CIN-12.`)
  }
  return tickets
}

export const ORCHESTRATOR_GAME_FLEET_HANDLERS: Record<string, CommandHandler> = {
  'game fleet': async ({ client, json }) => {
    const response = await readCallerGameState(client)
    await postGameEvents(client, observedGameEventsOf(response.result.agents))
    const { githubBudget, localHost, leadCompactions } = response.result
    // Why alone too: this machine's row is where other projects' share of its cap shows (ORCA-1284).
    const hostCapacity = response.result.hostCapacity ?? (localHost?.others ? [localHost] : null)
    const fleet = {
      ...gameFleetReportOf(response.result),
      ...gameFleetDroppedOf(response.result),
      ...(githubBudget ? { githubBudget } : {}),
      ...(hostCapacity ? { hostCapacity } : {}),
      ...(leadCompactions === undefined ? {} : { leadCompactions })
    }
    printResult({ ...response, result: fleet }, json, formatFleet)
  },
  'game wave': async ({ flags, client, cwd, json }) => {
    const tickets = ticketsOf(flags)
    const rawRepo = flags.get('repo')
    const repo = typeof rawRepo === 'string' && rawRepo.trim() !== '' ? rawRepo.trim() : null
    const dryRun = flags.get('dry-run') === true
    const overrides = parseGameLaunchFlags(flags)
    const response = await readCallerGameState(client)
    const state = response.result
    refuseWhileStopped(state, 'the wave')
    gameLaunchChoiceOf(overrides, state.lead ?? DEFAULT_GAME_LEAD)
    const openPrWarning = openPrWarningOf(state)
    if (openPrWarning) {
      console.error(`Warning: ${openPrWarning}`)
    }
    const fleet = gameFleetReportOf(state)
    const wave: GameWaveResult = {
      dryRun,
      cap: fleet.cap,
      free: localGameFreeOf(fleet),
      ...(fleet.hosts ? { hosts: fleet.hosts } : {}),
      ...gameWavePlanOf(state, tickets),
      launched: [],
      failed: []
    }
    const launchedOnAccount = new Map<string, string[]>()
    const namesTaken: string[] = []
    const onGlobalLogin: string[] = []
    for (const ticket of dryRun ? [] : wave.launch) {
      // Why re-read: STOP set while this wave runs refuses every ticket not yet launched.
      const stopped = await readStopNow(client)
      if (stopped) {
        wave.failed.push({ ticket, error: gameStopRefusal(stopped, ticket) })
        process.exitCode = 1
        continue
      }
      try {
        const launched = await launchGameMember({
          client,
          state,
          ticket,
          repo,
          flags,
          cwd,
          overrides,
          launched: launchedOnAccount,
          namesTaken,
          onGlobalLogin
        })
        if (launched.name && launched.state !== 'failed') {
          namesTaken.push(launched.name)
        }
        if (launched.globalLogin) {
          onGlobalLogin.push(ticket)
        }
        if (launched.accountId) {
          launchedOnAccount.set(launched.accountId, [
            ...(launchedOnAccount.get(launched.accountId) ?? []),
            ticket
          ])
        }
        if (isLaunchUnderway(launched)) {
          wave.launched.push(launched)
        } else {
          wave.failed.push({ ticket, error: launchNotStartedError(launched).message })
          process.exitCode = 1
        }
      } catch (error) {
        wave.failed.push({ ticket, error: errorText(error) })
        process.exitCode = 1
      }
    }
    printResult({ ...response, result: wave }, json, formatWave)
  },
  'game sweep': async ({ flags, client, json }) => {
    const close = flags.get('close') === true
    const response = await readCallerGameState(client)
    await postGameEvents(client, observedGameEventsOf(response.result.agents))
    const entries = gameSweepOf(response.result)
    const ready = gameSweepReadyOf(response.result)
    const sweep: GameSweepResult = {
      closed: close,
      finished: entries,
      ...(ready.length > 0 ? { ready } : {})
    }
    // Why a remote member counts: with no terminal it is still released by its dispatch (ORCA-1483).
    if (
      close &&
      entries.some((entry) => entry.row.terminalHandle || entry.foundOnHost || entry.row.host)
    ) {
      const { result } = await client.call<{ workers: SweepWorkerRow[] }>(
        'orchestration.workerList',
        {}
      )
      sweep.finished = []
      for (const entry of entries) {
        const member = entry.foundOnHost
          ? response.result.agents.find((agent) => agent.paneKey === entry.foundOnHost?.paneKey)
          : agentOfRow(response.result, entry.row)
        const dispatch = sweptDispatchOf(entry, member, result.workers)
        const closed = await closeFinished(client, entry, dispatch)
        // Why after: a member its close or release kept is still there, so it was never freed (ORCA-1396).
        const history =
          member && sweepFreed(closed)
            ? await recordFreedMember({
                client,
                member,
                workers: result.workers,
                dispatch,
                roster: memberRosterOf(response.result)
              })
            : null
        sweep.finished.push({ ...entry, ...(history ? { history } : {}), closed })
      }
    }
    printResult({ ...response, result: sweep }, json, formatSweep)
  },
  'game push': async ({ flags, client, json }) => {
    const dryRun = flags.get('dry-run') === true
    const response = await readCallerGameState(client)
    refuseWhileStopped(response.result, 'the push')
    const only = await gamePushMembersOf(client, response.result, flags)
    const push: GamePushResult = { dryRun, members: [] }
    for (const entry of gamePushPlanOf(response.result, only)) {
      const handle = entry.row.terminalHandle
      if (dryRun || entry.action !== 'push' || !handle) {
        push.members.push({ ...entry, sent: false })
        continue
      }
      const params = {
        terminal: handle,
        text: entry.prompt,
        enter: true,
        agentPrompt: true,
        client: { id: 'orca-cli', type: 'desktop' }
      }
      // Why (ORCA-976): a remote member's handle is a pane of its host, never of this home; from a
      // remote client the home's environment ids are not this CLI's, so the home names the host.
      const remote = client.isRemote ? undefined : agentOfRow(response.result, entry.row)?.remote
      try {
        const { result } = remote
          ? await sendOnHost(
              { host: remote.host, environmentId: remote.environmentId ?? remote.host },
              params
            )
          : await sendFollowingRemoteMember(client, params)
        push.members.push({
          ...entry,
          sent: result.send.accepted,
          ...(result.send.refusedReason ? { refusedReason: result.send.refusedReason } : {})
        })
      } catch (error) {
        push.members.push({ ...entry, sent: false, error: errorText(error) })
        process.exitCode = 1
      }
    }
    printResult({ ...response, result: push }, json, formatPush)
  },
  'game stop': async ({ flags, client, json }) => {
    const raw = flags.get('tickets')
    // Why not ticketsOf: a dispatch id or pane key is matched as typed, never upper-cased.
    const tickets = typeof raw === 'string' ? raw.split(/[\s,]+/).filter(Boolean) : []
    const all = flags.get('all') === true
    const holdFlag = flags.get('hold') === true
    if (tickets.length === 0 && !all) {
      throw new RuntimeClientError('invalid_argument', 'Name the tickets to stop, or pass --all.')
    }
    if (holdFlag && !all) {
      throw new RuntimeClientError(
        'invalid_argument',
        '--hold stops the whole project: pass --all, not tickets.'
      )
    }
    const response = await readCallerGameState(client)
    const hold = holdFlag ? await holdGameStop(client) : null
    const stop = await stopGameMembers(client, response.result, all ? 'all' : tickets)
    if (!hold) {
      printResult({ ...response, result: stop }, json, formatStop)
      return
    }
    const handles = new Map(
      gameFleetReportOf(response.result).rows.map((row) => [
        row.ticket ?? row.name,
        row.terminalHandle
      ])
    )
    const told = await tellStillRunning(
      client,
      stop,
      (ticket, name) => handles.get(ticket ?? name) ?? null
    )
    printResult({ ...response, result: { ...stop, hold, told } }, json, formatHeldStop)
  }
}
