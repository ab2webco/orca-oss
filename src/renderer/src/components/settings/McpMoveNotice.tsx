import { useState } from 'react'
import { Check, FolderOpen } from 'lucide-react'
import { translate, getIntlLocale } from '@/i18n/i18n'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { MCP_AGENT_LABELS } from './mcp-servers-pane-model'
import type { AgentMcpMoveNotice } from './use-agent-mcp-move'

/**
 * What a move did, in one short line. Why the backups sit behind an action: their paths are long
 * and for the owner to find, not to read; locally the action reveals the file, over SSH it copies.
 */
export function McpMoveNotice({
  notice,
  isRemote
}: {
  notice: AgentMcpMoveNotice
  isRemote: boolean
}): React.JSX.Element {
  const [copied, setCopied] = useState(false)
  const moved = new Intl.ListFormat(getIntlLocale(), { type: 'conjunction' }).format(notice.moved)
  const paths = notice.backups.map((one) => one.path).join('\n')

  const backupAction = (): React.JSX.Element | null => {
    if (notice.backups.length === 0) {
      return null
    }
    if (isRemote) {
      return (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            void navigator.clipboard.writeText(paths)
            setCopied(true)
          }}
        >
          {copied ? <Check className="size-3.5" /> : null}
          {copied
            ? translate('auto.components.settings.mcpServers.copied', 'Copied')
            : translate('auto.components.settings.mcpServers.copyBackups', 'Copy backup paths')}
        </Button>
      )
    }
    const reveal = (path: string): void => void window.api.shell.openInFileManager(path)
    const label = translate('auto.components.settings.mcpServers.showBackups', 'Show backups')
    if (notice.backups.length === 1) {
      return (
        <Button variant="ghost" size="sm" onClick={() => reveal(notice.backups[0].path)}>
          <FolderOpen className="size-3.5" />
          {label}
        </Button>
      )
    }
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm">
            <FolderOpen className="size-3.5" />
            {label}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {notice.backups.map((one) => (
            <DropdownMenuItem key={one.path} onSelect={() => reveal(one.path)}>
              {translate('auto.components.settings.mcpServers.backupOf', '{{value0}} backup', {
                value0: MCP_AGENT_LABELS[one.agent]
              })}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    )
  }

  const action = backupAction()
  return (
    <div className="space-y-1 border-t border-border/50 px-3 py-2.5 text-xs text-muted-foreground">
      {notice.moved.length > 0 ? (
        <div className="flex items-center justify-between gap-3">
          <p>
            {translate(
              'auto.components.settings.mcpServers.moved',
              'Moved {{value0}}. A backup of each config was saved next to it.',
              { value0: moved }
            )}
          </p>
          {action ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="shrink-0">{action}</span>
              </TooltipTrigger>
              <TooltipContent className="max-w-md whitespace-pre-line break-all text-left">
                {paths}
              </TooltipContent>
            </Tooltip>
          ) : null}
        </div>
      ) : null}
      {notice.refused.map((one) => (
        <p key={one.name}>
          {translate(
            'auto.components.settings.mcpServers.notMoved',
            '{{value0}} was not moved: {{value1}}',
            { value0: one.name, value1: one.reason }
          )}
        </p>
      ))}
      {notice.failures.map((one) => (
        <p key={one} className="text-destructive">
          {one}
        </p>
      ))}
    </div>
  )
}
