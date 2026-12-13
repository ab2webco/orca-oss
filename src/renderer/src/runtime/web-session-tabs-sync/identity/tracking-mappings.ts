// ORCA-1718 stand-in: resolves host tab ids through our runtime/web-session-tabs-sync mirror.
import { resolveHostSessionTabIdForWebSessionTab as resolveOurHostSessionTabId } from '../../web-session-tabs-sync'
import { useAppStore } from '../../../store'

export function resolveHostSessionTabIdForWebSessionTab(args: {
  environmentId: string
  worktreeId: string
  tabId: string
}): string | null {
  return resolveOurHostSessionTabId(useAppStore.getState(), args)
}
