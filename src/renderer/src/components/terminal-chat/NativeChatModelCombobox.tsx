import { useMemo, useRef, useState } from 'react'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandList
} from '@/components/ui/command'
import { translate } from '@/i18n/i18n'
import type { SessionOptionSelectChoice } from '../../../../shared/native-chat-session-options'
import { nativeChatModelDuplicateNameDetails } from '../../../../shared/native-chat-model-duplicate-names'
import {
  nativeChatModelSearchIndex,
  nativeChatModelSearchMatcher,
  nativeChatModelSearchText
} from '../../../../shared/native-chat-model-search'
import { nativeChatSessionChoiceLabel } from './native-chat-session-option-labels'
import { NativeChatSessionOptionWriteGroup } from './NativeChatSessionOptionWriteGroup'
import { NativeChatModelRow } from './NativeChatModelRow'

type NativeChatModelComboboxProps = {
  choices: readonly SessionOptionSelectChoice[]
  currentValue: string | undefined
  /** Choices stay listed and searchable, but cannot be picked. */
  readOnly: boolean
  readOnlyReason: string | null
  /** A write is in flight; the rows take no pick until it settles, and the search stays usable. */
  busy: boolean
  /** Called for a model other than the current one; the list stays as it is. */
  onSelect: (value: string) => void
}

/** Upstream 1.4.304's model combobox: search over the host's rows, with a check on the current one. */
export function NativeChatModelCombobox({
  choices,
  currentValue,
  readOnly,
  readOnlyReason,
  busy,
  onSelect
}: NativeChatModelComboboxProps): React.JSX.Element {
  const searchLabel = translate('components.native-chat.composer.searchModels', 'Search models…')
  const search = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const matcher = useMemo(() => nativeChatModelSearchMatcher(query), [query])
  // Built on a list's first search and reused after; cmdk asks for every row on every keystroke.
  // A query of only "/" or "-" has no matcher and filters nothing.
  const searchTexts = matcher
    ? nativeChatModelSearchIndex(choices, nativeChatSessionChoiceLabel)
    : null
  // Why not cmdk's scorer: it matches scattered letters and reorders the host's list.
  const modelChoiceFilter = (value: string, term: string, keywords?: string[]): number => {
    const matches = term === query ? matcher : nativeChatModelSearchMatcher(term)
    if (!matches) {
      return 1
    }
    const text = searchTexts?.get(value) ?? nativeChatModelSearchText([value, ...(keywords ?? [])])
    return matches(text) ? 1 : 0
  }
  const duplicateDetails = nativeChatModelDuplicateNameDetails(
    choices,
    nativeChatSessionChoiceLabel
  )
  const renderChoice = (choice: SessionOptionSelectChoice) => {
    const current = choice.value === currentValue
    return (
      <NativeChatModelRow
        key={choice.value}
        value={choice.value}
        label={nativeChatSessionChoiceLabel(choice)}
        detail={duplicateDetails.get(choice.value)}
        current={current}
        disabled={readOnly}
        onSelect={() => {
          if (!current) {
            onSelect(choice.value)
          }
        }}
      />
    )
  }
  return (
    <Command
      label={searchLabel}
      filter={modelChoiceFilter}
      defaultValue={currentValue}
      // Upstream's `density="model"`: compact search over rounded 32px rows, on the popover's own surface.
      className="bg-transparent [&_[cmdk-group]]:p-1 [&_[cmdk-input]]:h-8 [&_[cmdk-input]]:text-[13px] [&_[cmdk-item]]:h-8 [&_[cmdk-item]]:rounded-md [&_[cmdk-item]]:px-2 [&_[cmdk-item]]:py-0 [&_[cmdk-item]]:text-[13px]"
    >
      <CommandInput ref={search} placeholder={searchLabel} value={query} onValueChange={setQuery} />
      {readOnly && readOnlyReason ? (
        <div className="px-3 py-1.5 text-xs text-muted-foreground">{readOnlyReason}</div>
      ) : null}
      <CommandList
        className="max-h-[min(233px,60vh)]"
        // cmdk rows override inherited aria-disabled, so announce pending writes on the list too.
        aria-busy={busy}
        // Keep focus in search; model changes can remove or disable the clicked option.
        onMouseDown={(event) => {
          event.preventDefault()
          search.current?.focus()
        }}
      >
        <CommandEmpty>
          {translate(
            'components.native-chat.composer.noModelsMatch',
            'No models match your search.'
          )}
        </CommandEmpty>
        <NativeChatSessionOptionWriteGroup busy={busy}>
          <CommandGroup>{choices.map(renderChoice)}</CommandGroup>
        </NativeChatSessionOptionWriteGroup>
      </CommandList>
    </Command>
  )
}
