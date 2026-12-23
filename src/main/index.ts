/* eslint-disable max-lines -- main-process entry point; owns app lifecycle, service wiring, window creation, and hook/daemon startup with no cleaner split seam. */
import { getClaudeAgentViewService } from './claude/agent-view/agent-view-service'
import { disposeAgentCliAutoUpdate } from './runtime/construction/runtime-agent-cli-auto-update'
import { existsSync, statSync } from 'node:fs'
import { setAppEnvironment } from '../shared/app-lifecycle/app-environment'
import { ElectronAppEnvironment } from './host/electron-app-environment'
import { basename, isAbsolute, join } from 'node:path'
import os from 'node:os'
import { getManagedClaudeProjectsPathsForSessionDiscovery } from './claude-accounts/managed-projects-session-discovery'
import { app, BrowserWindow, dialog, ipcMain, nativeTheme, powerMonitor, type Tray } from 'electron'
import { initTccPromptNotice, stopTccPromptNotice } from './macos-tcc-prompt-notice'
import { electronApp, is } from '@electron-toolkit/utils'
import {
  Store,
  initDataPath,
  getCanonicalUserDataPath,
  migrateMobilePairingDataToCanonicalUserDataPath
} from './persistence'
import { initSessionParseCachePersistence } from './ai-vault/session-parse-cache-persistence'
import { ensureActiveOrcaProfile, initOrcaProfilePaths } from './orca-profiles/profile-index-store'
import { getOrcaCloudAuthConfig } from './orca-profiles/profile-cloud-auth-config'
import { getProfileUserDataPath } from './orca-profiles/profile-storage-paths'
import { applyAppIcon } from './app-icon'
import { relaunchApp } from './app-relaunch'
import { StatsCollector, initStatsPath } from './stats/collector'
import { ClaudeUsageStore, initClaudeUsagePath } from './claude-usage/store'
import { CodexUsageStore, initCodexUsagePath } from './codex-usage/store'
import { OpenCodeUsageStore, initOpenCodeUsagePath } from './opencode-usage/store'
import {
  killAllPty,
  clearProviderPtyState,
  getPtyIdForPaneKey,
  registerPaneKeyTeardownListener,
  getLocalPtyProvider,
  getSshPtyProvider,
  registerHeadlessPtyRuntime,
  type CodexHomeLaunchContext
} from './ipc/pty'
import {
  initDaemonPtyProvider,
  disconnectDaemon,
  getDaemonProvider,
  listLiveDaemonPtyIds,
  shutdownDaemon
} from './daemon/daemon-init'
import {
  type CodexPaneHomeRoute,
  getCodexPaneAccount,
  hasRecordedManagedHostCodexPane,
  isCodexPaneHomeRouteProvenAwayFromSharedHome,
  reconcileCodexPaneAccountsWithLivePtys
} from './codex/codex-pane-account-registry'
import { codexRuntimeHookOptionsFor, isOrcaMemberLaunch } from './codex/codex-member-launch-hooks'
import { prepareCodexWslMemberLaunchHome } from './codex/codex-wsl-member-home'
import { closeAllWatchers } from './ipc/filesystem-watcher'
import { disposeWorktreeBaseDirectoryWatchers } from './ipc/worktree-base-directory-watcher'
import { stopFolderRepoGitUpgradeWatch } from './ipc/folder-repo-git-upgrade'
import { registerCoreHandlers } from './ipc/register-core-handlers'
import { initObservability, shutdownObservability } from './observability'
import { registerMobileHandlers } from './ipc/mobile'
import { initTelemetry, shutdownTelemetry, trackAppOpenedOnce, track } from './telemetry/client'
import { classifyError } from './telemetry/classify-error'
import { recordManagedHookInstallFailure } from './agent-hooks/install-telemetry'
import {
  indexPersistedPaneKeyPtyIds,
  isLocalExecutionHost,
  resolveAgentWorkspaceExecutionHostId,
  sweepRestoredSubagentsWithoutLiveAgent
} from './agent-hooks/restored-subagent-liveness-sweep'
import {
  isAgentStatusHooksEnabled,
  reconcileStartupManagedAgentHooks,
  resolveStartupManagedHookAction,
  shouldInstallStartupManagedAgentHook
} from './agent-hooks/managed-agent-hook-controls'
import { claudeHookService } from './claude/hook-service'
import { openClaudeHookService } from './openclaude/hook-service'
import { runClaudePluginDirProbeIfRequested } from './claude/claude-plugin-dir-probe'
import {
  configureClaudeStatusLineItemOrderSource,
  configureClaudeStatusLineItemsSource
} from './claude/statusline-script'
import { configureClaudeStatusLineOwnershipAccounts } from './claude/statusline-ownership'
import { initCohortClassifier } from './telemetry/cohort-classifier'
import { initOnboardingCohortClassifier } from './telemetry/onboarding-cohort-classifier'
import { resolveConsent } from './telemetry/consent'
import { triggerStartupNotificationRegistration } from './ipc/startup-notification-registration'
import { OrcaRuntimeService, type RuntimeWorktreeLifecycleEvent } from './runtime/orca-runtime'
import { ArtifactCloudService } from './artifacts/artifact-cloud-service'
import { isArtifactSharingEnabled } from '../shared/artifact-sharing-gate'
import { loadAgentSessionClaimSigner } from './runtime/agent-session-claim-identity'
import {
  fingerprintOrchestrationPeer,
  type OrchestrationEnvironmentTransport
} from './runtime/orchestration/environment-transport'
import { startOrchestrationAtLaunch } from './runtime/orchestration/orchestration-startup'
import { callRuntimeEnvironment } from './ipc/runtime-environment-transport-routing'
import { listEnvironments, resolveEnvironment } from '../shared/runtime-environment-store'
import { probeCheckoutWithin } from './repo-checkout-probe'
import { getPreferredPairingOffer } from '../shared/runtime-environments'
import { OrcaRuntimeRpcServer } from './runtime/runtime-rpc'
import {
  recordRuntimeRpcStartFailure,
  showRuntimeRpcStartupFailureDialog
} from './runtime/runtime-rpc-startup-failure'
import { resolveAdvertisedPairingEndpoint } from './runtime/pairing-endpoint'
import { ServeReadinessPublisher } from './server/serve-readiness'
import { reserveServeStdoutForReadiness } from './server/serve-stdout-boundary'
import { DesktopRelayService } from './runtime/relay/desktop-relay-service'
import type { RelayBrokerStatus } from './runtime/relay/relay-session-broker'
import { awaitRuntimeFileWatcherUnsubscribes } from './runtime/orca-runtime-files'
import { clearRuntimeMetadataIfOwned } from './runtime/runtime-metadata'
import { scheduleAllPendingHistoryTreeRemovals } from './terminal-history-deletion'
import { ensureMainI18n, setMainPluginLanguagePacks, setMainUiLanguage } from './i18n/main-i18n'
import {
  getNextDefaultOnAppearanceSettingValue,
  registerAppMenu,
  rebuildAppMenu
} from './menu/register-app-menu'
import { createGpuAccelerationAboutPanelOptions } from './menu/gpu-acceleration-about-panel'
import {
  checkForRemoteServerUpdate,
  checkForUpdatesFromMenu,
  downloadRemoteServerUpdate,
  getRemoteServerUpdateSupport,
  getRemoteServerUpdaterSnapshot,
  getUpdateStatus,
  installRemoteServerUpdate,
  isQuittingForUpdate,
  resolveUpdateInstallMode,
  setUpdateStatusListener
} from './updater'
import {
  broadcastMobileInstallRequest,
  requestRendererPreparedRestart
} from './updater-mobile-install-broadcast'
import {
  createMobileInstallRequestController,
  MOBILE_INSTALL_COUNTDOWN_MS
} from './updater-mobile-install-request'
import { randomUUID } from 'node:crypto'
import { configureRemoteServerUpdater } from './runtime/remote-server-updater'
import type { UpdateCheckOptions } from '../shared/update-status-types'
import { recordUpdaterLifecycle } from './updater-lifecycle-diagnostics'
import {
  installServeSupervisorDisconnectQuit,
  notifyServeSupervisorReady
} from './serve-update-handoff'
import {
  configureElectronNetworkCompatibility,
  configureDevUserDataPath,
  configureOrcaUserDataPathEnv,
  dropInheritedPaneCliEnv,
  disableUnsupportedChromiumFeatures,
  pinLinuxWindowClass,
  enableMainProcessGpuFeatures,
  installDevParentDisconnectQuit,
  installDevParentSignalQuit,
  installDevParentWatchdog,
  isDevParentShutdownRequested,
  patchPackagedProcessPath,
  shouldInstallManagedHooks
} from './startup/configure-process'
import { configurePackagedLinuxUserDataPath } from './startup/packaged-linux-user-data-path'
import { configurePackagedMacosUserDataPath } from './startup/packaged-macos-user-data-path'
import { APP_DISPLAY_NAME } from '../shared/app-identity'
import { attachPlaneChangeBroadcast } from './plane/plane-change-broadcast'
import {
  installUncaughtPipeErrorGuard,
  installUnhandledRejectionLogging
} from './startup/main-process-error-guards'
import { enableRendererHeapHeadroom } from './startup/renderer-heap-headroom'
import { argvRequestsServeMode, normalizeServeModeArgv } from './startup/serve-mode-argv'
import { ensureVirtualDisplayForHeadlessServe } from './startup/ensure-virtual-display'
import {
  readActiveGpuFallbackMarker,
  writeGpuFallbackMarker,
  type GpuFallbackEnvironment,
  type WindowsGpuFallbackEnvironment
} from './startup/gpu-fallback-marker'
import { applyGpuFallbackCommandLineSwitches } from './startup/gpu-fallback-switches'
import {
  DEFAULT_GPU_CRASH_FALLBACK_THRESHOLD,
  DEFAULT_GPU_CRASH_FALLBACK_WINDOW_MS,
  GpuCrashFallbackTracker,
  isGpuFallbackCrashCandidate
} from './crash-reporting/gpu-crash-fallback-decision'
import {
  promptForGpuFallbackRestart,
  type GpuFallbackRestartDecision
} from './crash-reporting/gpu-fallback-restart-prompt'
import {
  shouldSuppressDevEducation,
  suppressDevEducationForStore
} from './startup/dev-education-suppression'
import { maybeRedirectAppImageCliLaunch } from './startup/appimage-cli-redirect'
import { maybeRedirectPackagedCliEntryLaunch } from './startup/packaged-cli-entry-redirect'
import { startFirstWindowStartupServices } from './startup/first-window-startup-services'
import { recoverLegacyWorkerTerminalsForRendererStartup } from './startup/legacy-worker-renderer-recovery'
import { createWslCliReconciliationStartupBarrier } from './startup/wsl-cli-reconciliation-startup-barrier'
import { getDevInstanceIdentity } from './startup/dev-instance-identity'
import { hydrateShellPath, mergePathSegments } from './startup/hydrate-shell-path'
import { createWindowsShellPathHydration } from './startup/windows-shell-path-hydration'
import {
  startWindowsDesktopBeforeShellPathReady,
  type WindowsDesktopStartupServices
} from './startup/windows-desktop-shell-path-startup'
import {
  acquireSingleInstanceLock,
  logSingleInstanceLockBypass,
  logSingleInstanceLockFailure,
  shouldActivateDesktopForSecondInstance,
  shouldBypassSingleInstanceLock,
  shouldSkipSingleInstanceLock,
  SINGLE_INSTANCE_ALREADY_RUNNING_EXIT_CODE
} from './startup/single-instance-lock'
import { startEventLoopStallProbe } from './startup/event-loop-stall-probe'
import { startMainThreadChurnProbe } from './diagnostics/main-thread-churn-probe'
import {
  isStartupDiagnosticsEnabled,
  logStartupDiagnostic,
  logStartupMilestone
} from './startup/startup-diagnostics'
import { ensureWindowsUserDataAclGrant } from './startup/windows-user-data-acl'
import { shouldQuitWhenAllWindowsClosed } from './startup/window-all-closed-quit-policy'
import {
  createServeDesktopActivationGate,
  settleServeDesktopActivation as settleServeDesktopActivationGate
} from './startup/serve-desktop-activation'
import { RateLimitService } from './rate-limits/service'
import { readMiniMaxSessionCookie } from './minimax/minimax-cookie-store'
import { getInitialClaudeRateLimitTarget } from './rate-limits/claude-rate-limit-target'
import { getInitialCodexRateLimitTarget } from './rate-limits/codex-rate-limit-target'
import { getKimiRuntimeTarget, resolveKimiHome } from './kimi/kimi-runtime-home'
import { createAccountRuntimeTargetSettingsSync } from './rate-limits/account-runtime-target-sync'
import {
  attachMainWindowServices,
  ensureAutoUpdaterConfigured
} from './window/attach-main-window-services'
import { createMainWindow, loadMainWindow } from './window/createMainWindow'
import {
  closeDashboardPopout,
  createOrFocusDashboardPopout,
  getDashboardPopoutWindow,
  zoomDashboardPopoutIfFocused
} from './window/dashboard-popout-window'
import {
  createSystemTray,
  destroySystemTray,
  setMacMenuBarIconVisible,
  setTrayAttention,
  type SystemTrayOptions
} from './tray/system-tray'
import { createMacAppActivationHandler } from './window/macos-app-activation'
import { focusExistingMainWindow } from './window/focus-existing-window'
import { notifyMainWindowBecameVisible } from './window/main-window-visibility'
import { CodexAccountService } from './codex-accounts/service'
import { CodexRuntimeHomeService } from './codex-accounts/runtime-home-service'
import { markCodexProjectTrusted } from './agent-trust-presets'
import {
  normalizeCodexRuntimeSelection,
  type CodexAccountLaunchTarget,
  type CodexAccountSelectionTarget
} from './codex-accounts/runtime-selection'
import {
  getSelectedClaudeAccountIdForTarget,
  normalizeClaudeRuntimeSelection
} from './claude-accounts/runtime-selection'
import {
  codexHookService,
  createCodexWslRuntimeHookInstallPlan,
  setSystemCodexHomeHookSweepSuppressed
} from './codex/hook-service'
import {
  resolveSharedHookFilePolicy,
  setSharedHookFilePolicy
} from './agent-hooks/shared-hook-file-policy'
import { reconcileRetainedCodexHookHomes } from './codex/retained-codex-hook-state'
import {
  ensureRealHomeCodexHookState,
  ensureRealHomeCodexHookStateAsync,
  getSettlingRealHomeCodexHookState,
  isRealHomeCodexHookLaneUsable,
  isRealHomeCodexHookStateSettling
} from './codex/codex-real-home-hook-install'
import { setCodexTrustGrantTelemetry } from './codex/codex-trust-grant-telemetry'
import { startCodexSessionBackfillInBackground } from './codex/codex-session-backfill'
import { startCodexSessionIndexHealInBackground } from './codex/codex-session-index-heal'
import {
  startCodexStateDbBackfillRecoveryInBackground,
  stopCodexStateDbBackfillRecoveries
} from './codex/codex-state-db-backfill-recovery'
import { createCodexSessionMigrationScheduler } from './codex/codex-session-migration-scheduler'
import { prepareCodexAiVaultSessionResume } from './codex/codex-ai-vault-session-resume'
import { prepareLegacySharedCodexSessionResume } from './codex/codex-legacy-session-resume'
import { withClaudeResumeUniverse } from './ai-vault/claude-session-resume-universe'
import { resolveHostCodexSessionSourceHome } from './codex/codex-session-source-home'
import type { CodexSessionResumePreparation } from './codex/codex-session-resume-home'
import { prepareCodexSessionResume } from './codex/codex-session-resume-preparation'
import { collectCodexResumeGuardDiagnostics } from './codex/codex-resume-guard-diagnostics'
import { getOrcaManagedCodexHomePath, getSystemCodexHomePath } from './codex/codex-home-paths'
import { normalizeRuntimePathForComparison } from '../shared/cross-platform-path'
import {
  CODEX_RESUME_BLOCKED_MESSAGE,
  type AgentProviderSessionMetadata
} from '../shared/agent-session-resume'
import { getDefaultWslDistro } from './wsl'
import { collectWorktreeTrashSweepRoots, sweepStaleWorktreeTrash } from './worktree-trash'
import { ClaudeAccountService } from './claude-accounts/service'
import { notifyWorktreesChanged } from './ipc/worktree-remote'
import { attachClaudeTerminalAccountSwitchServices } from './runtime/claude-terminal-account-switch-service'
import { attachAgentSessionAdapterServices } from './agent-session-adapter/claude-structured-launch'
import { attachCodexChatServices } from './agent-session-adapter/codex-structured-launch'
import { attachSavedChats } from './agent-session-adapter/agent-session-saved-chats'
import { hostClaudeChatConfigDir } from './claude-accounts/claude-host-chat-config-dir'
import { ClaudeRuntimeAuthService } from './claude-accounts/runtime-auth-service'
import { configureLegacyClaudeKeychainSlotWarning } from './claude-accounts/claude-legacy-keychain-slot-warning'
import { isClaudeMachineWideSlotUnusedByOrca } from './claude-accounts/claude-legacy-keychain-slot-use'
import {
  attachClaudeLivePtyPersistence,
  attachLiveClaudeTerminalDescriptions,
  attachLiveClaudeWorktreeDisplayNames,
  seedLiveClaudePtysFromPersistence,
  seedLiveInjectedClaudePtysFromPersistence
} from './claude-accounts/live-pty-gate'
import { attachSharedClaudePtyOwnerProbe } from './claude-accounts/unknown-shared-claude-pty-owner-resolution'
import {
  attachDirectedCodexPtyPersistence,
  confirmSeededDirectedCodexPtyBindings,
  seedDirectedCodexPtyBindingsFromPersistence
} from './codex/directed-codex-pty-binding'
import {
  onClaudePtyReleased,
  onLiveClaudePtysDrained
} from './claude-accounts/live-pty-drain-listeners'
import { registerLiveTranscriptPathsProvider } from './claude-accounts/shared-transcript-store'
import { publishStatuslineResetCountdown } from './claude/statusline-reset-countdown'
import { publishNativeChatPaneStatusLine } from './native-chat/publish-pane-status-line'
import { routeClaudeStatusLine } from './claude/route-claude-status-line'
import { StarNagService } from './star-nag/service'
import { createMemoryPressureService } from './memory/memory-pressure-service'
import { createMemoryPressurePopupLog } from './memory/memory-pressure-popup-log'
import {
  getMemoryPressureWarningLogPath,
  getTerminalSubmitWriteLogPath
} from './observability/logs-directory'
import { createTerminalSubmitWriteLog } from './runtime/terminal-submit-write-log'
import { registerMemoryPressureHandlers } from './ipc/memory-pressure'
import { agentHookServer, type AgentHookProviderSessionIdentity } from './agent-hooks/server'
import { createHookProviderSessionInvalidator } from './agent-hooks/hook-provider-session-invalidation'
import { createHookStatusSessionTabsInvalidator } from './agent-hooks/hook-status-session-tabs-invalidation'
import { wslHookRelayManager } from './agent-hooks/wsl-hook-relay-manager'
import { maybeAutoRenameBranchOnFirstWork } from './agent-hooks/first-work-branch-rename'
import { resolvePaneClaudeAccountId } from './agent-hooks/first-work-pane-claude-account'
import { pickClaudeQuotaFallbackAccountId } from './agent-hooks/claude-quota-fallback-account'
import { rememberBranchRenameFailureOutput } from './agent-hooks/branch-rename-failure-output'
import { renameWorktreeFolderOnFirstWork } from './agent-hooks/first-work-folder-rename'
import { moveWorktree } from './git/worktree'
import {
  configureWindowsHostGitEnvironmentReadiness,
  setDefaultWslDistroOverride
} from './git/runner'
import { getRepoIdFromWorktreeId } from '../shared/worktree/id'
import { parseWorkspaceKey } from '../shared/workspace-scope'
import { setMigrationUnsupportedPtyListener } from './agent-hooks/migration-unsupported-pty-state'
import { AgentBrowserBridge } from './browser/agent-browser-bridge'
import { EmulatorBridge } from './emulator/emulator-bridge'
import { browserCertificateTrustController, browserManager } from './browser/browser-manager'
import { OffscreenBrowserBackend } from './browser/offscreen-browser-backend'
import { initializeBrowserSessionsForApp } from './browser/browser-session-startup'
import { setUnreadDockBadgeCount } from './dock/unread-badge'
import { AutomationService } from './automations/service'
import { createHeadlessAgentDispatcher } from './automations/headless-agent-dispatcher'
import { AGENT_AWAKE_STATUS_STALE_AFTER_MS, AgentAwakeService } from './agent-awake-service'
import { normalizeComputerAwakeMode } from '../shared/computer-awake-mode'
import { registerSystemResumeBroadcast } from './system-resume-broadcast'
import { settleTeardownWithinDeadline } from './quit-teardown-deadline'
import {
  createQuitTeardownDiagnosticsObserver,
  logQuitMilestone
} from './quit-teardown-diagnostics'
import { quitTeardownStartGate } from './quit-teardown-start-gate'
import { beginSshShutdown } from './ipc/ssh'
import { PluginService } from './plugins/plugin-service'
import { isSonarPluginActive, scheduleSonarIndexWarmup } from './sonar-index-warmup'
import { wirePluginAgentStatusEvents } from './plugins/plugin-agent-status-event'
import { PluginKillListService } from './plugins/plugin-kill-list-service'
import { forwardOrcaNotificationsToPlugins } from './plugins/plugin-notification-event-bridge'
import { getPluginsDataDir } from './plugins/plugin-discovery'
import { PluginMarketplaceService } from './plugins/plugin-marketplace-service'
import { PluginMarketplaceAutoRefresh } from './plugins/plugin-marketplace-auto-refresh'
import { PluginMarketplaceInstaller } from './plugins/plugin-marketplace-installer'
import { PluginBundledBootstrapCoordinator } from './plugins/plugin-bundled-bootstrap-coordinator'
import { resolveBundledPluginRoot } from './plugins/plugin-bundled-bootstrap'
import { resolvePluginHostEntryPath } from './plugins/plugin-host-entry-path'
import { createPluginWorkerFactory, resolvePluginWorkerHome } from './plugins/plugin-worker-home'
import { resolveOrcaCliAbsolutePath } from './cli/orca-cli-absolute-path'
import { runningOrcaApp } from './runtime/running-orca-app'
import { resolveDevSharedVaultWorkerBlockReason } from './plugins/plugin-dev-shared-vault-gate'
import { getMainE2EConfig } from './e2e-config'
import { startDeadClaudeHookReporter } from './claude/dead-hook-report'
import { applyPluginConsent, applyPluginEnablement } from './plugins/plugin-enablement'
import { setPluginServiceForRpc } from './runtime/rpc/methods/plugins'
import {
  collectOrcaPluginSkillContributions,
  setOrcaPluginSkillContributionProvider
} from './skills/orca-plugin-skill-sources'
import { clearSkillDiscoveryCaches } from './skills/skill-discovery-target'
import {
  collectPluginGameSceneContributions,
  setPluginGameSceneContributionProvider
} from './plugins/plugin-game-scene-sources'
import {
  normalizePluginConsents,
  normalizePluginIdList
} from '../shared/plugins/plugin-consent-state'
import {
  recordCoalescedCrashBreadcrumb,
  recordCrashBreadcrumb
} from './crash-reporting/crash-breadcrumb-store'
import { recordDurableCrashBreadcrumb } from './crash-reporting/durable-crash-breadcrumb'
import { installMainThreadHangWatchdog } from './hang-watchdog/main-thread-hang-watchdog'
import {
  consumeHangDetectionMarker,
  hangDetectionMarkerPath
} from './hang-watchdog/hang-detection-marker'
import { getMainProcessLifecycleIdentity } from './crash-reporting/main-process-lifecycle-identity'
import { CrashReportStore } from './crash-reporting/crash-report-store'
import {
  shouldRecoverRendererAfterProcessGone,
  type ExpectedTeardownScope
} from './crash-reporting/process-gone-classification'
import { recordProcessGoneCrash as recordProcessGoneCrashEvent } from './crash-reporting/process-gone-recorder'
import { resolveExpectedTeardownScope } from './crash-reporting/expected-teardown-state'
import {
  advanceSyntheticTitleSpinnerEntries,
  type SyntheticTitleSpinnerEntry
} from './synthetic-title-spinner'
import { getClaudeManagedAccountsRoot } from './claude-accounts/managed-auth-path'
import { shouldSendSyntheticTitleFrame } from './synthetic-title-visibility'
import { shouldCopySyntheticTitleFrameToPtyData } from './synthetic-title-frame-routing'
import {
  getSyntheticAgentTitleProfile,
  shouldDriveSyntheticAgentTitleFromHook,
  type SyntheticAgentTitleProfile
} from '../shared/synthetic-agent-title'
import type { AgentStatusState } from '../shared/agent-status-types'
import { resolveTuiAgentPermissionMode } from '../shared/tui-agent-permissions'
import { isAskUserQuestionTool } from '../shared/agent-question-answered-intent'
import type { TerminalSideEffectBatch } from '../shared/terminal-side-effect-facts'
import {
  HEADLESS_RUNTIME_WINDOW_ID,
  type RuntimeDesktopWindowStatus
} from '../shared/runtime-types'
import { LocalPtyProvider } from './providers/local-pty-provider'
import { KeybindingService } from './keybindings/keybinding-service'
import { applyElectronProxySettings } from './network/proxy-settings'
import { preserveAgentAuthBeforeRestart } from './agent-auth-restart-preservation'
import { CliInstaller } from './cli/cli-installer'
import { removeAllAgentBrowserCdpConfigsSync } from './browser/agent-browser-cdp-target'
import { installLinuxBareOrcaDispatcher } from './cli/linux-bare-orca-dispatcher'
import { reconcileManagedWslCliRegistrations } from './cli/wsl-cli-registration-reconciliation'

let mainWindow: BrowserWindow | null = null
/** Whether a manual app.quit() (Cmd+Q) is in progress; lets the close handler skip the running-process confirmation and go straight to close. */
let isQuitting = false
let store: Store | null = null
let stats: StatsCollector | null = null
let claudeUsage: ClaudeUsageStore | null = null
let codexUsage: CodexUsageStore | null = null
let openCodeUsage: OpenCodeUsageStore | null = null
let codexAccounts: CodexAccountService | null = null
let codexRuntimeHome: CodexRuntimeHomeService | null = null
let codexSessionMigration: ReturnType<typeof createCodexSessionMigrationScheduler> | null = null
let claudeAccounts: ClaudeAccountService | null = null
let claudeRuntimeAuth: ClaudeRuntimeAuthService | null = null
let runtime: OrcaRuntimeService | null = null
let rateLimits: RateLimitService | null = null
let runtimeRpc: OrcaRuntimeRpcServer | null = null
const serveReadinessPublisher = new ServeReadinessPublisher()
let desktopRelayService: DesktopRelayService | null = null
let desktopRelayStatus: RelayBrokerStatus = 'offline'
let pendingUnpairedDeviceAuthFailure = false
// Why: gates whether headless serve installs the offscreen browser backend (and advertises browser pane support).
let headlessBrowserDisplayAvailable = false

let starNag: StarNagService | null = null
let memoryPressure: ReturnType<typeof createMemoryPressureService> | null = null
let terminalSubmitWriteLog: ReturnType<typeof createTerminalSubmitWriteLog> | null = null
let agentAwakeService: AgentAwakeService | null = null
let crashReports: CrashReportStore | null = null
let unsubscribeAgentAwakeStatusChanges: (() => void) | null = null
let unsubscribeSystemResumeBroadcast: (() => void) | null = null
let watcherShutdownPromise: Promise<void> | null = null
let watcherShutdownDone = false
let automations: AutomationService | null = null
let pluginService: PluginService | null = null
let pluginKillListService: PluginKillListService | null = null
let pluginMarketplaceService: PluginMarketplaceService | null = null
let pluginMarketplaceInstaller: PluginMarketplaceInstaller | null = null
let keybindings: KeybindingService | null = null

// Why: best-effort warm-up only; a failure must never fail the worktree create that triggered it.
function warmSonarIndexOnWorktreeCreate(event: RuntimeWorktreeLifecycleEvent): void {
  if (event.kind !== 'created') {
    return
  }
  scheduleSonarIndexWarmup({
    userDataDir: app.getPath('userData'),
    worktreePath: event.path,
    isPluginActive: () => isSonarPluginActive(pluginService),
    debug: (message, error) => console.debug(message, error)
  })
}

function emitPluginWorktreeLifecycle(event: RuntimeWorktreeLifecycleEvent): void {
  pluginService?.emitEvent(
    event.kind === 'created' ? 'worktree.created' : 'worktree.removed',
    event.kind === 'created'
      ? { worktreeId: event.worktreeId, path: event.path, branch: event.branch }
      : { worktreeId: event.worktreeId, path: event.path }
  )
}
// Why: a reload intent must not leak to a later load; the recovery reload re-fires did-finish-load, so its flag spares live PTYs from the orphan sweep (#5787).
const expectedRendererReload = createWebContentsTimedFlag()
const recoveryReloadInFlight = createWebContentsTimedFlag()
// Why: a tray "Settings…" click can precede the renderer's ui:openSettings listener; it pulls this one-shot on mount.
const pendingOpenSettings = createWebContentsTimedFlag()
let firstWindowStartupServicesReady: Promise<void> = Promise.resolve()
let managedWslCliReconciliationReady: Promise<void> = Promise.resolve()
let managedWslCliStartupBarrierReady: Promise<void> = Promise.resolve()
// Why: the serve barrier fails open, so this state tells headless clients a WSL PTY launch may still race an un-migrated registration ('settled' = off-Windows no-op).
let managedWslCliReconciliationStatus: 'pending' | 'settled' | 'failed' = 'settled'
const gpuCrashFallbackTracker = new GpuCrashFallbackTracker({
  windowMs: DEFAULT_GPU_CRASH_FALLBACK_WINDOW_MS,
  threshold: DEFAULT_GPU_CRASH_FALLBACK_THRESHOLD
})
let gpuFallbackActiveThisLaunch = false
let gpuFeatureStatus: Electron.GPUFeatureStatus | null = null
let localPtyStartupReady: Promise<void> = Promise.resolve()
let localPtyProviderStartupReady: Promise<void> = Promise.resolve()
const AGENT_STATE_CRASH_BREADCRUMB_MIN_INTERVAL_MS = 30_000

function handleCodexHomePtySpawned(args: {
  id: string
  codexHomePath: string | null
  reattached?: boolean
  reattachedHomeRoute?: CodexPaneHomeRoute | null
  launchEnv?: NodeJS.ProcessEnv
  startedAt?: Date
  startedSequence?: number
}): void {
  // Why: only shared or ambiguous retained shells can create rollout logs that still need publication.
  if (args.reattached && args.startedSequence !== undefined) {
    const paneAccount = getCodexPaneAccount(args.id)
    const homeRoute =
      args.reattachedHomeRoute !== undefined
        ? (args.reattachedHomeRoute ?? undefined)
        : paneAccount?.homeRoute
    if (codexSessionMigration && isCodexPaneHomeRouteProvenAwayFromSharedHome(homeRoute)) {
      codexSessionMigration.ignoreLaunch(args.id, args.startedSequence)
      return
    }
  }
  const fullScanRequired =
    codexRuntimeHome?.beginHostSystemDefaultSessionMigrationLaunch(args.codexHomePath, {
      reattached: args.reattached,
      launchEnv: args.launchEnv
    }) ?? null
  if (fullScanRequired !== null) {
    codexSessionMigration?.beginLaunch(
      args.id,
      args.reattached === true || fullScanRequired,
      args.startedAt,
      args.startedSequence
    )
  }
}

function handlePtyExit(id: string, exitSequence: number): void {
  codexSessionMigration?.finishLaunch(id, exitSequence)
}
// Why: on Windows a CLI launch that lost ELECTRON_RUN_AS_NODE would boot the GUI and exit silently; redirect to node mode before the lock gate below.
// Both redirects run before the serve-argv rewrite so they still match on the launch argv verbatim.
// It is load-bearing for the AppImage one: rewriting first replaces the `serve` positional, so its
// command-name lookup finds a port number and strands the launch in an in-process serve. The
// packaged-CLI one matches on the entry path instead, so order cannot affect it either way.
const packagedCliEntryRedirect = maybeRedirectPackagedCliEntryLaunch({
  isPackaged: app.isPackaged,
  resourcesPath: process.resourcesPath,
  execPath: process.execPath
})
if (packagedCliEntryRedirect.redirected) {
  app.exit(packagedCliEntryRedirect.status)
}
const appImageCliRedirect = maybeRedirectAppImageCliLaunch({
  isPackaged: app.isPackaged,
  resourcesPath: process.resourcesPath,
  execPath: process.execPath
})
if (appImageCliRedirect.redirected) {
  app.exit(appImageCliRedirect.status)
}
// Why: extracted AppRun / binary launches can land CLI-form `serve` args on the
// Electron process without the CLI rewrite that injects `--serve` (#12677).
// Guarded so a normal GUI launch keeps its original argv array identity.
if (argvRequestsServeMode(process.argv)) {
  process.argv = normalizeServeModeArgv(process.argv)
}
const isServeMode = process.argv.includes('--serve')

function updateGpuAccelerationAboutPanel(): void {
  app.setAboutPanelOptions(
    createGpuAccelerationAboutPanelOptions({
      appName: APP_DISPLAY_NAME,
      appVersion: app.getVersion(),
      platform: process.platform,
      gpuFallbackActive: gpuFallbackActiveThisLaunch,
      gpuFeatureStatus
    })
  )
}

app.on('gpu-info-update', () => {
  gpuFeatureStatus = app.getGPUFeatureStatus()
  if (app.isReady()) {
    updateGpuAccelerationAboutPanel()
  }
})
if (isServeMode) {
  reserveServeStdoutForReadiness()
}
const desktopActivationGate = createServeDesktopActivationGate({
  initialState: isServeMode ? 'initializing' : 'ready',
  activateWindow: () => {
    // Why: an updater replacement must not resurrect the old app bundle.
    if (!isQuittingForUpdate()) {
      focusExistingWindow()
    }
  },
  onBlocked: (reason) => console.error(`[serve] Desktop activation blocked: ${reason}`)
})

// Kill switch for the first-work on-disk folder rename; the renderer reconciles the id change (migrateWorktreeIdentity) so it isn't mistaken for a deletion.
const ENABLE_FIRST_WORK_FOLDER_RENAME = false

// Why: inject the index.ts store/runtime singletons so the rename orchestrator stays module-state-free and unit-testable.
function maybeAutoRenameBranchOnFirstWorkFromHook(event: {
  paneKey: string
  tabId: string | undefined
  worktreeId: string | undefined
  payload: { state: string; prompt?: string; lastAssistantMessage?: string }
  isReplay: boolean | undefined
}): void {
  const currentStore = store
  const currentRuntime = runtime
  if (!currentStore || !currentRuntime) {
    return
  }
  void maybeAutoRenameBranchOnFirstWork(
    {
      paneKey: event.paneKey,
      tabId: event.tabId,
      worktreeId: event.worktreeId,
      state: event.payload.state,
      prompt: event.payload.prompt,
      assistantMessage: event.payload.lastAssistantMessage,
      isReplay: event.isReplay
    },
    {
      getSettings: () => currentStore.getSettings(),
      getRepo: (repoId) => currentStore.getRepo(repoId),
      getAgentEnvResolvers: () => currentRuntime.getCommitMessageAgentEnvironmentResolvers(),
      getCurrentDisplayName: (worktreeId) => {
        const scope = parseWorkspaceKey(worktreeId)
        if (scope?.type === 'folder') {
          return currentStore.getFolderWorkspace(scope.folderWorkspaceId)?.name
        }
        return currentStore.getWorktreeMeta(worktreeId)?.displayName
      },
      getFolderWorkspacePath: (worktreeId) => {
        const scope = parseWorkspaceKey(worktreeId)
        return scope?.type === 'folder'
          ? currentStore.getFolderWorkspace(scope.folderWorkspaceId)?.folderPath
          : undefined
      },
      isPendingFirstAgentMessageRename: (worktreeId) => {
        const scope = parseWorkspaceKey(worktreeId)
        if (scope?.type === 'folder') {
          return (
            currentStore.getFolderWorkspace(scope.folderWorkspaceId)
              ?.pendingFirstAgentMessageRename === true
          )
        }
        return currentStore.getWorktreeMeta(worktreeId)?.pendingFirstAgentMessageRename === true
      },
      canRenameOrcaCreatedBranch: (worktreeId) => {
        const meta = currentStore.getWorktreeMeta(worktreeId)
        // Why: a user branch could coincidentally match a creature name; only Orca-stamped worktrees are safe to auto-rename.
        return !!meta?.orcaCreationSource && meta.preserveBranchOnDelete !== true
      },
      getExhaustedCreatureTiers: (repoId) =>
        currentStore.getRetiredWorktreeNameRegistry(repoId).exhaustedTiers,
      setDisplayName: (worktreeId, displayName) => {
        rememberBranchRenameFailureOutput(worktreeId, null)
        const scope = parseWorkspaceKey(worktreeId)
        if (scope?.type === 'folder') {
          currentStore.updateFolderWorkspace(scope.folderWorkspaceId, {
            name: displayName,
            pendingFirstAgentMessageRename: false,
            firstAgentMessageRenameError: null
          })
          currentRuntime.notifyFolderWorkspaceChanged()
          return
        }
        currentStore.setWorktreeMeta(worktreeId, {
          displayName,
          pendingFirstAgentMessageRename: false,
          // Success clears the failure badge (redundant with the explicit setRenameError(null)).
          firstAgentMessageRenameError: null
        })
      },
      renameWorktreeFolder: ENABLE_FIRST_WORK_FOLDER_RENAME
        ? (worktreeId, newLeaf) =>
            renameWorktreeFolderOnFirstWork(worktreeId, newLeaf, {
              getRepo: (repoId) => currentStore.getRepo(repoId),
              getSettings: () => currentStore.getSettings(),
              migrateWorktreeIdentity: (oldId, newId) =>
                currentStore.migrateWorktreeIdentity(oldId, newId),
              notifyWorktreeRenamed: (repoId, oldId, newId) =>
                currentRuntime.notifyWorktreeFolderRenamed(repoId, oldId, newId),
              pathExists: async (candidate) => existsSync(candidate),
              moveWorktree
            })
        : undefined,
      setRenameError: (worktreeId, error, failureOutput) => {
        // Refresh the full-output capture before the dedupe below — a repeat error string is still a fresh run.
        rememberBranchRenameFailureOutput(worktreeId, error === null ? null : failureOutput)
        // Skip the write + push when unchanged — most settled worktrees never had an error to clear.
        const scope = parseWorkspaceKey(worktreeId)
        if (scope?.type === 'folder') {
          const current = currentStore.getFolderWorkspace(
            scope.folderWorkspaceId
          )?.firstAgentMessageRenameError
          if ((current ?? null) === (error ?? null)) {
            return
          }
          currentStore.updateFolderWorkspace(scope.folderWorkspaceId, {
            firstAgentMessageRenameError: error
          })
          currentRuntime.notifyFolderWorkspaceChanged()
          return
        }
        const current = currentStore.getWorktreeMeta(worktreeId)?.firstAgentMessageRenameError
        if ((current ?? null) === (error ?? null)) {
          return
        }
        currentStore.setWorktreeMeta(worktreeId, { firstAgentMessageRenameError: error })
        // Why: the hook only knows the worktreeId, so derive the repoId notifyBranchRenamed expects.
        currentRuntime.notifyBranchRenamed(getRepoIdFromWorktreeId(worktreeId))
      },
      getPaneClaudeAccountId: (paneKey) =>
        resolvePaneClaudeAccountId(paneKey, {
          getPtyIdForPaneKey,
          getManagedPtyAccountOwner: (ptyId, agent) =>
            currentRuntime.getManagedPtyAccountOwner(ptyId, agent)
        }),
      getPinnedClaudeAccountId: (worktreeId) =>
        currentStore.getWorktreeMeta(worktreeId)?.claudeAccountId ?? null,
      pickClaudeFallbackAccountId: ({ excludedAccountIds, triedGlobal }) => {
        const settings = currentStore.getSettings()
        const rateLimitState = rateLimits?.getState()
        if (!rateLimitState) {
          return null
        }
        const activeAccountId = settings.activeClaudeManagedAccountId
        return pickClaudeQuotaFallbackAccountId({
          accounts: settings.claudeManagedAccounts,
          activeAccountId,
          rateLimits: rateLimitState,
          excludedAccountIds:
            triedGlobal && activeAccountId
              ? [...excludedAccountIds, activeAccountId]
              : excludedAccountIds
        })
      },
      resolveWorktreeIdForTab: (tabId) => currentStore.getWorktreeIdForTab(tabId),
      onRenamed: (repoIdOrWorktreeId) => {
        if (parseWorkspaceKey(repoIdOrWorktreeId)?.type === 'folder') {
          currentRuntime.notifyFolderWorkspaceChanged()
          return
        }
        currentRuntime.notifyBranchRenamed(repoIdOrWorktreeId)
      }
    }
  )
}

const devInstanceIdentity = getDevInstanceIdentity(is.dev)
const devAgentHookEndpointNamespace = devInstanceIdentity.isDev
  ? devInstanceIdentity.appUserModelId
  : undefined

installUncaughtPipeErrorGuard()
// Why (issue #9441): without this, one rejected background promise during startup restore kills main silently (exit 1, no crash report).
installUnhandledRejectionLogging()
// Why: expose the app version via process.env so main and the forked daemon can set TERM_PROGRAM_VERSION without importing electron.
process.env.ORCA_APP_VERSION = app.getVersion()
const mobileInstallRequests = createMobileInstallRequestController({
  isOptedIn: () => store?.getSettings().allowMobileUpdateInstall === true,
  isInstallSupported: () => {
    const support = getRemoteServerUpdateSupport()
    return support.automatic && support.installMode === 'interactive'
  },
  getUpdateState: () => getUpdateStatus().state,
  download: () => downloadRemoteServerUpdate(runtime?.getRuntimeId() ?? ''),
  install: () => {
    if (!requestRendererPreparedRestart()) {
      installRemoteServerUpdate(runtime?.getRuntimeId() ?? '')
    }
  },
  listWorkingAgents: () =>
    agentHookServer
      .getStatusSnapshot()
      .filter(
        (status) =>
          status.state === 'working' &&
          Date.now() - status.receivedAt <= AGENT_AWAKE_STATUS_STALE_AFTER_MS
      )
      .map((status) => ({ paneKey: status.paneKey, agentType: status.agentType })),
  now: Date.now,
  setTimer: (fire, delayMs) => {
    const timer = setTimeout(fire, delayMs)
    return () => clearTimeout(timer)
  },
  countdownMs: MOBILE_INSTALL_COUNTDOWN_MS,
  createRequestId: () => randomUUID(),
  // Why: the phone reads the same state from the snapshot; the desktop dialog needs the push.
  onChange: broadcastMobileInstallRequest
})
setUpdateStatusListener((status) => mobileInstallRequests.onUpdateStateChange(status.state))
configureRemoteServerUpdater({
  getSnapshot: getRemoteServerUpdaterSnapshot,
  check: checkForRemoteServerUpdate,
  download: downloadRemoteServerUpdate,
  install: installRemoteServerUpdate,
  requestMobileInstall: (pairedDeviceId) =>
    mobileInstallRequests.request(
      runtimeRpc?.getDeviceRegistry()?.getDevice(pairedDeviceId)?.name ?? 'Phone'
    ),
  cancelMobileInstall: (requestId) => mobileInstallRequests.cancel(requestId),
  restartMobileInstallNow: (requestId) => mobileInstallRequests.restartNow(requestId),
  getMobileInstallRequest: () => mobileInstallRequests.current()
})
patchPackagedProcessPath()
// Why: the sync seed above covers early IPC (homebrew/nix); the async login-shell probe below (packaged only) then adds the user's rc PATH.
if (app.isPackaged && process.platform !== 'win32') {
  void hydrateShellPath().then((result) => {
    if (result.ok) {
      mergePathSegments(result.segments)
    }
  })
}
configureDevUserDataPath(is.dev)
// Why: must run before the single-instance lock and every userData reader —
// Electron derives the Linux path from the app name, so app.setName('Orca') at
// whenReady would otherwise move it and orphan the user's transcripts.
configurePackagedLinuxUserDataPath()
// Why en el mismo commit que productName: Electron resuelve el userData de macOS
// desde CFBundleName, que electron-builder escribe desde productName. Separarlos
// mueve ~/Library/Application Support/Orca en el primero que mergee.
configurePackagedMacosUserDataPath()
configureOrcaUserDataPathEnv()
// Why right after userData is chosen: upstream v1.4.304's copied main code resolves paths through it.
setAppEnvironment(new ElectronAppEnvironment())
dropInheritedPaneCliEnv()
installServeSupervisorDisconnectQuit(isServeMode)

// Why: just past createMainWindow's 10s ready-to-show fallback, so a window revealed that way still gets its tray icon.
const TRAY_CREATE_FALLBACK_MS = 12_000

const startupDiagnosticsEnabled = isStartupDiagnosticsEnabled()
if (startupDiagnosticsEnabled) {
  logStartupDiagnostic('before-single-instance-lock', {
    version: app.getVersion(),
    packaged: app.isPackaged,
    platform: process.platform,
    osRelease: os.release(),
    userData: app.getPath('userData'),
    e2eUserData: Boolean(process.env.ORCA_E2E_USER_DATA_DIR)
  })
  startEventLoopStallProbe()
}
// Self-gated on ORCA_MAIN_THREAD_DIAGNOSTICS; runs the whole session to catch steady-state churn (issue #7576).
startMainThreadChurnProbe()

function focusExistingWindow(): void {
  focusExistingMainWindow({
    app,
    getWindow: () => mainWindow,
    openWindow: openMainWindow,
    warn: console.warn
  })
}

function requestDesktopActivation(argv: readonly string[] = []): void {
  // Why: a duplicate `orca serve` must not drag a headless server into opening a desktop window (#11935).
  if (!shouldActivateDesktopForSecondInstance(argv)) {
    return
  }
  desktopActivationGate.requestActivation()
}

const handleMacAppActivation = createMacAppActivationHandler({
  getWindow: () => mainWindow,
  requestActivation: requestDesktopActivation
})

function getDesktopWindowStatus(): RuntimeDesktopWindowStatus {
  const state = desktopActivationGate.getState()
  return state === 'ready' ? 'openable' : state
}

function settleServeDesktopActivation(): void {
  settleServeDesktopActivationGate(desktopActivationGate, {
    hasPersistentPtyProvider: !(getLocalPtyProvider() instanceof LocalPtyProvider)
  })
}

// Why: webContents-scoped auto-expiring flag so an intent can't leak to a later renderer load; `consume` clears on match for one-shot signals.
function createWebContentsTimedFlag(defaultDurationMs = 10_000): {
  mark: (webContentsId: number, durationMs?: number) => void
  clear: (webContentsId?: number) => void
  matches: (webContentsId: number, options?: { consume?: boolean }) => boolean
} {
  let state: { webContentsId: number; until: number } | null = null
  return {
    mark(webContentsId, durationMs = defaultDurationMs) {
      state = { webContentsId, until: Date.now() + durationMs }
    },
    clear(webContentsId) {
      if (webContentsId === undefined || state?.webContentsId === webContentsId) {
        state = null
      }
    },
    matches(webContentsId, options) {
      if (!state || Date.now() > state.until) {
        state = null
        return false
      }
      if (state.webContentsId !== webContentsId) {
        return false
      }
      if (options?.consume) {
        state = null
      }
      return true
    }
  }
}

function markExpectedRendererReload(webContentsId: number, durationMs = 10_000): void {
  expectedRendererReload.mark(webContentsId, durationMs)
}

function clearExpectedRendererReload(webContentsId?: number): void {
  expectedRendererReload.clear(webContentsId)
}

function getExpectedTeardownScope(
  webContentsId?: number,
  includeSystemSessionEnd = true
): ExpectedTeardownScope {
  return resolveExpectedTeardownScope({
    isQuitting,
    isQuittingForUpdate: isQuittingForUpdate(),
    isExpectedRendererReload:
      webContentsId !== undefined && expectedRendererReload.matches(webContentsId),
    includeSystemSessionEnd
  })
}

function markRecoveryReloadInFlight(webContentsId: number, durationMs = 10_000): void {
  recoveryReloadInFlight.mark(webContentsId, durationMs)
}

function isRecoveryReloadInFlight(webContentsId: number): boolean {
  // Why: consume on read — the recovery reload fires exactly one did-finish-load, so a later genuine reload still sweeps orphaned PTYs.
  return recoveryReloadInFlight.matches(webContentsId, { consume: true })
}

function recordAgentStateCrashBreadcrumb(agentType: string, state: string): void {
  // Why: hook pings arrive many times/sec; coalesce so identical state pings don't fill all 30 breadcrumbs, leaving room for renderer errors.
  recordCoalescedCrashBreadcrumb({
    name: 'agent_state_changed',
    data: { agentType, state },
    coalesceKey: `agent:${agentType}:${state}`,
    minIntervalMs: AGENT_STATE_CRASH_BREADCRUMB_MIN_INTERVAL_MS
  })
}

// Why: acquire AFTER configureDevUserDataPath — Electron derives lock identity from `userData`, so dev/packaged lock in separate namespaces.
// Why skip in dev: parallel `pnpm dev` from multiple worktrees would make the second exit silently; packaged keeps the lock (corruption PR #1326 / #1312).
const bypassSingleInstanceLock = shouldBypassSingleInstanceLock({
  isDev: is.dev,
  isServeMode
})
const skipSingleInstanceLock = shouldSkipSingleInstanceLock({
  isDev: is.dev,
  isServeMode
})
if (bypassSingleInstanceLock) {
  // Why: diagnostic escape hatch for macOS builds where Electron reports a false lock loss before any app logs exist.
  logSingleInstanceLockBypass()
}
const hasSingleInstanceLock = skipSingleInstanceLock
  ? true
  : bypassSingleInstanceLock
    ? true
    : acquireSingleInstanceLock(app, requestDesktopActivation)
if (startupDiagnosticsEnabled) {
  logStartupDiagnostic('single-instance-lock-result', {
    acquired: hasSingleInstanceLock,
    bypassed: bypassSingleInstanceLock,
    skippedForDev: skipSingleInstanceLock
  })
}
if (!hasSingleInstanceLock) {
  // Why: a false-negative lock loss otherwise looks like a silent crash on packaged macOS; `open --stderr` can capture this line.
  logSingleInstanceLockFailure()
  // Why: a graceful quit is deferred pre-ready, so this launch would still walk into Linux display init and SIGSEGV (#11935).
  app.exit(SINGLE_INSTANCE_ALREADY_RUNNING_EXIT_CODE)
}

// Why: when another process holds the lock we've already exited; skip file-writing side effects so this transient process never touches userData.
if (hasSingleInstanceLock) {
  // Why: couple to dev-parent only for electron-vite desktop runs; `orca serve`'s parent (CLI shim/background shell) isn't the intended server lifetime.
  const shouldCoupleToDevParent = is.dev && !isServeMode
  installDevParentDisconnectQuit(shouldCoupleToDevParent)
  installDevParentWatchdog(shouldCoupleToDevParent)
  installDevParentSignalQuit(shouldCoupleToDevParent)
  // Why: run after configureDevUserDataPath but before app.setName('Orca') (whenReady), which changes the resolved path on case-sensitive filesystems.
  initDataPath()
  // Why: use the canonical userData path — late app.getPath('userData') can resolve differently across restarts, defeating persistence.
  initSessionParseCachePersistence({
    filePath: join(getCanonicalUserDataPath(), 'ai-vault', 'session-parse-cache.json'),
    appVersion: app.getVersion()
  })
  initOrcaProfilePaths()
  // Why: same timing as initDataPath — capture userData before app.setName changes it. See persistence.ts:20-28.
  initStatsPath()
  initClaudeUsagePath()
  initCodexUsagePath()
  initOpenCodeUsagePath()
  crashReports = CrashReportStore.fromUserData()
  recordCrashBreadcrumb('app_started', {
    packaged: app.isPackaged,
    platform: process.platform,
    ...getMainProcessLifecycleIdentity()
  })
  disableUnsupportedChromiumFeatures()
  pinLinuxWindowClass()
  configureElectronNetworkCompatibility()
  enableRendererHeapHeadroom()
  maybeApplyGpuFallbackForThisLaunch()
  if (!gpuFallbackActiveThisLaunch) {
    enableMainProcessGpuFeatures()
  }
  // Why: headless serve's offscreen BrowserWindows need an X display (Xvfb) on Linux; the result gates whether the offscreen backend is installed.
  headlessBrowserDisplayAvailable = ensureVirtualDisplayForHeadlessServe({ isServeMode })
}

ipcMain.handle('app:awaitFirstWindowStartupServices', async () => {
  await Promise.all([firstWindowStartupServicesReady, managedWslCliStartupBarrierReady])
})

ipcMain.handle('app:recoverLegacyWorkerTerminalsForRendererStartup', () =>
  recoverLegacyWorkerTerminalsForRendererStartup({
    firstWindowStartupServicesReady,
    managedWslCliStartupBarrierReady,
    localPtyProviderStartupReady,
    reconcile: async () => {
      await runtime?.refreshRestoredOrchestrationAuthority()
      return runtime?.reconcileLegacyWorkerTerminals({ materializeRenderer: true })
    },
    onDeferredRecoveryError: (error) => {
      console.warn('[orchestration] legacy worker provider-ready recovery failed', error)
    }
  })
)

// Why: the renderer pulls this once its ui:openSettings listener attaches, so a Settings request queued before mount isn't lost.
ipcMain.handle('ui:consumePendingOpenSettings', (event) =>
  pendingOpenSettings.matches(event.sender.id, { consume: true })
)

ipcMain.handle(
  'app:startupDiagnostic',
  (_event, event: string, details?: Record<string, unknown>) => {
    if (!startupDiagnosticsEnabled || !event.startsWith('renderer-')) {
      return
    }
    logStartupMilestone(event, details && typeof details === 'object' ? details : {})
  }
)

/** A PTY that dies while Orca is down never runs the teardown that clears pane
 *  state, so hydrate can rebuild a Claude subagent roster that no later hook can
 *  retire — pinning the pane 'working' and locking its agent out of hibernation
 *  for good. Once provider and hook hydration settle, targeted PTY liveness can
 *  retire only rows whose local owner is proven gone. */
async function reapRestoredSubagentsWithoutLiveAgent(): Promise<void> {
  const currentStore = store
  if (!currentStore) {
    return
  }
  const provider = getDaemonProvider()
  if (!provider) {
    return
  }
  const persistedPtyIdByPaneKey = indexPersistedPaneKeyPtyIds(
    currentStore.getWorkspaceSession().terminalLayoutsByTabId ?? {}
  )
  await sweepRestoredSubagentsWithoutLiveAgent({
    probeLiveLocalPty: (ptyId) => provider.probePtyLiveness(ptyId),
    isLocalExecutionHost: (worktreeId) =>
      isLocalExecutionHost(
        resolveAgentWorkspaceExecutionHostId(worktreeId, {
          getRepo: (repoId) => currentStore.getRepo(repoId),
          getWorktreeMeta: (resolvedWorktreeId) => currentStore.getWorktreeMeta(resolvedWorktreeId),
          getFolderWorkspace: (folderWorkspaceId) =>
            currentStore.getFolderWorkspace(folderWorkspaceId),
          getProjectGroups: () => currentStore.getProjectGroups()
        })
      ),
    getBoundPtyIdForPaneKey: getPtyIdForPaneKey,
    getPersistedPtyIdForPaneKey: (paneKey) => persistedPtyIdByPaneKey.get(paneKey),
    reap: (isLocalHost, isLocalPaneAgentLive, isLocalPaneLivenessEvidenceCurrent) =>
      agentHookServer.reapRestoredClaudeSubagentsWithoutLiveAgent(
        isLocalHost,
        isLocalPaneAgentLive,
        isLocalPaneLivenessEvidenceCurrent
      )
  })
}

function startTerminalRuntimeStartupServices(): WindowsDesktopStartupServices {
  logStartupMilestone('first-window-startup-services-start')
  const startupServices = startFirstWindowStartupServices({
    // Why: both desktop and headless serve must adopt the same persistent provider before creating terminals or a renderer.
    startDaemonPtyProvider: async (signal) => {
      logStartupMilestone('startup-service-start', { service: 'daemon-pty-provider' })
      // Why: only GUI-spawned macOS daemons watch for login-session death; a headless
      // serve daemon must survive its spawning session ending (SSH disconnect).
      await initDaemonPtyProvider(signal, {
        macosLoginSessionWatch: process.platform === 'darwin' && !isServeMode
      })
      // Why: a retained shell keeps its launch-time Codex home even when the current routing lane changes.
      if (codexRuntimeHome && hasRecordedManagedHostCodexPane()) {
        const livePtyIds = await listLiveDaemonPtyIds()
        if (livePtyIds) {
          reconcileCodexPaneAccountsWithLivePtys(livePtyIds)
          const settings = store?.getSettings()
          reconcileRetainedCodexHookHomes({
            hookService: codexHookService,
            hooksEnabled:
              isAgentStatusHooksEnabled(settings) &&
              settings?.disabledTuiAgents.includes('codex') !== true,
            runtimeHomePaths: codexRuntimeHome.getRetainedHostCodexHookHomePaths(livePtyIds)
          })
        }
      }
      // Why: retained shells can invoke Codex immediately after the startup gate.
      codexRuntimeHome?.reconcileLegacySharedHomeForRetainedPanes()
      logStartupMilestone('startup-service-done', { service: 'daemon-pty-provider' })
    },
    // Why: PTY spawn env reads ORCA_AGENT_HOOK_* from live server state, so the renderer awaits this before restored terminals reconnect.
    startAgentHookServer: async () => {
      if (!isAgentStatusHooksEnabled(store?.getSettings())) {
        return
      }
      logStartupMilestone('startup-service-start', { service: 'agent-hook-server' })
      await agentHookServer.start({
        env: app.isPackaged ? 'production' : 'development',
        // Why: hooks source this endpoint file at invocation time so old PTY env reaches the current process after restart; dev namespaces it (worktrees share `orca-dev`).
        userDataPath: app.getPath('userData'),
        endpointNamespace: devAgentHookEndpointNamespace
      })
      logStartupMilestone('startup-service-done', { service: 'agent-hook-server' })
    },
    onDaemonError: (error) => {
      // Why (ORCA-130): the reconciliation that clears seeded directed Codex
      // bindings lives at the end of daemon init, so a failed or timed-out start
      // would leave them asserted with no adapter that can ever confirm them —
      // and an asserted binding demands a reattach the fallback provider cannot
      // serve. No daemon means no surviving daemon session: release them all.
      confirmSeededDirectedCodexPtyBindings([])
      // Why: daemon failure silently falls back to non-persistent local PTYs; log + telemetry so a fleet-wide outage is observable (was invisible in v1.4.129-rc.1).
      const reason = error instanceof Error ? error.message : String(error)
      console.error(
        `[daemon] STARTUP FAILED — falling back to local PTYs; terminals will not persist across quit. Reason: ${reason}`
      )
      track('daemon_start_failed', classifyError(error))
      // Why: packaged builds keep no stdout, so only the trace file records the fallback (ORCA-990).
      recordDurableCrashBreadcrumb('daemon_start_failed_local_fallback', undefined, reason)
    },
    onAgentHookServerError: (error) => {
      // Why: hook callbacks are sidebar enrichment only; Orca must still boot if the loopback receiver fails.
      console.error('[agent-hooks] Failed to start local hook server:', error)
    }
  })
  void startupServices.firstWindowReady.then(() => {
    logStartupMilestone('first-window-startup-services-ready')
  })
  void startupServices.localPtyReady.then(() => {
    logStartupMilestone('local-pty-startup-ready')
    void reapRestoredSubagentsWithoutLiveAgent().catch((error) => {
      console.warn('[agent-hooks] restored-subagent liveness probe failed:', error)
    })
  })
  return startupServices
}

function bindTerminalRuntimeStartupServices(
  services: Promise<WindowsDesktopStartupServices>
): void {
  firstWindowStartupServicesReady = services.then((value) => value.firstWindowReady)
  localPtyStartupReady = services.then((value) => value.localPtyReady)
  localPtyProviderStartupReady = services.then((value) => value.localPtyProviderReady)
}

function prepareCodexRuntimeHomeForLaunch(
  // Why: the lab's launch target carries an optional per-worktree account pin
  // that prepareForCodexLaunch resolves ahead of global-selection routing.
  target?: CodexAccountLaunchTarget,
  launchEnv?: NodeJS.ProcessEnv,
  launchContext?: CodexHomeLaunchContext
): string | null {
  if (
    target?.runtime !== 'wsl' &&
    launchContext?.launchAgent === 'codex' &&
    launchContext.workspacePath
  ) {
    try {
      // Why: renderer quick-launch cannot await trust IPC before its PTY mounts; launch prep runs synchronously before every recognized Codex spawn.
      markCodexProjectTrusted(launchContext.workspacePath)
    } catch (error) {
      console.warn('[codex-project-trust] failed to pre-mark launch workspace:', error)
    }
  }
  const ensureRealHomeHooksIfSelected = (): boolean => {
    if (
      target?.runtime === 'wsl' ||
      !codexRuntimeHome!.isHostSystemDefaultRealHomeSelected(launchEnv)
    ) {
      return false
    }
    // Why (flag ON, system default): the hook entry must exist — appended last
    // and trusted by codex's own app-server grant — in the real ~/.codex before
    // the pane spawns. An incapable grant flips the lane gate so the launch
    // below falls back to the managed home instead of a status-blind pane.
    ensureRealHomeCodexHookState({
      hooksEnabled: isAgentStatusHooksEnabled(store?.getSettings()),
      userDataPath: app.getPath('userData')
    })
    return true
  }
  let realHomeHooksPrepared = ensureRealHomeHooksIfSelected()
  // Why: a ManagedCodexHomeTemporarilyUnavailableError must escape uncaught —
  // the fallbacks below all key off `null`, which means "system default", so
  // swallowing the refusal would launch the wrong account (#STA-4422).
  let runtimeHomePath = codexRuntimeHome!.prepareForCodexLaunch(target, launchEnv, {
    unavailableManagedHomePath: launchContext?.unavailableManagedHomePath
  })
  if (runtimeHomePath === null && !realHomeHooksPrepared) {
    // Why: launch prep can reject an untrusted managed home and clear its
    // selection. Establish hook capability for that newly selected lane, then
    // re-resolve if the capability gate rejects it.
    realHomeHooksPrepared = ensureRealHomeHooksIfSelected()
    if (realHomeHooksPrepared) {
      runtimeHomePath = codexRuntimeHome!.prepareForCodexLaunch(target, launchEnv, {
        unavailableManagedHomePath: launchContext?.unavailableManagedHomePath
      })
    }
  }
  if (runtimeHomePath === null && target?.runtime !== 'wsl') {
    // Why: Codex runs on the user's real ~/.codex; the managed-home hook
    // install below would target a home Codex never reads on this lane.
    return null
  }
  const hookTarget =
    target?.runtime === 'wsl'
      ? {
          runtime: 'wsl' as const,
          wslDistro: target.wslDistro?.trim() || getDefaultWslDistro()
        }
      : target
  const hooksEnabled = isAgentStatusHooksEnabled(store?.getSettings())
  try {
    // Why: honor the persisted off switch so post-startup launches can't reinstall removed hooks.
    const status = hooksEnabled
      ? (codexHookService.installForRuntimeHome(runtimeHomePath, hookTarget) ??
        // Why: a managed account's launch home is its own self-contained
        // CODEX_HOME, so hooks/trust must install there, not the shared mirror.
        codexHookService.install(
          runtimeHomePath ?? undefined,
          codexRuntimeHookOptionsFor(launchEnv)
        ))
      : (codexHookService.refreshRuntimeUserHooksForRuntimeHome(runtimeHomePath, hookTarget) ??
        codexHookService.refreshRuntimeUserHooks(
          runtimeHomePath ?? undefined,
          codexRuntimeHookOptionsFor(launchEnv)
        ))
    if (status.state === 'error') {
      console.warn(
        `[codex-hook-service] failed to ${
          hooksEnabled ? 'refresh' : 'refresh user'
        } runtime hooks before launch`,
        status.detail
      )
    }
  } catch (error) {
    // Why: hook install is best-effort launch prep; a malformed hooks file must not block Codex from starting.
    console.warn(
      `[codex-hook-service] failed to ${
        hooksEnabled ? 'refresh' : 'refresh user'
      } runtime hooks before launch`,
      error
    )
  }
  // Why: the shared WSL home's hooks.json is the person's own, so a member gets its own home (ORCA-1735).
  const wslSharedPlan =
    hookTarget?.runtime === 'wsl' && isOrcaMemberLaunch(launchEnv)
      ? createCodexWslRuntimeHookInstallPlan(runtimeHomePath, hookTarget)
      : null
  return (
    (wslSharedPlan &&
      prepareCodexWslMemberLaunchHome({ sharedPlan: wslSharedPlan, launchEnv, hooksEnabled })) ??
    runtimeHomePath
  )
}

async function prepareCodexSessionResumeForLaunch(args: {
  providerSession: AgentProviderSessionMetadata
  target: CodexAccountSelectionTarget
  launchEnv?: NodeJS.ProcessEnv
  workspacePath?: string
}): Promise<CodexSessionResumePreparation | null> {
  if (args.target.runtime === 'wsl' || !codexRuntimeHome || !store) {
    return null
  }
  const systemHomePath = getSystemCodexHomePath()
  // Why: codexSessionSourceHome is import-only; treating it as CODEX_HOME would mutate history sources and bypass account auth.
  const trustedHomes = [
    systemHomePath,
    ...codexRuntimeHome.getHostCodexHomePathsForSessionDiscovery()
  ]
  const settingsStore = store
  // Why: resolved eagerly, once, before any ranking or provenance match. The
  // marker read used to be deferred into the ranking thunk so a
  // provenance-present resume never paid for it, but that optimisation let an
  // unreadable selected home reach the PTY as "no selection": the provenance
  // branch simply omits the account from `trustedHomes` and another account's
  // readable alias wins. A throw here refuses the whole resume instead
  // (#STA-4422).
  const selectedAccountCodexHome =
    codexRuntimeHome.resolveSelectedHostAccountCodexHomePathForResume()
  // Why: a `fresh` outcome must skip migration, trust and hook repair entirely — there is
  // no verified origin home to prepare, so the PTY layer drops the resume argv (#10793).
  const preparation = await prepareCodexSessionResume({
    sessionId: args.providerSession.id,
    transcriptPath: args.providerSession.transcriptPath,
    trustedCodexHomes: trustedHomes,
    // Why: the legacy id rescan's winning home becomes this pane's CODEX_HOME, i.e. its account;
    // rank it by the current selection so settings insertion order can never decide the account.
    getSelectedAccountCodexHome: () => selectedAccountCodexHome,
    systemCodexHomePath: systemHomePath,
    // Why: the mirror winning is what triggers the migration into ~/.codex below, so it must
    // outrank the path-sorted account homes or a system-default selection resumes as an account.
    sharedRuntimeCodexHomePath: getOrcaManagedCodexHomePath(),
    resolveVerifiedResumeHome: async (sessionSource) => {
      let migrated = { useRealCodexHome: false }
      try {
        migrated = await prepareLegacySharedCodexSessionResume(
          {
            agent: 'codex',
            executionHostId: 'local',
            filePath: sessionSource.transcriptPath,
            codexHome: sessionSource.homePath
          },
          {
            isHostSystemDefaultRealHome: () => codexRuntimeHome!.isHostSystemDefaultRealHome(),
            systemCodexHomePath: systemHomePath
          }
        )
      } catch (error) {
        // Why: migration is a compatibility repair; its failure must not prevent the PTY from resuming from its trusted origin home.
        console.warn(
          '[codex-session-resume] Legacy rollout migration failed; using origin home:',
          error
        )
      }
      const resumeHome = migrated.useRealCodexHome ? systemHomePath : sessionSource.homePath

      if (args.workspacePath) {
        try {
          markCodexProjectTrusted(args.workspacePath)
        } catch (error) {
          console.warn('[codex-project-trust] failed to pre-mark resumed workspace:', error)
        }
      }
      const isSystemHome =
        normalizeRuntimePathForComparison(resumeHome) ===
        normalizeRuntimePathForComparison(systemHomePath)
      const hooksEnabled = isAgentStatusHooksEnabled(settingsStore.getSettings())
      try {
        if (isSystemHome) {
          // Why: the sync ensure no-ops while the startup grant settles; a resumed pane must see its outcome.
          await getSettlingRealHomeCodexHookState()
          ensureRealHomeCodexHookState({ hooksEnabled, userDataPath: app.getPath('userData') })
        } else if (hooksEnabled) {
          codexHookService.install(resumeHome)
        } else {
          codexHookService.refreshRuntimeUserHooks(resumeHome)
        }
      } catch (error) {
        // Why: hook repair is best-effort; session provenance must still win over the currently selected home.
        console.warn('[codex-hook-service] failed to prepare automatic resume home:', error)
      }
      return resumeHome
    }
  })
  // Why: a rollout that claimed Codex provenance and still failed verification blocks, so the
  // renderer degrades to a read-only transcript instead of a blank pane (ORCA-61). Metadata that
  // never claimed it (e.g. ~/.claude/… on a pane mislabeled "codex") stays with upstream's
  // argv drop and launches fresh.
  if (preparation.outcome === 'fresh' && preparation.claimedCodexProvenance) {
    try {
      // Why: the guard's fire-time state is unrecoverable later; both lists decide
      // whether this block was stale metadata or a genuinely untrusted session.
      const diagnostics = await collectCodexResumeGuardDiagnostics({
        sessionId: args.providerSession.id,
        transcriptPath: args.providerSession.transcriptPath!,
        trustedCodexHomes: trustedHomes
      })
      console.warn('[codex-session-resume] Resume guard blocked a session:', diagnostics)
    } catch (error) {
      console.warn('[codex-session-resume] Resume guard diagnostics failed:', error)
    }
    throw new Error(CODEX_RESUME_BLOCKED_MESSAGE)
  }
  return preparation.outcome === 'resume'
    ? {
        ...preparation,
        reconcileSharedRuntimeAuth:
          normalizeRuntimePathForComparison(preparation.codexHomePath) ===
          normalizeRuntimePathForComparison(getOrcaManagedCodexHomePath())
      }
    : preparation
}

// Why: restore the window the close handler may have hidden to tray, or reopen it (dock-reactivation style) if fully torn down.
function showMainWindowFromTray(): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) {
      mainWindow.restore()
    }
    mainWindow.show()
    mainWindow.focus()
    return
  }
  if (!isQuittingForUpdate()) {
    openMainWindow()
  }
}

function openSettingsFromSystemMenu(): void {
  showMainWindowFromTray()
  const targetWindow = mainWindow && !mainWindow.isDestroyed() ? mainWindow : null
  if (!targetWindow) {
    return
  }
  recordCrashBreadcrumb('settings_opened')

  // Why: no signal proves the renderer listener is attached — push, and also leave a one-shot intent the unmounted renderer pulls at mount.
  targetWindow.webContents.send('ui:openSettings')
  // Why: untimed — any TTL can be outrun by a slow cold start; id-scoping + consume-on-read still prevent leaking to a later renderer.
  pendingOpenSettings.mark(targetWindow.webContents.id, Number.POSITIVE_INFINITY)
}

function quitFromSystemTray(): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    // Why: a hidden session may veto shutdown with a save/discard prompt, so make the window visible.
    showMainWindowFromTray()
  }
  // Why: set the quit latch before app.quit() so the 'close' handler tears down instead of re-hiding to tray.
  isQuitting = true
  app.quit()
}

// Why: menu/tray are clickable before anything else configures the updater.
function runUserInitiatedUpdateCheck(options?: UpdateCheckOptions): void {
  ensureAutoUpdaterConfigured()
  checkForUpdatesFromMenu(options)
}

function getSystemTrayOptions(): SystemTrayOptions | null {
  if (!store) {
    return null
  }
  return {
    appIcon: store.getSettings().appIcon,
    isDevInstance: devInstanceIdentity.isDev,
    devInstanceLabel: devInstanceIdentity.devLabel,
    onOpen: showMainWindowFromTray,
    onOpenSettings: openSettingsFromSystemMenu,
    onCheckForUpdates: () => {
      // Why: updater status renders in the main window, so a bare check would complete invisibly.
      showMainWindowFromTray()
      runUserInitiatedUpdateCheck()
    },
    onQuit: quitFromSystemTray
  }
}

function syncMacMenuBarIcon(showMenuBarIcon: boolean): Tray | null {
  if (process.platform !== 'darwin' || isServeMode) {
    return null
  }
  const options = getSystemTrayOptions()
  return options ? setMacMenuBarIconVisible(showMenuBarIcon, options) : null
}

function openMainWindow(options: { revealOnDidFinishLoad?: boolean } = {}): BrowserWindow {
  logStartupMilestone('open-main-window-start')
  if (!store) {
    throw new Error('Store must be initialized before opening the main window')
  }
  if (!runtime) {
    throw new Error('Runtime must be initialized before opening the main window')
  }
  if (!stats) {
    throw new Error('Stats must be initialized before opening the main window')
  }
  if (!claudeUsage) {
    throw new Error('Claude usage store must be initialized before opening the main window')
  }
  if (!codexUsage) {
    throw new Error('Codex usage store must be initialized before opening the main window')
  }
  if (!openCodeUsage) {
    throw new Error('OpenCode usage store must be initialized before opening the main window')
  }
  if (!rateLimits) {
    throw new Error('Rate limit service must be initialized before opening the main window')
  }
  if (!automations) {
    throw new Error('Automation service must be initialized before opening the main window')
  }
  if (!codexAccounts) {
    throw new Error('Codex account service must be initialized before opening the main window')
  }
  if (!codexRuntimeHome) {
    throw new Error('Codex runtime home service must be initialized before opening the main window')
  }
  if (!claudeAccounts) {
    throw new Error('Claude account service must be initialized before opening the main window')
  }
  if (!claudeRuntimeAuth) {
    throw new Error(
      'Claude runtime auth service must be initialized before opening the main window'
    )
  }
  if (!keybindings) {
    throw new Error('Keybinding service must be initialized before opening the main window')
  }

  // Why: Chromium's BrowserWindow ctor resets userData to a Protected DACL, breaking writes; re-grant ACEs (marker-gated to avoid a ~60s startup stall).
  if (process.platform === 'win32') {
    logStartupMilestone('acl-grant-start')
    ensureWindowsUserDataAclGrant(app.getPath('userData'), {
      onDone: (result) => {
        logStartupMilestone('acl-grant-done', { mode: result.mode })
        if (result.mode === 'failed') {
          console.warn('[win32-acl] userData ACL grant failed:', result.reason)
        }
      }
    })
  }

  const window = createMainWindow(store, {
    getIsQuitting: () => isQuitting,
    onQuitAborted: () => {
      isQuitting = false
      clearExpectedRendererReload()
    },
    onRendererProcessGone: (details, webContentsId) => {
      recordProcessGoneCrash(
        'renderer',
        'renderer',
        details.reason,
        details.exitCode ?? null,
        {
          processType: 'renderer'
        },
        webContentsId
      )
    },
    shouldRecoverRenderer: (details, webContentsId) =>
      shouldRecoverRendererAfterProcessGone({
        reason: details.reason,
        expectedTeardown: getExpectedTeardownScope(webContentsId, false)
      }),
    onRendererRecoveryExhausted: ({ details, recentRecoveryCount }) => {
      recordDurableCrashBreadcrumb('renderer_recovery_circuit_breaker_open', {
        reason: details.reason,
        exitCode: details.exitCode ?? null,
        recentRecoveryCount
      })
      void presentRendererRecoveryPrompt(recentRecoveryCount)
    },
    deferLoad: true,
    ...(options.revealOnDidFinishLoad === true ? { revealOnDidFinishLoad: true } : {}),
    title: devInstanceIdentity.name,
    getKeybindings: () => keybindings?.getOverrides(),
    onBeforeReload: ({ ignoreCache, webContentsId }) => {
      if (mainWindow?.webContents.id === webContentsId) {
        markExpectedRendererReload(webContentsId)
      }
      recordCrashBreadcrumb('manual_reload_requested', { ignoreCache })
    },
    // Why: the recovery reload re-fires did-finish-load; flag it so the local-PTY orphan sweep skips that reload (#5787).
    onBeforeRecoveryReload: (webContentsId) => {
      markRecoveryReloadInFlight(webContentsId)
      recordDurableCrashBreadcrumb('renderer_recovery_reload')
    }
  })
  recordCrashBreadcrumb('main_window_created')
  logStartupMilestone('window-created')
  // Why: Windows Tray construction can block synchronously on Shell_NotifyIcon, so both platforms defer creation to after first paint.
  let trayCreated = false
  const createSystemTrayDeferred = (): void => {
    if (trayCreated || window.isDestroyed() || isQuitting || !store) {
      return
    }
    trayCreated = true
    if (process.platform === 'darwin') {
      // Why: route through syncMacMenuBarIcon so startup and the live toggle share one serve-mode/visibility policy.
      if (syncMacMenuBarIcon(store.getSettings().showMenuBarIcon !== false)) {
        logStartupMilestone('tray-created')
      }
      return
    }
    const options = getSystemTrayOptions()
    if (options && createSystemTray(options)) {
      logStartupMilestone('tray-created')
    }
  }
  window.once('ready-to-show', () => {
    logStartupMilestone('ready-to-show')
    setImmediate(createSystemTrayDeferred)
  })
  window.once('show', () => {
    logStartupMilestone('window-shown')
  })
  const trayCreateFallback = setTimeout(createSystemTrayDeferred, TRAY_CREATE_FALLBACK_MS)
  trayCreateFallback.unref?.()

  // Why: telemetry-plan.md anchors default-on app_opened to the first main-window load; this path fires only once consent is already enabled.
  const rendererWebContentsId = window.webContents.id
  const onFirstWindowLoad = (): void => {
    clearExpectedRendererReload(rendererWebContentsId)
    recordCrashBreadcrumb('main_window_loaded')
    logStartupMilestone('did-finish-load')
    if (!store) {
      return
    }
    const consent = resolveConsent(store.getSettings())
    if (consent.effective !== 'enabled') {
      return
    }
    trackAppOpenedOnce()
  }
  window.webContents.on('did-finish-load', onFirstWindowLoad)

  registerCoreHandlers(
    store,
    runtime,
    stats,
    claudeUsage,
    codexUsage,
    openCodeUsage,
    codexAccounts,
    claudeAccounts,
    rateLimits,
    rendererWebContentsId,
    automations,
    {
      prepareForCodexLaunch: prepareCodexRuntimeHomeForLaunch,
      prepareForClaudeLaunch: (target) => claudeRuntimeAuth!.prepareForClaudeLaunch(target)
    },
    agentAwakeService ?? undefined,
    crashReports ?? undefined,
    keybindings,
    {
      getAdditionalAiVaultCodexHomePaths: () =>
        codexRuntimeHome ? codexRuntimeHome.getHostCodexHomePathsForSessionDiscovery() : [],
      getAdditionalAiVaultClaudeProjectsPaths: () =>
        getManagedClaudeProjectsPathsForSessionDiscovery(
          store?.getSettings().claudeManagedAccounts ?? []
        ),
      prepareAiVaultSessionResume: withClaudeResumeUniverse(
        (args) =>
          prepareCodexAiVaultSessionResume(args, {
            runtimeHome: codexRuntimeHome,
            systemCodexHomePath: resolveHostCodexSessionSourceHome(store!.getSettings())
          }),
        {
          hasClaudeManagedAccount: (accountId) =>
            (store?.getSettings().claudeManagedAccounts ?? []).some(
              (account) => account.id === accountId
            )
        }
      ),
      onBeforeRelaunch: async () => {
        isQuitting = true
        desktopRelayService?.fenceAndCloseNow()
        await preserveAgentAuthBeforeRestart({ codexRuntimeHome, claudeRuntimeAuth, store })
      },
      onOrcaProfileAuthMutation: () => desktopRelayService?.authMutated(),
      onBeforeOrcaProfileSignOut: () => desktopRelayService?.fenceAndCloseNow()
    },
    pluginService ?? undefined,
    pluginMarketplaceService && pluginMarketplaceInstaller
      ? { marketplace: pluginMarketplaceService, installer: pluginMarketplaceInstaller }
      : undefined
  )
  automations.setWebContents(window.webContents)
  automations.start()
  attachMainWindowServices(
    window,
    store,
    runtime,
    prepareCodexRuntimeHomeForLaunch,
    (target, opts) =>
      claudeRuntimeAuth!.prepareForClaudeLaunch(target, { reservePtyAccount: true, ...opts }),
    {
      prepareCodexSessionResume: prepareCodexSessionResumeForLaunch,
      awaitLocalPtyStartup: () => localPtyStartupReady,
      awaitLocalPtyProviderStartup: () => localPtyProviderStartupReady,
      onBeforeRendererReload: ({ ignoreCache, webContentsId }) => {
        if (window.webContents.id === webContentsId) {
          markExpectedRendererReload(webContentsId)
        }
        recordCrashBreadcrumb('renderer_reload_requested', { ignoreCache })
      },
      // Why: let the PTY layer skip its orphan sweep on the recovery reload that re-fires did-finish-load, so live local sessions survive (#5787).
      isRecoveryReloadInFlight,
      onCodexHomePtySpawned: handleCodexHomePtySpawned,
      onPtyExit: handlePtyExit,
      onBeforeUpdateQuit: () =>
        preserveAgentAuthBeforeRestart({ codexRuntimeHome, claudeRuntimeAuth, store }),
      updateInstallMode: resolveUpdateInstallMode(isServeMode),
      onWorktreeLifecycle: (event) => {
        void runtime?.noteIpcWorktreeLifecycle(event)
        emitPluginWorktreeLifecycle(event)
        warmSonarIndexOnWorktreeCreate(event)
      }
    },
    (target) => claudeRuntimeAuth!.hasInjectedAccountOverride(target)
  )
  // Why: attach the durable renderer pull now, but launch the diagnostic process after first paint.
  initTccPromptNotice(window, { deferWatchUntilReadyToShow: true })
  rateLimits.attach(window)
  // Why: Plane views refetch on this channel when any route mutates a work item.
  attachPlaneChangeBroadcast(window)
  // Why: quota probes spawn CLIs and hit network, so don't fetch immediately and compete with first paint; show/focus listeners refresh later.
  rateLimits.start({ fetchImmediately: false })
  window.on('closed', () => {
    if (mainWindow === window) {
      mainWindow = null
    }
    clearExpectedRendererReload(rendererWebContentsId)
    automations?.setWebContents(null)
    // Why: detach the hook listener on close so the server never fires into destroyed webContents before reopen, and replay runs only on deliberate recreations.
    agentHookServer.setListener(null)
    agentHookServer.setPaneStatusClearListener(null)
    setMigrationUnsupportedPtyListener(null)
    // Why: stop the spinner timer here — it would fire into destroyed webContents, and per-pane teardown may never run for restored-but-untorn panes.
    stopAllSyntheticTitleSpinners()
  })
  mainWindow = window
  window.on('show', resumeSyntheticTitleSpinnerTimer)
  window.on('restore', resumeSyntheticTitleSpinnerTimer)
  window.on('hide', stopSyntheticTitleSpinnerTimer)
  window.on('minimize', stopSyntheticTitleSpinnerTimer)
  // Why: visibility-gated pollers (SSH port scanner) park while hidden and resume on this signal; re-wired per window since dock re-activation recreates it.
  window.on('show', notifyMainWindowBecameVisible)
  window.on('restore', notifyMainWindowBecameVisible)
  // Why: user is back on show/restore, so clear the tray attention dot set while hidden (see notifications.ts).
  window.on('show', () => setTrayAttention(false))
  window.on('restore', () => setTrayAttention(false))
  agentHookServer.setListener(
    ({
      paneKey,
      tabId,
      worktreeId,
      connectionId,
      payload,
      receivedAt,
      stateStartedAt,
      launchToken,
      providerSession,
      providerSessionOnly,
      promptInteractionKey,
      restoredUnconfirmed,
      isReplay
    }) => {
      if (mainWindow?.isDestroyed()) {
        return
      }
      if (providerSessionOnly) {
        // Why: session_start just refreshes durable resume identity while Pi is idle; forward it without titles, telemetry, or status UI.
        mainWindow?.webContents.send('agentStatus:set', {
          ...payload,
          paneKey,
          ...(launchToken ? { launchToken } : {}),
          tabId,
          worktreeId,
          connectionId,
          receivedAt,
          stateStartedAt,
          ...(providerSession ? { providerSession } : {}),
          providerSessionOnly: true
        })
        return
      }
      maybeAutoRenameBranchOnFirstWorkFromHook({ paneKey, tabId, worktreeId, payload, isReplay })
      const orchestration = runtime?.getAgentStatusOrchestrationContextForPaneKey(paneKey)
      const terminalHandle = runtime?.getAgentStatusTerminalHandleForPaneKey(paneKey)
      const suppressSyntheticCodexAutoApprovalTitle =
        payload.agentType === 'codex' &&
        (payload.state === 'waiting' || payload.state === 'blocked')
          ? shouldSuppressCodexAutoApprovalSyntheticTitleFromHook({
              agentType: payload.agentType,
              state: payload.state,
              launchConfig: runtime?.getAgentStatusLaunchConfigForPaneKey(paneKey, { launchToken })
            })
          : false
      const statusEvent = {
        ...payload,
        paneKey,
        ...(launchToken ? { launchToken } : {}),
        ...(terminalHandle ? { terminalHandle } : {}),
        tabId,
        worktreeId,
        connectionId,
        receivedAt,
        stateStartedAt,
        ...(providerSession ? { providerSession } : {}),
        ...(promptInteractionKey ? { promptInteractionKey } : {}),
        ...(restoredUnconfirmed ? { restoredUnconfirmed: true } : {}),
        ...(orchestration ? { orchestration } : {})
      }
      mainWindow?.webContents.send('agentStatus:set', statusEvent)
      if (!suppressSyntheticCodexAutoApprovalTitle || isAskUserQuestionTool(payload.toolName)) {
        getDashboardPopoutWindow()?.webContents.send('agentStatus:set', statusEvent)
      }
      recordAgentStateCrashBreadcrumb(payload.agentType ?? 'unknown', payload.state)
      // Why: native OSC titles miss some idle/permission frames, so inject hook-derived ones to keep the renderer title tracker in sync.
      const profile = getSyntheticAgentTitleProfile(payload.agentType)
      if (
        profile &&
        shouldDriveSyntheticAgentTitleFromHook(payload.agentType, payload.state) &&
        !suppressSyntheticCodexAutoApprovalTitle
      ) {
        driveSyntheticTitleFromHook(paneKey, payload.state, profile)
      }
    }
  )
  agentHookServer.setPaneStatusClearListener((clear) => {
    if (mainWindow?.isDestroyed()) {
      return
    }
    mainWindow?.webContents.send('agentStatus:clear', clear)
    getDashboardPopoutWindow()?.webContents.send('agentStatus:clear', clear)
  })
  setMigrationUnsupportedPtyListener((event) => {
    if (mainWindow?.isDestroyed()) {
      return
    }
    if (event.type === 'set') {
      mainWindow?.webContents.send('agentStatus:migrationUnsupported', event.entry)
    } else {
      mainWindow?.webContents.send('agentStatus:migrationUnsupportedClear', {
        ptyId: event.ptyId
      })
    }
  })
  logStartupMilestone('load-start')
  loadMainWindow(window)
  return window
}

function sendOpenFeatureTour(targetWindow?: BrowserWindow | null): void {
  const webContents =
    targetWindow && !targetWindow.isDestroyed() ? targetWindow.webContents : mainWindow?.webContents
  webContents?.send('ui:openFeatureTour')
}

function sendOpenSetupGuide(targetWindow?: BrowserWindow | null): void {
  const webContents =
    targetWindow && !targetWindow.isDestroyed() ? targetWindow.webContents : mainWindow?.webContents
  webContents?.send('ui:openSetupGuide')
}

function sendOpenCrashReport(targetWindow?: BrowserWindow | null): void {
  const webContents =
    targetWindow && !targetWindow.isDestroyed() ? targetWindow.webContents : mainWindow?.webContents
  webContents?.send('ui:openCrashReport')
}

// Why: on renderer crash-loop the breaker stops auto-reloading and the window goes blank, so a main-process dialog is the only retry/quit surface.
async function presentRendererRecoveryPrompt(recentRecoveryCount: number): Promise<void> {
  if (isQuitting) {
    return
  }
  const window = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined
  const options = {
    type: 'error' as const,
    buttons: ['Reload', 'Quit'],
    defaultId: 0,
    cancelId: 1,
    title: 'Orca Lab keeps failing to load',
    message: 'The app window crashed repeatedly and stopped reloading automatically.',
    detail: `Orca Lab tried to recover ${recentRecoveryCount} times in a row without success. This is often a graphics-driver or installation problem. Reload to try again, or quit and relaunch Orca Lab.`
  }
  const { response } = window
    ? await dialog.showMessageBox(window, options)
    : await dialog.showMessageBox(options)
  if (response === 0 && mainWindow && !mainWindow.isDestroyed()) {
    recordDurableCrashBreadcrumb('renderer_recovery_manual_retry')
    loadMainWindow(mainWindow)
  } else if (response === 1) {
    isQuitting = true
    app.quit()
  }
}

function getGpuFallbackEnvironment(): GpuFallbackEnvironment {
  return {
    appVersion: app.getVersion(),
    electronVersion: process.versions.electron ?? '',
    platform: process.platform
  }
}

function getWindowsGpuFallbackEnvironment(): WindowsGpuFallbackEnvironment | null {
  const environment = getGpuFallbackEnvironment()
  if (environment.platform !== 'win32') {
    return null
  }
  return { ...environment, platform: 'win32' }
}

// Why: read the GPU-fallback marker before app.whenReady() so app.disableHardwareAcceleration() takes effect. Windows desktop only.
function maybeApplyGpuFallbackForThisLaunch(): void {
  if (isServeMode || process.platform !== 'win32') {
    return
  }
  const marker = readActiveGpuFallbackMarker(app.getPath('userData'), getGpuFallbackEnvironment())
  if (!marker) {
    return
  }
  app.disableHardwareAcceleration()
  const appliedSwitches = applyGpuFallbackCommandLineSwitches(app.commandLine, process.platform)
  gpuFallbackActiveThisLaunch = true
  // Why: with no GPU child left, child-process-gone can't report a GPU fault, so
  // name the applied switches in the trail any later crash report carries.
  recordCrashBreadcrumb('gpu_fallback_applied', {
    crashesInWindow: marker.crashesInWindow,
    switches: appliedSwitches.join(',')
  })
}

// Why: a burst of GPU child crashes means HW acceleration is unusable — persist a build-scoped marker and offer software rendering.
async function handleGpuChildCrash(reason: string, exitCode: number | null): Promise<void> {
  // Software rendering already active or shutting down: nothing more to do.
  if (gpuFallbackActiveThisLaunch || isQuitting || isServeMode) {
    return
  }
  const result = gpuCrashFallbackTracker.recordGpuCrash(performance.now())
  if (!result.shouldEngageFallback) {
    return
  }
  recordCrashBreadcrumb('gpu_fallback_engaged', {
    reason,
    exitCode,
    crashesInWindow: result.crashesInWindow
  })
  const engagedAt = Date.now()
  const window = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined
  let restartDecision: GpuFallbackRestartDecision
  try {
    restartDecision = await promptForGpuFallbackRestart(window)
  } catch (error) {
    console.warn('[gpu-fallback] failed to show restart prompt:', error)
    return
  }
  const fallbackData = {
    processReason: reason,
    exitCode,
    crashesInWindow: result.crashesInWindow
  }
  if (isQuitting) {
    return
  }
  if (restartDecision !== 'restart') {
    recordDurableCrashBreadcrumb('gpu_fallback_restart_deferred', fallbackData)
    return
  }
  const environment = getWindowsGpuFallbackEnvironment()
  if (!environment) {
    return
  }
  try {
    writeGpuFallbackMarker(
      app.getPath('userData'),
      {
        engagedAt,
        crashesInWindow: result.crashesInWindow
      },
      environment
    )
  } catch (error) {
    console.warn('[gpu-fallback] failed to persist marker:', error)
    return
  }
  isQuitting = true
  relaunchApp('gpu-fallback', fallbackData)
  // Why: app.exit(0) skips before-quit, so destroy the Windows tray manually to avoid a stale icon.
  destroySystemTray()
  app.exit(0)
}

function recordProcessGoneCrash(
  source: 'renderer' | 'child',
  processType: string,
  reason: string,
  exitCode: number | null,
  details: Record<string, unknown>,
  webContentsId?: number
): void {
  recordProcessGoneCrashEvent(crashReports, {
    source,
    processType,
    reason,
    exitCode,
    expectedTeardown: getExpectedTeardownScope(webContentsId),
    details
  })
}

function shutdownWatchersOnce(): Promise<void> {
  if (watcherShutdownDone) {
    return Promise.resolve()
  }
  if (!watcherShutdownPromise) {
    // Why: @parcel/watcher tears down native async work on unsubscribe; Electron must await it before Node's environment exits.
    stopFolderRepoGitUpgradeWatch()
    watcherShutdownPromise = Promise.allSettled([
      closeAllWatchers(),
      disposeWorktreeBaseDirectoryWatchers()
    ])
      .then((results) => {
        for (const result of results) {
          if (result.status === 'rejected') {
            console.error('[filesystem-watcher] shutdown failed:', result.reason)
          }
        }
      })
      .then(() => {
        watcherShutdownDone = true
      })
  }
  return watcherShutdownPromise
}

// Why: cursor-agent re-emits its own OSC title on every redraw, overwriting a one-shot frame — so re-assert a working frame on an interval.
// 80ms matches Pi's cadence (smooth but under the IPC budget). opencode needs only one frame but reuses this for consistent animated UX.
const SPINNER_FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏']
const SPINNER_INTERVAL_MS = 80

const syntheticTitleSpinnerByPaneKey = new Map<
  string,
  SyntheticTitleSpinnerEntry<SyntheticAgentTitleProfile>
>()
let syntheticTitleSpinnerTimer: ReturnType<typeof setInterval> | null = null

type ServeOptions = {
  json: boolean
  wsPort?: number
  pairingAddress: string | null
  noPairing: boolean
  mobilePairing: boolean
  recipeJson: boolean
  projectRoot: string | null
}

function getServeOptions(argv = process.argv): ServeOptions {
  const valueAfter = (flag: string): string | null => {
    const index = argv.indexOf(flag)
    if (index === -1) {
      return null
    }
    const value = argv[index + 1]
    return value && !value.startsWith('--') ? value : null
  }
  const rawPort = valueAfter('--serve-port')
  let wsPort: number | undefined
  if (rawPort) {
    const parsedPort = Number(rawPort)
    if (!Number.isInteger(parsedPort) || parsedPort < 0 || parsedPort > 65535) {
      throw new Error(`Invalid --serve-port value: ${rawPort}`)
    }
    wsPort = parsedPort
  }
  return {
    json: argv.includes('--serve-json'),
    ...(wsPort !== undefined ? { wsPort } : {}),
    pairingAddress: valueAfter('--serve-pairing-address'),
    noPairing: argv.includes('--serve-no-pairing'),
    mobilePairing: argv.includes('--serve-mobile-pairing'),
    recipeJson: argv.includes('--serve-recipe-json'),
    projectRoot: valueAfter('--serve-project-root')
  }
}

function getBundledWebClientRoot(): string | undefined {
  const appPath = app.getAppPath()
  const roots = [
    join(appPath, 'out', 'web'),
    // Why: unpacked electron-vite entrypoints set appPath to out/main, next to the web bundle.
    join(appPath, '..', 'web')
  ]
  return roots.find((root) => existsSync(join(root, 'web-index.html')))
}

async function renderTerminalPairingQr(pairingUrl: string): Promise<string | null> {
  // Why dynamic: qrcode is only reachable from mobile pairing, so launch should
  // not parse it for the majority who never pair a device.
  const QRCode = await import('qrcode')
  try {
    return await QRCode.toString(pairingUrl, { type: 'terminal', small: true })
  } catch {
    try {
      return await QRCode.toString(pairingUrl, { type: 'utf8' })
    } catch {
      return null
    }
  }
}

async function printServeReady(options: ServeOptions): Promise<void> {
  if (!runtime || !runtimeRpc) {
    throw new Error('Runtime server must be initialized before printing serve readiness')
  }
  if (options.recipeJson) {
    if (!options.projectRoot) {
      throw new Error('--serve-recipe-json requires --serve-project-root')
    }
    if (!isAbsolute(options.projectRoot)) {
      throw new Error(`--serve-project-root must be absolute: ${options.projectRoot}`)
    }
    const projectRootStats = statSync(options.projectRoot)
    if (!projectRootStats.isDirectory()) {
      throw new Error(`--serve-project-root must be a directory: ${options.projectRoot}`)
    }
  }
  const boundEndpoint = runtimeRpc.getWebSocketEndpoint()
  const advertised = boundEndpoint
    ? resolveAdvertisedPairingEndpoint(boundEndpoint, options.pairingAddress)
    : null
  const pairing = options.noPairing
    ? ({
        available: false,
        reason: 'disabled_by_operator',
        guidance: 'Restart without --no-pairing to create a client pairing offer.'
      } as const)
    : runtimeRpc.createPairingOffer({
        address: options.pairingAddress,
        name: `${options.mobilePairing ? 'Mobile' : 'CLI'} ${new Date().toLocaleDateString()}`,
        scope: options.mobilePairing ? 'mobile' : 'runtime'
      })
  const pairingQr =
    pairing.available && options.mobilePairing
      ? await renderTerminalPairingQr(pairing.pairingUrl)
      : null
  await serveReadinessPublisher.publish(
    {
      runtimeId: runtime.getRuntimeId(),
      boundEndpoint,
      advertisedEndpoint: advertised?.ok ? advertised.endpoint : null,
      // Why: the WSL reconciliation barrier fails open, so 'pending' warns a WSL PTY launch may still race a repair.
      managedWslCliReconciliation: managedWslCliReconciliationStatus,
      pairing: pairing.available
        ? {
            available: true,
            url: pairing.pairingUrl,
            endpoint: pairing.endpoint,
            deviceId: pairing.deviceId,
            webClientUrl: pairing.webClientUrl,
            scope: options.mobilePairing ? 'mobile' : 'runtime',
            qr: pairingQr
          }
        : pairing
    },
    options.recipeJson
      ? { mode: 'recipe-json', projectRoot: options.projectRoot! }
      : { mode: options.json ? 'json' : 'human' }
  )
  notifyServeSupervisorReady(runtime.getRuntimeId())
}

function installServeSignalHandlers(): void {
  const quit = (): void => {
    // Why: route SIGINT/SIGTERM through Electron's normal quit so runtime metadata, daemon checkpoints, and telemetry flush.
    app.quit()
  }
  process.once('SIGINT', quit)
  process.once('SIGTERM', quit)
}

// Why: on PTY teardown drop the spinner entry explicitly, else the shared timer keeps ticking with sendSyntheticTitle no-oping forever.
registerPaneKeyTeardownListener((paneKey) => {
  stopSyntheticTitleSpinner(paneKey)
})

function sendSyntheticTitle(ptyId: string, data: string, options: { force?: boolean } = {}): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return
  }
  // Why: throttle decorative spinner frames (up to 80ms/agent); final/permission frames are forced because they drive BEL.
  if (
    !shouldSendSyntheticTitleFrame({
      force: options.force === true,
      windowVisible: isSyntheticTitleWindowVisible()
    })
  ) {
    return
  }
  // Why: feed the per-PTY tracker directly, never onPtyData — emulator/tails/transcripts/stats must not see fabricated bytes.
  runtime?.ingestSyntheticTitleFrame(ptyId, data)
  // Why: only the kill-switch-off renderer byte-parses synthetic frames; under main authority the copy mints phantom ACKs (see synthetic-title-frame-routing.ts).
  if (shouldCopySyntheticTitleFrameToPtyData(store?.getSettings())) {
    mainWindow.webContents.send('pty:data', { id: ptyId, data })
  }
}

function isSyntheticTitleWindowVisible(): boolean {
  return (
    mainWindow !== null &&
    !mainWindow.isDestroyed() &&
    mainWindow.isVisible() &&
    !mainWindow.isMinimized()
  )
}

function canSendDecorativeSyntheticTitle(): boolean {
  return shouldSendSyntheticTitleFrame({
    force: false,
    windowVisible: isSyntheticTitleWindowVisible()
  })
}

function stopSyntheticTitleSpinner(paneKey: string): void {
  if (syntheticTitleSpinnerByPaneKey.delete(paneKey)) {
    stopSyntheticTitleSpinnerTimerIfIdle()
  }
}

function stopAllSyntheticTitleSpinners(): void {
  syntheticTitleSpinnerByPaneKey.clear()
  stopSyntheticTitleSpinnerTimer()
}

function stopSyntheticTitleSpinnerTimer(): void {
  if (!syntheticTitleSpinnerTimer) {
    return
  }
  clearInterval(syntheticTitleSpinnerTimer)
  syntheticTitleSpinnerTimer = null
}

function stopSyntheticTitleSpinnerTimerIfIdle(): void {
  if (syntheticTitleSpinnerByPaneKey.size === 0) {
    stopSyntheticTitleSpinnerTimer()
  }
}

function tickSyntheticTitleSpinners(): void {
  if (!canSendDecorativeSyntheticTitle()) {
    stopSyntheticTitleSpinnerTimer()
    return
  }
  const ticks = advanceSyntheticTitleSpinnerEntries({
    entries: syntheticTitleSpinnerByPaneKey,
    frameCount: SPINNER_FRAMES.length,
    getPtyIdForPaneKey
  })
  for (const tick of ticks) {
    sendSyntheticTitle(
      tick.ptyId,
      `\x1b]0;${SPINNER_FRAMES[tick.frame]} ${tick.profile.workingLabel}\x07`
    )
  }
  stopSyntheticTitleSpinnerTimerIfIdle()
}

function ensureSyntheticTitleSpinnerTimer(): void {
  if (
    syntheticTitleSpinnerTimer ||
    syntheticTitleSpinnerByPaneKey.size === 0 ||
    !canSendDecorativeSyntheticTitle()
  ) {
    return
  }
  // Why: one shared timer for all spinners — per-pane intervals multiplied idle wakeups when several agents were working.
  syntheticTitleSpinnerTimer = setInterval(tickSyntheticTitleSpinners, SPINNER_INTERVAL_MS)
}

function resumeSyntheticTitleSpinnerTimer(): void {
  ensureSyntheticTitleSpinnerTimer()
}

function driveSyntheticTitleFromHook(
  paneKey: string,
  state: AgentStatusState,
  profile: SyntheticAgentTitleProfile
): void {
  const ptyId = getPtyIdForPaneKey(paneKey)
  if (!ptyId) {
    return
  }
  if (state === 'working') {
    // Why: emit the first frame immediately so the spinner is visible now, not up to 80ms later at the next interval tick.
    const existing = syntheticTitleSpinnerByPaneKey.get(paneKey)
    const frame = existing ? existing.frame : 0
    sendSyntheticTitle(ptyId, `\x1b]0;${SPINNER_FRAMES[frame]} ${profile.workingLabel}\x07`)
    if (existing) {
      // Why: refresh the profile so a mid-pane agent-type change lands on the right idle/permission labels at terminal state.
      existing.profile = profile
      return
    }
    syntheticTitleSpinnerByPaneKey.set(paneKey, { frame, profile })
    ensureSyntheticTitleSpinnerTimer()
    return
  }
  // Why: stop the spinner first so the next tick can't race the state back to "working", then inject the terminal frame.
  // Permission frames add a trailing BEL to light up user-input states; done frames omit it (completion notifications own that attention).
  stopSyntheticTitleSpinner(paneKey)
  const needsUserInput = state === 'blocked' || state === 'waiting'
  const label = needsUserInput ? profile.permissionLabel : profile.idleLabel
  sendSyntheticTitle(ptyId, `\x1b]0;${label}\x07${needsUserInput ? '\x07' : ''}`, {
    force: true
  })
}

function shouldSuppressCodexAutoApprovalSyntheticTitleFromHook(args: {
  agentType: string | null | undefined
  state: AgentStatusState
  launchConfig:
    | {
        agentArgs?: string | null
        agentEnv?: Record<string, string> | null
      }
    | null
    | undefined
}): boolean {
  if (args.agentType !== 'codex' || (args.state !== 'waiting' && args.state !== 'blocked')) {
    return false
  }
  if (!args.launchConfig) {
    return false
  }
  return (
    resolveTuiAgentPermissionMode({
      agent: 'codex',
      agentArgs: args.launchConfig.agentArgs,
      agentEnv: args.launchConfig.agentEnv
    }) === 'yolo'
  )
}

void app.whenReady().then(async () => {
  // Why first: the release gate's probe launch must never reach windows, daemons or the profile.
  if (await runClaudePluginDirProbeIfRequested(process.env)) {
    return
  }
  logStartupMilestone('app-ready')
  installMainThreadHangWatchdog({ userDataPath: getCanonicalUserDataPath() })
  const hangDetection = consumeHangDetectionMarker(
    hangDetectionMarkerPath(getCanonicalUserDataPath())
  )
  if (hangDetection) {
    recordDurableCrashBreadcrumb('main_thread_hang_detected', {
      unresponsiveMs: hangDetection.unresponsiveMs,
      previousPid: hangDetection.parentPid,
      selfRecovered: hangDetection.selfRecovered,
      // Why: the file name only; a crash report must not carry the home path.
      reportFile: hangDetection.reportPath ? basename(hangDetection.reportPath) : null
    })
  }
  // Why: install certificate decisions before any webview or headless window issues its first TLS request.
  app.on(
    'certificate-error',
    (event, webContents, url, error, certificate, callback, isMainFrame) => {
      browserCertificateTrustController.handleCertificateError({
        event,
        webContents,
        url,
        error,
        certificate,
        callback,
        isMainFrame
      })
    }
  )
  electronApp.setAppUserModelId(devInstanceIdentity.appUserModelId)
  // Why: setName drives the macOS safeStorage Keychain item name; use the stable appName (not per-branch `name`) so dev branches share one key and don't re-prompt.
  app.setName(devInstanceIdentity.appName)
  updateGpuAccelerationAboutPanel()

  // Why: managed WSL launchers live outside the Windows app bundle, so keep their launcher/bridge contract synced across app updates.
  managedWslCliReconciliationStatus = 'pending'
  managedWslCliReconciliationReady = reconcileManagedWslCliRegistrations({
    isPackaged: app.isPackaged,
    userDataPath: getCanonicalUserDataPath(),
    appVersion: app.getVersion()
  })
    .then((results) => {
      for (const result of results) {
        if (result.outcome === 'failed') {
          console.warn(
            `[wsl-cli] ${result.distro} managed registration reconciliation failed: ${result.error}`
          )
        } else if (result.outcome === 'repaired') {
          console.log(`[wsl-cli] Repaired managed registration in ${result.distro}.`)
        }
      }
      managedWslCliReconciliationStatus = 'settled'
    })
    .catch((error) => {
      managedWslCliReconciliationStatus = 'failed'
      console.warn(
        '[wsl-cli] Managed registration reconciliation discovery failed:',
        error instanceof Error ? error.message : String(error)
      )
    })
  managedWslCliStartupBarrierReady = createWslCliReconciliationStartupBarrier(
    managedWslCliReconciliationReady
  )

  const activeOrcaProfile = ensureActiveOrcaProfile()
  store = new Store({ dataFile: activeOrcaProfile.dataFile })
  await store.unsealProtectedSecrets((settings) => {
    applyElectronProxySettings(settings).catch(() => {
      console.warn('[settings] failed to apply network proxy settings')
    })
  })
  const windowsShellPathHydration = createWindowsShellPathHydration()
  configureWindowsHostGitEnvironmentReadiness(
    process.platform === 'win32' ? windowsShellPathHydration.whenReady : null
  )
  if (process.platform === 'win32') {
    const settings = store.getSettings()
    if (app.isPackaged) {
      void windowsShellPathHydration.hydrate(
        settings.terminalWindowsShell,
        settings.terminalWindowsPowerShellImplementation
      )
    } else {
      windowsShellPathHydration.configure(
        settings.terminalWindowsShell,
        settings.terminalWindowsPowerShellImplementation
      )
    }
  }
  wslHookRelayManager.setManagedHookSettingsResolver(() => store?.getSettings() ?? null)
  logStartupMilestone('store-loaded')
  // Why: apply initial fallback WSL distro from store settings for global git/CLI calls.
  setDefaultWslDistroOverride(store.getSettings().terminalWindowsWslDistro ?? null)
  // Why after git setup: a paired host's setup could stamp this computer's own project as that
  // host's (ORCA-1808), and the repair asks git whether the checkout is on this disk.
  await store
    .repairPairedHostRepoRecords({
      listEnvironments: () =>
        listEnvironments(app.getPath('userData')).map(({ id, name }) => ({ id, name })),
      probeCheckout: probeCheckoutWithin(3000)
    })
    .catch((error: unknown) => console.warn('[repos] paired-host record repair skipped:', error))
  // Why configure before any hook install: the shared statusline script is generated at boot
  // install and on vault pinning, and both must honor the persisted item choice.
  configureClaudeStatusLineItemsSource(() => store?.getSettings().claudeStatusLineItems)
  configureClaudeStatusLineItemOrderSource(() => store?.getSettings().claudeStatusLineItemOrder)
  // Why: user-owned statusLine detection must see every universe — vault creation clones the
  // home settings.json, so stale personal statusLines survive inside account vaults.
  configureClaudeStatusLineOwnershipAccounts(() => store?.getSettings().claudeManagedAccounts ?? [])
  const claudeAgentView = getClaudeAgentViewService()
  void claudeAgentView.reconcile(store.getSettings())
  store.onSettingsChanged((updates, settings) => {
    // Why: the binding and plugin follow the switch, whichever surface changed it.
    void claudeAgentView.reconcile(settings)
    if ('terminalWindowsWslDistro' in updates) {
      // Why: synchronize fallback WSL distro updates to runner.
      setDefaultWslDistroOverride(settings.terminalWindowsWslDistro ?? null)
    }
    if (
      ('terminalWindowsShell' in updates || 'terminalWindowsPowerShellImplementation' in updates) &&
      process.platform === 'win32'
    ) {
      if (app.isPackaged) {
        void windowsShellPathHydration.hydrate(
          settings.terminalWindowsShell,
          settings.terminalWindowsPowerShellImplementation
        )
      } else {
        windowsShellPathHydration.configure(
          settings.terminalWindowsShell,
          settings.terminalWindowsPowerShellImplementation
        )
      }
    }
    if ('showMenuBarIcon' in updates) {
      // Why: Store is the mutation authority for all settings writes, so every macOS toggle updates the native item live.
      syncMacMenuBarIcon(settings.showMenuBarIcon !== false)
    }
    if ('claudeStatusLineItems' in updates || 'claudeStatusLineItemOrder' in updates) {
      // Why: the toggle must reach the installed shared script now, not on the next relaunch —
      // every pinned vault's settings.json points at that one file.
      try {
        claudeHookService.refreshManagedStatusLineScript()
      } catch (error) {
        console.warn('[claude-statusline] failed to refresh managed script:', error)
      }
    }
    if ('agentStatusHooksEnabled' in updates) {
      // Why both directions: the ensure gate only blocks NEW relays, so off must stop the running
      // guest process and timers, and on must restart them — otherwise open WSL panes report no
      // status until their next spawn.
      if (isAgentStatusHooksEnabled(settings)) {
        wslHookRelayManager.resumeStoppedRelays()
      } else {
        wslHookRelayManager.disposeAll({ permanent: false })
      }
    }
  })
  // Why: run before ClaudeRuntimeAuthService's constructor sync — a surviving daemon Claude CLI holds the single-use refresh token; early refresh rotates it out mid-session.
  attachClaudeLivePtyPersistence(store)
  const worktreeMetaStore = store
  attachLiveClaudeWorktreeDisplayNames(
    (worktreeId) => worktreeMetaStore.getWorktreeMeta(worktreeId)?.displayName ?? null
  )
  // Why read `runtime` lazily: the gate can refuse before the runtime exists, and
  // a refusal without a handle is still better than none.
  attachLiveClaudeTerminalDescriptions((ptyId) => runtime?.describeTerminalForPtyId(ptyId) ?? null)
  // Why: while a live claude defers the managed OAuth refresh, usage shows
  // "Waiting for Claude session"; refetch when the last live PTY exits so the
  // error clears immediately instead of after the failure backoff.
  onLiveClaudePtysDrained(() => {
    void rateLimits?.refreshAfterClaudeLivePtysDrained()
  })
  const persistedClaudePtyIds = store.getClaudeLivePtySessionIds()
  const persistedSharedClaudePtys = store.getClaudeLiveSharedPtyAccountBindings()
  seedLiveClaudePtysFromPersistence(persistedClaudePtyIds, persistedSharedClaudePtys)
  const persistedInjectedClaudePtys = store.getClaudeLivePtyAccountBindings()
  seedLiveInjectedClaudePtysFromPersistence(persistedInjectedClaudePtys)
  attachDirectedCodexPtyPersistence(store)
  seedDirectedCodexPtyBindingsFromPersistence(store.getCodexDirectedPtyAccountBindings())
  if (persistedClaudePtyIds.length > 0 || persistedInjectedClaudePtys.length > 0) {
    console.log(
      `[claude-live-pty] Seeded ${persistedClaudePtyIds.length} shared and ${persistedInjectedClaudePtys.length} injected Claude session id(s) into the refresh gate`
    )
  }
  applyAppIcon(store.getSettings().appIcon)
  if (shouldSuppressDevEducation({ isDev: is.dev })) {
    suppressDevEducationForStore(store)
  }
  try {
    // Why: Dock/Launchpad launches don't inherit shell proxy env vars, so apply the persisted proxy before any app-owned network fetchers run.
    const proxyApplyResult = await applyElectronProxySettings(store.getSettings())
    if (proxyApplyResult.source === 'invalid-settings') {
      // Why (STA-3442): a silent DIRECT fallback made a dead configured proxy undiagnosable.
      console.warn('[proxy] persisted proxy settings are invalid; using direct networking')
    }
  } catch {
    console.warn('[proxy] Failed to apply network proxy settings')
  }
  // Why: browser sessions serve desktop webviews and runtime profile commands, so init at app startup rather than via a renderer IPC path.
  initializeBrowserSessionsForApp({
    orcaProfileId: activeOrcaProfile.profile.id,
    profileDirectory: activeOrcaProfile.profileDirectory
  })
  unsubscribeSystemResumeBroadcast = registerSystemResumeBroadcast()
  agentAwakeService = new AgentAwakeService()
  agentAwakeService.setMode(
    normalizeComputerAwakeMode(
      store.getSettings().computerAwakeMode,
      store.getSettings().keepComputerAwakeWhileAgentsRun
    )
  )
  // Why: start from empty — disk-hydrated status rows are UI continuity only; only this runtime's hook events keep the computer awake.
  agentAwakeService.setStatuses([])
  const collectChangedProviderSessionWorktrees = createHookProviderSessionInvalidator()
  const publishProviderSessionChanges = (identities: AgentHookProviderSessionIdentity[]): void => {
    const ownedIdentities = identities.map((identity) => ({
      ...identity,
      worktreeId:
        identity.worktreeId ??
        runtime?.getTerminalWorktreeIdForPaneKey(identity.paneKey) ??
        undefined
    }))
    for (const worktreeId of collectChangedProviderSessionWorktrees(ownedIdentities)) {
      // Why not `notifyMobileSessionTabsChanged` alone: it re-emits at the unchanged
      // `snapshotVersion`, which every client drops on its monotonic gate.
      runtime?.touchMobileSessionTabsForWorktree(worktreeId, { immediate: true })
    }
  }
  const unsubscribeStatusChanges = agentHookServer.subscribeStatusChanges((statuses) => {
    agentAwakeService?.setStatuses(statuses)
  })
  const unsubscribeProviderSessionChanges = agentHookServer.subscribeProviderSessionChanges(
    (sessions) => {
      // Healthy session.tabs streams need a push when transcript identity changes.
      publishProviderSessionChanges(sessions)
    }
  )
  // Why: hook rows are the only carrier of live agent state on a headless host, and
  // nothing else republishes `session.tabs` when one changes — so a paired client
  // would keep the pane's last projection until an unrelated PTY touch came along.
  const hookStatusChangedSessionTabs = createHookStatusSessionTabsInvalidator()
  const unsubscribeHookStatusSessionTabs = agentHookServer.subscribeEnrichedStatus((enriched) => {
    if (hookStatusChangedSessionTabs(enriched)) {
      runtime?.touchMobileSessionTabsForPane(enriched.paneKey, enriched.worktreeId ?? null)
    }
  })
  // Teardown: agent exit, pane close, and the SSH transient-disconnect batch all land
  // here. Without it the live state published above becomes a zombie question card.
  const unsubscribeHookStatusClear = agentHookServer.subscribePaneStatusClear((clear) => {
    const clearedPaneKeys =
      'paneKey' in clear
        ? [clear.paneKey]
        : hookStatusChangedSessionTabs.forgetConnection(clear.connectionId)
    for (const paneKey of clearedPaneKeys) {
      hookStatusChangedSessionTabs.forgetPane(paneKey)
      runtime?.touchMobileSessionTabsForPane(paneKey)
    }
  })
  unsubscribeAgentAwakeStatusChanges = () => {
    unsubscribeStatusChanges()
    unsubscribeProviderSessionChanges()
    unsubscribeHookStatusSessionTabs()
    unsubscribeHookStatusClear()
  }
  // Why: telemetry must init before any IPC handler/renderer can call track(); it's a no-op in dev and while TELEMETRY_ENABLED is false, so it's safe early.
  initTelemetry(store)
  // Why: the breadcrumb alone never leaves the machine — it rides crash reports, and a hang is not
  // a crash (the app is force-quit, so no report is ever generated). Without this the incidence
  // number the watchdog exists to produce would sit unread on the user's disk. Must run after
  // initTelemetry: track() drops silently until the client and store are wired.
  if (hangDetection) {
    track('main_thread_hang_detected', {
      unresponsive_ms: Math.round(hangDetection.unresponsiveMs),
      self_recovered: hangDetection.selfRecovered
    })
  }
  // Why: the trust-grant module is bundled into plain-node CLI entries where
  // the telemetry client cannot load, so the tracker is injected here instead
  // of imported there.
  setCodexTrustGrantTelemetry(({ outcome, hostKind, lane, reason, errorClass, verifyClass }) => {
    track('codex_trust_grant', {
      outcome,
      host_kind: hostKind,
      lane,
      ...(reason !== undefined ? { fallback_reason: reason } : {}),
      ...(errorClass !== undefined ? { error_class: errorClass } : {}),
      ...(verifyClass !== undefined ? { verify_class: verifyClass } : {})
    })
  })
  // Why: the error-tracking lane (telemetry-error-tracking.md) is its own
  // composition root — independent of product telemetry — and must
  // initialize before any IPC handler / runtime span is created so the
  // tracer's active sink is populated at the moment the first span fires.
  // Honors DO_NOT_TRACK / ORCA_TELEMETRY_DISABLED / ORCA_DIAGNOSTICS_DISABLED
  // / CI internally; those gates do not need to be re-checked here.
  initObservability()
  recordDurableCrashBreadcrumb('main_process_lifecycle_started', {
    packaged: app.isPackaged,
    platform: process.platform
  })
  // Why: cohort-classifier reads repo count synchronously at every emit, so hydrate it here — before any IPC handler or window can trigger track().
  initCohortClassifier(store)
  initOnboardingCohortClassifier(store)
  stats = new StatsCollector()
  claudeUsage = new ClaudeUsageStore(store)
  codexUsage = new CodexUsageStore(store)
  openCodeUsage = new OpenCodeUsageStore(store)
  rateLimits = new RateLimitService()
  codexRuntimeHome = new CodexRuntimeHomeService(store)
  void startCodexStateDbBackfillRecoveryInBackground(getOrcaManagedCodexHomePath())
  // Why: an incapable trust-grant host must fall back to the managed home for
  // every consumer (PTY env, rate limits, commit messages) in one place.
  codexRuntimeHome.setRealHomeLaneGate(() => isRealHomeCodexHookLaneUsable())
  // Why: while the real-home lane owns ~/.codex/hooks.json, the legacy
  // system-home sweep inside managed installs would delete the entry the
  // real-home installer just appended. Flag OFF, hooks off, or an incapable
  // trust lane re-arms the sweep so downgrade, opt-out, and rollback converge.
  setSystemCodexHomeHookSweepSuppressed(
    () =>
      codexRuntimeHome !== null &&
      // Why: the startup grant owns ~/.codex/hooks.json until it settles (ORCA-1248).
      (codexRuntimeHome.isHostSystemDefaultRealHome() || isRealHomeCodexHookStateSettling()) &&
      isAgentStatusHooksEnabled(store?.getSettings())
  )
  codexSessionMigration = createCodexSessionMigrationScheduler({
    isEligible: () => codexRuntimeHome?.isHostSystemDefaultSessionMigrationEligible() === true,
    isQuitting: () => isQuitting,
    resolveSystemCodexHomePathOverride: () =>
      resolveHostCodexSessionSourceHome(store!.getSettings()),
    prepareScheduledRun: () => codexRuntimeHome?.prepareHostSystemDefaultSessionMigrationPass(),
    finishScheduledRun: () => codexRuntimeHome?.finishHostSystemDefaultSessionMigrationPass(),
    startBackfill: startCodexSessionBackfillInBackground,
    startIndexHeal: startCodexSessionIndexHealInBackground
  })
  codexAccounts = new CodexAccountService(store, rateLimits, codexRuntimeHome, {
    onHostSystemDefaultSelected: codexSessionMigration.requestRun
  })
  // Why: migrate historical shared-home sessions after startup; compatibility
  // launches re-arm the non-destructive pass for new rollouts (#4444, #8612, #12480).
  codexSessionMigration.scheduleInitialRun()
  // Why before the auth service exists: the store-side collision rule must see
  // live transcripts from the very first link attempt, or a same-id migration
  // could park a file some CLI is mid-append on.
  registerLiveTranscriptPathsProvider(() =>
    agentHookServer
      .getProviderSessionIdentities()
      .flatMap((identity) => (identity.transcriptPath ? [identity.transcriptPath] : []))
  )
  claudeRuntimeAuth = new ClaudeRuntimeAuthService(store)
  // Why here and not at seed time: resolving a seeded PTY's owner needs the managed
  // accounts and the shared runtime credentials, which only exist once this service
  // does. Attaching kicks the pass, so daemon startup order does not matter.
  attachSharedClaudePtyOwnerProbe(claudeRuntimeAuth.createSharedClaudePtyOwnerProbe())
  // Why per release and not only on the 1 -> 0 drain: each universe links the
  // moment ITS last CLI exits; on a fan-out machine the global count may never
  // reach zero while individual vaults quiet down all the time (ORCA-111).
  let claudeTranscriptLinkSweepQueued = false
  const queueClaudeTranscriptLinkSweep = (): void => {
    if (claudeTranscriptLinkSweepQueued) {
      return
    }
    claudeTranscriptLinkSweepQueued = true
    setImmediate(() => {
      claudeTranscriptLinkSweepQueued = false
      claudeRuntimeAuth?.linkTranscriptUniversesWhenQuiet()
    })
  }
  onClaudePtyReleased(queueClaudeTranscriptLinkSweep)
  // Startup sweep: vaults quiet since the last run link now, launch-free. Live
  // PTYs were already seeded above, so restored CLIs still defer their universe.
  queueClaudeTranscriptLinkSweep()
  rateLimits.setCodexHomePathResolver((target) =>
    codexRuntimeHome!.prepareForRateLimitFetch(target)
  )
  rateLimits.setCodexFetchTarget(getInitialCodexRateLimitTarget(store.getSettings()))
  // Why: Kimi's CLI refreshes its OAuth token in whichever runtime it runs in, so the
  // usage fetch must read the WSL-side credentials when that's the configured runtime (#12370).
  rateLimits.setKimiHomeResolver(() => resolveKimiHome(getKimiRuntimeTarget(store!.getSettings())))
  rateLimits.setClaudeFetchTarget(getInitialClaudeRateLimitTarget(store.getSettings()))
  const syncAccountRuntimeTargets = createAccountRuntimeTargetSettingsSync(
    rateLimits,
    store.getSettings()
  )
  store.onSettingsChanged((updates, settings) => {
    // Why: auto is a live policy; retarget only providers whose settings-derived runtime changed.
    void syncAccountRuntimeTargets(updates, settings).catch((error) =>
      console.warn('[rate-limits] Failed to apply account runtime target:', error)
    )
  })
  rateLimits.setClaudeAuthPreparationResolver((target) =>
    claudeRuntimeAuth!.prepareForRateLimitFetch(target)
  )
  configureLegacyClaudeKeychainSlotWarning({
    isSlotUnusedByOrca: () => isClaudeMachineWideSlotUnusedByOrca(store!.getSettings()),
    dismissalPath: join(getCanonicalUserDataPath(), 'claude-legacy-slot-dismissal.json')
  })
  rateLimits.setClaudeAccountIdResolver((target) =>
    getSelectedClaudeAccountIdForTarget(store!.getSettings(), target)
  )
  // Why: live Claude sessions stream usage windows through their statusLine command; feeding them here avoids OAuth usage-endpoint polling (and its 429s).
  agentHookServer.setClaudeStatusLineListener((event) =>
    routeClaudeStatusLine(event, {
      // Why here: this is the only wall-clock the status line gets — its script runs on builtins
      // alone and cannot shell out to `date` to turn resets_at into a duration.
      usage: (line) => {
        publishStatuslineResetCountdown(line)
        rateLimits?.ingestLiveClaudeRateLimits(line)
        runtime?.noteClaudePaneStatusLine(line, getClaudeManagedAccountsRoot())
      },
      chat: (line) =>
        publishNativeChatPaneStatusLine(line, getClaudeManagedAccountsRoot(), mainWindow)
    })
  )
  rateLimits.setOpenCodeGoConfigResolver(() => {
    const settings = store!.getSettings()
    return {
      sessionCookie: settings.opencodeSessionCookie,
      workspaceIdOverride: settings.opencodeWorkspaceId
    }
  })
  rateLimits.setMiniMaxConfigResolver(async () => {
    const sessionCookie = (await readMiniMaxSessionCookie()) ?? ''
    const settings = store!.getSettings()
    return {
      sessionCookie,
      groupId: settings.minimaxGroupId,
      models: settings.minimaxUsageModels
    }
  })
  rateLimits.setGeminiCliOAuthEnabledResolver(() => store!.getSettings().geminiCliOAuthEnabled)
  rateLimits.setNetworkProxySettingsResolver(() => store!.getSettings())
  keybindings = new KeybindingService({
    homePath: app.getPath('home'),
    getLegacyOverrides: () => store!.getSettings().keybindings,
    legacyTabSwitchSeed: {
      isPending: () => store!.getSettings().tabSwitchKeybindingSeed === 'pending',
      markSeeded: () => {
        store!.updateSettings({ tabSwitchKeybindingSeed: 'done' })
      }
    }
  })
  browserManager.setSettingsResolver(() => ({ keybindings: keybindings?.getOverrides() }))
  rateLimits.setInactiveClaudeAccountsResolver(() => {
    const settings = store!.getSettings()
    const activeIds = new Set(
      [
        normalizeClaudeRuntimeSelection(settings).host,
        ...Object.values(normalizeClaudeRuntimeSelection(settings).wsl)
      ].filter(Boolean)
    )
    return (
      settings.claudeManagedAccounts
        // Why: custom-endpoint accounts have no Anthropic usage API; enumerating
        // them would leave switcher rows fetching forever.
        .filter((account) => !activeIds.has(account.id) && account.authMethod !== 'custom-endpoint')
        .map((account) => ({
          id: account.id,
          managedAuthPath: account.managedAuthPath,
          managedAuthRuntime: account.managedAuthRuntime,
          wslDistro: account.wslDistro,
          wslLinuxAuthPath: account.wslLinuxAuthPath
        }))
    )
  })
  rateLimits.setManagedClaudeAccountsResolver(() =>
    store!
      .getSettings()
      .claudeManagedAccounts.filter((account) => account.authMethod !== 'custom-endpoint')
      .map((account) => ({
        id: account.id,
        managedAuthPath: account.managedAuthPath,
        managedAuthRuntime: account.managedAuthRuntime,
        wslDistro: account.wslDistro,
        wslLinuxAuthPath: account.wslLinuxAuthPath
      }))
  )
  rateLimits.setInactiveCodexAccountsResolver(() => {
    const settings = store!.getSettings()
    const activeIds = new Set(
      [
        normalizeCodexRuntimeSelection(settings).host,
        ...Object.values(normalizeCodexRuntimeSelection(settings).wsl)
      ].filter(Boolean)
    )
    return settings.codexManagedAccounts
      .filter((account) => !activeIds.has(account.id))
      .map((account) => ({
        id: account.id,
        resolveHome: () => {
          const resolved = codexRuntimeHome!.resolveCodexManagedAccountHomeForInactiveFetch(account)
          return resolved.kind === 'ready'
            ? { kind: 'ready' as const, managedHomePath: resolved.homePath }
            : { kind: 'skip' as const }
        }
      }))
  })
  const orchestrationEnvironmentTransport: OrchestrationEnvironmentTransport = {
    resolve: (selector) => {
      const environment = resolveEnvironment(app.getPath('userData'), selector)
      const pairing = getPreferredPairingOffer(environment)
      return {
        environmentId: environment.id,
        name: environment.name,
        peerFingerprint: fingerprintOrchestrationPeer(pairing.publicKeyB64)
      }
    },
    list: () => listEnvironments(app.getPath('userData')).map(({ id, name }) => ({ id, name })),
    call: (selector, method, params, timeoutMs, envelope) =>
      callRuntimeEnvironment(
        app.getPath('userData'),
        selector,
        method,
        params,
        timeoutMs,
        undefined,
        envelope
      )
  }
  const runtimeService = new OrcaRuntimeService(store, stats, {
    runningApp: runningOrcaApp(),
    agentSessionClaimSigner: loadAgentSessionClaimSigner(
      getProfileUserDataPath(),
      getProfileUserDataPath()
    ),
    // Why: resolve the PTY provider lazily — a daemon swap happens later, so an eager reference would freeze the pre-daemon provider (design §4.3).
    getLocalProvider: () => getLocalPtyProvider(),
    // Why: SSH relay providers register after construction and may reconnect, so destructive cleanup must resolve the current generation.
    getSshProvider: (connectionId) => getSshPtyProvider(connectionId),
    onPtyStopped: clearProviderPtyState,
    onTerminalAgentStatus: (event) => {
      agentHookServer.ingestTerminalStatus(event)
    },
    subscribeAgentStatusEvents: (listener) => agentHookServer.subscribeEnrichedStatus(listener),
    subscribeClaudeCompactions: (listener) => agentHookServer.subscribeClaudeCompactions(listener),
    readGameMcpCalls: (paneKey) => agentHookServer.gameMcpCallsOf(paneKey),
    listSavedEnvironments: () => listEnvironments(app.getPath('userData')),
    // Why: serve can be promoted in place, so wire the listener from startup; runtime enables desktop-only scanners only for a ready renderer.
    onTerminalSideEffects: (batch: TerminalSideEffectBatch) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('pty:sideEffect', batch)
      }
    },
    getDesktopWindowStatus: getDesktopWindowStatus,
    getDashboardPopoutOpen: () => getDashboardPopoutWindow() !== null,
    setDashboardPopoutOpen: (open) => {
      if (open) {
        createOrFocusDashboardPopout(store)
      } else {
        closeDashboardPopout()
      }
    },
    // Why: worktree.ps pulls hook-reported agent status (same source as the desktop sidebar) at query time so mobile shows the same agents.
    getAgentStatusSnapshot: () =>
      agentHookServer.getStatusSnapshot().filter((entry) => entry.providerSessionOnly !== true),
    // Why: the filter above hides resume-identity rows from the live-agent views, but
    // those rows carry the provider session mobile native chat addresses transcripts
    // by — Pi publishes identity that way and would otherwise be unreachable.
    getAgentProviderSessionSnapshot: () => agentHookServer.getStatusSnapshot(),
    getAgentProviderSessionRowsForPane: (paneKey) =>
      agentHookServer.getStatusSnapshotForPane(paneKey),
    attestAgentHookCompatibilityAuthority: (candidate) =>
      agentHookServer.attestCompatibilityAuthority(candidate),
    retireAgentHookCompatibilityAuthority: (paneKey, reason) =>
      agentHookServer.retirePaneAuthority(paneKey, reason),
    canRecoverPersistentLocalPtys: () => getDaemonProvider() !== null,
    // Why: source codex-home here (runs in window AND serve) so aiVault.listSessions includes managed-Codex sessions; registerCoreHandlers is window-only.
    getAdditionalAiVaultCodexHomePaths: () =>
      codexRuntimeHome ? codexRuntimeHome.getHostCodexHomePathsForSessionDiscovery() : [],
    getAdditionalAiVaultClaudeProjectsPaths: () =>
      getManagedClaudeProjectsPathsForSessionDiscovery(
        store?.getSettings().claudeManagedAccounts ?? []
      ),
    prepareAiVaultSessionResume: withClaudeResumeUniverse(
      (args) =>
        prepareCodexAiVaultSessionResume(args, {
          runtimeHome: codexRuntimeHome,
          systemCodexHomePath: resolveHostCodexSessionSourceHome(store!.getSettings())
        }),
      {
        hasClaudeManagedAccount: (accountId) =>
          (store?.getSettings().claudeManagedAccounts ?? []).some(
            (account) => account.id === accountId
          )
      }
    ),
    buildAgentHookPtyEnv: () =>
      isAgentStatusHooksEnabled(store?.getSettings()) ? agentHookServer.buildPtyEnv() : {},
    orchestrationEnvironmentTransport
  })
  runtime = runtimeService
  terminalSubmitWriteLog = createTerminalSubmitWriteLog(getTerminalSubmitWriteLogPath())
  runtimeService.setTerminalSubmitWriteLog(terminalSubmitWriteLog)
  startOrchestrationAtLaunch(runtimeService)
  claudeAccounts = new ClaudeAccountService(
    store,
    rateLimits,
    claudeRuntimeAuth,
    (repoId) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        notifyWorktreesChanged(mainWindow, repoId)
      }
      runtimeService.notifyWorktreesChangedForRemoteClients(repoId)
    },
    (ptyId) => runtimeService.stopClaudePtyForAccountRemoval(ptyId)
  )
  publishProviderSessionChanges(agentHookServer.getProviderSessionIdentities())
  browserManager.setBrowserGuestStateChangedListener((worktreeId) => {
    runtimeService.notifyMobileSessionTabsChanged(worktreeId)
  })
  automations = new AutomationService(store, {
    claudeUsage,
    codexUsage,
    // Why: desktop clients mirror remote-host automations, but only a server process should execute remote_host_service-owned schedules.
    allowRemoteHostScheduling: isServeMode,
    headlessDispatcher: isServeMode ? createHeadlessAgentDispatcher(runtimeService) : undefined
  })
  runtimeService.setAutomationService(automations)
  runtimeService.setArtifactService(
    new ArtifactCloudService(app.getPath('userData'), () =>
      isArtifactSharingEnabled(store?.getSettings())
    )
  )
  runtimeService.setAccountServices({ claudeAccounts, codexAccounts, rateLimits })
  // Why here and no longer in the window bootstrap: the atomic per-terminal
  // Claude account switch runs inside the runtime that OWNS the PTY, and a
  // headless `orca serve` owns its own. Attached only on the desktop, the RPC
  // answered `runtime-unavailable` for every terminal on a server — the switch
  // was not unfinishable there, it was simply never wired. This bootstrap runs
  // in both modes, which is also where the auth service it needs already lives.
  attachAgentSessionAdapterServices(
    store
      ? {
          prepareClaudeAuth: (target) => claudeRuntimeAuth!.prepareForClaudeLaunch(target),
          repoConnectionId: (repoId) => store!.getRepo(repoId)?.connectionId ?? null,
          claudeCommandOverride: () => store!.getSettings().agentCmdOverrides?.claude ?? null,
          claudeConfigDir: (accountId) =>
            hostClaudeChatConfigDir(store!.getSettings(), accountId, () =>
              claudeRuntimeAuth!.getRuntimeConfigDir()
            ),
          userDataPath: () => app.getPath('userData')
        }
      : null
  )
  attachCodexChatServices(
    store
      ? {
          prepareCodexHome: (accountId, workspacePath) =>
            prepareCodexRuntimeHomeForLaunch(
              { runtime: 'host', ...(accountId ? { overrideAccountId: accountId } : {}) },
              process.env,
              { launchAgent: 'codex', workspacePath }
            ),
          repoConnectionId: (repoId) => store!.getRepo(repoId)?.connectionId ?? null,
          codexCommandOverride: () => store!.getSettings().agentCmdOverrides?.codex ?? null
        }
      : null
  )
  attachSavedChats(getCanonicalUserDataPath())
  attachClaudeTerminalAccountSwitchServices(
    store
      ? {
          getSettings: () => store!.getSettings(),
          prepareClaudeAuth: (target, opts) =>
            claudeRuntimeAuth!.prepareForClaudeLaunch(target, { reservePtyAccount: true, ...opts })
        }
      : null
  )
  runtimeService.setCommitMessageAgentEnvironmentResolvers({
    // Why: Codex hooks/auth live in Orca's managed runtime home even for the default path, so every launch must resolve CODEX_HOME via runtime-home.
    prepareForCodexLaunch: prepareCodexRuntimeHomeForLaunch,
    prepareForClaudeLaunch: (target) => claudeRuntimeAuth!.prepareForClaudeLaunch(target)
  })
  const pluginSystemStartupStartedAt = performance.now()
  pluginKillListService = new PluginKillListService({
    pluginsDataDir: getPluginsDataDir(app.getPath('userData'))
  })
  await pluginKillListService.initialize()
  pluginMarketplaceService = new PluginMarketplaceService({
    pluginsDataDir: getPluginsDataDir(app.getPath('userData')),
    getKillListEntry: (pluginKey) => pluginKillListService?.find(pluginKey) ?? null
  })
  const requestOfficialMarketplaceSeed = (): void => {
    if (store?.getSettings().pluginSystemEnabled !== true) {
      return
    }
    void pluginMarketplaceService?.seedOfficialSource().catch((error) => {
      console.warn('[plugins] failed to configure the official marketplace:', error)
    })
  }
  pluginMarketplaceInstaller = new PluginMarketplaceInstaller({
    marketplace: pluginMarketplaceService,
    userDataPath: app.getPath('userData'),
    hostVersion: app.getVersion(),
    blockedPluginReason: (pluginKey) => pluginKillListService?.reason(pluginKey) ?? null
  })
  // Why: decided once at launch; a dev profile on a linked vault keeps spawn-capable plugins off (ORCA-1131).
  const devSharedVaultWorkerBlockReason = resolveDevSharedVaultWorkerBlockReason({
    isPackaged: app.isPackaged,
    isE2E: getMainE2EConfig().userDataDir !== null,
    userDataPath: app.getPath('userData'),
    env: process.env
  })
  pluginService = new PluginService({
    userDataPath: app.getPath('userData'),
    hostVersion: app.getVersion(),
    // Feature flag: with the setting off, discovery returns nothing and no
    // plugin code path runs at all.
    isPluginSystemEnabled: () => store?.getSettings().pluginSystemEnabled === true,
    getDisabledPlugins: () => normalizePluginIdList(store?.getSettings().disabledPlugins),
    getPluginConsents: () => normalizePluginConsents(store?.getSettings().pluginConsents),
    getDevPluginPaths: () => normalizePluginIdList(store?.getSettings().devPluginPaths),
    getTrustedDevPluginPaths: () =>
      normalizePluginIdList(store?.getSettings().trustedDevPluginPaths),
    getKeybindings: () => keybindings?.getOverrides() ?? {},
    getPluginKillListEntry: (pluginKey) => pluginKillListService?.find(pluginKey) ?? null,
    hostEntryPath: resolvePluginHostEntryPath(app.getAppPath(), app.isPackaged),
    getSpawnCapableWorkerBlockReason: () => devSharedVaultWorkerBlockReason,
    workerFactory: createPluginWorkerFactory(
      resolvePluginWorkerHome({
        isPackaged: app.isPackaged,
        isE2E: getMainE2EConfig().userDataDir !== null,
        userDataPath: app.getPath('userData')
      }),
      () =>
        resolveOrcaCliAbsolutePath({
          isPackaged: app.isPackaged,
          userDataPath: app.getPath('userData'),
          resourcesPath: process.resourcesPath
        })
    )
  })
  const bundledPluginBootstrap = new PluginBundledBootstrapCoordinator({
    root: resolveBundledPluginRoot({
      isPackaged: app.isPackaged,
      resourcesPath: process.resourcesPath,
      appPath: app.getAppPath()
    }),
    userDataPath: app.getPath('userData'),
    hostVersion: app.getVersion(),
    isEnabled: () => store?.getSettings().pluginSystemEnabled === true,
    blockedPluginReason: (pluginKey) => pluginKillListService?.reason(pluginKey) ?? null,
    refreshPlugins: () => pluginService?.refresh() ?? Promise.resolve()
  })
  const requestBundledPluginBootstrap = (): void => {
    void bundledPluginBootstrap
      .request()
      .then((result) => {
        for (const failure of result?.errors ?? []) {
          console.warn(`[plugins] failed to publish bundled ${failure.pluginKey}:`, failure.error)
        }
      })
      .catch((error) => {
        console.warn('[plugins] failed to bootstrap bundled plugins:', error)
      })
  }
  pluginKillListService.onChanged(() => {
    void pluginService?.reconcileActivationState().catch((error) => {
      console.warn('[plugins] failed to apply plugin safety-list refresh:', error)
    })
  })
  store.onSettingsChanged((updates) => {
    if (updates.pluginSystemEnabled === true) {
      requestBundledPluginBootstrap()
      requestOfficialMarketplaceSeed()
    }
    if (app.isPackaged && updates.pluginSystemEnabled === true) {
      void pluginKillListService?.refresh().catch((error) => {
        console.warn('[plugins] failed to refresh plugin safety list; using cached state:', error)
      })
    }
  })
  // Why: headless `orca serve` clients reach plugins through the runtime RPC
  // methods, which resolve the service via this module-level setter. Consent
  // over RPC uses the same hash-keyed write path as the desktop dialog.
  // Consentir por RPC tambien puede registrar la carpeta del plugin, y deja
  // igual de viejo el catalogo de repos de quien este mirando.
  const onReposChanged = (): void => runtime?.notifyReposChangedForEveryClient()
  setPluginServiceForRpc(pluginService, {
    applyConsent: (request) =>
      applyPluginConsent({
        store: store!,
        pluginService: pluginService!,
        ...request,
        onReposChanged
      }),
    applyEnablement: (pluginKey, enabled) =>
      applyPluginEnablement({
        store: store!,
        pluginService: pluginService!,
        pluginKey,
        enabled,
        onReposChanged
      })
  })
  // Same module-setter shape, for the same reason: skill discovery runs per
  // workspace and must not learn about the plugin composition root to ask
  // which plugins the user approved for `skills:contribute`.
  setOrcaPluginSkillContributionProvider(() =>
    pluginService ? collectOrcaPluginSkillContributions(pluginService) : []
  )
  setPluginGameSceneContributionProvider(() =>
    pluginService ? collectPluginGameSceneContributions(pluginService) : []
  )
  // Lazy kernel: initialize() only discovers manifests — no worker forks, no
  // panel reads. Zero plugin code runs before an explicit trigger.
  void pluginService
    .initialize()
    .then(() => {
      logStartupMilestone('plugin-system-initialized', {
        durationMs: Number((performance.now() - pluginSystemStartupStartedAt).toFixed(2)),
        installedPlugins: pluginService?.getDiscovered().length ?? 0
      })
    })
    .catch((error) => {
      console.warn('[plugins] failed to initialize plugin service:', error)
    })
  if (app.isPackaged && store?.getSettings().pluginSystemEnabled === true) {
    void pluginKillListService.refresh().catch((error) => {
      console.warn('[plugins] failed to refresh plugin safety list; using cached state:', error)
    })
  }
  pluginService.onChanged((event) => {
    // Enable, disable, uninstall, or a content update all change which skills
    // agents are served; the shared root scans would otherwise serve the old
    // answer for their whole TTL.
    clearSkillDiscoveryCaches()
    if (
      event.contentPacksChanged &&
      setMainPluginLanguagePacks(pluginService?.contentPacks.languagePacks.list() ?? [])
    ) {
      void setMainUiLanguage(store!.getSettings().uiLanguage).then(() => rebuildAppMenu())
    }
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed()) {
        window.webContents.send('plugins:changed', event)
      }
    }
  })
  requestBundledPluginBootstrap()
  requestOfficialMarketplaceSeed()
  // Why: the seed serves any cached snapshot, so without this a released plugin
  // update stays hidden until the user presses Refresh (ORCA-1573).
  new PluginMarketplaceAutoRefresh({
    marketplace: pluginMarketplaceService,
    isEnabled: () => store?.getSettings().pluginSystemEnabled === true,
    onChanged: () => {
      for (const window of BrowserWindow.getAllWindows()) {
        if (!window.isDestroyed()) {
          window.webContents.send('plugins:marketplacesChanged')
        }
      }
    },
    onError: (sourceId, error) => {
      console.warn(`[plugins] background marketplace refresh failed for ${sourceId}:`, error)
    }
  }).start()
  // v0 plugin event seams: agent status (hook pipeline tap), worktree
  // lifecycle and relayed notifications (runtime taps). Server-side filtered
  // per plugin subscription and capability.
  forwardOrcaNotificationsToPlugins(runtimeService, (payload) => {
    pluginService?.emitEvent('notification.dispatched', payload)
  })
  wirePluginAgentStatusEvents(agentHookServer, (event, payload) => {
    pluginService?.emitEvent(event, payload)
  })
  runtimeService.onWorktreeLifecycle((event) => {
    emitPluginWorktreeLifecycle(event)
    warmSonarIndexOnWorktreeCreate(event)
  })
  starNag = new StarNagService(store, stats)
  starNag.start()
  starNag.registerIpcHandlers()
  memoryPressure = createMemoryPressureService(
    store,
    runtimeService,
    agentHookServer,
    createMemoryPressurePopupLog(getMemoryPressureWarningLogPath())
  )
  registerMemoryPressureHandlers(memoryPressure.monitor)
  memoryPressure.monitor.start()
  runtimeService.setAgentBrowserBridge(
    new AgentBrowserBridge(browserManager, {
      onTabsChanged: (worktreeId) => runtimeService.notifyMobileSessionTabsChanged(worktreeId)
    })
  )

  // Emulator bridge (serve-sim). macOS-only feature (gated in CLI/runtime); always ship like agent-browser.
  // Why: externally started serve-sim processes must stay independent — only Orca-managed/attached helpers belong to a workspace.
  const emulatorBridge = new EmulatorBridge()
  runtimeService.setEmulatorBridge(emulatorBridge)
  // Why: worktree deletion renames the checkout aside and deletes it in the background, so a quit or
  // crash mid-delete can leave the moved directory on disk.
  void sweepStaleWorktreeTrash(
    collectWorktreeTrashSweepRoots(store.getRepos(), store.getSettings())
  ).catch((error) => {
    console.warn('[worktrees] Failed to sweep leftover worktree directories:', error)
  })
  nativeTheme.themeSource = store.getSettings().theme ?? 'system'
  // Why: a dev Orca shares ~/.claude, ~/.orca/agent-hooks and ~/.codex with the installed one; it must not rewrite that Orca's files (ORCA-1113, ORCA-1131).
  const sharedHookFilePolicy = resolveSharedHookFilePolicy({
    isPackaged: app.isPackaged,
    isE2E: getMainE2EConfig().userDataDir !== null
  })
  setSharedHookFilePolicy(sharedHookFilePolicy)
  claudeHookService.setHomeManagedHookPolicy(sharedHookFilePolicy)
  openClaudeHookService.setHomeManagedHookPolicy(sharedHookFilePolicy)
  const startupManagedHookSettings = store.getSettings()
  const shouldReconcileStartupManagedHooks =
    shouldInstallManagedHooks(is.dev) &&
    resolveStartupManagedHookAction(startupManagedHookSettings) === 'install'
  // Why async: the grant runs codex app-server, and a codex that never answers
  // held the main process (no window, no IPC) for its 10 s deadline (ORCA-1248).
  const startupRealHomeHookState =
    shouldReconcileStartupManagedHooks &&
    shouldInstallStartupManagedAgentHook(startupManagedHookSettings, 'codex') &&
    codexRuntimeHome.isHostSystemDefaultRealHomeSelected()
      ? ensureRealHomeCodexHookStateAsync({
          hooksEnabled: true,
          userDataPath: app.getPath('userData')
        })
      : Promise.resolve()
  // Why skip rather than remove when the off switch is set: the hook files are user-global, so a
  // startup removal deletes the hooks every other Orca instance depends on (upstream #16980).
  if (shouldReconcileStartupManagedHooks) {
    const managedHookStore = store
    // Why after: establish capability before managed-hook reconciliation so an
    // incapable host re-arms and completes the legacy real-home sweep now.
    void startupRealHomeHookState
      .then(() =>
        reconcileStartupManagedAgentHooks(managedHookStore.getSettings(), {
          shouldHydrateShellPath: app.isPackaged,
          onInstallError: recordManagedHookInstallFailure,
          shouldContinue: (agent) =>
            shouldInstallStartupManagedAgentHook(managedHookStore.getSettings(), agent)
        })
      )
      .catch((error) => {
        console.warn('[agent-hooks] failed to reconcile managed hooks on startup:', error)
      })
  }
  startDeadClaudeHookReporter()
  app.on('child-process-gone', (_event, details) => {
    recordProcessGoneCrash('child', details.type, details.reason, details.exitCode ?? null, {
      name: details.name,
      serviceName: details.serviceName,
      type: details.type
    })
    if (
      isGpuFallbackCrashCandidate({
        platform: process.platform,
        processType: details.type,
        reason: details.reason
      })
    ) {
      void handleGpuChildCrash(details.reason, details.exitCode ?? null)
    }
  })

  logStartupMilestone('services-initialized')
  await ensureMainI18n()
  await setMainUiLanguage(store.getSettings().uiLanguage)
  logStartupMilestone('i18n-ready')

  registerAppMenu({
    appMenuLabel: devInstanceIdentity.name,
    onCheckForUpdates: (options) => runUserInitiatedUpdateCheck(options),
    onBeforeReload: ({ ignoreCache, webContentsId }) => {
      if (mainWindow?.webContents.id === webContentsId) {
        markExpectedRendererReload(webContentsId)
      }
      recordCrashBreadcrumb('manual_reload_requested', { ignoreCache })
    },
    onOpenSettings: openSettingsFromSystemMenu,
    onOpenSetupGuide: (targetWindow) => {
      recordCrashBreadcrumb('setup_guide_opened')
      const targetBrowserWindow = targetWindow instanceof BrowserWindow ? targetWindow : null
      sendOpenSetupGuide(targetBrowserWindow)
    },
    onOpenCrashReport: (targetWindow) => {
      recordCrashBreadcrumb('crash_report_opened')
      const targetBrowserWindow = targetWindow instanceof BrowserWindow ? targetWindow : null
      sendOpenCrashReport(targetBrowserWindow)
    },
    onOpenFeatureTour: (targetWindow) => {
      recordCrashBreadcrumb('feature_tour_opened')
      // Why: use the invoking BrowserWindow so hidden/E2E and multi-window flows route to the right renderer, not global focus.
      const targetBrowserWindow = targetWindow instanceof BrowserWindow ? targetWindow : null
      sendOpenFeatureTour(targetBrowserWindow)
    },
    // Why: menu zoom must act on the window the user is looking at — routing to
    // the main window while the dashboard pop-out is focused zooms behind it.
    onZoomIn: () => {
      if (!zoomDashboardPopoutIfFocused('in')) {
        mainWindow?.webContents.send('terminal:zoom', 'in')
      }
    },
    onZoomOut: () => {
      if (!zoomDashboardPopoutIfFocused('out')) {
        mainWindow?.webContents.send('terminal:zoom', 'out')
      }
    },
    onZoomReset: () => {
      if (!zoomDashboardPopoutIfFocused('reset')) {
        mainWindow?.webContents.send('terminal:zoom', 'reset')
      }
    },
    onToggleLeftSidebar: () => {
      mainWindow?.webContents.send('ui:toggleLeftSidebar')
    },
    onToggleRightSidebar: () => {
      mainWindow?.webContents.send('ui:toggleRightSidebar')
    },
    onToggleAppearance: (key) => {
      if (!store) {
        return
      }
      if (key === 'statusBarVisible') {
        // Why: status bar visibility lives in persisted UI state (not settings) and the renderer owns the toggle — forward the event, let it flip + store.
        mainWindow?.webContents.send('ui:toggleStatusBar')
        return
      }
      const current = store.getSettings()
      // Why: these appearance settings are default-on, so a missing persisted value must toggle from visible -> hidden.
      const next = getNextDefaultOnAppearanceSettingValue(current[key])
      store.updateSettings({ [key]: next }, { notifyListeners: true })
      rebuildAppMenu()
    },
    getAppearanceState: () => {
      const settings = store?.getSettings()
      const ui = store?.getUI()
      return {
        showTasksButton: settings?.showTasksButton !== false,
        showAutomationsButton: settings?.showAutomationsButton !== false,
        showMobileButton: settings?.showMobileButton !== false,
        showTitlebarAppName: settings?.showTitlebarAppName !== false,
        statusBarVisible: ui?.statusBarVisible !== false
      }
    },
    getKeybindings: () => keybindings?.getOverrides()
  })
  // Why: parallel E2E Electron instances would race the fixed port (EADDRINUSE); port 0 gives each a random OS-assigned port.
  const isE2E = Boolean(process.env.ORCA_E2E_USER_DATA_DIR)
  const requestedE2EWsPort = process.env.ORCA_E2E_RUNTIME_WS_PORT
  const e2eWsPort = requestedE2EWsPort === undefined ? 0 : Number(requestedE2EWsPort)
  if (isE2E && (!Number.isInteger(e2eWsPort) || e2eWsPort < 0 || e2eWsPort > 65_535)) {
    throw new Error(`Invalid ORCA_E2E_RUNTIME_WS_PORT value: ${requestedE2EWsPort}`)
  }
  // Why: pin dev to 6769 so `pnpm dev` doesn't race packaged Orca on 6768 and fall back to a random port, breaking deterministic mobile pairing/repro (STA-1511).
  const devWsPort = is.dev && !isE2E ? 6769 : undefined
  let serveOptions: ServeOptions | null = null
  try {
    serveOptions = isServeMode ? getServeOptions() : null
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    app.exit(1)
    return
  }
  // Why: existing installs may have pairing creds under the late app.getPath('userData'); copy them forward before switching to the canonical path.
  migrateMobilePairingDataToCanonicalUserDataPath(app.getPath('userData'))
  runtimeRpc = new OrcaRuntimeRpcServer({
    runtime,
    // Why: mobile pairing needs the stable pre-setName() path (getCanonicalUserDataPath), not a late app.getPath('userData') that drops paired devices across restarts.
    userDataPath: getCanonicalUserDataPath(),
    enableWebSocket: true,
    // Why: STA-2370 — the desktop app binds the WS listener to loopback until the user pairs a device;
    // `orca serve` is an explicit remote opt-in, and E2E keeps the wide bind its harness connects over.
    exposeNetworkByDefault: Boolean(serveOptions) || isE2E,
    ...(isE2E ? { wsPort: e2eWsPort } : {}),
    ...(devWsPort !== undefined ? { wsPort: devWsPort } : {}),
    ...(serveOptions?.wsPort !== undefined
      ? {
          wsPort: serveOptions.wsPort,
          // Why: only explicit `orca serve --port` overrides a stale STA-1511 fallback (issue #8535); default/dev stay fallback-first for pairing stability.
          preferPinnedWsPort: true
        }
      : {}),
    webClientRoot: getBundledWebClientRoot()
  })
  registerMobileHandlers(runtimeRpc, {
    getRelayStatus: () => desktopRelayStatus,
    consumePendingUnpairedDeviceAuthFailure: (webContentsId) => {
      if (
        !mainWindow ||
        mainWindow.isDestroyed() ||
        mainWindow.webContents.id !== webContentsId ||
        !pendingUnpairedDeviceAuthFailure
      ) {
        return false
      }
      pendingUnpairedDeviceAuthFailure = false
      return true
    }
  })
  // Why: repeated direct auth failures otherwise look like a client that never connects; point users to re-pairing.
  runtimeRpc.setOnUnpairedDeviceAuthFailure(() => {
    // Why: runtime startup races renderer mount; retain the one-shot until the listener consumes it.
    pendingUnpairedDeviceAuthFailure = true
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('mobile:unpairedDeviceAuthFailure')
    }
  })

  const shellPathReady = windowsShellPathHydration.whenReady()
  let desktopWindow: BrowserWindow | null = null
  if (process.platform === 'win32' && app.isPackaged && !serveOptions) {
    const desktopStartup = startWindowsDesktopBeforeShellPathReady({
      openWindow: () => openMainWindow({ revealOnDidFinishLoad: true }),
      shellPathReady,
      startServices: startTerminalRuntimeStartupServices
    })
    desktopWindow = desktopStartup.window
    bindTerminalRuntimeStartupServices(desktopStartup.services)
  } else {
    await shellPathReady
    bindTerminalRuntimeStartupServices(Promise.resolve(startTerminalRuntimeStartupServices()))
  }
  app.on('activate', handleMacAppActivation)

  if (serveOptions) {
    // Why: give managed WSL launchers a brief chance to migrate before headless PTYs go live, without slow repairs withholding all RPC readiness.
    logStartupMilestone('wsl-cli-barrier-start')
    await managedWslCliStartupBarrierReady
    logStartupMilestone('wsl-cli-barrier-resolved', {
      reconciliation: managedWslCliReconciliationStatus
    })
    // Why: headless PTYs must not start on the fallback provider, then get swept when an activated renderer registers desktop lifecycle handlers.
    await localPtyStartupReady
    registerHeadlessPtyRuntime(
      runtime,
      prepareCodexRuntimeHomeForLaunch,
      () => store!.getSettings(),
      (target, opts) =>
        claudeRuntimeAuth!.prepareForClaudeLaunch(target, { reservePtyAccount: true, ...opts }),
      store,
      (target) => claudeRuntimeAuth!.hasInjectedAccountOverride(target),
      prepareCodexSessionResumeForLaunch,
      {
        onCodexHomePtySpawned: handleCodexHomePtySpawned,
        onPtyExit: handlePtyExit
      }
    )
    await runtime.refreshRestoredOrchestrationAuthority()
    await runtime.reconcileLegacyWorkerTerminals()
    // Why: headless servers can't mount <webview> panes; use offscreen WebContents, gated on a real display so browser.headless.v1 stays honest.
    if (headlessBrowserDisplayAvailable) {
      runtime.setOffscreenBrowserBackend(new OffscreenBrowserBackend(browserManager))
    }
    // Why: headless servers have no renderer graph publisher; publish an explicit empty graph so status clients see a ready server.
    runtime.syncWindowGraph(HEADLESS_RUNTIME_WINDOW_ID, { tabs: [], leaves: [] })
    await runtimeRpc.start().catch((error) => {
      console.error('[runtime] Failed to start headless RPC transport:', error)
      throw error
    })
    settleServeDesktopActivation()
    installServeSignalHandlers()
    // Why: headless serve has no renderer to run the normal cli:install flow; do it here for macOS/Linux only (Windows-excluded: install() only mutates registry PATH, not child terminals).
    if (process.platform === 'darwin' || process.platform === 'linux') {
      try {
        // Why: serve is headless — a fallback osascript admin prompt would hang it; skip elevation since ~/.local/bin needs none.
        const cliStatus = await new CliInstaller({
          privilegedRunner: async () => {
            throw new Error('serve CLI auto-install must not request administrator privileges')
          }
        }).install()
        console.log(
          `[serve] orca CLI install: ${cliStatus.state}${cliStatus.commandPath ? ` (${cliStatus.commandPath})` : ''}`
        )
      } catch (error) {
        console.warn(
          '[serve] orca CLI install skipped:',
          error instanceof Error ? error.message : String(error)
        )
      }
    }
    // Why: Linux CLI installs as `orca-ide`, but the Claude Team launcher invokes bare `orca`; drop a ~/.local/bin dispatcher (ahead of /usr/bin) so it resolves. Best-effort.
    if (process.platform === 'linux' && app.isPackaged && process.resourcesPath) {
      try {
        const dispatcher = await installLinuxBareOrcaDispatcher({
          resourcesPath: process.resourcesPath
        })
        console.log(
          `[serve] bare orca dispatcher ${dispatcher.state}: ${dispatcher.dispatcherPath}` +
            `${dispatcher.target ? ` -> ${dispatcher.target}` : ''}`
        )
      } catch (error) {
        console.warn(
          '[serve] bare orca dispatcher install skipped:',
          error instanceof Error ? error.message : String(error)
        )
      }
    }
    // Why: headless serve never opens a renderer, so arm scheduled automation dispatch here.
    automations.start()
    // Why: serve deletes worktrees too, and the history GC that normally drains delete tombstones is
    // armed from the main window — without this, a quit mid-removal leaks the tree until a desktop launch.
    scheduleAllPendingHistoryTreeRemovals()
    await printServeReady(serveOptions)
    return
  }

  // Why: window and RPC startup run in parallel; registerPtyHandlers gates PTY spawns so RPC binds without racing the daemon provider swap.
  const desktopRuntimeRpc = runtimeRpc
  if (!desktopRuntimeRpc) {
    throw new Error('runtime_rpc_unavailable')
  }
  const [win, runtimeRpcStartResult] = await Promise.all([
    Promise.resolve(desktopWindow ?? openMainWindow()),
    shellPathReady
      .then(() => desktopRuntimeRpc.start())
      .then(
        () => ({ ok: true as const }),
        (error: unknown) => {
          recordRuntimeRpcStartFailure(error)
          return { ok: false as const, error }
        }
      )
  ])
  if (!runtimeRpcStartResult.ok) {
    void showRuntimeRpcStartupFailureDialog(win, runtimeRpcStartResult.error)
  }

  const cloudAuth = getOrcaCloudAuthConfig()
  if (cloudAuth.configured) {
    try {
      const relayService = new DesktopRelayService({
        authConfig: cloudAuth.config,
        userDataPath: getProfileUserDataPath(),
        appVersion: app.getVersion(),
        runtimeRpc,
        onStatus: (status) => {
          desktopRelayStatus = status
          mainWindow?.webContents.send('mobile:relayStatusChanged', status)
        }
      })
      desktopRelayService = relayService
      runtimeRpc.setMobileRelayPairingProvider({
        createPairingRelay: (relayDeviceId) => relayService.createPairingRelay(relayDeviceId),
        onDeviceRevokeQueued: (item) => relayService.onDeviceRevokeQueued(item),
        onDemandStateChanged: () => relayService.demandStateChanged(),
        getEndpoints: (context, params) => relayService.getEndpoints(context, params),
        provisionRelay: (context, params) => relayService.provisionRelay(context, params)
      })
      relayService.start()
      // Why: sleeping past relay-token expiry kills the broker with no retry
      // timer; resume is the moment that state becomes recoverable.
      powerMonitor.on('resume', () => desktopRelayService?.ensureLive())
    } catch (error) {
      console.warn(
        '[relay] Desktop relay startup unavailable:',
        error instanceof Error ? error.message : String(error)
      )
    }
  }

  // Why: macOS notification permission dialog must fire after the window is shown, else it's hidden behind the maximized window.
  win.once('show', () => {
    // Why: store can be null if init failed earlier; bail rather than throw inside an Electron event listener.
    if (!store) {
      return
    }
    const onboarding = store.getOnboarding()
    if (onboarding.closedAt !== null) {
      triggerStartupNotificationRegistration(store)
    }
  })
})

// Why: app.exit() skips Electron quit events, so keep its log child from surviving forced exits.
process.once('exit', stopTccPromptNotice)
process.once('exit', (code) => logQuitMilestone('process-exit', { code }))

app.on('before-quit', () => {
  logQuitMilestone('before-quit')
  if (isQuittingForUpdate()) {
    recordUpdaterLifecycle('before_quit_allowed', undefined, {
      message: 'before-quit allowed for update install'
    })
  }
  isQuitting = true
  desktopRelayService?.fenceAndCloseNow()
  runtimeRpc?.setMobileRelayPairingProvider(null)
  unsubscribeAgentAwakeStatusChanges?.()
  unsubscribeAgentAwakeStatusChanges = null
  agentAwakeService?.dispose()
  agentAwakeService = null
  // Stops the Claude auto-update's timers and its in-flight check so quit never waits on them.
  if (runtime) {
    disposeAgentCliAutoUpdate(runtime)
  }
  // Why: defer PTY cleanup to will-quit so the renderer captures scrollback before PTY-exit events unmount TerminalPane (dropping its capture callbacks).
  rateLimits?.stop()
})

// Why: will-quit fires twice — first pass preventDefaults and runs teardown; second pass exits.
let daemonDisconnectDone = false
app.on('will-quit', (e) => {
  // Why return instead of re-running teardown: the second pass is Electron re-firing after
  // our own app.quit(), so every step below already ran and every durable write already
  // landed. Re-entering would start a fresh unawaited write that the exit then tears down.
  if (daemonDisconnectDone) {
    return
  }
  // Why preventDefault before any work: everything below must be free to await, and a
  // synchronous durable write here parks the main thread — uninterruptibly, on a stalled
  // network profile mount. The teardown deadline cannot rescue that, because its timer
  // lives on the same thread it would need to bound (#9447 covers the wedged-transport
  // half; this covers the blocked-syscall half).
  if (!quitTeardownStartGate.tryStart(e)) {
    return
  }
  logQuitMilestone('will-quit-teardown-started')
  unsubscribeSystemResumeBroadcast?.()
  unsubscribeSystemResumeBroadcast = null
  // Why: renderer guards can still cancel before this committed phase; `log stream` must survive those vetoes.
  stopTccPromptNotice()
  const updateQuitInProgress = isQuittingForUpdate()
  if (updateQuitInProgress) {
    recordUpdaterLifecycle(
      'will_quit_cleanup_started',
      { daemonTeardown: 'disconnect' },
      { message: 'will-quit cleanup for update install; daemonTeardown=disconnect' }
    )
  }
  // Why: before-quit can still be aborted by renderer beforeunload; only remove the Windows tray icon on the committed quit path.
  destroySystemTray()
  // Why: stats.flushAsync() must precede killAllPty() so still-running agents emit synthetic agent_stop events (killAllPty skips runtime.onPtyExit()). It closes them out synchronously and only defers the write.
  starNag?.stop()
  memoryPressure?.dispose()
  terminalSubmitWriteLog?.close()
  automations?.stop()
  // Why: plugin hosts are forked children; dispose sends shutdown and
  // escalates to SIGKILL so they cannot outlive the app. The promise joins
  // the teardown barrier below — quitting before it resolves would let
  // Electron exit first and orphan the hosts.
  setPluginServiceForRpc(null)
  setOrcaPluginSkillContributionProvider(null)
  setPluginGameSceneContributionProvider(null)
  pluginKillListService = null
  pluginMarketplaceService = null
  pluginMarketplaceInstaller = null
  const pluginHostShutdown = pluginService?.dispose() ?? Promise.resolve()
  const codexBackfillRecoveryShutdown = stopCodexStateDbBackfillRecoveries()
  pluginService = null
  setUnreadDockBadgeCount(0)
  agentHookServer.stop()
  // Why: cancels relay restart/reinstall timers and kills wsl.exe children deterministically, not via stdio-pipe teardown.
  wslHookRelayManager.disposeAll()
  const statsFlush = stats?.flushAsync() ?? Promise.resolve()
  // Why: agent-browser daemon processes would otherwise linger after quit, holding ports and stale session state on disk.
  runtime?.getAgentBrowserBridge()?.destroyAllSessions()
  removeAllAgentBrowserCdpConfigsSync()
  // Why: headless offscreen browser windows are main-process owned; tear them down explicitly on quit.
  runtime?.getOffscreenBrowserBackend()?.destroyAll?.()
  browserManager.setBrowserGuestStateChangedListener(null)
  const emulatorShutdown = runtime?.getEmulatorBridge()?.destroyAllSessions() ?? Promise.resolve()
  // Why immediately before store.flushAsync() with no await in between: beginSshShutdown() marks every
  // active SSH lease detached in memory synchronously, and that flush is what persists it.
  const sshShutdown = beginSshShutdown()
  killAllPty()
  const watcherShutdown = shutdownWatchersOnce()
  const storeFlush = store?.flushAsync() ?? Promise.resolve()
  // Why: usage-cache writes are queued off the main thread, so a quit right after setEnabled or a
  // scan completion would drop the final snapshot. Captured before any await; joins the barrier below.
  const usageCacheFlush = Promise.all([
    claudeUsage?.flush(),
    codexUsage?.flush(),
    openCodeUsage?.flush()
  ]).then(() => {})

  // Why: capture pid/runtimeId synchronously (before any await) so a later teardown path can't null them out mid-chain.
  const ownedPid = process.pid
  const ownedRuntimeId = runtime?.getRuntimeId()
  const rpcStopAndClear = runtimeRpc
    ? runtimeRpc
        .stop()
        .then(() => awaitRuntimeFileWatcherUnsubscribes())
        .then(() => {
          if (ownedRuntimeId) {
            // Why: must match the path the runtime server wrote metadata to (getCanonicalUserDataPath), not late app.getPath('userData').
            clearRuntimeMetadataIfOwned(getCanonicalUserDataPath(), ownedPid, ownedRuntimeId)
          }
        })
        .catch((error) => {
          console.error('[runtime] Failed to stop local RPC transport:', error)
        })
    : Promise.resolve()
  // Why: allSettled (not all) keeps fail-open — a daemon-disconnect rejection still quits instead of hanging.
  // Why: telemetry flush folds in before app.quit() (bounded 2s); catch defensively so a flush failure can't cancel the quit chain.
  // Why: normal quits keep the detached daemon for warm reattach, but a dead dev parent leaves the temp/dev profile ownerless.
  const daemonTeardown = isDevParentShutdownRequested() ? shutdownDaemon() : disconnectDaemon()
  // Why: a wedged transport (half-open post-sleep socket) can leave one
  // member unsettled forever and block app.quit() until Force Quit (#9447).
  // Why stats/state join here: their writes are durable but not worth hanging the app for.
  // Losing at most the last debounce interval beats a quit that never completes, and the
  // temp+rename swap means a write cut short by the deadline leaves the old file intact.
  settleTeardownWithinDeadline(
    [
      { name: 'daemon', promise: daemonTeardown },
      { name: 'runtime-rpc', promise: rpcStopAndClear },
      { name: 'watchers', promise: watcherShutdown },
      { name: 'emulator', promise: emulatorShutdown },
      { name: 'ssh', promise: sshShutdown },
      { name: 'plugin-hosts', promise: pluginHostShutdown },
      { name: 'codex-backfill-recovery', promise: codexBackfillRecoveryShutdown },
      { name: 'usage-cache', promise: usageCacheFlush },
      { name: 'stats', promise: statsFlush },
      { name: 'state', promise: storeFlush }
    ],
    undefined,
    createQuitTeardownDiagnosticsObserver()
  )
    .then((pendingTeardowns) => {
      logQuitMilestone('teardown-barrier-settled', { pendingTeardowns })
      if (pendingTeardowns.length > 0) {
        console.warn('[shutdown] Quit teardown deadline reached', { pendingTeardowns })
      }
    })
    .then(() => shutdownTelemetry())
    .then(() => logQuitMilestone('telemetry-shutdown-settled'))
    .then(() => shutdownObservability())
    .then(() => logQuitMilestone('observability-shutdown-settled'))
    .catch(() => {
      /* swallow — telemetry must never prevent app.quit() */
    })
    .then(() => {
      daemonDisconnectDone = true
      logQuitMilestone('app-quit-called')
      app.quit()
    })
})

app.on('window-all-closed', () => {
  // Why: serve mode / disposable offscreen browser windows must not take down runtime RPC — the policy fn keeps the app alive.
  // Why: on macOS a quit-in-progress (Cmd+Q) is canceled by the renderer buffer-capture deferral; re-trigger quit so it actually exits.
  if (
    shouldQuitWhenAllWindowsClosed({
      platform: process.platform,
      isQuitting,
      isServeMode
    })
  ) {
    app.quit()
  }
})
