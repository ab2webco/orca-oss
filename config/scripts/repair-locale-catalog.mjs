import fs from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'

import { repairCacheMap, repairCatalog } from './locale-translation-policy.mjs'

const LOCALES_DIR = path.join('src', 'renderer', 'src', 'i18n', 'locales')

const LOCALE_CACHE_FILES = {
  es: '.es-catalog-cache.json'
}

export const USAGE = `Usage: node config/scripts/repair-locale-catalog.mjs [--locale <code>] [--dry-run] [--help]

Rewrites translated values in src/renderer/src/i18n/locales/<code>.json and its cache that the
translation policy keeps as written (paths, literals, brand names).

Options:
  --locale <code>  Repair only this locale (supported: ${Object.keys(LOCALE_CACHE_FILES).join(', ')}). Default: all.
  --dry-run        Print each leaf and cache entry it would change, and write nothing.
  --help           Print this usage and exit.
`

export function parseArgs(argv) {
  const options = { help: false, dryRun: false, locale: undefined }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--help') {
      options.help = true
    } else if (arg === '--dry-run') {
      options.dryRun = true
    } else if (arg === '--locale') {
      const value = argv[index + 1]
      if (!value || value.startsWith('--')) {
        return { error: '--locale needs a value' }
      }
      options.locale = value
      index += 1
    } else {
      return { error: `Unknown option: ${arg}` }
    }
  }
  return options
}

function collectStrings(value, prefix, out) {
  for (const [key, child] of Object.entries(value)) {
    const fullKey = prefix ? `${prefix}.${key}` : key
    if (typeof child === 'string') {
      out.set(fullKey, child)
    } else if (child && typeof child === 'object') {
      collectStrings(child, fullKey, out)
    }
  }
  return out
}

function formatValue(value) {
  return value === undefined ? '(missing)' : JSON.stringify(value)
}

function describeChanges(label, before, after, formatKey) {
  const lines = []
  for (const key of new Set([...before.keys(), ...after.keys()])) {
    if (before.get(key) !== after.get(key)) {
      lines.push(
        `  ${formatKey(key)}: ${formatValue(before.get(key))} -> ${formatValue(after.get(key))}`
      )
    }
  }
  return lines.length === 0
    ? `${label}: no changes`
    : [`${label}: would change ${lines.length}`, ...lines].join('\n')
}

async function loadCache(cachePath) {
  try {
    const raw = JSON.parse(await fs.readFile(cachePath, 'utf8'))
    return new Map(Object.entries(raw))
  } catch {
    return new Map()
  }
}

async function saveCache(cachePath, cache) {
  const raw = Object.fromEntries([...cache.entries()].sort(([a], [b]) => a.localeCompare(b)))
  await fs.writeFile(cachePath, `${JSON.stringify(raw, null, 2)}\n`, 'utf8')
}

export async function repairLocale(root, locale, { dryRun = false } = {}) {
  const enPath = path.join(root, LOCALES_DIR, 'en.json')
  const localePath = path.join(root, LOCALES_DIR, `${locale}.json`)
  const cachePath = path.join(root, LOCALES_DIR, LOCALE_CACHE_FILES[locale])

  const enCatalog = JSON.parse(await fs.readFile(enPath, 'utf8'))
  const localeCatalog = JSON.parse(await fs.readFile(localePath, 'utf8'))
  const cache = await loadCache(cachePath)
  const catalogBefore = dryRun ? collectStrings(localeCatalog, '', new Map()) : undefined
  const cacheBefore = dryRun ? new Map(cache) : undefined

  const catalogRepairs = repairCatalog(enCatalog, localeCatalog, locale)
  const cacheRepairs = repairCacheMap(cache, locale)

  if (dryRun) {
    const cacheFile = LOCALE_CACHE_FILES[locale]
    const catalogAfter = collectStrings(localeCatalog, '', new Map())
    console.log(describeChanges(`${locale}.json`, catalogBefore, catalogAfter, (key) => key))
    console.log(describeChanges(cacheFile, cacheBefore, cache, (key) => JSON.stringify(key)))
    return { catalogRepairs, cacheRepairs }
  }

  await fs.writeFile(localePath, `${JSON.stringify(localeCatalog, null, 2)}\n`, 'utf8')
  await saveCache(cachePath, cache)

  console.log(`Repaired ${locale}.json (${catalogRepairs} leaf updates)`)
  console.log(`Repaired ${LOCALE_CACHE_FILES[locale]} (${cacheRepairs} cache updates)`)
  return { catalogRepairs, cacheRepairs }
}

export async function main(root = process.cwd(), argv = process.argv.slice(2)) {
  const options = parseArgs(argv)
  if (options.error) {
    console.error(`${options.error}\n\n${USAGE}`)
    return 1
  }
  if (options.help) {
    console.log(USAGE)
    return 0
  }

  const { locale } = options
  const locales = locale ? [locale] : Object.keys(LOCALE_CACHE_FILES)
  const unsupported = locales.filter((code) => !LOCALE_CACHE_FILES[code])
  if (unsupported.length > 0) {
    console.error(`Unsupported locale(s): ${unsupported.join(', ')}`)
    return 1
  }

  for (const code of locales) {
    await repairLocale(root, code, { dryRun: options.dryRun })
  }

  return 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(await main())
}
