import type { CommandHandler } from '../dispatch'
import { printResult } from '../format'
import { RuntimeClientError, type RuntimeClient } from '../runtime-client'
import { gameBoardCaller } from './orchestrator-game-board-call'
import { readCallerGameState } from './orchestrator-game-launch'
import { projectNameOf } from './orchestrator-game'
import {
  gameInheritedOf,
  readGameLeadRecords,
  type OwnerQuestionsRead
} from './orchestrator-game-inherited'
import type { GameDecisionList } from '../../shared/orchestrator-game-decisions'
import type { OrchestratorGameState } from '../../shared/orchestrator-game-state'
import {
  gameFleetReportOf,
  type GameFleetRow,
  type GameMemberPhase
} from '../../shared/orchestrator-game-fleet-verbs'
import { leadCompactionsLineOf } from '../../shared/orchestrator-game-lead-compactions'

export type GameHandoffMember = {
  name: string
  ticket: string | null
  /** The paired host it runs on; null on the lead's own Orca. */
  host: string | null
  handle: string | null
  branch: string | null
  /** `#41 open`; null when it has no PR, so its commits may exist only in its worktree. */
  pr: string | null
  phase: GameMemberPhase
  /** What the lead does next for it, or what it waits on. */
  next: string
}

/** What a lead hands the next one, built from Orca's state and never from the lead's memory (ORCA-1338). */
export type GameHandoff = {
  at: string
  project: string
  lead: string | null
  slots: string
  /** The outgoing lead's compactions line; absent from an older host's state (ORCA-1338). */
  compactions: string | null
  members: GameHandoffMember[]
  paused: string[]
  openPrs: string[]
  waiting: string[]
  /** The project's own standing rules from orca.yaml, as the lead brief prints them. */
  rules: string | null
  followUps: string[]
  decisions: string[]
  decisionsTotal: number
  unread: string[]
}

export type GameHandoffResult = GameHandoff & {
  text: string
  /** Where the host kept it; null on an Orca without `game.handoffSave`. */
  path: string | null
}

const memberOf = (row: GameFleetRow): GameHandoffMember => ({
  name: row.name,
  ticket: row.ticket,
  host: row.host,
  handle: row.terminalHandle,
  // Why: a member's worktree reports its ref, and the next lead types the branch name.
  branch: row.branch?.replace(/^refs\/heads\//, '') ?? null,
  pr: row.review,
  phase: row.phase,
  next: row.next
})

function openPrsOf(
  state: Pick<OrchestratorGameState, 'project'>,
  rows: readonly GameFleetRow[]
): string[] {
  const queue = new Map(state.project?.queue?.entries?.map((one) => [one.url, one]) ?? [])
  const queued = (url: string): string => {
    const entry = queue.get(url)
    return entry ? `; merge queue #${entry.position} (${entry.state})` : ''
  }
  const reviews = state.project?.reviews
  const listed = new Set(reviews?.items.map((item) => item.url))
  const ofMembers = rows
    .filter((row) => row.reviewUrl && row.review?.endsWith(' open') && !listed.has(row.reviewUrl))
    .map(
      (row) =>
        `${row.review?.split(' ')[0]} ${row.ticket ?? row.name}: CI ${row.ci ?? 'unknown'}${queued(row.reviewUrl ?? '')}; ${row.reviewUrl}`
    )
  const mine = (reviews?.items ?? []).map(
    (item) => `${item.id} ${item.title}${queued(item.url)}; ${item.url}`
  )
  const more =
    reviews && reviews.total > reviews.items.length
      ? [`${reviews.total - reviews.items.length} more${reviews.url ? `: ${reviews.url}` : ''}`]
      : []
  return [...mine, ...more, ...ofMembers]
}

export function gameHandoffOf(
  state: OrchestratorGameState,
  owner: OwnerQuestionsRead | null,
  trail: GameDecisionList | null,
  now = Date.now(),
  callerHandle: string | null = null
): GameHandoff {
  const fleet = gameFleetReportOf(state, now)
  const inherited = gameInheritedOf(state, owner, trail, now)
  return {
    at: new Date(now).toISOString(),
    project: projectNameOf(state.worktree),
    // Why the caller's: a lead pane with no agent row yet is still the one the host let write it.
    lead: state.agents.find((agent) => agent.isLeader)?.terminalHandle ?? callerHandle,
    slots: inherited.slots,
    compactions: leadCompactionsLineOf(state.leadCompactions),
    members: fleet.rows.map(memberOf),
    paused: inherited.paused,
    openPrs: openPrsOf(state, fleet.rows),
    waiting: inherited.waiting,
    rules: state.lead?.rules?.trim() || null,
    followUps: inherited.followUps,
    decisions: inherited.decisions,
    decisionsTotal: inherited.decisionsTotal,
    unread: inherited.unread
  }
}

const section = (head: string, lines: readonly string[]): string[] =>
  lines.length === 0 ? [] : ['', `## ${head} (${lines.length})`, ...lines.map((one) => `- ${one}`)]

function memberLine(one: GameHandoffMember): string {
  const where = one.host ? `on ${one.host}` : 'on the lead’s Orca'
  const handle = one.handle ? `, handle ${one.handle}` : ', no Orca terminal'
  const branch = one.branch ? `, branch ${one.branch}` : ''
  const pr = one.pr
    ? `PR ${one.pr}`
    : one.branch
      ? 'no PR yet, so its commits may exist only in its worktree'
      : 'no PR yet'
  return `${one.ticket ?? one.name} ${where}${handle}${branch}: ${one.phase}; ${pr}; next: ${one.next}`
}

export function formatGameHandoff(handoff: GameHandoff): string {
  return [
    `# Lead handoff: ${handoff.project}`,
    '',
    `Written ${handoff.at} by lead ${handoff.lead ?? '(unknown handle)'} from Orca's state: the fleet, PRs, owner questions and the decision trail.`,
    `Slots: ${handoff.slots}`,
    ...(handoff.compactions ? [handoff.compactions] : []),
    ...section('Members', handoff.members.map(memberLine)),
    ...section('Paused', handoff.paused),
    ...section('Open PRs', handoff.openPrs),
    ...section('Waiting', handoff.waiting),
    ...(handoff.rules ? ['', '## Standing project rules (orca.yaml)', handoff.rules] : []),
    ...section('Pending follow-ups', handoff.followUps),
    ...section(
      `Recent decisions, latest of ${handoff.decisionsTotal} in orca game decision list`,
      handoff.decisions
    ),
    ...(handoff.unread.length > 0
      ? [
          '',
          `Not read from this Orca: ${handoff.unread.join(', ')}; update Orca Lab if it is older.`
        ]
      : []),
    '',
    'Next lead: run `orca game lead` for the standing rules, then `orca game fleet`.'
  ].join('\n')
}

/** Writes the lead's handoff from state and saves it on the host; path is null on an older host. */
export async function writeGameHandoff(
  client: RuntimeClient,
  state: OrchestratorGameState
): Promise<{ handoff: GameHandoff; text: string; path: string | null }> {
  const { owner, trail } = await readGameLeadRecords(client)
  const handoff = gameHandoffOf(
    state,
    owner,
    trail,
    Date.now(),
    process.env.ORCA_TERMINAL_HANDLE ?? null
  )
  const text = formatGameHandoff(handoff)
  // Why only an older host prints unsaved: a refusal (another pane leads) must not read as success.
  const path = await client
    .call<{ path: string }>('game.handoffSave', { ...gameBoardCaller(), text })
    .then((one) => one.result.path)
    .catch((error: unknown) => {
      if (error instanceof RuntimeClientError && error.code === 'method_not_found') {
        return null
      }
      throw error
    })
  return { handoff, text, path }
}

export const ORCHESTRATOR_GAME_HANDOFF_HANDLERS: Record<string, CommandHandler> = {
  'game handoff': async ({ client, json }) => {
    const response = await readCallerGameState(client)
    const state = response.result
    if (state.role === 'member') {
      throw new RuntimeClientError(
        'invalid_argument',
        'A member writes no handoff: it reports to its lead.'
      )
    }
    const { handoff, text, path: saved } = await writeGameHandoff(client, state)
    const result: GameHandoffResult = { ...handoff, text, path: saved }
    printResult({ ...response, result }, json, (one) =>
      [
        text,
        '',
        one.path
          ? `Saved on the Orca host: ${one.path}`
          : 'Not saved: this Orca has no handoff store; update Orca Lab, or keep the text above.'
      ].join('\n')
    )
  }
}
