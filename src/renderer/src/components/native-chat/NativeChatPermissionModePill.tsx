import {
  ChevronDown,
  FilePen,
  ListChecks,
  ShieldCheck,
  ShieldOff,
  Sparkles,
  type LucideIcon
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { translate } from '@/i18n/i18n'
import { cn } from '@/lib/utils'
import type { NativeChatPermissionMode } from './native-chat-permission-mode'
import {
  useNativeChatPermissionMode,
  type NativeChatPermissionModeControl
} from './use-native-chat-permission-mode'

function modeLabel(mode: NativeChatPermissionMode): string {
  switch (mode) {
    case 'ask':
      return translate('components.native-chat.permissionMode.ask', 'Ask')
    case 'acceptEdits':
      return translate('components.native-chat.permissionMode.acceptEdits', 'Accept edits')
    case 'plan':
      return translate('components.native-chat.permissionMode.plan', 'Plan')
    case 'auto':
      return translate('components.native-chat.permissionMode.auto', 'Auto')
    case 'bypass':
      return translate('components.native-chat.permissionMode.bypass', 'Skip permissions')
  }
}

function modeHint(mode: NativeChatPermissionMode): string {
  switch (mode) {
    case 'ask':
      return translate(
        'components.native-chat.permissionMode.askHint',
        'Asks before edits and commands'
      )
    case 'acceptEdits':
      return translate(
        'components.native-chat.permissionMode.acceptEditsHint',
        'Edits files without asking'
      )
    case 'plan':
      return translate(
        'components.native-chat.permissionMode.planHint',
        'Plans first, changes nothing'
      )
    case 'auto':
      return translate(
        'components.native-chat.permissionMode.autoHint',
        'Decides which actions need approval'
      )
    case 'bypass':
      return translate(
        'components.native-chat.permissionMode.bypassHint',
        'Skips every permission prompt'
      )
  }
}

const MODE_ICON: Record<NativeChatPermissionMode, LucideIcon> = {
  ask: ShieldCheck,
  acceptEdits: FilePen,
  plan: ListChecks,
  auto: Sparkles,
  bypass: ShieldOff
}

// Why: only bypass carries color, and only on its icon; every label stays neutral.
function ModeIcon({
  mode,
  className
}: {
  mode: NativeChatPermissionMode
  className: string
}): React.JSX.Element {
  const Icon = MODE_ICON[mode]
  return (
    <Icon
      data-native-chat-permission-mode-icon={mode}
      className={cn(className, mode === 'bypass' && 'text-destructive')}
    />
  )
}

// Why no bypass row unless active: a session can only enter bypass if it was started with it.
// It stays enabled so the current mode reads as selected; picking it again changes nothing.
const SELECTABLE: readonly NativeChatPermissionMode[] = ['ask', 'acceptEdits', 'plan', 'auto']

/** Claude Code's permission mode beside the composer, read from its footer and changed with Shift+Tab (ORCA-1687, S1). */
export function NativeChatPermissionModePill({
  control,
  isWorking
}: {
  control: NativeChatPermissionModeControl
  isWorking: boolean
}): React.JSX.Element {
  const { mode, switching, select } = control
  const rows = mode === 'bypass' ? [...SELECTABLE, 'bypass' as const] : SELECTABLE
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild disabled={isWorking || switching}>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          data-native-chat-permission-mode={mode}
          aria-label={translate(
            'components.native-chat.permissionMode.label',
            'Permission mode: {{value0}}',
            { value0: modeLabel(mode) }
          )}
          className="text-muted-foreground"
        >
          <ModeIcon mode={mode} className="size-3" />
          <span>{modeLabel(mode)}</span>
          <ChevronDown className="size-3" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="top" collisionPadding={8} className="w-64">
        <DropdownMenuRadioGroup
          value={mode}
          onValueChange={(value) => {
            if (value !== mode) {
              select(value as NativeChatPermissionMode)
            }
          }}
        >
          {rows.map((row) => (
            <DropdownMenuRadioItem key={row} value={row}>
              <ModeIcon mode={row} className="size-3.5 shrink-0 text-muted-foreground" />
              <div className="min-w-0 py-0.5">
                <div>{modeLabel(row)}</div>
                <div className="text-xs font-normal text-muted-foreground">{modeHint(row)}</div>
              </div>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Claude panes only: the footer-driven mode pill, or nothing while the footer shows no mode. */
export function NativeChatPermissionModeSlot({
  agent,
  isWorking,
  ...screen
}: {
  agent: string
  terminalTabId: string
  targetPtyId: string | null
  readTerminalScreen: (() => string | null) | undefined
  isWorking: boolean
}): React.JSX.Element | null {
  const control = useNativeChatPermissionMode({ enabled: agent === 'claude', ...screen })
  return control ? <NativeChatPermissionModePill control={control} isWorking={isWorking} /> : null
}
