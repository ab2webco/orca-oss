import { readFile } from 'node:fs/promises'
import { translatableCatalogPaths } from '../../shared/plugins/languages/plugin-language-pack-coverage'

let englishPaths: Promise<ReadonlySet<string>> | null = null

/** Every translatable English string path, read once from the shipped catalog when a pack first loads. */
export function loadEnglishTranslatablePaths(): Promise<ReadonlySet<string>> {
  if (!englishPaths) {
    const pending = (async () => {
      // Why ?asset: the full catalog stays a shipped file, not a copy bundled into main.
      const { default: englishCatalogPath } =
        await import('../../renderer/src/i18n/locales/en.json?asset')
      const paths = translatableCatalogPaths(JSON.parse(await readFile(englishCatalogPath, 'utf8')))
      if (paths.size === 0) {
        throw new Error('English catalog has no translatable strings')
      }
      return paths
    })().catch((error: unknown) => {
      if (englishPaths === pending) {
        englishPaths = null
      }
      throw error
    })
    englishPaths = pending
  }
  return englishPaths
}
