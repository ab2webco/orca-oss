import { ipcMain } from 'electron'
import { z } from 'zod'
import type { PluginManifest } from '../../shared/plugins/plugin-manifest'
import { getUserPluginsDir } from '../plugins/plugin-discovery'
import { resolvePluginGitSource } from '../plugins/plugin-git-source-resolution'
import { readPluginRollbackVersion } from '../plugins/plugin-rollback-version'
import type { PluginService } from '../plugins/plugin-service'

const pluginKeyArgs = z.object({ pluginKey: z.string().min(1) })
const gitSourceArgs = z.object({ url: z.string().min(1), ref: z.string() })

/** Upstream's reads of one installed plugin and of a Git source, before installing it. */
export function registerPluginInstalledDetailsHandlers(pluginService: PluginService): void {
  ipcMain.handle(
    'plugins:getInstalledManifest',
    async (_event, args: unknown): Promise<PluginManifest | null> => {
      const { pluginKey } = pluginKeyArgs.parse(args)
      await pluginService.whenReady()
      const plugin = pluginService
        .getDiscovered()
        .find((entry) => entry.pluginKey === pluginKey && 'manifest' in entry)
      return plugin && 'manifest' in plugin ? plugin.manifest : null
    }
  )
  ipcMain.handle('plugins:getRollbackVersion', (_event, args: unknown) => {
    const { pluginKey } = pluginKeyArgs.parse(args)
    return readPluginRollbackVersion(
      getUserPluginsDir(pluginService.options.userDataPath),
      pluginKey
    )
  })
  ipcMain.handle('plugins:resolveGitSource', (_event, args: unknown) =>
    resolvePluginGitSource(gitSourceArgs.parse(args))
  )
}
