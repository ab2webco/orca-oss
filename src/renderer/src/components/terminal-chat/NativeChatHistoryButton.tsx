import { History } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { translate } from '@/i18n/i18n'

/** Claude's /resume as a composer button: its list shows as the chat's panel card. */
export function NativeChatHistoryButton({
  disabled,
  onOpen
}: {
  disabled: boolean
  onOpen: () => void
}): React.JSX.Element {
  const label = translate('components.native-chat.composer.history', 'Past conversations')
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={label}
          disabled={disabled}
          onClick={onOpen}
          className="text-muted-foreground pointer-coarse:size-11"
        >
          <History className="size-4" />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={4}>
        {label}
      </TooltipContent>
    </Tooltip>
  )
}
