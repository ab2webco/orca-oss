import { useAppStore } from '@/store'
import { stripLeadingAgentTitleDecoration } from '../../../shared/agent-title-decoration'
import { isWebTerminalSurfaceTabId } from '../../../shared/terminal-surface-id'
import type { TerminalTab } from '../../../shared/terminal-tab-types'
import type { TuiAgent } from '../../../shared/tui-agent'
import { memberTabTitleForDisplay } from './member-tab-title-display'
import { teamReadHostName } from './paired-host-name'
import { useTeamLocalHostName } from './team-local-host-label'
import { getExplicitRuntimeEnvironmentIdForWorktree } from './worktree-runtime-owner'

/** A terminal tab's label: the user's title, else the live one, with its machine named (ORCA-1149). */
export function useTabDisplayTitle(tab: TerminalTab, agent: TuiAgent | null): string {
  // Why: with a provider icon shown, strip the agent's own leading glyph so the tab doesn't show two icons for one agent.
  const title = tab.customTitle ?? (agent ? stripLeadingAgentTitleDecoration(tab.title) : tab.title)
  const localName = useTeamLocalHostName()
  // Why the tab's own host: a paired host's member tab ends in its `local`, which is that host (ORCA-1833).
  const mirrored = isWebTerminalSurfaceTabId(tab.id) && title.endsWith(' · local')
  const hostName = useAppStore((s) => {
    const environmentId = mirrored
      ? getExplicitRuntimeEnvironmentIdForWorktree(s, tab.worktreeId)
      : null
    return teamReadHostName(
      s,
      environmentId ? { kind: 'environment', environmentId } : null,
      localName
    )
  })
  return memberTabTitleForDisplay(title, hostName)
}
