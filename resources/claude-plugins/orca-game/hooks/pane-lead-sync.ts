import type { GameState } from '../types'
import { leadCharacterOf } from './game-lead'
import { gameStrings } from './game-strings'
import { isMemberPane } from './member-pane'
import { heroNameOf } from './member-character'
import { quest } from './quest-state'

// What the pane learns from each refresh: who heads its replies.

/** This pane's speaker from a game state. */
export function syncPaneLead(state: GameState): void {
  // Why: an older host answers a remote member as a lead, with every session it found (ORCA-1044).
  const isLead = state.role === 'lead' && !isMemberPane(state)
  quest.speaker = heroNameOf(
    isMemberPane(state),
    state.worktree?.displayName,
    isLead ? leadCharacterOf(state, gameStrings().art.lead) : undefined
  )
}
