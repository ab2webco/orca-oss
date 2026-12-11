import { ipcMain } from 'electron'
import { orcaMcpServersStore } from '../orca-mcp-servers-store'
import {
  maskOrcaMcpServer,
  type OrcaMcpServer,
  type OrcaMcpServerSaveResult
} from '../../shared/orca-mcp-servers'

/** "Yours" in Settings > MCP servers. Why masked: a saved token never reaches the renderer. */
export function registerOrcaMcpServersHandlers(): void {
  ipcMain.removeHandler('orcaMcpServers:list')
  ipcMain.removeHandler('orcaMcpServers:save')
  ipcMain.removeHandler('orcaMcpServers:remove')
  ipcMain.handle(
    'orcaMcpServers:list',
    async (): Promise<OrcaMcpServer[]> =>
      (await orcaMcpServersStore().list()).map(maskOrcaMcpServer)
  )
  ipcMain.handle(
    'orcaMcpServers:save',
    async (_event, input: unknown): Promise<OrcaMcpServerSaveResult> => {
      const result = await orcaMcpServersStore().save(input)
      return result.ok ? { ok: true, server: maskOrcaMcpServer(result.server) } : result
    }
  )
  ipcMain.handle(
    'orcaMcpServers:remove',
    async (_event, id: unknown): Promise<boolean> =>
      typeof id === 'string' ? orcaMcpServersStore().remove(id) : false
  )
}
