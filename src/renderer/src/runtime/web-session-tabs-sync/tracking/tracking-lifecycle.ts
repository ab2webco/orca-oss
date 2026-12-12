// ORCA-1718 stand-in: reads the publication epoch from our runtime/web-session-tabs-sync mirror.
import { getLatestWebSessionTabsPublicationEpoch as getOurLatestPublicationEpoch } from '../../web-session-tabs-sync'

export function getLatestWebSessionTabsPublicationEpoch(
  environmentId: string,
  worktreeId: string
): string | null {
  return getOurLatestPublicationEpoch(environmentId, worktreeId)
}
