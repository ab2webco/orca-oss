// ORCA-1718 stand-in: link destinations keep upstream's rules; opening goes through our link routing.
import { beginLinkOpenRequest } from '../../links/link-open-request'
import { translate } from '@/i18n/i18n'
import {
  openHttpLink,
  canHttpLinkOpenInSourceGroup
} from '@/lib/browser/navigation/http-link-routing'
import type { HttpLinkSourceOwner } from '@/lib/browser/navigation/http-link-routing'
import type { LinkOpenIntent } from '@/lib/links/placement/link-open-intent'
import type { Translate } from '@/i18n/use-translate'

/** How a link open is tied to the click that started it (upstream's browser-link-destination shape). */
export type BrowserLinkOpenContext = {
  linkIntent: LinkOpenIntent | null
  isCurrentRequest?: () => boolean
  canReveal?: () => boolean
  onBeforeReveal?: () => void
  foreground?: boolean
  reuseWebsite?: boolean
  initialNavigationSignal?: AbortSignal
}

export type OpenHttpLinkOptions = {
  worktreeId?: string | null
  /** Opt-in for routing a remote-owned source through its managed browser. */
  allowRemoteInApp?: boolean
  /** Preserve a source surface's existing desktop-browser provider for remote documents. */
  allowClientBrowserFallback?: boolean
  /** Unconditional: always use the system browser regardless of settings. */
  forceSystemBrowser?: boolean
  /** Unconditional for local sources: open inside Orca regardless of settings. */
  forceInApp?: boolean
  /** The Shift escape-hatch modifier was held; resolveModifierRouting decides what it means. */
  modifierHeld?: boolean
  sourceOwner?: HttpLinkSourceOwner
  linkContext?: BrowserLinkOpenContext
  onBrowserOpenComplete?: (result: HttpLinkBrowserCompletion) => void
}

export type HttpLinkBrowserCompletion = { pageId: string | null; background: boolean }

export type HttpLinkDestination = 'orca' | 'system'

export type HttpLinkActionDestinations = {
  primary: HttpLinkDestination
  alternate?: HttpLinkDestination
}

export type HttpLinkAction = {
  external?: boolean
  label: string
  run: () => void | Promise<void>
}

export function canSourceOwnerOpenInOrca(
  sourceOwner: HttpLinkSourceOwner,
  canOpenOwnedBrowser: boolean
): boolean {
  return (
    sourceOwner.kind === 'local' ||
    ((sourceOwner.kind === 'runtime' || sourceOwner.kind === 'ssh') && canOpenOwnedBrowser)
  )
}

/** Which destinations a clicked link offers, primary first; a remote source that
 *  cannot reach Orca's managed browser offers only the system browser. */
export function httpLinkActionDestinationsFor(
  settings: { openLinksInApp?: boolean } | null | undefined,
  sourceOwner: HttpLinkSourceOwner,
  canOpenOwnedBrowser: boolean,
  _url?: string,
  _worktreeId?: string | null
): HttpLinkActionDestinations {
  if (!canSourceOwnerOpenInOrca(sourceOwner, canOpenOwnedBrowser)) {
    return { primary: 'system' }
  }
  // Why no remote-loopback rule: our routing has no server-side localhost route to prefer.
  return settings?.openLinksInApp === true
    ? { primary: 'orca', alternate: 'system' }
    : { primary: 'system', alternate: 'orca' }
}

export function httpLinkDirectClickDestination(
  destinations: HttpLinkActionDestinations,
  shiftKey: boolean
): HttpLinkDestination {
  return shiftKey ? (destinations.alternate ?? destinations.primary) : destinations.primary
}

export function httpLinkDestinationLabel(
  destination: HttpLinkDestination,
  t: Translate = translate
): string {
  return destination === 'orca'
    ? t('auto.components.terminal.pane.TerminalLinkActionPopover.orcaBrowser', 'Orca Browser')
    : t('auto.components.terminal.pane.TerminalLinkActionPopover.systemBrowser', 'System Browser')
}

export function buildHttpLinkActions(
  destinations: HttpLinkActionDestinations | undefined,
  open: (destination: HttpLinkDestination | undefined) => void | Promise<void>,
  source?: {
    worktreeId: string
    url?: string
    sourceOwner?: HttpLinkSourceOwner
    sourceTabId?: string | null
    openInSourceGroup: () => void | Promise<void>
  },
  t: Translate = translate
): { primary: HttpLinkAction; alternate?: HttpLinkAction; secondaryActions?: HttpLinkAction[] } {
  const primaryDestination = destinations?.primary
  const primary: HttpLinkAction = {
    external: primaryDestination === 'system',
    label: primaryDestination
      ? httpLinkDestinationLabel(primaryDestination, t)
      : t('auto.components.terminal.pane.TerminalLinkActionPopover.openLink', 'Open link'),
    run: () => open(primaryDestination)
  }
  // canHttpLinkOpenInSourceGroup is false on our build, so "Open in new tab" stays out of the menu.
  const secondaryActions =
    source &&
    (destinations?.primary === 'orca' || destinations?.alternate === 'orca') &&
    canHttpLinkOpenInSourceGroup(
      source.worktreeId,
      source.sourceTabId,
      source.url,
      source.sourceOwner
    )
      ? [
          {
            label: t(
              'auto.components.terminal.pane.TerminalLinkActionPopover.openInNewTab',
              'Open in new tab'
            ),
            run: source.openInSourceGroup
          }
        ]
      : undefined
  const alternateDestination = destinations?.alternate
  if (!alternateDestination) {
    return { primary, ...(secondaryActions ? { secondaryActions } : {}) }
  }
  return {
    primary,
    ...(secondaryActions ? { secondaryActions } : {}),
    alternate: {
      external: alternateDestination === 'system',
      label: httpLinkDestinationLabel(alternateDestination, t),
      run: () => open(alternateDestination)
    }
  }
}

export type HttpLinkRoutingPreferenceRequester = (
  url: string
) => boolean | Promise<boolean> | null | undefined

export type RoutedHttpLinkOptions = {
  onBrowserOpenComplete?: (result: HttpLinkBrowserCompletion) => void
  worktreeId: string
  sourceTabId?: string | null
  openInSourceGroup?: boolean
  sourceOwner?: HttpLinkSourceOwner
  modifierHeld?: boolean
  forceDestination?: HttpLinkDestination
  requestOpenLinksInAppPreference?: HttpLinkRoutingPreferenceRequester
}

// Why openInSourceGroup is ignored: our tabs have no source-group placement, so it opens like any Orca link.
export function openRoutedHttpLink(url: string, deps: RoutedHttpLinkOptions): void {
  const isCurrentRequest = beginLinkOpenRequest()
  const linkContext = deps.sourceTabId ? { linkIntent: null, isCurrentRequest } : undefined
  // Why: the clicked link's owner beats the global active runtime for both local and remote routes.
  const sourceOwner = deps.sourceOwner ?? { kind: 'local' }
  const base = {
    ...(linkContext ? { linkContext } : {}),
    allowRemoteInApp: true,
    worktreeId: deps.worktreeId,
    sourceOwner,
    ...(deps.onBrowserOpenComplete ? { onBrowserOpenComplete: deps.onBrowserOpenComplete } : {})
  }
  const forceDestination = deps.forceDestination ?? (deps.openInSourceGroup ? 'orca' : undefined)
  if (forceDestination) {
    openHttpLink(url, {
      ...base,
      forceInApp: forceDestination === 'orca',
      forceSystemBrowser: forceDestination === 'system'
    })
    return
  }
  if (deps.modifierHeld) {
    openHttpLink(url, { ...base, modifierHeld: true })
    return
  }
  // Why: remote sources use the persisted routing preference and never prompt the viewing client.
  const preferenceDecision =
    sourceOwner.kind === 'local' ? deps.requestOpenLinksInAppPreference?.(url) : null
  if (preferenceDecision === null || preferenceDecision === undefined) {
    openHttpLink(url, base)
    return
  }
  void Promise.resolve(preferenceDecision)
    .then((openInOrca) => {
      openHttpLink(url, { ...base, forceSystemBrowser: !openInOrca })
    })
    .catch(() => {
      openHttpLink(url, { ...base, forceSystemBrowser: true })
    })
}
