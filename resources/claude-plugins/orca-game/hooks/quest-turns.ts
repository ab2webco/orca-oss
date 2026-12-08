import { activityOf, phaseOf } from './quest-policy'
import { quest } from './quest-runtime'

// What the lead's own tool calls and finished turns do to the scene: its phase, prop and caption.

export function questToolCall(tool: string, input: unknown, agentId: string | undefined): void {
  if (agentId !== undefined) {
    return
  }
  quest.phase = phaseOf(tool, input) ?? quest.phase
  quest.caption = activityOf(tool, input)
}

export function questTurnComplete(agentId: string | undefined): void {
  if (agentId !== undefined) {
    return
  }
  quest.caption = ''
}
