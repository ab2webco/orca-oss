import type { AgentStatusState } from '../../../shared/agent-status-types'

/**
 * A restored row whose turn had ended still dates that end after an Orca restart, so a later redraw
 * is not activity (ORCA-1839); a restored working row proves nothing until its host confirms it.
 */
export const datesActivityWhenRestored = (state: AgentStatusState): boolean =>
  state === 'done' || state === 'waiting'
