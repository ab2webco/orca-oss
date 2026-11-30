import type { CommandHandler } from '../dispatch'
import { printResult } from '../format'
import { RuntimeClientError } from '../runtime-client'
import { callGameBoard } from './orchestrator-game-board-call'

export type GameRetireLeadResult = {
  retired: boolean
  project?: string | null
  label?: string | null
  handle?: string | null
  reason?: 'not_found' | 'running' | 'ambiguous' | 'restoring'
  matches?: { project: string; label: string }[]
  unboundRuns?: string[]
}

const nameOf = (lead: string, result: GameRetireLeadResult): string =>
  result.label || result.project || lead

export function formatGameRetireLead(lead: string, result: GameRetireLeadResult): string {
  if (result.retired) {
    const runs = result.unboundRuns?.length ?? 0
    return `${nameOf(lead, result)} retired: Orca no longer lists it or keeps its conversation${
      runs > 0 ? `, and its ${runs === 1 ? 'Run' : `${runs} Runs`} no longer name it` : ''
    }. Its members, if any, show to the current lead as an earlier lead's; \`orca game remove\` clears them.`
  }
  switch (result.reason) {
    case 'running':
      return `${lead} not retired: its agent still runs in ${result.handle ?? 'its pane'}. End it there first.`
    case 'restoring':
      return `${lead} not retired: it is still being restored after the restart. Try again in a minute.`
    case 'ambiguous':
      return [
        `${lead} names ${result.matches?.length ?? 0} leads; retire one by its label or project:`,
        ...(result.matches ?? []).map(
          (one) => `  orca game retire-lead "${one.label || one.project}"   # ${one.project}`
        )
      ].join('\n')
    case 'not_found':
    case undefined:
      return `No lead on this Orca host has the handle, label or project ${lead}; see \`orca game leads\`.`
  }
}

export const ORCHESTRATOR_GAME_RETIRE_LEAD_HANDLERS: Record<string, CommandHandler> = {
  'game retire-lead': async ({ flags, client, json }) => {
    const raw = flags.get('lead')
    const lead = typeof raw === 'string' ? raw.trim() : ''
    if (!lead) {
      throw new RuntimeClientError(
        'invalid_argument',
        'Name the lead to retire by its handle, label or project, like "Run home".'
      )
    }
    const response = await callGameBoard<GameRetireLeadResult>(
      client,
      'game.leadRetire',
      { lead },
      'lead retirement'
    )
    if (!response.result.retired) {
      process.exitCode = 1
    }
    printResult(response, json, (result) => formatGameRetireLead(lead, result))
  }
}
