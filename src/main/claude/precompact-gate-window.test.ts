import { describe, expect, it } from 'vitest'
import { ALLOW, gate, HOLD, MIN, projectDir, settingsDir } from './precompact-gate-test-harness'

// Which window the gate reads (ORCA-1753): the one Claude Code compacts this session against.
// 290k sits past a 300k window's ceiling (280k) and below a 400k window's due point (367k);
// 360k sits below a 400k window's due point, where the seeded vault holds.
const WARM = 1 * MIN
const opus = (window: unknown) => ({
  modelSettings: { 'claude-opus-5-5': { autoCompactWindow: window } }
})
const configDir = (settings: unknown) => ({ CLAUDE_CONFIG_DIR: settingsDir(settings) })
/** A project whose local settings name `window` over the seeded 400k user vault. */
const overSeeded = (window: unknown) => projectDir({ 'settings.local.json': opus(window) })

describe('PreCompact gate window source (ORCA-1753)', () => {
  it('holds under the seeded 400k vault below its due point', () => {
    expect(gate([{ context: 360_000, ageMs: WARM }])).toBe(HOLD)
  })

  // Why: Claude Code then takes its window from the account, an experiment or the model's default.
  it('allows when no source names a window it can read', () => {
    const env = configDir({ theme: 'dark' })
    expect(gate([{ context: 360_000, ageMs: WARM }], env)).toBe(ALLOW)
    expect(gate([{ context: 290_000, ageMs: 120 * MIN }], env)).toBe(ALLOW)
  })

  it("allows when CLAUDE_AUTOCOMPACT_PCT_OVERRIDE moves Claude Code's own compaction point", () => {
    const env = { CLAUDE_AUTOCOMPACT_PCT_OVERRIDE: '50' }
    expect(gate([{ context: 360_000, ageMs: 120 * MIN }], env)).toBe(ALLOW)
  })

  it('reads the user settings under CLAUDE_CONFIG_DIR, else under HOME', () => {
    expect(gate([{ context: 290_000, ageMs: WARM }], configDir(opus(300_000)))).toBe(ALLOW)
    const home = projectDir({ 'settings.json': opus(300_000) })
    const env = { CLAUDE_CONFIG_DIR: '', HOME: home, USERPROFILE: home }
    expect(gate([{ context: 290_000, ageMs: WARM }], env)).toBe(ALLOW)
  })

  it('lets CLAUDE_CODE_AUTO_COMPACT_WINDOW beat every settings file, in tokens or k', () => {
    expect(
      gate([{ context: 290_000, ageMs: WARM }], { CLAUDE_CODE_AUTO_COMPACT_WINDOW: '300k' })
    ).toBe(ALLOW)
    expect(
      gate([{ context: 290_000, ageMs: WARM }], { CLAUDE_CODE_AUTO_COMPACT_WINDOW: '300000' })
    ).toBe(ALLOW)
    expect(
      gate([{ context: 360_000, ageMs: WARM }], { CLAUDE_CODE_AUTO_COMPACT_WINDOW: 'auto' })
    ).toBe(ALLOW)
  })

  it('ignores a window Claude Code refuses and reads the next source', () => {
    expect(
      gate([{ context: 360_000, ageMs: WARM }], { CLAUDE_CODE_AUTO_COMPACT_WINDOW: '5000' })
    ).toBe(HOLD)
    expect(gate([{ context: 360_000, ageMs: WARM }], {}, overSeeded(50_000))).toBe(HOLD)
    expect(gate([{ context: 360_000, ageMs: WARM }], {}, overSeeded('300000'))).toBe(HOLD)
  })

  it('takes "auto" and a window past the model as no window it can read', () => {
    expect(gate([{ context: 360_000, ageMs: WARM }], {}, overSeeded('auto'))).toBe(ALLOW)
    expect(gate([{ context: 360_000, ageMs: WARM }], {}, overSeeded(2_000_000))).toBe(ALLOW)
  })

  it("reads a file's top-level window, and a model entry before it in the same file", () => {
    expect(
      gate([{ context: 290_000, ageMs: WARM }], configDir({ autoCompactWindow: 300_000 }))
    ).toBe(ALLOW)
    const both = { autoCompactWindow: 300_000, ...opus(400_000) }
    expect(gate([{ context: 290_000, ageMs: WARM }], configDir(both))).toBe(HOLD)
  })

  it('reads the project files before the user file, the local one first', () => {
    const cwd = projectDir({
      'settings.local.json': { autoCompactWindow: 300_000 },
      'settings.json': opus(400_000)
    })
    expect(gate([{ context: 290_000, ageMs: WARM }], {}, cwd)).toBe(ALLOW)
    const shared = projectDir({ 'settings.json': opus(300_000) })
    expect(gate([{ context: 290_000, ageMs: WARM }], {}, shared)).toBe(ALLOW)
  })

  it("matches a model's dated and [1m] spellings, never a longer model name", () => {
    expect(gate([{ context: 380_000, ageMs: WARM, model: 'claude-opus-5-5-20261101' }])).toBe(ALLOW)
    expect(gate([{ context: 380_000, ageMs: WARM, model: 'claude-opus-5-5[1m]' }])).toBe(ALLOW)
    const shorter = projectDir({
      'settings.local.json': { modelSettings: { 'claude-opus-5': { autoCompactWindow: 300_000 } } }
    })
    expect(gate([{ context: 290_000, ageMs: WARM }], {}, shorter)).toBe(HOLD)
  })

  it('counts only the top-level and modelSettings keys, never the same name elsewhere', () => {
    const decoys = {
      env: { autoCompactWindow: '300000' },
      pluginConfigs: { mod: { options: { autoCompactWindow: 300_000 } } },
      note: 'autoCompactWindow: 300000, "autoCompactWindow":300000 \\" {',
      ...opus(400_000)
    }
    expect(gate([{ context: 290_000, ageMs: WARM }], configDir(decoys))).toBe(HOLD)
  })

  it('allows when a settings file it must read does not parse', () => {
    expect(gate([{ context: 100_000, ageMs: WARM }], configDir('{"modelSettings": {'))).toBe(ALLOW)
    expect(gate([{ context: 100_000, ageMs: WARM }], configDir('}{'))).toBe(ALLOW)
  })
})
