import { buildPluginPanelShellHtml } from '../../src/shared/plugins/plugin-panel-shell'
import { MOBILE_PLUGIN_PANELS_CAPABILITY } from '../src/plugin-panels/plugin-panel-list'
import type { RpcRequest, RpcRespond, RpcResponse } from './mock-server-rpc-handlers'
import { MOCK_PLUGIN_PANEL_HTML } from './mock-server-plugin-panel-page'

// MOCK_PLUGINS=1 plays a host with one nav panel laid out like the WhatsApp case view.
const enabled = (): boolean => process.env.MOCK_PLUGINS === '1'

export const mockPluginCapabilities = (): string[] =>
  enabled() ? [MOBILE_PLUGIN_PANELS_CAPABILITY] : []

const PLUGIN = {
  pluginKey: 'mock.cases',
  name: 'Cases Demo',
  status: 'running',
  panels: [{ id: 'cases', title: 'Cases', surface: 'nav', icon: 'inbox' }]
}

export function handleMockPluginPanelRequest(
  request: RpcRequest,
  respond: RpcRespond,
  success: (id: string, result: unknown) => RpcResponse
): boolean {
  if (!enabled()) {
    return false
  }
  switch (request.method) {
    case 'plugins.list':
      respond(success(request.id, [PLUGIN]))
      return true
    case 'plugins.readPanelEntry':
      respond(
        success(request.id, {
          html: buildPluginPanelShellHtml(MOCK_PLUGIN_PANEL_HTML),
          sessionToken: `mock-panel-${Date.now()}`
        })
      )
      return true
    case 'plugins.releasePanel':
      respond(success(request.id, { released: true }))
      return true
    case 'plugins.panelAction':
      respond(success(request.id, { outcome: { ok: false, error: 'not in the mock' } }))
      return true
    default:
      return false
  }
}
