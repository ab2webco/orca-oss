import type { GameState } from '../types'
import { leadCharacterOf } from './game-lead'
import { gameStrings } from './game-strings'
import { leadStateOf } from './lead-state'
import { isMemberPane } from './member-pane'
import { heroNameOf } from './member-character'
import { quest } from './quest-state'

// What the pane learns from each refresh: the lead's own state, and who heads its replies.

/** The lead's state and this pane's speaker from a game state. */
export function syncPaneLead(state: GameState): void {
  // Why: an older host answers a remote member as a lead, with every session it found (ORCA-1044).
  const isLead = state.role === 'lead' && !isMemberPane(state)
  quest.leadState = isLead ? leadStateOf(state) : undefined
  quest.speaker = heroNameOf(
    isMemberPane(state),
    state.worktree?.displayName,
    isLead ? leadCharacterOf(state, gameStrings().art.lead) : undefined
  )
}
