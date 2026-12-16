// Ours, from upstream's AppNotificationCards: the hourly check of this computer's agent CLIs and the
// card that reminds or auto-updates. Our app has no status bar list to defer to, so the card always shows.
import { Suspense, type JSX } from 'react'
import { lazyWithRetry as lazy } from '@/lib/lazy-with-retry'
import { isPairedWebClientWindow } from '@/app-shell/chrome/desktop-window-chrome'
import { e2eConfig } from '@/lib/e2e-config'
import { useAppStore } from '@/store/index'
import type { AppState } from '@/store/types'
import {
  agentCliPolicy,
  effectiveAgentCliUpdateMode
} from '../../../../shared/updater/agent-cli-update-mode'
import { useLocalAgentCliUpdateCheck } from './use-local-agent-cli-update-check'

const AgentCliUpdateCard = lazy(() =>
  import('./AgentCliUpdateCard').then((module) => ({ default: module.AgentCliUpdateCard }))
)

// Upstream's gate: a first reminder on this computer invites the user to turn on auto-update.
export function agentCliCardGate(
  {
    agentCliUpdates,
    settings,
    orcaProfileAuthStatus
  }: Pick<AppState, 'agentCliUpdates' | 'settings' | 'orcaProfileAuthStatus'>,
  inE2E = e2eConfig.enabled
) {
  if (!agentCliUpdates.size) {
    return null
  }
  // A real check on the runner finds real updates; a spec sees the card only after choosing a mode.
  if (inE2E && settings?.agentCliUpdateMode === undefined) {
    return null
  }
  const policy = agentCliPolicy(orcaProfileAuthStatus)
  const mode = effectiveAgentCliUpdateMode(settings, policy)
  if (mode === 'off') {
    return null
  }
  const local = agentCliUpdates.get('')
  if (
    local &&
    settings &&
    settings.agentCliUpdateMode === undefined &&
    policy === 'member' &&
    mode === 'remind' &&
    !local.runs.claude &&
    !isPairedWebClientWindow() &&
    window.api?.agentCliAutoUpdate
  ) {
    return settings.agentCliAutoUpdatePromptSeen ? 'seen' : 'invite'
  }
  return 'standard'
}

export function AgentCliUpdateNotices(): JSX.Element | null {
  useLocalAgentCliUpdateCheck()
  // Keep the lazy card chunk unloaded until a host has CLI update state.
  const gate = useAppStore((state) => agentCliCardGate(state))
  if (gate === null) {
    return null
  }
  return (
    <Suspense fallback={null}>
      <AgentCliUpdateCard gate={gate} />
    </Suspense>
  )
}
