import { useCallback, useEffect, useState } from 'react'
import { Server } from 'lucide-react'
import { translate } from '@/i18n/i18n'
import { Button } from '@/components/ui/button'
import type { OrcaMcpServer } from '../../../../shared/orca-mcp-servers'

/** "Yours": the servers Orca keeps itself. Why masked values only: a saved token never reaches this page. */
export function OrcaMcpServersSection(): React.JSX.Element {
  const [servers, setServers] = useState<OrcaMcpServer[] | null>(null)
  const [failure, setFailure] = useState<string | null>(null)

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
          </li>
        ))}
      </ul>
    </section>
  )
}
