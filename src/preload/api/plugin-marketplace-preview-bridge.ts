import { ipcRenderer } from 'electron'
import { upstreamPluginManifestForDisplay } from '../../shared/plugins/plugin-manifest-upstream-display'
import type { PluginMarketplaceHostInstallPreview } from './plugin-host-api'
import type { PluginsApi as UpstreamPluginsApi } from './plugins/plugin-host-api'

type UpstreamPreview = Awaited<ReturnType<UpstreamPluginsApi['previewMarketplacePlugin']>>

/** Upstream's typed screens read a preview's manifest in upstream's shape; ours keeps our own. */
function forUpstream(preview: PluginMarketplaceHostInstallPreview): UpstreamPreview {
  return { ...preview, manifest: upstreamPluginManifestForDisplay(preview.manifest) }
}

/** Our marketplace previews under our own names, plus upstream's names with the manifest
 *  converted for display. Both read the same IPC; plugins never see the conversion. */
export const pluginMarketplacePreviewBridge = {
  previewMarketplaceInstall: (args: {
    marketplaceSourceId: string
    pluginKey: string
  }): Promise<PluginMarketplaceHostInstallPreview> =>
    ipcRenderer.invoke('plugins:previewMarketplacePlugin', args),
  previewMarketplaceInstallUpdate: (args: {
    pluginKey: string
  }): Promise<PluginMarketplaceHostInstallPreview> =>
    ipcRenderer.invoke('plugins:previewMarketplaceUpdate', args),
  previewMarketplacePlugin: async (args: {
    marketplaceSourceId: string
    pluginKey: string
  }): Promise<UpstreamPreview> =>
    forUpstream(await ipcRenderer.invoke('plugins:previewMarketplacePlugin', args)),
  previewMarketplaceUpdate: async (args: { pluginKey: string }): Promise<UpstreamPreview> =>
    forUpstream(await ipcRenderer.invoke('plugins:previewMarketplaceUpdate', args))
}
