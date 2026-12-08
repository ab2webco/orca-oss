import fs from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { collectStringLeaves, repairCatalog } from './locale-translation-policy.mjs'
import { SHIPPED_TARGET_LOCALES } from './shipped-ui-locales.mjs'

const LOCALES_DIR = path.join(
  import.meta.dirname,
  '..',
  '..',
  'src',
  'renderer',
  'src',
  'i18n',
  'locales'
)

const readCatalog = (locale) =>
  JSON.parse(fs.readFileSync(path.join(LOCALES_DIR, `${locale}.json`), 'utf8'))

// ORCA-290: when the committed catalog and the policy disagree, every repair run drags unrelated
// leaves into the diff and a hand-written translation is only stable behind a key override.
describe('committed locale catalogs agree with the translation policy', () => {
  const enCatalog = readCatalog('en')

  for (const locale of SHIPPED_TARGET_LOCALES) {
    it(`repair-locale-catalog leaves ${locale}.json unchanged`, () => {
      const catalog = readCatalog(locale)
      const before = new Map(collectStringLeaves(catalog).map((leaf) => [leaf.key, leaf.value]))
      repairCatalog(enCatalog, catalog, locale)
      const drift = collectStringLeaves(catalog)
        .filter((leaf) => before.get(leaf.key) !== leaf.value)
        .map(
          (leaf) =>
            `${leaf.key}: ${JSON.stringify(before.get(leaf.key))} -> ${JSON.stringify(leaf.value)}`
        )
      expect(drift).toEqual([])
    })
  }
})
