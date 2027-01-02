import { DEFAULT_GAME_PUSH_PROMPT, renderGameLaunchPrompt } from './orchestrator-game-lead'
import {
  gameFleetMembersOf,
  gameFleetRowOf,
  type GameFleetInput,
  type GameFleetRow
} from './orchestrator-game-fleet-verbs'
import { isFinishedMember } from './orchestrator-game-member-finished'
import { byPhase } from './orchestrator-game-member-phase'
import type { GameAgent } from './orchestrator-game-state'

export type GamePushEntry = {
  row: GameFleetRow
  action: 'push' | 'leave' | 'needs-you'
  reason: string
  /** What is sent, only for `push`. */
  prompt?: string
}

/**
 * Every member not finished, or only the named ones: idle ones get the project's continue prompt,
 * the rest are left alone.
 */
export function gamePushPlanOf(
  state: GameFleetInput,
  only?: ReadonlySet<GameAgent>
): GamePushEntry[] {
  const template = state.lead?.pushPrompt ?? DEFAULT_GAME_PUSH_PROMPT
  const entries = gameFleetMembersOf(state)
    .filter((agent) => (only ? only.has(agent) : !isFinishedMember(agent)))
    .map((agent): GamePushEntry => {
      const row = gameFleetRowOf(agent)
      const base = { row }
      if (isFinishedMember(agent)) {
        return { ...base, action: 'leave', reason: 'finished' }
      }
      if (row.phase === 'needs-you') {
        return {
          ...base,
          action: 'needs-you',
          reason: 'waiting on a question or dialog: the person or the lead answers it'
        }
      }
      if (row.found) {
        return { ...base, action: 'leave', reason: 'found: not launched by this lead' }
      }
      if (row.phase === 'working') {
        return { ...base, action: 'leave', reason: row.backgroundWaitSince ? row.next : 'working' }
      }
      if (row.phase === 'limited') {
        return { ...base, action: 'leave', reason: `limited by its account: ${row.next}` }
      }
      if (row.phase === 'unknown' || row.phase === 'asleep') {
        return { ...base, action: 'leave', reason: `${row.phase}: ${row.next}` }
      }
      if (!row.terminalHandle) {
        return { ...base, action: 'leave', reason: 'no terminal to send to' }
      }
      const prompt = renderGameLaunchPrompt(template, {
        id: row.ticket ?? '',
        title: agent.workItem?.title ?? '',
        url: agent.workItem?.url ?? '',
        status: agent.workItem?.status
      })
      return { ...base, action: 'push', reason: 'idle', prompt }
    })
  return byPhase(entries, (entry) => entry.row.phase)
}
