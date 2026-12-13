import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { isQualifiedPluginKey } from '../../shared/plugins/plugin-manifest'
import { PLUGIN_CONTENT_HASH_PATTERN } from '../../shared/plugins/plugin-install-lockfile'
import { readPluginCurrentPointer } from './plugin-current-pointer'
import { readPluginInstallProvenance } from './plugin-install-provenance'

/** The version a rollback would restore, read by the same rule rollback uses; null when it would refuse. */
export async function readPluginRollbackVersion(
  pluginsDir: string,
  pluginKey: string
): Promise<string | null> {
  if (!isQualifiedPluginKey(pluginKey)) {
    return null
  }
  const pluginDir = join(pluginsDir, pluginKey)
  const current = await readPluginCurrentPointer(pluginDir).catch(() => null)
  if (!current) {
    return null
  }
  const candidates = (await readdir(pluginDir, { withFileTypes: true }).catch(() => []))
    .filter(
      (entry) =>
        entry.isDirectory() &&
        PLUGIN_CONTENT_HASH_PATTERN.test(entry.name) &&
        entry.name !== current
    )
    .map((entry) => entry.name)
  if (candidates.length !== 1) {
    return null
  }
  const provenance = await readPluginInstallProvenance(pluginDir, candidates[0]!).catch(() => null)
  return provenance?.pluginKey === pluginKey && provenance.contentHash === candidates[0]
    ? provenance.version
    : null
}
