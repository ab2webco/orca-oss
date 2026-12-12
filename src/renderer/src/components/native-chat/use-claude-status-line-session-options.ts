import { useEffect } from 'react'
import type { AgentType } from '../../../../shared/agent-status-types'
import type { CatalogModel } from '../../../../shared/agent-session-option-catalog'
import type {
  SessionOptionDescriptor,
  SessionOptionValue
} from '../../../../shared/native-chat-session-options'
import type { NativeChatPtySessionOptionsSurface } from './native-chat-pty-session-options'
import { useNativeChatPaneStatusLine } from './native-chat-pane-status-line-store'
import { readClaudeSessionOptionsFromStatusLine } from './claude-terminal-session-options'

/**
 * Drops reported values that contradict a pick still waiting for Claude to confirm it:
 * a status line posted just before `/model` or `/effort` would otherwise undo the pick.
 */
export function withoutValuesContradictingPendingPicks(
  values: Record<string, SessionOptionValue>,
  snapshot: readonly SessionOptionDescriptor[]
): Record<string, SessionOptionValue> | null {
  const pending = (id: string) =>
    snapshot.find((descriptor) => descriptor.id === id && descriptor.valueSource === 'dispatched')
  const currentOf = (descriptor: SessionOptionDescriptor) =>
    descriptor.kind.type === 'select' ? descriptor.kind.currentValue : undefined
  const pendingModel = pending('model')
  if (pendingModel && currentOf(pendingModel) !== values.model) {
    return null
  }
  const pendingEffort = pending('effort')
  if (pendingEffort && 'effort' in values && currentOf(pendingEffort) !== values.effort) {
    const { effort: _effort, ...rest } = values
    return rest
  }
  return values
}

/** Feeds the model and effort a Claude pane's status line reports into its session options. */
export function useClaudeStatusLineSessionOptions(args: {
  agent: AgentType
  paneKey: string | undefined
  surface: NativeChatPtySessionOptionsSurface | null
  readModels: () => readonly CatalogModel[] | undefined
}): void {
  const { agent, paneKey, surface, readModels } = args
  const line = useNativeChatPaneStatusLine(paneKey ?? '')
  const model = line?.model ?? null
  const effort = line?.effort ?? null
  useEffect(() => {
    if (agent !== 'claude' || !surface || !model) {
      return
    }
    const reported = readClaudeSessionOptionsFromStatusLine({ model, effort }, readModels())
    const values = reported
      ? withoutValuesContradictingPendingPicks(reported, surface.getSnapshot())
      : null
    if (values) {
      surface.reportSessionOptions(values)
    }
  }, [agent, surface, model, effort, readModels])
}
