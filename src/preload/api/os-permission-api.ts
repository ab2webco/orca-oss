import type { AgentSessionExecutionLocation } from '../../shared/agent-session/lifecycle/agent-session-record'
import type {
  ComputerUsePermissionId,
  ComputerUsePermissionResetResult,
  ComputerUsePermissionSetupResult,
  ComputerUsePermissionStatusResult
} from '../../shared/computer-use-permissions-types'
import type {
  DeveloperPermissionId,
  DeveloperPermissionRequestResult,
  DeveloperPermissionState,
  LocalNetworkConnectionTestResult
} from '../../shared/developer-permissions-types'
import type {
  GameInboxNotificationTarget,
  NotificationDeliveryProbeResult,
  NotificationDismissResult,
  NotificationDispatchRequest,
  NotificationDispatchResult,
  NotificationPermissionStatusResult
} from '../../shared/notification-settings-types'
// Upstream's sound result, whose 'focus-active' this build never reports: it does not read macOS Focus.
import type {
  NotificationSoundResult,
  StructuredNotificationRead
} from '../../shared/notifications/notification-settings-types'

export type NotificationsApi = {
  dispatch: (args: NotificationDispatchRequest) => Promise<NotificationDispatchResult>
  /** Closes these notifications, and with `paneKeys` every one shown for those panes; `reads` are upstream's attention reads, which this host keeps no record of. */
  dismiss: (
    ids: string[],
    paneKeys?: string[],
    reads?: StructuredNotificationRead[]
  ) => Promise<NotificationDismissResult>
  /** The chat has no prompt left open: closes the notifications that announced its prompts. */
  settleStructuredPrompts: (
    scope: AgentSessionExecutionLocation,
    sessionId: string,
    executionHost?: `runtime:${string}`,
    /** Upstream's attention-record fence; this host keeps no attention records, so it is not sent. */
    journalCursor?: unknown
  ) => Promise<void>
  /** The chat in this pane closed: closes the prompt alerts it raised. */
  structuredChatClosed: (paneKey: string) => Promise<void>
  openSystemSettings: () => Promise<void>
  getPermissionStatus: () => Promise<NotificationPermissionStatusResult>
  probeDelivery: (args?: { force?: boolean }) => Promise<NotificationDeliveryProbeResult>
  playSound: (options?: { force?: boolean; volume?: number }) => Promise<NotificationSoundResult>
  /** The dock/launcher count of open owner questions; 0 clears it. */
  setBadgeCount: (count: number) => Promise<void>
  /** A clicked owner-question notification asks to open that project's Inbox. */
  onOpenGameInbox: (callback: (target: GameInboxNotificationTarget) => void) => () => void
}

export type MacosTccPromptsApi = {
  /** Fires once macOS has raised its Nth consent dialog naming Orca (#9756). */
  onThreshold: (callback: (payload: { promptCount: number }) => void) => () => void
  consumePending: () => Promise<{ claimId: number; promptCount: number } | null>
  acknowledgePending: (claimId: number) => Promise<void>
  releasePending: (claimId: number) => Promise<void>
  dismiss: () => Promise<void>
}

export type DeveloperPermissionsApi = {
  getStatus: () => Promise<DeveloperPermissionState[]>
  request: (args: { id: DeveloperPermissionId }) => Promise<DeveloperPermissionRequestResult>
  openSettings: (args: { id: DeveloperPermissionId }) => Promise<void>
  testLocalNetworkConnection: (args: {
    host: string
    port: number
  }) => Promise<LocalNetworkConnectionTestResult>
}

export type ComputerUsePermissionsApi = {
  getStatus: () => Promise<ComputerUsePermissionStatusResult>
  openSetup: (args?: { id?: ComputerUsePermissionId }) => Promise<ComputerUsePermissionSetupResult>
  reset: () => Promise<ComputerUsePermissionResetResult>
}
