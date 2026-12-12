import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { SessionOptionDescriptor } from '../../../../shared/native-chat-session-options'
import { NativeChatModelCombobox } from './NativeChatModelCombobox'

/** The model pill opening upstream's searchable model list in place of a plain menu. */
export function NativeChatModelPicker(props: {
  model: SessionOptionDescriptor & { kind: { type: 'select' } }
  label: string
  accessibleName: string
  tooltip: React.ReactNode
  disabled: boolean
  readOnlyReason: string | null
  busy: boolean
  onSelect: (value: string) => void
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const { model } = props
  return (
    <Popover open={open} onOpenChange={(next) => setOpen(next && !props.disabled)}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild disabled={props.disabled}>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              aria-label={props.accessibleName}
              className="max-w-48 text-muted-foreground"
            >
              <span className="truncate">{props.label}</span>
              <ChevronDown className="size-3" />
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={4}>
          {props.tooltip}
        </TooltipContent>
      </Tooltip>
      <PopoverContent
        // Why end: the pill's label changes under an open picker; only its right edge stays put.
        align="end"
        side="top"
        collisionPadding={8}
        className="flex w-72 max-w-(--radix-popover-content-available-width) flex-col p-0"
      >
        <NativeChatModelCombobox
          choices={model.kind.choices}
          currentValue={model.kind.currentValue}
          readOnly={!model.settable}
          readOnlyReason={props.readOnlyReason}
          busy={props.busy}
          onSelect={props.onSelect}
        />
      </PopoverContent>
    </Popover>
  )
}
