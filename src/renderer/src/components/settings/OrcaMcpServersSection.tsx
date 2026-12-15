import { useCallback, useEffect, useState } from 'react'
import { Ellipsis, Plus, Server } from 'lucide-react'
import { translate } from '@/i18n/i18n'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { useConfirmationDialog } from '@/components/confirmation-dialog-context'
import type { OrcaMcpServer } from '../../../../shared/orca-mcp-servers'
import { McpServersAddDialog } from './mcp-servers/McpServersAddDialog'
import { McpCustomServerStep } from './mcp-servers/McpCustomServerStep'

/** "Yours": the servers Orca keeps itself. Why masked values only: a saved token never reaches this page. */
export function OrcaMcpServersSection(): React.JSX.Element {
  const confirm = useConfirmationDialog()
  const [servers, setServers] = useState<OrcaMcpServer[] | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<OrcaMcpServer | null>(null)

  const refresh = useCallback(async (): Promise<void> => {
    setFailure(null)
    try {
      setServers(await window.api.orcaMcpServers.list())
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error))
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const remove = async (server: OrcaMcpServer): Promise<void> => {
    const confirmed = await confirm({
      title: translate('auto.components.settings.mcpServers.removeTitle', 'Remove "{{value0}}"?', {
        value0: server.name
      }),
      description: translate(
        'auto.components.settings.mcpServers.removeBody',
        'New sessions will no longer get this server.'
      ),
      confirmLabel: translate('auto.components.settings.mcpServers.remove', 'Remove'),
      confirmVariant: 'destructive'
    })
    if (confirmed) {
      await window.api.orcaMcpServers.remove(server.id)
      await refresh()
    }
  }

  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">
          {translate('auto.components.settings.mcpServers.yours', 'Yours')}
        </h3>
        <Button variant="ghost" size="sm" onClick={() => void refresh()}>
          {translate('auto.components.settings.mcpServers.refresh', 'Refresh')}
        </Button>
      </div>
      {failure !== null ? <p className="text-xs text-destructive">{failure}</p> : null}
      <ul className="divide-y divide-border/50 rounded-md border border-border/50 bg-muted/20 empty:hidden">
        {(servers ?? []).map((server) => (
          <li key={server.id} className="flex items-center gap-3 px-3 py-2.5">
            <Server className="size-4 shrink-0 text-muted-foreground" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">{server.name}</div>
              <div className="truncate text-xs text-muted-foreground">
                {server.transport === 'http'
                  ? server.url
                  : [server.command, ...server.args].join(' ')}
              </div>
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={translate(
                    'auto.components.settings.mcpServers.actions',
                    'Actions for {{value0}}',
                    { value0: server.name }
                  )}
                >
                  <Ellipsis className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => setEditing(server)}>
                  {translate('auto.components.settings.mcpServers.edit', 'Edit')}
                </DropdownMenuItem>
                <DropdownMenuItem variant="destructive" onSelect={() => void remove(server)}>
                  {translate('auto.components.settings.mcpServers.remove', 'Remove')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={() => setAdding(true)}
        className="flex w-full items-center justify-center gap-2 rounded-md border border-dashed border-border px-3 py-3 text-sm text-muted-foreground hover:bg-muted/40 hover:text-foreground"
      >
        <Plus className="size-4" />
        {translate('auto.components.settings.mcpServers.add', 'Add a server')}
      </button>
      <McpServersAddDialog
        servers={servers ?? []}
        open={adding}
        onOpenChange={setAdding}
        onAdded={() => void refresh()}
        onManage={setEditing}
      />
      <Dialog
        open={editing !== null}
        onOpenChange={(open) => (open ? undefined : setEditing(null))}
      >
        <DialogContent
          size="flush"
          aria-describedby={undefined}
          className="flex max-h-[calc(100vh-4rem)] flex-col overflow-hidden sm:max-w-120"
        >
          {editing ? (
            <McpCustomServerStep
              servers={servers ?? []}
              saved={editing}
              onAdded={() => {
                setEditing(null)
                void refresh()
              }}
              onCancel={() => setEditing(null)}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </section>
  )
}
