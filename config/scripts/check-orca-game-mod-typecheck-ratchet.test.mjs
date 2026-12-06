import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { formatBaseline, unpairedAppSpecs } from './check-orca-game-mod-typecheck-ratchet.mjs'
import { parseBaseline } from './check-tests-typecheck-ratchet.mjs'

// ORCA-1083: mod specs that import app sources are checked with the app's settings, so each must
// leave the mod config and join the app-specs config, or its app files report hundreds of errors.
const MOD_DIR = 'resources/claude-plugins/orca-game'
const modConfig = JSON.parse(readFileSync(`${MOD_DIR}/tsconfig.json`, 'utf8'))
const appSpecsConfig = JSON.parse(readFileSync('config/tsconfig.orca-game-app-specs.json', 'utf8'))

describe('orca-game mod typecheck ratchet', () => {
  it('excludes from the mod config exactly the specs that import app sources', () => {
    const importingApp = readdirSync(join(MOD_DIR, 'tests'))
      .filter((file) => /\.tsx?$/.test(file))
      .filter((file) =>
        /from '(\.\.\/)+src\//.test(readFileSync(join(MOD_DIR, 'tests', file), 'utf8'))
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

  it('commits a baseline that only counts down from the split', () => {
    const baseline = parseBaseline(
      readFileSync('config/orca-game-mod-typecheck-baseline.txt', 'utf8')
    )
    expect(baseline.size).toBeGreaterThan(0)
    let total = 0
    for (const [file, count] of baseline) {
      expect(file).toMatch(new RegExp(`^(${MOD_DIR}/|src/)`))
      expect(count).toBeGreaterThan(0)
      total += count
    }
    // Why a cap: 31 at the split (ORCA-1083); a raise means someone re-baselined a new error.
    expect(total).toBeLessThanOrEqual(31)
  })
})
