import type { EngineInterface } from 'claude-code'

import { PANEL_LAYOUT_KEY, owesHiddenPrsTab, withTabsMigrated } from './panel-layout'

/** One time per project: My PRs hidden in this Panel stays hidden in the native panel's tab. */
export async function migrateHiddenReviews(
  $: EngineInterface,
  project: string,
  hideTab: () => Promise<boolean>
): Promise<void> {
  const stored = await $.store.get(PANEL_LAYOUT_KEY).catch(() => undefined)
  if (!owesHiddenPrsTab(stored, project) || !(await hideTab())) {
    return
  }
  const fresh = await $.store.get(PANEL_LAYOUT_KEY).catch(() => undefined)
  const next = withTabsMigrated(fresh, project)
  if (next !== null) {
    await $.store.set(PANEL_LAYOUT_KEY, next)
  }
}
