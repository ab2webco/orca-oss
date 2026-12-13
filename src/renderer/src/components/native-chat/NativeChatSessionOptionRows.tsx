import { Check, Zap } from 'lucide-react'
import { translate } from '@/i18n/i18n'
import { cn } from '@/lib/utils'
import type {
  SessionOptionDescriptor,
  SessionOptionValue
} from '../../../../shared/native-chat-session-options'
import {
  nativeChatSessionChoiceLabel,
  nativeChatSessionOptionDisabledReason,
  nativeChatSessionOptionLabel
} from './native-chat-session-option-labels'
import { NativeChatSessionOptionWriteGroup } from './NativeChatSessionOptionWriteGroup'
import { NativeChatEffortSlider } from './NativeChatEffortSlider'

const CHIP =
  'flex h-6 items-center gap-1 rounded-md border border-border px-2 text-xs transition-colors hover:bg-accent disabled:opacity-50'

/** Upstream's Fast chip: pressed when Claude reports fast mode on; a click flips it. */
function FastModeChip(props: {
  descriptor: SessionOptionDescriptor
  onSet: (value: SessionOptionValue) => void
  onInvoke: () => void
}): React.JSX.Element {
  const { descriptor } = props
  const known = descriptor.kind.type === 'boolean' ? descriptor.kind.currentValue : undefined
  return (
    <div className="mt-1 flex items-center gap-2">
      <button
        type="button"
        aria-pressed={known === true}
        disabled={!descriptor.settable}
        onClick={() => (known === undefined ? props.onInvoke() : props.onSet(!known))}
        className={cn(CHIP, known === true && 'bg-accent text-accent-foreground')}
      >
        <Zap className="size-3" />
        {translate('components.native-chat.composer.optionValue.fast', 'Fast')}
      </button>
    </div>
  )
}

/** Upstream's stepped effort slider; the choices come weakest first. */
function EffortSlider(props: {
  descriptor: SessionOptionDescriptor
  busy: boolean
  onSet: (value: SessionOptionValue) => void
}): React.JSX.Element | null {
  const { descriptor } = props
  if (descriptor.kind.type !== 'select') {
    return null
  }
  const stops = descriptor.kind.choices.map((choice) => ({
    value: choice.value,
    label: nativeChatSessionChoiceLabel(choice)
  }))
  return (
    <div className="mt-1 flex">
      <NativeChatEffortSlider
        stops={stops}
        value={descriptor.kind.currentValue}
        onValueChange={props.onSet}
        ariaLabel={nativeChatSessionOptionLabel(descriptor)}
        labelSizers={[...stops.map((stop) => stop.label), '—']}
        disabled={!descriptor.settable}
        busy={props.busy}
      />
    </div>
  )
}

type Choice = { value: string; label: string; checked: boolean }

function descriptorChoices(descriptor: SessionOptionDescriptor): Choice[] | null {
  if (descriptor.kind.type === 'select') {
    return descriptor.kind.choices.map((choice) => ({
      value: choice.value,
      label: nativeChatSessionChoiceLabel(choice),
      checked: choice.value === descriptor.kind.currentValue
    }))
  }
  if (descriptor.kind.type === 'boolean') {
    const current = descriptor.kind.currentValue
    return [
      {
        value: 'on',
        label: translate('components.native-chat.composer.optionValue.on', 'On'),
        checked: current === true
      },
      {
        value: 'off',
        label: translate('components.native-chat.composer.optionValue.off', 'Off'),
        checked: current === false
      }
    ]
  }
  return null
}

/** The picker's option rows under the model list: one labelled radio row per session option. */
export function NativeChatSessionOptionRows(props: {
  options: readonly SessionOptionDescriptor[]
  busy: boolean
  onSet: (descriptor: SessionOptionDescriptor, value: SessionOptionValue) => void
  onInvoke: (descriptor: SessionOptionDescriptor) => void
}): React.JSX.Element | null {
  if (props.options.length === 0) {
    return null
  }
  return (
    <NativeChatSessionOptionWriteGroup busy={props.busy} className="border-t border-border p-1">
      {props.options.map((descriptor) => {
        const reason = nativeChatSessionOptionDisabledReason(descriptor.disabledReason)
        const fast = descriptor.id === 'fastMode' && descriptor.kind.type === 'boolean'
        const effort = descriptor.id === 'effort' && !descriptor.action
        const choices = descriptor.action || fast ? null : descriptorChoices(descriptor)
        const disabled = !descriptor.settable
        return (
          <div key={descriptor.id} className="px-2 py-1.5" data-option-id={descriptor.id}>
            <div className="text-xs text-muted-foreground">
              {nativeChatSessionOptionLabel(descriptor)}
              {reason && disabled ? ` · ${reason}` : ''}
            </div>
            {descriptor.kind.type === 'boolean' &&
            descriptor.kind.currentValue === undefined &&
            choices ? (
              <div className="mt-0.5 text-xs text-muted-foreground">
                {translate(
                  'components.native-chat.composer.valueUnknown',
                  'Current value unknown — pick On or Off'
                )}
              </div>
            ) : null}
            {effort && descriptor.kind.type === 'select' ? (
              <EffortSlider
                descriptor={descriptor}
                busy={props.busy}
                onSet={(value) => props.onSet(descriptor, value)}
              />
            ) : fast ? (
              <FastModeChip
                descriptor={descriptor}
                onSet={(value) => props.onSet(descriptor, value)}
                onInvoke={() => props.onInvoke(descriptor)}
              />
            ) : choices ? (
              <div role="radiogroup" className="mt-1 flex flex-wrap gap-1">
                {choices.map((choice) => (
                  <button
                    key={choice.value}
                    type="button"
                    role="radio"
                    aria-checked={choice.checked}
                    disabled={disabled}
                    onClick={() => {
                      if (!choice.checked) {
                        props.onSet(
                          descriptor,
                          descriptor.kind.type === 'boolean' ? choice.value === 'on' : choice.value
                        )
                      }
                    }}
                    className={cn(CHIP, choice.checked && 'bg-accent text-accent-foreground')}
                  >
                    {choice.checked ? <Check className="size-3" /> : null}
                    {choice.label}
                  </button>
                ))}
              </div>
            ) : (
              <button
                type="button"
                disabled={disabled}
                onClick={() => props.onInvoke(descriptor)}
                className="mt-1 h-6 rounded-md border border-border px-2 text-xs hover:bg-accent disabled:opacity-50"
              >
                {descriptor.action?.type === 'agent-picker'
                  ? translate(
                      'components.native-chat.composer.chooseInAgentPicker',
                      'Choose in agent picker…'
                    )
                  : translate('components.native-chat.composer.toggleOption', 'Toggle {{value0}}', {
                      value0: nativeChatSessionOptionLabel(descriptor).toLowerCase()
                    })}
              </button>
            )}
          </div>
        )
      })}
    </NativeChatSessionOptionWriteGroup>
  )
}
