import { translate } from '@/i18n/i18n'
import type {
  SessionOptionDescriptor,
  SessionOptionSelectChoice
} from '../../../../shared/native-chat-session-options'
import {
  nativeChatModelPillLabel,
  nativeChatSessionChoiceLabel
} from './native-chat-session-option-labels'

/** Models listed before the "more models" fold; the catalog orders them newest first. */
export const MODEL_PICKER_PRIMARY_COUNT = 4

/** The pill's text: the model and, once reported, its effort ("Opus 5.5 · Medium"). */
export function modelPickerPillLabel(
  model: SessionOptionDescriptor,
  effort: SessionOptionDescriptor | null
): string {
  const modelLabel = nativeChatModelPillLabel(model)
  if (
    !effort ||
    effort.valueSource === 'unknown' ||
    effort.kind.type !== 'select' ||
    !effort.kind.currentValue ||
    model.valueSource === 'unknown'
  ) {
    return modelLabel
  }
  const current = effort.kind.currentValue
  const choice = effort.kind.choices.find((candidate) => candidate.value === current) ?? {
    value: current,
    label: current
  }
  return translate('components.native-chat.composer.modelEffortLabel', '{{value0}} · {{value1}}', {
    value0: modelLabel,
    value1: nativeChatSessionChoiceLabel(choice)
  })
}

/** Newest models first, the rest behind "more"; the current model always stays visible. */
export function modelPickerSections(
  choices: readonly SessionOptionSelectChoice[],
  currentValue: string | undefined,
  primaryCount: number = MODEL_PICKER_PRIMARY_COUNT
): { primary: SessionOptionSelectChoice[]; older: SessionOptionSelectChoice[] } {
  const current = choices.find((choice) => choice.value === currentValue)
  const head = choices.slice(0, primaryCount)
  const primary =
    current && !head.includes(current) ? [...head.slice(0, primaryCount - 1), current] : head
  return { primary, older: choices.filter((choice) => !primary.includes(choice)) }
}

export function filterModelPickerChoices(
  choices: readonly SessionOptionSelectChoice[],
  query: string
): SessionOptionSelectChoice[] {
  const needle = query.trim().toLowerCase()
  if (!needle) {
    return [...choices]
  }
  return choices.filter(
    (choice) =>
      choice.label.toLowerCase().includes(needle) || choice.value.toLowerCase().includes(needle)
  )
}

export type ModelPickerLayout = {
  model: SessionOptionDescriptor
  effort: SessionOptionDescriptor | null
  toggles: SessionOptionDescriptor[]
}

/** The picker's parts, or null when the snapshot holds a control it cannot show truthfully
 *  (a picker-only or flip-only action, an unknown toggle, one model): those keep the old pills. */
export function modelPickerLayout(
  snapshot: readonly SessionOptionDescriptor[]
): ModelPickerLayout | null {
  const model = snapshot.find((descriptor) => descriptor.category === 'model')
  if (!model || model.action || model.kind.type !== 'select' || model.kind.choices.length < 2) {
    return null
  }
  let effort: SessionOptionDescriptor | null = null
  const toggles: SessionOptionDescriptor[] = []
  for (const descriptor of snapshot) {
    if (descriptor === model) {
      continue
    }
    if (descriptor.action) {
      return null
    }
    if (descriptor.id === 'effort' && descriptor.kind.type === 'select' && !effort) {
      effort = descriptor
    } else if (descriptor.kind.type === 'boolean' && descriptor.kind.currentValue !== undefined) {
      toggles.push(descriptor)
    } else {
      return null
    }
  }
  return { model, effort, toggles }
}
