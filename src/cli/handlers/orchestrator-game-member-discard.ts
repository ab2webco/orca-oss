import type { CommandHandler } from '../dispatch'
import { printResult } from '../format'
import type { RuntimeRpcSuccess } from '../runtime-client'
import { gameBoardCaller } from './orchestrator-game-board-call'
import {
  formatStoppedTerminal,
  stopDiscardedTerminals
} from './orchestrator-game-open-member-terminal'
import { gameFleetMembersOf, ticketOfMember } from '../../shared/orchestrator-game-fleet-verbs'
import type { OrchestratorGameState } from '../../shared/orchestrator-game-state'

type Client = Parameters<CommandHandler>[0]['client']

type DiscardState = Pick<
  OrchestratorGameState,
  | 'agents'
  | 'pausedMembers'
  | 'queuedMembers'
  | 'unlistedMembers'
  | 'pausedMembersError'
  | 'savedMemberTickets'
>

export type GameDiscardPlan = {
  /** What `game.memberDiscard` is asked to free. */
  tickets: string[] | 'all'
  /** Named tickets a live member holds: its saved record is that member's, so it stays. */
  held: { ticket: string; name: string }[]
  /** Named tickets with no saved record, so nothing frees them (ORCA-1542). */
  unsaved: string[]
}

/**
 * What `resume-members --discard` frees. Why: the runtime drops every saved record of a named
 * ticket, and `all` drops live members' records too, so their next restart cannot resume them (ORCA-1433).
 */
export function gameDiscardPlanOf(state: DiscardState, named: readonly string[]): GameDiscardPlan {
  const live = new Map(
    gameFleetMembersOf(state).flatMap((agent) => {
      const ticket = agent.found ? null : ticketOfMember(agent)
      return ticket ? [[ticket, agent.displayName ?? ticket] as const] : []
    })
  )
  if (named.length > 0) {
    const free = named.filter((ticket) => !live.has(ticket))
    // Why: an older host sends no saved tickets, so the runtime's answer is the only word on those.
    const saved = state.savedMemberTickets
    return {
      tickets: saved ? free.filter((ticket) => saved.includes(ticket)) : free,
      held: named.flatMap((ticket) => {
        const name = live.get(ticket)
        return name ? [{ ticket, name }] : []
      }),
      unsaved: saved ? free.filter((ticket) => !saved.includes(ticket)) : []
    }
  }
  // Why `all` for an unreadable file: only it sets the file aside, kept, so nothing is lost.
  if (live.size === 0 || state.pausedMembersError) {
    return { tickets: 'all', held: [], unsaved: [] }
  }
  return { tickets: listedTicketsOf(state), held: [], unsaved: [] }
}

const listedTicketsOf = (state: DiscardState): string[] => [
  ...new Set(
    [...(state.pausedMembers ?? []), ...(state.unlistedMembers ?? [])].map((one) => one.ticket)
  )
]

const heldText = (held: GameDiscardPlan['held']): string =>
  held.length > 0
    ? ` · kept, a live member holds it: ${held.map((one) => `${one.ticket} (${one.name})`).join(', ')}`
    : ''

const unsavedText = (unsaved: readonly string[]): string =>
  unsaved.length > 0 ? ` · nothing saved to free: ${unsaved.join(', ')}` : ''

/** `resume-members --discard [--dry-run]`: frees saved members no live member holds. */
export async function discardGameMembers(
  client: Client,
  response: RuntimeRpcSuccess<DiscardState>,
  args: { named: readonly string[]; dryRun: boolean; json: boolean }
): Promise<void> {
  const state = response.result
  const plan = gameDiscardPlanOf(state, args.named)
  if (args.dryRun) {
    // Why the saved tickets for `all`: the runtime frees finished records too, which no list shows.
    const wouldFree =
      plan.tickets === 'all' ? (state.savedMemberTickets ?? listedTicketsOf(state)) : plan.tickets
    const setAside = plan.tickets === 'all' && state.pausedMembersError !== undefined
    // Why: the runtime withdraws the queued start of each record it frees (ORCA-1037).
    const wouldWithdraw = (state.queuedMembers ?? [])
      .map((one) => one.ticket)
      .filter((ticket) => wouldFree.includes(ticket))
    printResult(
      {
        ...response,
        result: {
          dryRun: true,
          wouldFree,
          wouldWithdraw,
          held: plan.held,
          unsaved: plan.unsaved,
          setAside
        }
      },
      args.json,
      (result) =>
        result.setAside
          ? 'Would set the unreadable members file aside, kept, and start a new record.'
          : [
              `Would free ${result.wouldFree.length}: ${result.wouldFree.join(', ') || 'none'}${heldText(result.held)}${unsavedText(result.unsaved)}`,
              ...(result.wouldWithdraw.length > 0
                ? [
                    `Would withdraw the queued start of ${result.wouldWithdraw.join(', ')}; it never starts.`
                  ]
                : [])
            ].join('\n')
    )
    return
  }
  const discarded =
    plan.tickets.length === 0
      ? { ...response, result: { discarded: [] as string[], setAside: null as string | null } }
      : await client.call<{ discarded: string[]; setAside: string | null; withdrawn?: string[] }>(
          'game.memberDiscard',
          {
            ...gameBoardCaller(),
            tickets: plan.tickets
          }
        )
  const unsaved =
    plan.tickets === 'all'
      ? []
      : [
          ...plan.unsaved,
          ...plan.tickets.filter((ticket) => !discarded.result.discarded.includes(ticket))
        ]
  const stopped = await stopDiscardedTerminals(
    client,
    (state.pausedMembers ?? []).filter((one) => discarded.result.discarded.includes(one.ticket))
  )
  printResult(
    { ...response, result: { ...discarded.result, held: plan.held, unsaved, stopped } },
    args.json,
    (result) =>
      result.setAside
        ? `Set the unreadable members file aside at ${result.setAside}; new members are saved from now on.`
        : [
            `Freed ${result.discarded.length}: ${result.discarded.join(', ') || 'none'}${heldText(result.held)}${unsavedText(result.unsaved)}`,
            ...('withdrawn' in result && result.withdrawn?.length
              ? [`Withdrew the queued start of ${result.withdrawn.join(', ')}; it never starts.`]
              : []),
            ...result.stopped.map(formatStoppedTerminal)
          ].join('\n')
  )
}
