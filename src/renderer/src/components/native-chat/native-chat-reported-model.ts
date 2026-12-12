import { useMemo } from 'react'
import type {
  SessionOptionDescriptor,
  SessionOptionSelectChoice
} from '../../../../shared/native-chat-session-options'
import { useNativeChatPaneStatusLine } from './native-chat-pane-status-line-store'

function compact(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9.]/g, '')
}

function matchingChoice(
  choices: readonly SessionOptionSelectChoice[],
  reported: string
): SessionOptionSelectChoice | null {
  const needle = compact(reported)
  return (
    choices.find(
      (choice) => compact(choice.label) === needle || compact(choice.value) === needle
    ) ?? null
  )
}

/** When Orca has not seen the model, show the one the pane's Claude reported instead of a generic "Model". */
export function withReportedNativeChatModel(
  snapshot: SessionOptionDescriptor[],
  reported: string | null | undefined
): SessionOptionDescriptor[] {
  const label = reported?.trim()
  const model = snapshot.find((descriptor) => descriptor.category === 'model')
  // Why only `unknown`: an applied, dispatched or default value is Orca's own, newer than a report.
  if (!label || !model || model.valueSource !== 'unknown' || model.kind.type !== 'select') {
    return snapshot
  }
  const choice = matchingChoice(model.kind.choices, label)
  // Why no new row for an unlisted model: picking it would send a value the catalog never offered.
  const reportedModel: SessionOptionDescriptor = {
    ...model,
    kind: { ...model.kind, currentValue: choice?.value ?? label },
    valueSource: 'reported'
  }
  return snapshot.map((descriptor) => (descriptor === model ? reportedModel : descriptor))
}

export function useNativeChatReportedModelSnapshot(
  paneKey: string,
  snapshot: SessionOptionDescriptor[]
): SessionOptionDescriptor[] {
  const reported = useNativeChatPaneStatusLine(paneKey)?.model
  return useMemo(() => withReportedNativeChatModel(snapshot, reported), [snapshot, reported])
}
