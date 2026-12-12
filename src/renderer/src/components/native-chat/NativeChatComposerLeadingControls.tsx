import { History } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { translate } from '@/i18n/i18n'
import type { NativeChatPickerItem } from './native-chat-picker-items'
import { NativeChatPermissionModeSlot } from './NativeChatPermissionModePill'

const RESUME_COMMAND: Extract<NativeChatPickerItem, { kind: 'command' }> = {
  kind: 'command',
  id: 'command:resume',
  name: 'resume',
  skillCollision: false
}

/** The controls after "+": past conversations (Claude's /resume, shown as the chat's panel) and the permission mode. */
export function NativeChatComposerLeadingControls({
  agent,
  isWorking,
  disabled,
  onCommand,
  ...screen
}: {
  agent: string
  terminalTabId: string
  targetPtyId: string | null
  readTerminalScreen: (() => string | null) | undefined
  isWorking: boolean
  disabled: boolean
  onCommand: (command: Extract<NativeChatPickerItem, { kind: 'command' }>) => void
}): React.JSX.Element {
  const label = translate('components.native-chat.composer.history', 'Past conversations')
  return (
    <>
      {agent === 'claude' ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={label}
              disabled={disabled || isWorking}
              onClick={() => onCommand(RESUME_COMMAND)}
              className="text-muted-foreground pointer-coarse:size-11"
            >
              <History className="size-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={4}>
            {label}
          </TooltipContent>
        </Tooltip>
      ) : null}
      <NativeChatPermissionModeSlot agent={agent} isWorking={isWorking} {...screen} />
    </>
  )
}
