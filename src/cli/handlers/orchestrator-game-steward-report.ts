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
import { teamStewardLabelOf } from '../../shared/team-panel-steward'

// `orca game steward-report <ticket>` (ORCA-1387): the member's own usage by phase, from the
// ticket's steward log, against the session's launch model as the fixed baseline. All estimated.

export type GameStewardReportResult = { ticket: string; savings: GameStewardSavings | null }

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

export function formatGameStewardReport(result: GameStewardReportResult): string {
  const savings = result.savings
  if (savings === null) {
    return `No steward decision for ${result.ticket} in this project carried the member's usage yet.`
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
    `${result.ticket} · the member's usage by phase (estimated) · baseline: ${baselines}, the launch model`,
    ...rows,
    total,
    `${footer} Counts the member's main-loop requests up to its steward's latest decision.`
  ].join('\n')
}

export const ORCHESTRATOR_GAME_STEWARD_REPORT_HANDLERS: Record<string, CommandHandler> = {
  'game steward-report': async ({ flags, client, json }) => {
    const raw = flags.get('ticket')
    const ticket = typeof raw === 'string' ? raw.trim().toUpperCase() : ''
    if (!TICKET.test(ticket)) {
      throw new RuntimeClientError(
        'invalid_argument',
        'Name the ticket: orca game steward-report <ticket>'
      )
    }
    const response = await callGameBoard<{ ticket: string; entries: GameStewardDecision[] }>(
      client,
      'game.stewardLog',
      { ...gameBoardCaller(), ticket },
      'steward logs'
    )
    const savings = gameStewardSavingsOf(response.result.entries)
    printResult({ ...response, result: { ticket, savings } }, json, formatGameStewardReport)
  }
}
