import { useEffect, useRef } from 'react'
import type { AgentType } from '../../../../shared/agent-status-types'
import type { CatalogModel } from '../../../../shared/agent-session-option-catalog'
import type {
  SessionOptionDescriptor,
  SessionOptionValue
} from '../../../../shared/native-chat-session-options'
import type { NativeChatPtySessionOptionsSurface } from './native-chat-pty-session-options'
import { useNativeChatPaneStatusLine } from './native-chat-pane-status-line-store'
import { readClaudeSessionOptionsFromStatusLine } from './claude-terminal-session-options'

// Why: a status line Claude drew just before `/model` can land just after it; past this
// window a line is Claude's answer, so a declined or failed pick stops showing.
export const STATUS_LINE_PICK_GRACE_MS = 3000

/** Drops reported values that contradict a pick still inside its grace window. */
export function withoutValuesContradictingPendingPicks(
  values: Record<string, SessionOptionValue>,
  snapshot: readonly SessionOptionDescriptor[],
  inGrace: (optionId: string) => boolean
): Record<string, SessionOptionValue> | null {
  const pending = (id: string) =>
    snapshot.find(
      (descriptor) => descriptor.id === id && descriptor.valueSource === 'dispatched' && inGrace(id)
    )
  const currentOf = (descriptor: SessionOptionDescriptor) => descriptor.kind.currentValue
  const pendingModel = pending('model')
  if (pendingModel && currentOf(pendingModel) !== values.model) {
    return null
  }
  const kept = { ...values }
  for (const id of Object.keys(values)) {
    const waiting = id === 'model' ? undefined : pending(id)
    if (waiting && currentOf(waiting) !== values[id]) {
      delete kept[id]
    }
  }
  return kept
}

/** When each option's current pick went out, so a later status line can overrule it. */
function usePickTimes(surface: NativeChatPtySessionOptionsSurface | null): Map<string, number> {
  const times = useRef(new Map<string, number>())
  useEffect(() => {
    if (!surface) {
      return
    }
    const note = (): void => {
      for (const descriptor of surface.getSnapshot()) {
        if (descriptor.valueSource !== 'dispatched') {
          times.current.delete(descriptor.id)
        } else if (!times.current.has(descriptor.id)) {
          times.current.set(descriptor.id, Date.now())
        }
      }
    }
    note()
    return surface.subscribe(note)
  }, [surface])
  return times.current
}

/** Feeds the model, effort and fast mode a Claude pane's status line reports into its session options. */
export function useClaudeStatusLineSessionOptions(args: {
  agent: AgentType
  paneKey: string | undefined
  surface: NativeChatPtySessionOptionsSurface | null
  readModels: () => readonly CatalogModel[] | undefined
}): void {
  const { agent, paneKey, surface, readModels } = args
  const line = useNativeChatPaneStatusLine(paneKey ?? '')
  const pickTimes = usePickTimes(surface)
  const model = line?.model ?? null
  const effort = line?.effort ?? null
  const fastMode = line?.fastMode ?? null
  // Each post counts, even one naming the same model: after a declined pick it is the answer.
  const postedAt = line?.updatedAt ?? 0
  useEffect(() => {
    if (agent !== 'claude' || !surface || !model) {
      return
    }
    const reported = readClaudeSessionOptionsFromStatusLine(
      { model, effort, fastMode },
      readModels()
    )
    const inGrace = (id: string): boolean =>
      postedAt - (pickTimes.get(id) ?? Number.NEGATIVE_INFINITY) < STATUS_LINE_PICK_GRACE_MS
    const values = reported
      ? withoutValuesContradictingPendingPicks(reported, surface.getSnapshot(), inGrace)
      : null
    if (values) {
      surface.reportSessionOptions(values)
    }
  }, [agent, surface, model, effort, fastMode, postedAt, readModels, pickTimes])
}
