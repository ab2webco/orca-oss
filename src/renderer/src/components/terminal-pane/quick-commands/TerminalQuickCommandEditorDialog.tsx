// ORCA-1718 stand-in: opens our own quick-command dialog, converting between our and upstream's agent unions.
import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { useAppStore } from '../../../store/index'
import {
  getRepoExecutionHostId,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import type { TerminalQuickCommand } from '../../../../../shared/terminal/quick-commands/terminal-quick-command-types'
import type { TerminalQuickCommand as OurTerminalQuickCommand } from '../../../../../shared/terminal-quick-command-types'
import { isTuiAgent as isUpstreamTuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent-config'
import { isTuiAgent as isOurTuiAgent } from '../../../../../shared/tui-agent-config'
import { TerminalQuickCommandDialog } from '@/components/terminal-quick-commands/TerminalQuickCommandDialog'

function toOurCommand(command: TerminalQuickCommand): OurTerminalQuickCommand {
  if (command.action !== 'agent-prompt') {
    return command
  }
  if (isOurTuiAgent(command.agent)) {
    return { ...command, agent: command.agent }
  }
  // An agent only upstream knows opens as an empty terminal command in our dialog.
  return {
    id: command.id,
    label: command.label,
    scope: command.scope,
    command: '',
    appendEnter: true
  }
}

function toUpstreamCommand(command: OurTerminalQuickCommand): TerminalQuickCommand | null {
  if (command.action !== 'agent-prompt') {
    return command
  }
  return isUpstreamTuiAgent(command.agent) ? { ...command, agent: command.agent } : null
}

export function TerminalQuickCommandEditorDialog({
  command,
  hostId,
  onOpenChange,
  onSave
}: {
  command: TerminalQuickCommand
  hostId: ExecutionHostId
  onOpenChange: (open: boolean) => void
  onSave: (command: TerminalQuickCommand) => Promise<boolean>
  onCloseAutoFocus?: (event: Event) => void
}): React.JSX.Element {
  const repos = useAppStore((store) => store.repos)
  const hostRepos = hostId.startsWith('runtime:')
    ? repos.filter((repo) => getRepoExecutionHostId(repo) === hostId)
    : repos

  return (
    <TerminalQuickCommandDialog
      open
      mode="add"
      command={toOurCommand(command)}
      repos={hostRepos}
      onOpenChange={onOpenChange}
      onSave={(saved) => {
        const next = toUpstreamCommand(saved)
        if (next) {
          void onSave(next)
        } else {
          toast.error(
            translate(
              'components.terminalPane.quickCommands.agentNotSupported',
              'This agent cannot run quick commands from a chat, so the command was not saved.'
            )
          )
        }
      }}
    />
  )
}
