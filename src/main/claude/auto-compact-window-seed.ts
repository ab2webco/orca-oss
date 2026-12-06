import { isPlainObject, type HooksConfig } from '../agent-hooks/installer-utils'

// Why 400000: Claude Code 2.1.325 recommends it in its "compact earlier" offer, and a settings window
// beats every auto value (1M on these models), so compaction is first attempted near 380k (ORCA-1030).
export const MANAGED_AUTO_COMPACT_WINDOW = 400_000

// Why these keys: the canonical names `/autocompact` writes; each also matches its dated, [1m],
// Bedrock and Vertex spellings.
export const AUTO_COMPACT_WINDOW_MODEL_KEYS = [
  'claude-opus-5-5',
  'claude-sonnet-5-5',
  'claude-haiku-5-5',
  'claude-fable-5-2'
] as const

/**
 * Seeds `modelSettings.<model>.autoCompactWindow` where no window is set. A top-level
 * `autoCompactWindow`, any per-model value (including "auto") or a shape it cannot read is the
 * person's own answer and is never overwritten. A seeded window also resolves the offer, which
 * Claude Code skips when the window is not above its 400000 recommendation.
 */
export function seedAutoCompactWindow(config: HooksConfig): HooksConfig {
  if (config.autoCompactWindow !== undefined) {
    return config
  }
  const current = config.modelSettings ?? {}
  if (!isPlainObject(current)) {
    return config
  }
  const next: Record<string, unknown> = { ...current }
  let changed = false
  for (const model of AUTO_COMPACT_WINDOW_MODEL_KEYS) {
    const entry = next[model] ?? {}
    if (!isPlainObject(entry) || entry.autoCompactWindow !== undefined) {
      continue
    }
    next[model] = { ...entry, autoCompactWindow: MANAGED_AUTO_COMPACT_WINDOW }
    changed = true
  }
  return changed ? { ...config, modelSettings: next } : config
}
