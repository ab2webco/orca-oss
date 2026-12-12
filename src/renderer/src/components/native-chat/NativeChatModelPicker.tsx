import { useMemo, useState } from 'react'
import { Check, ChevronDown, Loader2, Search } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { translate } from '@/i18n/i18n'
import { cn } from '@/lib/utils'
import type {
  SessionOptionDescriptor,
  SessionOptionsSurface,
  SessionOptionValue
} from '../../../../shared/native-chat-session-options'
import {
  filterModelPickerChoices,
  modelPickerPillLabel,
  modelPickerSections,
  type ModelPickerLayout
} from './native-chat-model-picker-model'
import {
  nativeChatSessionChoiceLabel,
  nativeChatSessionOptionLabel
} from './native-chat-session-option-labels'

type SelectChoices = Extract<SessionOptionDescriptor['kind'], { type: 'select' }>['choices']

// Why the description in a tooltip: its price line never fits a row, and a cut line reads broken.
function ModelRow(props: {
  label: string
  description?: string
  selected: boolean
  disabled: boolean
  onSelect: () => void
}): React.JSX.Element {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={props.selected}
      disabled={props.disabled}
      onClick={props.onSelect}
      title={props.description}
      className={cn(
        'flex w-full min-w-0 items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm outline-none',
        'hover:bg-accent focus-visible:bg-accent disabled:pointer-events-none disabled:opacity-50'
      )}
    >
      <span className="min-w-0 flex-1">{props.label}</span>
      {props.selected ? <Check className="size-3.5 shrink-0" aria-hidden /> : null}
    </button>
  )
}

// Why buttons, not a slider: an effort Orca has not seen selects nothing instead of a made-up level.
function EffortRow(props: {
  effort: SessionOptionDescriptor
  disabled: boolean
  onChange: (value: string) => void
}): React.JSX.Element | null {
  const { kind } = props.effort
  if (kind.type !== 'select') {
    return null
  }
  const current = props.effort.valueSource === 'unknown' ? undefined : kind.currentValue
  return (
    <div className="flex items-center gap-2 px-2 py-1.5">
      <span className="shrink-0 text-xs text-muted-foreground">
        {nativeChatSessionOptionLabel(props.effort)}
      </span>
      <div
        role="radiogroup"
        aria-label={nativeChatSessionOptionLabel(props.effort)}
        className="flex min-w-0 flex-1 rounded-md bg-muted p-0.5"
      >
        {kind.choices.map((choice) => (
          <button
            key={choice.value}
            type="button"
            role="radio"
            aria-checked={choice.value === current}
            aria-label={nativeChatSessionChoiceLabel(choice)}
            disabled={props.disabled || !props.effort.settable}
            onClick={() => choice.value !== current && props.onChange(choice.value)}
            className={cn(
              'min-w-0 flex-1 truncate rounded-sm px-1 py-0.5 text-xs text-muted-foreground',
              'hover:text-foreground disabled:pointer-events-none disabled:opacity-50',
              choice.value === current && 'bg-background font-medium text-foreground shadow-xs'
            )}
          >
            {choice.value}
          </button>
        ))}
      </div>
    </div>
  )
}

const NO_CHOICES: SelectChoices = []

/** One popover for the model and its effort, like upstream's: search, newest models first with
 *  the older ones folded, then the effort levels (ORCA-1697). */
export function NativeChatModelPicker(props: {
  surface: SessionOptionsSurface
  layout: ModelPickerLayout
  isWorking: boolean
}): React.JSX.Element {
  const { surface, layout, isWorking } = props
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [olderOpen, setOlderOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const modelKind = layout.model.kind
  const choices: SelectChoices = modelKind.type === 'select' ? modelKind.choices : NO_CHOICES
  const currentModel = modelKind.type === 'select' ? modelKind.currentValue : undefined
  const searching = query.trim() !== ''
  const sections = useMemo(() => {
    if (searching) {
      return { primary: filterModelPickerChoices(choices, query), older: [] }
    }
    return modelPickerSections(choices, currentModel)
  }, [choices, currentModel, query, searching])

  const apply = (descriptor: SessionOptionDescriptor, value: SessionOptionValue): void => {
    setPending(true)
    void surface
      .setOption(descriptor.id, value)
      .catch((error) => {
        toast.error(
          translate(
            'components.native-chat.composer.optionUpdateFailed',
            'Could not update option'
          ),
          { description: error instanceof Error ? error.message : String(error) }
        )
      })
      .finally(() => setPending(false))
  }
  const locked = isWorking || pending || !layout.model.settable
  const label = modelPickerPillLabel(layout.model, layout.effort)
  const dispatched = [layout.model, layout.effort].some(
    (descriptor) => descriptor?.valueSource === 'dispatched'
  )

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) {
          setQuery('')
          setOlderOpen(false)
        }
      }}
    >
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild disabled={isWorking || pending}>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              aria-label={translate(
                'components.native-chat.composer.pillAccessibleName',
                '{{value0}} {{value1}}',
                {
                  value0: translate('components.native-chat.composer.model', 'Model'),
                  value1: label
                }
              )}
              className="max-w-56 text-muted-foreground"
            >
              {dispatched ? <Loader2 className="size-3 animate-spin" aria-hidden /> : null}
              <span className={cn('truncate', dispatched && 'opacity-60')}>{label}</span>
              <ChevronDown className="size-3" />
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={4}>
          {translate('components.native-chat.composer.model', 'Model')}
        </TooltipContent>
      </Tooltip>
      <PopoverContent align="start" side="top" collisionPadding={8} className="w-96 p-1.5">
        <div className="relative px-1 pb-1.5">
          <Search className="pointer-events-none absolute top-2 left-3 size-3.5 text-muted-foreground" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={translate('components.native-chat.composer.searchModels', 'Search models')}
            aria-label={translate('components.native-chat.composer.searchModels', 'Search models')}
            className="h-8 pl-7 text-sm"
          />
        </div>
        <div
          role="radiogroup"
          aria-label={translate('components.native-chat.composer.model', 'Model')}
        >
          {sections.primary.map((choice) => (
            <ModelRow
              key={choice.value}
              label={nativeChatSessionChoiceLabel(choice)}
              description={choice.description}
              selected={choice.value === currentModel}
              disabled={locked}
              onSelect={() => apply(layout.model, choice.value)}
            />
          ))}
          {searching && sections.primary.length === 0 ? (
            <div className="px-2 py-2 text-xs text-muted-foreground">
              {translate('components.native-chat.composer.noModelMatches', 'No models match')}
            </div>
          ) : null}
          {sections.older.length > 0 ? (
            <>
              <button
                type="button"
                aria-expanded={olderOpen}
                onClick={() => setOlderOpen((value) => !value)}
                className="flex w-full items-center justify-between rounded-sm px-2 py-1.5 text-xs text-muted-foreground hover:bg-accent"
              >
                {translate(
                  'components.native-chat.composer.moreModels',
                  'More models ({{value0}})',
                  {
                    value0: sections.older.length
                  }
                )}
                <ChevronDown
                  className={cn('size-3 transition-transform', olderOpen && 'rotate-180')}
                />
              </button>
              {olderOpen
                ? sections.older.map((choice) => (
                    <ModelRow
                      key={choice.value}
                      label={nativeChatSessionChoiceLabel(choice)}
                      description={choice.description}
                      selected={choice.value === currentModel}
                      disabled={locked}
                      onSelect={() => apply(layout.model, choice.value)}
                    />
                  ))
                : null}
            </>
          ) : null}
        </div>
        {layout.effort && !searching ? (
          <div className="mt-1 border-t border-border pt-1">
            <EffortRow
              effort={layout.effort}
              disabled={isWorking || pending}
              onChange={(value) => layout.effort && apply(layout.effort, value)}
            />
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  )
}
