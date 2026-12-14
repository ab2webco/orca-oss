// ORCA-1718 stand-in: our link routing already opens http links in Orca's browser or the system one.
import {
  openHttpLink as openOurHttpLink,
  resolveModifierRouting,
  type HttpLinkSourceOwner
} from '@/lib/http-link-routing'
import type { LinkOpenIntent } from '@/lib/links/placement/link-open-intent'
import { useAppStore } from '@/store'
import type { OpenHttpLinkOptions } from './http-link-destinations'

export type { HttpLinkSourceOwner }

export type HttpLinkDestination = 'orca-browser' | 'system-browser' | 'none'

// Why null: our tabs have no source-group placement to capture.
export function captureHttpLinkIntent(
  _workspaceId: string,
  _sourceTabId?: string | null,
  _explicitSourceGroup = false
): LinkOpenIntent | null {
  return null
}

// Why false: hides "Open in new tab", which needs source-group placement our tabs lack.
export function canHttpLinkOpenInSourceGroup(
  _workspaceId: string,
  _sourceTabId?: string | null,
  _url?: string,
  _sourceOwner?: HttpLinkSourceOwner
): boolean {
  return false
}

/** The one renderer route to the system browser for an address already resolved for it. */
export async function openSystemHttpLink(url: string): Promise<void> {
  await window.api.shell.openUrl(url)
}

/** Where our openHttpLink sends this link, decided with the same rules it applies. */
function routedDestination(url: string, opts: OpenHttpLinkOptions): HttpLinkDestination {
  const { worktreeId, sourceOwner } = opts
  if (!url || sourceOwner?.kind === 'unknown') {
    return 'none'
  }
  const settings = useAppStore.getState().settings
  const remoteRuntimeActive = Boolean(settings?.activeRuntimeEnvironmentId?.trim())
  const sourceIsLocal = sourceOwner ? sourceOwner.kind === 'local' : !remoteRuntimeActive
  const openLinksInApp = settings?.openLinksInApp === true
  const modifier = resolveModifierRouting(
    Boolean(opts.modifierHeld),
    openLinksInApp,
    settings?.openLinksInAppModifierInverts === true
  )
  const wantsOrca =
    !opts.forceSystemBrowser &&
    !modifier.wantsSystemBrowser &&
    Boolean(worktreeId) &&
    (opts.forceInApp || openLinksInApp || modifier.wantsOrca)
  if (wantsOrca && opts.allowRemoteInApp && worktreeId && sourceOwner?.kind === 'runtime') {
    return 'orca-browser'
  }
  return wantsOrca && sourceIsLocal ? 'orca-browser' : 'system-browser'
}

export function openHttpLink(url: string, opts: OpenHttpLinkOptions = {}): HttpLinkDestination {
  if (opts.linkContext?.isCurrentRequest?.() === false) {
    return 'none'
  }
  const destination = routedDestination(url, opts)
  if (destination === 'none') {
    return destination
  }
  openOurHttpLink(url, {
    worktreeId: opts.worktreeId,
    allowRuntimeInApp: opts.allowRemoteInApp,
    forceSystemBrowser: opts.forceSystemBrowser,
    forceInApp: opts.forceInApp,
    modifierHeld: opts.modifierHeld,
    sourceOwner: opts.sourceOwner
  })
  if (destination === 'orca-browser') {
    // Why pageId null: our opener does not report which page it made.
    opts.onBrowserOpenComplete?.({ pageId: null, background: false })
  }
  return destination
}

export function openOwnedHttpLink(
  url: string,
  opts: OpenHttpLinkOptions & { sourceOwner: HttpLinkSourceOwner }
): HttpLinkDestination {
  return openHttpLink(url, opts)
}
