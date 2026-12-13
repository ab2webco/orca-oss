import { ipcRenderer } from 'electron'
import type { PluginJsonValue } from '../../shared/plugins/workers/plugin-host-api-storage-schemas'

// Why strip: invoke wraps main's message, and the settings screen shows this text as is.
const INVOKE_PREFIX = /^Error invoking remote method '[^']+': (?:Error: )?/

export const UNSUPPORTED_PLUGIN_SETTING_VALUE =
  'This plugin setting takes text, a number or on/off; restoring its default is not available here.'

/** Upstream's setting write: any JSON value in, ok or an error out. Ours stores text, numbers and
 *  on/off values through the same IPC as `writeSetting`; any other value is refused, not sent. */
export async function setPluginSetting(args: {
  pluginKey: string
  key: string
  value: PluginJsonValue
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const { value } = args
  if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
    return { ok: false, error: UNSUPPORTED_PLUGIN_SETTING_VALUE }
  }
  try {
    await ipcRenderer.invoke('plugins:setSetting', {
      pluginKey: args.pluginKey,
      key: args.key,
      value
    })
    return { ok: true }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return { ok: false, error: message.replace(INVOKE_PREFIX, '') }
  }
}
