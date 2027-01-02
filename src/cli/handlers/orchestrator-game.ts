import type { CommandHandler } from '../dispatch'
import { printResult } from '../format'
import { RuntimeClientError, type RuntimeClient } from '../runtime-client'
import { gameCallerRole } from './orchestrator-game-board-call'
import { DEFAULT_GAME_LEAD, type OrchestratorGameLead } from '../../shared/orchestrator-game-lead'
import { gameLeadBriefOf } from '../../shared/orchestrator-game-lead-brief'
import type { OrchestratorGameState } from '../../shared/orchestrator-game-state'
import { gameStopLabel } from '../../shared/orchestrator-game-stop-state'
import { withGameMemberIdentity } from '../../shared/orchestrator-game-member-identity'
import { formatGameHostCapacity } from '../../shared/orchestrator-game-host-capacity'
import {
  gameLeadCliOf,
  gameLeadNoModNoteOf,
  gameLeadOpenTabCommandOf,
  gameLeadPaneGapOf,
  gameLeadPlainPaneTextOf,
  type GameLeadPaneGap
} from './orchestrator-game-lead-pane'
import {
  formatGameInherited,
  readGameInherited,
  type GameInherited
} from './orchestrator-game-inherited'
import { leadCompactionsLineOf } from '../../shared/orchestrator-game-lead-compactions'
import { claudeAccountToNameOf } from '../../shared/claude-lead-account-choice'
import { readTerminalClaudeAccount } from '../terminal-claude-account'
import {
  gameLeadPlaceText,
  readGameLeadPlace,
  type GameLeadPlace
} from './orchestrator-game-lead-place'

type GameLeadRegistration = {
  registered?: boolean
  live?: { handle: string }
  resumed?: { handle: string }
  resumeError?: string
  boundRun?: string
}

type GameLeadResult = {
  role: 'lead' | 'member'
  lead: OrchestratorGameLead
  /** Null for a member, and for a pane that is not the project's lead: another one is. */
  brief: string | null
  /** `plain`: a Claude pane without the game mod, which cannot lead (ORCA-1110). */
  outcome?: 'live' | 'resumed' | 'plain'
  /** For `plain`: the command that opens an Agent Teams tab on this pane's account (ORCA-1837). */
  openTab?: string
  /** For `plain`, when `openTab` names a shared pane's account: the command to run if the host refuses it. */
  openTabFallback?: string
  /** Why this lead's pane has no game mod, when it never can. */
  noGameMod?: Exclude<GameLeadPaneGap, 'missing'>
  handle?: string
  /** The lead pane's tab and worktree, so the person can find it (ORCA-717). */
  place?: GameLeadPlace
  resumeError?: string
  fresh?: boolean
  /** The outgoing lead's Run a fresh lead took over, so its members report here (ORCA-1338). */
  boundRun?: string
  /** What this lead takes over; absent unless the brief prints (ORCA-1429). */
  inherited?: GameInherited
}

// Why the prefix: the game mod reads it to keep this session from counting as the lead.
const NOT_LEAD = 'Not the lead:'

function leadOutcomeText(result: GameLeadResult, project: string): string | null {
  if (result.outcome === 'plain' && result.openTab !== undefined) {
    return `${NOT_LEAD} ${gameLeadPlainPaneTextOf(result.openTab, result.openTabFallback)}`
  }
  const where = gameLeadPlaceText(result.place, result.handle ?? '')
  if (result.outcome === 'live') {
    const rotate = result.fresh
      ? ' To rotate, close that lead, then run `orca game lead --fresh` again here.'
      : ''
    return `${NOT_LEAD} ${project}'s lead is live in another pane (${where}), and Orca focused it. Keep working here as a plain session.${rotate}`
  }
  if (result.outcome === 'resumed') {
    // Why: a host that never answers `resumed` to a fresh claim is one that dropped the flag.
    const old = result.fresh ? ' (this Orca host does not support --fresh)' : ''
    return `${NOT_LEAD} Orca reopened ${project}'s lead conversation in a new tab (${where}), with its context${old}. Use that tab; this one is a plain session.`
  }
  return null
}

// Why quiet: an older host, or a pane Orca cannot read, still gets the command, on the account a new tab gets.
async function readGameLeadOpenTab(
  client: RuntimeClient
): Promise<{ openTab: string; openTabFallback?: string }> {
  const report = await readTerminalClaudeAccount({ flags: new Map(), client })
  const { ownership } = report
  const pane =
    ownership.state === 'account'
      ? { accountId: ownership.accountId, pinned: ownership.pinned === true }
      : null
  const command = (claudeAccountId: string | null) =>
    gameLeadOpenTabCommandOf({
      cli: gameLeadCliOf(process.env),
      worktreeId: process.env.ORCA_WORKTREE_ID,
      claudeAccountId
    })
  const named = claudeAccountToNameOf({ pane, newTab: report.newTabAccountId }) ?? null
  // Why a fallback only for a shared pane: the host refuses its account while this pane holds its login.
  return named !== null && pane?.pinned === false
    ? { openTab: command(named), openTabFallback: command(null) }
    : { openTab: command(named) }
}

// Why the folder: a primary worktree's display name is its branch, and an SSH path may use either separator.
export const projectNameOf = (worktree: OrchestratorGameState['worktree']): string =>
  worktree?.path.split(/[\\/]/).findLast((part) => part !== '') ?? 'this project'

// Why: the game mod runs inside the Agent Teams pane, so the pane's own env names its worktree.
const callerParams = () => ({
  worktreeId: process.env.ORCA_WORKTREE_ID,
  terminalHandle: process.env.ORCA_TERMINAL_HANDLE,
  paneKey: process.env.ORCA_PANE_KEY,
  ...gameCallerRole()
})

// Why: with no pane identity the host has no caller to place and answers `lead` to whoever asks (ORCA-1411).
const isUnidentifiedCaller = (): boolean =>
  !process.env.ORCA_TERMINAL_HANDLE && !process.env.ORCA_PANE_KEY && !gameCallerRole().role

const UNIDENTIFIED_TEXT =
  'Orca cannot tell which pane is calling: ORCA_TERMINAL_HANDLE is not set. Run it inside the Orca terminal pane that should lead.'

function unidentifiedGameStateOf<T extends { role?: string; warnings: string[] }>(
  state: T
): Omit<T, 'role'> {
  const { role: _role, ...rest } = state
  return { ...rest, warnings: [...state.warnings, `No role: ${UNIDENTIFIED_TEXT}`] }
}

// Why the env: an older CLI ignores a variable it does not know, where an unknown flag could fail the poll.
const reportParam = <K extends string>(key: K, env: string): Partial<Record<K, unknown>> => {
  const raw = process.env[env]
  if (raw === undefined || raw === '') {
    return {}
  }
  try {
    return { [key]: JSON.parse(raw) as unknown } as Partial<Record<K, unknown>>
  } catch {
    return {}
  }
}

// Why the steward apart from Jev: an older host strips the unknown key and still reads the advisor.
export const paneReportParams = (): { advisor?: unknown; steward?: unknown } => ({
  ...reportParam('advisor', 'ORCA_GAME_ADVISOR'),
  ...reportParam('steward', 'ORCA_GAME_STEWARD')
})

function formatGameState(state: OrchestratorGameState): string {
  const compactions = leadCompactionsLineOf(state.leadCompactions)
  const lines = [
    `Game: ${state.config.mode} (scene ${state.config.scene}, mode from ${state.sources.mode})`,
    // Why optional: an older host sends neither key.
    ...(state.config.render === undefined
      ? []
      : [
          `Render: ${state.config.render} (from ${state.sources.render}), timezone ${state.config.timezone} (from ${state.sources.timezone})`
        ]),
    `Agents: ${state.agents.length}`,
    ...(state.hostCapacity ? formatGameHostCapacity(state.hostCapacity) : []),
    ...(compactions ? [compactions] : [])
  ]
  if (state.review) {
    lines.push(
      `Review: ${state.review.provider} #${state.review.number} ${state.review.state}, CI ${state.review.ci}${state.review.mergeState ? `, merge ${state.review.mergeState}` : ''}`
    )
  }
  if (state.workItem) {
    lines.push(
      `Work item: ${state.workItem.identifier} ${state.workItem.status || state.workItem.statusGroup}`
    )
  }
  if (state.stopped) {
    lines.push(`${gameStopLabel(state.stopped)}: \`orca game resume\` lifts it`)
  }
  const [mine, ...tickets] = state.inboxes ?? []
  if (mine) {
    const others = tickets.filter((one) => one.unread > 0).map((one) => `${one.key} ${one.unread}`)
    lines.push(`Inbox: ${mine.unread} unread${others.length > 0 ? `; ${others.join(', ')}` : ''}`)
  }
  return [...lines, ...state.warnings.map((warning) => `Warning: ${warning}`)].join('\n')
}

export const ORCHESTRATOR_GAME_HANDLERS: Record<string, CommandHandler> = {
  'game open-link': async ({ flags, client, json }) => {
    const raw = flags.get('url')
    const url = typeof raw === 'string' ? raw.trim() : ''
    if (url === '') {
      throw new RuntimeClientError('invalid_argument', 'Name the url to open.')
    }
    const result = await client.call<{ opened: true }>('game.openLink', { url })
    printResult(result, json, () => `Opened ${url} in the system browser`)
  },
  'game state': async ({ client, json }) => {
    const response = await client.call<OrchestratorGameState>('game.state', {
      ...callerParams(),
      ...paneReportParams()
    })
    // Why here, not on the host: an older host's members get the fields too.
    const state = withGameMemberIdentity(response.result)
    printResult(
      { ...response, result: isUnidentifiedCaller() ? unidentifiedGameStateOf(state) : state },
      json,
      formatGameState
    )
  },
  'game lead': async ({ flags, client, json }) => {
    if (isUnidentifiedCaller()) {
      throw new RuntimeClientError('no_caller_terminal', `${NOT_LEAD} ${UNIDENTIFIED_TEXT}`)
    }
    const fresh = flags.get('fresh') === true
    const response = await client.call<OrchestratorGameState>('game.state', callerParams())
    const state = response.result
    const lead = state.lead ?? DEFAULT_GAME_LEAD
    const role = state.role ?? 'lead'
    const project = projectNameOf(state.worktree)
    const gap = role === 'member' ? null : gameLeadPaneGapOf(process.env, state.config)
    let registration: GameLeadRegistration = {}
    if (role !== 'member' && gap !== 'missing') {
      // Why quiet: an older host has no directory, and the brief must still print.
      registration =
        (await client
          .call<GameLeadRegistration>('game.leadRegister', {
            worktreeId: process.env.ORCA_WORKTREE_ID,
            terminalHandle: process.env.ORCA_TERMINAL_HANDLE,
            project,
            label: lead.label ?? '',
            claim: true,
            ...(fresh ? { fresh: true } : {})
          })
          .then((one) => one.result)
          .catch(() => undefined)) ?? {}
    }
    const elsewhere = registration.live ?? registration.resumed
    const place = elsewhere ? await readGameLeadPlace(client, elsewhere.handle) : null
    const brief =
      role === 'member' || elsewhere || gap === 'missing'
        ? null
        : gameLeadBriefOf(lead, project, gameLeadCliOf(process.env), state.locale)
    // Why read again: the state before the claim had none of the Run's members this pane now leads.
    const leads = registration.boundRun
      ? await client
          .call<OrchestratorGameState>('game.state', callerParams())
          .then((one) => one.result)
          .catch(() => state)
      : state
    const inherited = brief === null ? null : await readGameInherited(client, leads)
    const openTab = gap === 'missing' ? await readGameLeadOpenTab(client) : null
    const result: GameLeadResult = {
      role,
      lead,
      brief,
      ...(inherited ? { inherited } : {}),
      ...(openTab !== null ? { outcome: 'plain', ...openTab } : {}),
      ...(elsewhere
        ? { outcome: registration.live ? 'live' : 'resumed', handle: elsewhere.handle }
        : {}),
      ...(place ? { place } : {}),
      ...(gap !== null && gap !== 'missing' && !elsewhere ? { noGameMod: gap } : {}),
      ...(registration.resumeError ? { resumeError: registration.resumeError } : {}),
      ...(fresh ? { fresh: true } : {}),
      ...(registration.boundRun ? { boundRun: registration.boundRun } : {})
    }
    printResult<GameLeadResult>({ ...response, result }, json, (one) => {
      if (one.role === 'member') {
        return 'This session was launched by a lead: work your ticket and report to it, never lead.'
      }
      const notLead = leadOutcomeText(one, project)
      if (notLead !== null || one.brief === null) {
        return notLead ?? ''
      }
      const withNote = one.noGameMod
        ? `${gameLeadNoModNoteOf(one.noGameMod)}\n\n${one.brief}`
        : one.brief
      const text = one.inherited ? `${withNote}\n\n${formatGameInherited(one.inherited)}` : withNote
      if (one.resumeError) {
        return `Orca could not reopen ${project}'s previous lead conversation (${one.resumeError}), so this session is a new lead.\n\n${text}`
      }
      const run = one.boundRun
        ? ` Its Run ${one.boundRun} is now yours, so its members report to you.`
        : ''
      return one.fresh
        ? `Orca retired ${project}'s previous lead conversation, so this session is the new lead.${run}\n\n${text}`
        : text
    })
  }
}
