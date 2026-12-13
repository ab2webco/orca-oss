import {
  parsePluginLanguagePackArtifact,
  pluginLanguageResourceId,
  type PluginLanguagePackRegistration
} from '../../shared/plugins/plugin-language-pack-artifact'
import {
  PLUGIN_LANGUAGE_PACK_MAX_BYTES,
  readContainedPluginArtifactText
} from './plugin-artifact-validation'
import type { PluginContentVerifier } from './plugin-content-integrity'
import { mapWithConcurrency } from '../../shared/map-with-concurrency'
import {
  isInvalidDiscoveredPlugin,
  type DiscoveredPlugin,
  type ValidDiscoveredPlugin
} from './plugin-discovery'

import { pluginLanguagePackCoverage } from '../../shared/plugins/languages/plugin-language-pack-coverage'
import { loadEnglishTranslatablePaths } from './plugin-language-english-paths'

const LANGUAGE_PACK_LOAD_CONCURRENCY = 4

type LanguageLoadResult =
  | { pluginKey: string; packs: PluginLanguagePackRegistration[] }
  | { pluginKey: string; error: string }

export class PluginLanguagePackRegistry {
  private packs: PluginLanguagePackRegistration[] = []
  private readonly errors = new Map<string, string>()

  constructor(
    private readonly contentVerifier: PluginContentVerifier,
    private readonly loadEnglishPaths: () => Promise<
      ReadonlySet<string>
    > = loadEnglishTranslatablePaths
  ) {}

  list(): readonly PluginLanguagePackRegistration[] {
    return this.packs
  }

  error(pluginKey: string): string | null {
    return this.errors.get(pluginKey) ?? null
  }

  async reconcile(
    discovered: readonly DiscoveredPlugin[],
    isApproved: (plugin: ValidDiscoveredPlugin) => boolean
  ): Promise<void> {
    const candidates: ValidDiscoveredPlugin[] = []
    for (const plugin of discovered) {
      if (
        !isInvalidDiscoveredPlugin(plugin) &&
        isApproved(plugin) &&
        plugin.manifest.contributes.languagePacks.length > 0
      ) {
        candidates.push(plugin)
      }
    }
    // Why skip rather than fail: without English the coverage is unknown, and a host fault must not blame the plugin.
    const englishPaths =
      candidates.length > 0 ? await this.loadEnglishPaths().catch(() => null) : null
    const results = await mapWithConcurrency(
      candidates,
      LANGUAGE_PACK_LOAD_CONCURRENCY,
      async (plugin): Promise<LanguageLoadResult> => {
        try {
          await this.contentVerifier.verify(plugin)
          const packs = await Promise.all(
            plugin.manifest.contributes.languagePacks.map(
              async (contribution): Promise<PluginLanguagePackRegistration | null> => {
                const text = await readContainedPluginArtifactText(
                  plugin.rootDir,
                  contribution.path,
                  PLUGIN_LANGUAGE_PACK_MAX_BYTES
                )
                const parsed = parsePluginLanguagePackArtifact(text)
                if (!parsed.ok) {
                  throw new Error(`language pack "${contribution.locale}" ${parsed.error}`)
                }
                if (!englishPaths) {
                  return null
                }
                const id = `plugin:${plugin.pluginKey}/${contribution.locale}` as const
                return {
                  id,
                  resourceLanguage: pluginLanguageResourceId(id),
                  pluginKey: plugin.pluginKey,
                  locale: contribution.locale,
                  catalog: parsed.catalog,
                  coverage: pluginLanguagePackCoverage(parsed.catalog, englishPaths)
                }
              }
            )
          )
          return {
            pluginKey: plugin.pluginKey,
            packs: packs.filter((pack): pack is PluginLanguagePackRegistration => pack !== null)
          }
        } catch (error) {
          return {
            pluginKey: plugin.pluginKey,
            error: error instanceof Error ? error.message : String(error)
          }
        }
      }
    )
    this.packs = results.flatMap((result) => ('packs' in result ? result.packs : []))
    this.errors.clear()
    for (const result of results) {
      if ('error' in result) {
        this.errors.set(result.pluginKey, result.error)
      }
    }
  }
}
