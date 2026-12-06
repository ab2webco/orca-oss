import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { formatBaseline, unpairedAppSpecs } from './check-orca-game-mod-typecheck-ratchet.mjs'
import { parseBaseline } from './check-tests-typecheck-ratchet.mjs'

// ORCA-1083: mod specs that import app sources or Node are checked with the app's settings, so each
// must leave the mod config (no DOM, no Node) and join the app-specs config.
const MOD_DIR = 'resources/claude-plugins/orca-game'
const modConfig = JSON.parse(readFileSync(`${MOD_DIR}/tsconfig.json`, 'utf8'))
const appSpecsConfig = JSON.parse(readFileSync('config/tsconfig.orca-game-app-specs.json', 'utf8'))

describe('orca-game mod typecheck ratchet', () => {
  it('excludes from the mod config exactly the specs that import app sources or Node', () => {
    const importingApp = readdirSync(join(MOD_DIR, 'tests'))
      .filter((file) => /\.tsx?$/.test(file))
      .filter((file) =>
        /from '((\.\.\/)+src\/|node:)/.test(readFileSync(join(MOD_DIR, 'tests', file), 'utf8'))
      )
      .map((file) => `tests/${file}`)
      .sort()
    expect(importingApp.length).toBeGreaterThan(0)
    expect([...modConfig.exclude].sort()).toEqual(importingApp)
  })

  it('checks every excluded spec in the app-specs config', () => {
    expect(unpairedAppSpecs(modConfig, appSpecsConfig)).toEqual([])
  })

  it('names an excluded spec the app-specs config leaves out', () => {
    const dropped = {
      ...appSpecsConfig,
      include: appSpecsConfig.include.filter((entry) => !entry.endsWith('view-sync.spec.ts'))
    }
    expect(unpairedAppSpecs(modConfig, dropped)).toEqual([`${MOD_DIR}/tests/view-sync.spec.ts`])
  })

  it('writes a baseline that reads back to the same counts, zero rows dropped', () => {
    const counts = new Map([
      [`${MOD_DIR}/tests/b.spec.ts`, 2],
      [`${MOD_DIR}/hooks/a.ts`, 1],
      [`${MOD_DIR}/tests/fixed.spec.ts`, 0]
    ])
    const text = formatBaseline(counts)
    expect(parseBaseline(text)).toEqual(
      new Map([
        [`${MOD_DIR}/hooks/a.ts`, 1],
        [`${MOD_DIR}/tests/b.spec.ts`, 2]
      ])
    )
    expect(text.indexOf('hooks/a.ts')).toBeLessThan(text.indexOf('tests/b.spec.ts'))
  })

  it('commits an empty baseline, so any mod type error fails', () => {
    const baseline = parseBaseline(
      readFileSync('config/orca-game-mod-typecheck-baseline.txt', 'utf8')
    )
    expect(baseline).toEqual(new Map())
  })
})
