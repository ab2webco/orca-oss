import type { CommandHandler } from '../dispatch'
import { printResult } from '../format'
import { RuntimeClientError } from '../runtime-client'
import { callGameBoard, gameBoardCaller } from './orchestrator-game-board-call'
import {
  gameStewardSavingsOf,
  type GameStewardSavings,
  type GameStewardUsageTotal
} from '../../shared/orchestrator-game-steward-usage'
import type { GameStewardDecision } from '../../shared/orchestrator-game-member-steward'
import { teamStewardLabelOf, teamStewardPickText } from '../../shared/team-panel-steward'
import type {
  GameStewardOutcome,
  GameStewardRework
} from '../../shared/orchestrator-game-steward-outcome'
import type { GameStewardRun } from '../../shared/orchestrator-game-steward-runs'
import {
  gameStewardTicketRunsOf,
  type GameStewardProjectSummary,
  type GameStewardReworkCount
} from '../../shared/orchestrator-game-steward-summary'

// `orca game steward-report <ticket>` (ORCA-1387): the member's own usage by phase, from the
// ticket's steward log, against the session's launch model as the fixed baseline. All estimated.
// With the PR outcomes Orca kept, its phase runs and the rework after them; with no ticket, the
// project's summary (ORCA-1605).

export type GameStewardReportResult = {
  ticket: string
  savings: GameStewardSavings | null
  /** Absent from an Orca that keeps no outcome (before ORCA-1605). */
  runs?: GameStewardRun[]
  settled?: boolean
  hasOutcome?: boolean
}

const TICKET = /^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/

const tokensText = (count: number): string =>
  count < 1_000
    ? String(Math.round(count))
    : count < 1_000_000
      ? `${Math.round(count / 1_000)}k`
      : `${(count / 1_000_000).toFixed(1)}M`

const usdText = (usd: number): string => `$${usd.toFixed(2)}`

const tokensLine = (one: GameStewardUsageTotal): string =>
  `in ${tokensText(one.input)} · out ${tokensText(one.output)} · cache ${tokensText(one.cacheRead)} read, ${tokensText(one.cacheWrite)} written`

/** Dollars on a paid login; on a subscription, the share of the baseline's plan usage it used. */
function costText(one: GameStewardUsageTotal, isPaid: boolean, isTotal: boolean): string {
  if (one.usd === null || one.baselineUsd === null) {
    return 'not priced: a model is missing from the price table'
  }
  const saved = one.baselineUsd - one.usd
  const share = one.baselineUsd > 0 ? Math.round((saved / one.baselineUsd) * 100) : 0
  if (!isPaid) {
    const way = share >= 0 ? 'less' : 'more'
    return isTotal
      ? `about ${Math.abs(share)} % ${way} plan usage than the baseline alone`
      : `${Math.abs(share)} % ${way} plan usage than the baseline`
  }
  const against = `${usdText(one.usd)} against ${usdText(one.baselineUsd)}`
  return saved >= 0
    ? `${against}: saved ${usdText(saved)} (${share} %)`
    : `${against}: cost ${usdText(-saved)} more (${-share} %)`
}

function savingsLines(ticket: string, savings: GameStewardSavings | null): string[] {
  if (savings === null) {
    return [`No steward decision for ${ticket} in this project carried the member's usage yet.`]
  }
  const baselines = savings.baselines.map(teamStewardLabelOf).join(', ')
  const width = Math.max(5, ...savings.phases.map((one) => (one.phase ?? 'none').length))
  const rows = savings.phases.map((one) => {
    const models = one.models.map(teamStewardLabelOf).join(', ')
    const cost = costText(one, savings.isPaid, false)
    return `  ${(one.phase ?? 'none').padEnd(width)}  ${models} · ${tokensLine(one)} · ${cost}`
  })
  const total = `  ${'total'.padEnd(width)}  ${tokensLine(savings.total)} · ${costText(savings.total, savings.isPaid, true)}`
  const footer = savings.isPaid
    ? "Estimated from the steward's price table."
    : "A subscription pays no per-token price: plan usage is estimated from the steward's price table."
  return [
    `${ticket} · the member's usage by phase (estimated) · baseline: ${baselines}, the launch model`,
    ...rows,
    total,
    `${footer} Counts the member's main-loop requests up to its steward's latest decision.`
  ]
}

const REWORK_TEXT: Record<GameStewardRework['kind'], (ref: string | null) => string> = {
  'ci-red': (ref) => `CI red${ref ? ` at ${ref.slice(0, 10)}` : ''}`,
  'changes-requested': () => 'changes requested',
  'review-threads': (ref) => `${ref ?? 'new'} review threads`,
  reopened: () => 'reopened'
}

const timeText = (at: number): string => new Date(at).toISOString().slice(5, 16).replace('T', ' ')

function runLine(run: GameStewardRun, isPaid: boolean, settled: boolean): string {
  const lowered = [run.lowered.model && 'model', run.lowered.effort && 'effort'].filter(Boolean)
  const pick = `${teamStewardPickText(run.pick)}${lowered.length > 0 ? ` (lowered: ${lowered.join(', ')})` : ''}`
  const cost =
    run.usd === null || run.baselineUsd === null || (run.usd === 0 && run.baselineUsd === 0)
      ? null
      : costText({ ...run, input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, isPaid, false)
  const reworks = [...new Set(run.reworks.map((one) => REWORK_TEXT[one.kind](one.ref)))]
  const outcome =
    reworks.length > 0 ? `then ${reworks.join(', ')}` : settled ? 'no rework' : 'no rework yet'
  return `  ${timeText(run.startedAt)}  ${run.phase.padEnd(9)}  ${[pick, cost, outcome].filter(Boolean).join(' · ')}`
}

export function formatGameStewardReport(result: GameStewardReportResult): string {
  const lines = savingsLines(result.ticket, result.savings)
  const runs = result.runs ?? []
  if (runs.length === 0) {
    return lines.join('\n')
  }
  const isPaid = result.savings?.isPaid ?? false
  const head = result.hasOutcome
    ? `${result.ticket} · phase runs (UTC) and the rework that followed, against each session's launch pick`
    : `${result.ticket} · phase runs (UTC) · no PR outcome recorded yet`
  return [
    ...lines,
    '',
    head,
    ...runs.map((run) => runLine(run, isPaid, result.settled === true))
  ].join('\n')
}

const rateText = ({ runs, reworked }: GameStewardReworkCount): string =>
  runs === 0 ? '-' : `${reworked}/${runs} reworked (${Math.round((reworked / runs) * 100)} %)`

const dayText = (at: number | null): string =>
  at === null ? '?' : new Date(at).toISOString().slice(0, 10)

export function formatGameStewardSummary(summary: GameStewardProjectSummary): string {
  if (summary.tickets === 0) {
    return 'No steward log in this project yet.'
  }
  const days = `${dayText(summary.from)} to ${dayText(summary.to)}`
  const rows = summary.phases.map((one) => {
    const cost = one.cost ? costText(one.cost, summary.isPaid, false) : 'no usage carried'
    return `  ${one.phase.padEnd(9)}  lowered ${rateText(one.lowered)} · kept ${rateText(one.kept)} · ${cost}`
  })
  const total = summary.total
    ? `  ${'total'.padEnd(9)}  ${costText(summary.total, summary.isPaid, true)}`
    : `  ${'total'.padEnd(9)}  no decision carried the member's usage yet`
  return [
    `Steward outcome summary · ${summary.tickets} tickets, ${summary.settled} with a merged or closed PR · ${days}`,
    ...rows,
    total,
    "Rework counts runs of tickets whose PR merged or closed: CI red, changes requested, new review threads or a reopen after the run. Lowered means below the session's launch model or effort. Costs are estimated against the launch model."
  ].join('\n')
}

export const ORCHESTRATOR_GAME_STEWARD_REPORT_HANDLERS: Record<string, CommandHandler> = {
  'game steward-report': async ({ flags, client, json }) => {
    const raw = flags.get('ticket')
    const ticket = typeof raw === 'string' ? raw.trim().toUpperCase() : ''
    if (ticket === '') {
      const response = await callGameBoard<GameStewardProjectSummary>(
        client,
        'game.stewardSummary',
        gameBoardCaller(),
        'steward outcome summaries'
      )
      printResult(response, json, formatGameStewardSummary)
      return
    }
    if (!TICKET.test(ticket)) {
      throw new RuntimeClientError(
        'invalid_argument',
        'Name a ticket, or none for the project: orca game steward-report [<ticket>]'
      )
    }
    const response = await callGameBoard<{
      ticket: string
      entries: (GameStewardDecision & { session: string | null })[]
      outcomes?: GameStewardOutcome[]
    }>(client, 'game.stewardLog', { ...gameBoardCaller(), ticket }, 'steward logs')
    const { entries, outcomes } = response.result
    const savings = gameStewardSavingsOf(entries)
    const { runs, settled } = gameStewardTicketRunsOf({ ticket, entries, outcomes: outcomes ?? [] })
    const result = { ticket, savings, runs, settled, hasOutcome: (outcomes ?? []).length > 0 }
    printResult({ ...response, result }, json, formatGameStewardReport)
  }
}
