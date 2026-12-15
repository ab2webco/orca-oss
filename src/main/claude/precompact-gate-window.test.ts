import { describe, expect, it } from 'vitest'
import { ALLOW, gate, HOLD, MIN, projectDir, settingsDir } from './precompact-gate-test-harness'

// Which window the gate reads (ORCA-1753): the one Claude Code compacts this session against.
// 290k sits past a 300k window's ceiling (280k) and below a 400k window's due point (367k);
// 380k sits past a 400k window's ceiling and below the native 1M window's (850k).
const WARM = 1 * MIN
const opus = (window: unknown) => ({
  modelSettings: { 'claude-opus-5-5': { autoCompactWindow: window } }
})
const configDir = (settings: unknown) => ({ CLAUDE_CONFIG_DIR: settingsDir(settings) })

describe('PreCompact gate window source (ORCA-1753)', () => {
  it('uses the native 1M window when no source names one', () => {
    const env = configDir({ theme: 'dark' })
    expect(gate([{ context: 380_000, ageMs: WARM }], env)).toBe(HOLD)
    expect(gate([{ context: 850_000, ageMs: 120 * MIN }], env)).toBe(ALLOW)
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
      gate([{ context: 380_000, ageMs: WARM }], { CLAUDE_CODE_AUTO_COMPACT_WINDOW: 'auto' })
    ).toBe(HOLD)
  })

  it('ignores a window Claude Code refuses and reads the next source', () => {
    expect(
      gate([{ context: 380_000, ageMs: WARM }], { CLAUDE_CODE_AUTO_COMPACT_WINDOW: '5000' })
    ).toBe(ALLOW)
    expect(gate([{ context: 380_000, ageMs: WARM }], configDir(opus(50_000)))).toBe(HOLD)
    expect(gate([{ context: 380_000, ageMs: WARM }], configDir(opus('400000')))).toBe(HOLD)
  })

  it('takes "auto" as the native window, and caps a window above it', () => {
    expect(gate([{ context: 380_000, ageMs: WARM }], configDir(opus('auto')))).toBe(HOLD)
    expect(gate([{ context: 850_000, ageMs: 120 * MIN }], configDir(opus(2_000_000)))).toBe(ALLOW)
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
    const shorter = configDir({
      modelSettings: { 'claude-opus-5': { autoCompactWindow: 300_000 } }
    })
    expect(gate([{ context: 380_000, ageMs: WARM }], shorter)).toBe(HOLD)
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
