import { REMOTE_SERVER_UPDATE_CAPABILITY } from './remote-server-update'
import { AGENT_SESSION_HOST_AUTHORITY_RUNTIME_CAPABILITY } from './agent-session-host-authority-capability'

// Why: declares the Orca runtime RPC compatibility contract. Desktop,
// headless server, CLI, and mobile builds may drift in app version, but
// they must agree on this protocol range before runtime RPCs are allowed.
//
// Bump RUNTIME_PROTOCOL_VERSION when:
//   - You remove an RPC method or required parameter that clients use.
//   - You change the meaning (units, nullability) of an existing field
//     clients read.
//   - You change encrypted framing, terminal stream framing, or auth.
// Do NOT bump for:
//   - Adding new RPC methods.
//   - Adding new optional fields on existing methods.
//   - Adding new ignorable event types.
//
// Bump MIN_COMPATIBLE_RUNTIME_CLIENT_VERSION when a runtime server must
// refuse older clients. Bump MIN_COMPATIBLE_RUNTIME_SERVER_VERSION when
// this client build requires a newer server. Exact app-version equality is
// never required; these numbers define the supported compatibility window.

export const RUNTIME_PROTOCOL_VERSION = 3
export const MIN_COMPATIBLE_RUNTIME_CLIENT_VERSION = 2
export const MIN_COMPATIBLE_RUNTIME_SERVER_VERSION = 2

export const PROJECT_HOST_SETUP_RUNTIME_CAPABILITY = 'project-host-setup.v1' as const

// Why a capability and not a bare call: a client that can ask the account-owning
// host for its own pairing addresses must know the host answers before it offers
// the wizard. Against an older runtime the picker has to keep saying so instead
// of showing an empty list that reads like a transient failure.
export const PAIRING_NETWORK_INTERFACES_RUNTIME_CAPABILITY =
  'pairing.network-interfaces.v1' as const

// Why its own capability: the pairing QR must be minted by the machine the phone
// will reach, so a remote or web client has to ask the host for it. An older host
// answers method_not_found on click, which reads as a broken button — the wizard
// keys on this instead and says pairing has to be done from that machine's desktop app.
export const PAIRING_MOBILE_QR_RUNTIME_CAPABILITY = 'pairing.mobile-qr.v1' as const

// Why a capability: the client only offers "Add Account" against a server that
// can actually run the sign-in. Against an older runtime the button must keep
// saying the account is managed on that host instead of failing on click.
export const HOST_ACCOUNT_LOGIN_RUNTIME_CAPABILITY = 'accounts.host-login.v1' as const
// Why its own capability instead of reusing host-login.v1: a host that speaks
// only the older one strips the unknown `accountId`, ADDS a second row for the
// same email and answers ok — the silent wrong result, not a visible refusal.
export const HOST_ACCOUNT_REAUTH_RUNTIME_CAPABILITY = 'accounts.host-reauth.v1' as const

// Why a capability and not just letting the two methods 404: the Edit button on a
// custom endpoint is disabled in remote scope, so enabling it needs proof the host
// can read and write the endpoint — trading a dead button for a dead click is no fix.
export const CUSTOM_ENDPOINT_EDIT_RUNTIME_CAPABILITY = 'accounts.custom-endpoint-edit.v1' as const

// Why a capability for this one and a plain error for the per-account items: the
// roster-wide Sync button is disabled in remote scope today, and enabling it
// against a host without the methods trades a dead button for a dead click.
export const GLOBAL_CONFIG_SYNC_RUNTIME_CAPABILITY = 'accounts.global-config.v1' as const
export const TASK_SOURCE_CONTEXT_RUNTIME_CAPABILITY = 'task-source-context.v1' as const
export const WORKSPACE_RUN_CONTEXT_RUNTIME_CAPABILITY = 'workspace-run-context.v1' as const
export const WORKTREE_LINKED_WORK_ITEM_CONTEXT_RUNTIME_CAPABILITY =
  'worktree.linked-work-item-context.v1' as const
export const REMOTE_RUNTIME_SHARED_CONTROL_CAPABILITY = 'remote-runtime.shared-control.v1' as const
export const ORCHESTRATION_FEDERATION_RUNTIME_CAPABILITY = 'orchestration.federation.v1' as const
export const ORCHESTRATION_FEDERATION_CONTROL_MAIL_RUNTIME_CAPABILITY =
  'orchestration.federation-control-mail.v1' as const
export const ORCHESTRATION_FEDERATION_LIFECYCLE_SETTLEMENT_RUNTIME_CAPABILITY =
  'orchestration.federation-lifecycle-settlement.v1' as const
export const ORCHESTRATION_WORKER_LAUNCH_PREFERENCES_RUNTIME_CAPABILITY =
  'orchestration.worker-launch-preferences.v1' as const
// Why: an older host drops workerStart's setupAdmission and runs every setup at once (ORCA-746).
export const ORCHESTRATION_WORKER_SETUP_QUEUE_RUNTIME_CAPABILITY =
  'orchestration.worker-setup-queue.v1' as const
// Why: an older host's attach schema strips `game` and `setupAdmission`, starting a silent plain worker (ORCA-792).
export const ORCHESTRATION_FEDERATION_GAME_MEMBER_RUNTIME_CAPABILITY =
  'orchestration.federation-game-member.v1' as const
// Why: an older host's attach schema strips `gameScene`, so its member draws only a scene in its own checkout (ORCA-794).
export const ORCHESTRATION_FEDERATION_GAME_SCENE_RUNTIME_CAPABILITY =
  'orchestration.federation-game-scene.v1' as const
// Why: an older host's attach schema strips `gameEffortPlan`, so its member's steward reads no plan (ORCA-1603).
export const ORCHESTRATION_FEDERATION_GAME_EFFORT_PLAN_RUNTIME_CAPABILITY =
  'orchestration.federation-game-effort-plan.v1' as const
// Why: an older host has no federationEffortPlan, so a later plan from the lead never reaches its member (ORCA-1603).
export const ORCHESTRATION_FEDERATION_GAME_EFFORT_PLAN_PUSH_RUNTIME_CAPABILITY =
  'orchestration.federation-game-effort-plan-push.v1' as const
// Why: an older host has no federationRelease, so the home must keep its member retained (ORCA-790).
export const ORCHESTRATION_FEDERATION_RELEASE_RUNTIME_CAPABILITY =
  'orchestration.federation-release.v1' as const
// Why: an older host has no federationDetach, so the home must refuse a live remote drop by name (ORCA-1326).
export const ORCHESTRATION_FEDERATION_DETACH_RUNTIME_CAPABILITY =
  'orchestration.federation-detach.v1' as const
// Why: an older host marks an asleep member stop_unknown and refuses a second stop, so the home must not retry (ORCA-1433).
export const ORCHESTRATION_FEDERATION_STOP_ASLEEP_RUNTIME_CAPABILITY =
  'orchestration.federation-stop-asleep.v1' as const
// Why: an older host's attach schema strips `account`, starting the member on its global login (ORCA-798).
export const ORCHESTRATION_FEDERATION_MEMBER_ACCOUNT_RUNTIME_CAPABILITY =
  'orchestration.federation-member-account.v1' as const
// Why: an older host's attach schema strips `allowedAccounts`, so its `auto` picks from all of its accounts (ORCA-891).
export const ORCHESTRATION_FEDERATION_MEMBER_ACCOUNT_ALLOWED_RUNTIME_CAPABILITY =
  'orchestration.federation-member-account-allowed.v1' as const
// Why: an older runtime strips `modelChosenBy` and pins the lead's default, locking a router (Jev) out (ORCA-851).
export const ORCHESTRATION_WORKER_LAUNCH_CHOSEN_BY_RUNTIME_CAPABILITY =
  'orchestration.worker-launch-chosen-by.v1' as const
// Why: an older host's attach schema strips `accountReadings`, so its `auto` sees only its own, often empty, cache (ORCA-1028).
export const ORCHESTRATION_FEDERATION_MEMBER_ACCOUNT_READINGS_RUNTIME_CAPABILITY =
  'orchestration.federation-member-account-readings.v1' as const
// Why: an older host's attach schema strips `excludedAccounts`, so a reviewer could run on its author's account (ORCA-1524).
export const ORCHESTRATION_FEDERATION_MEMBER_ACCOUNT_EXCLUDED_RUNTIME_CAPABILITY =
  'orchestration.federation-member-account-excluded.v1' as const
// Why: an older host has no game.memberMcpServers, so the home cannot tell what its member would load (ORCA-867).
export const GAME_MEMBER_MCP_SERVERS_RUNTIME_CAPABILITY = 'game.member-mcp-servers.v1' as const
// Why: an older host's game.memberMcpServers strips `allowedAccounts`, so its `auto` names an account the start may not pick (ORCA-924).
export const GAME_MEMBER_MCP_SERVERS_ALLOWED_RUNTIME_CAPABILITY =
  'game.member-mcp-servers-allowed.v1' as const
// Why: an older host's game.memberMcpServers strips a reviewer's exclusion and the home's readings, so its `auto` names another account (ORCA-1624).
export const GAME_MEMBER_MCP_SERVERS_ACCOUNT_INPUTS_RUNTIME_CAPABILITY =
  'game.member-mcp-servers-account-inputs.v1' as const
// Why: an older runtime strips `mcpGrant` from a start, so its member would load every server it has (ORCA-1669).
export const GAME_MEMBER_MCP_GRANT_RUNTIME_CAPABILITY = 'game.member-mcp-grant.v1' as const
// Why: an older runtime strips `memberPermission` from a start, so its member could push and merge (ORCA-1670).
export const GAME_MEMBER_PERMISSION_RUNTIME_CAPABILITY = 'game.member-permission.v1' as const
// Why: an older host's strict worker_done envelope refuses a reviewer's `review` field (ORCA-1516).
export const ORCHESTRATION_WORKER_DONE_REVIEW_RUNTIME_CAPABILITY =
  'orchestration.worker-done-review.v1' as const
// Why: a home without it cannot reopen a settled member, so the host must refuse its ask by name (ORCA-856).
export const ORCHESTRATION_FEDERATION_MEMBER_REOPEN_RUNTIME_CAPABILITY =
  'orchestration.federation-member-reopen.v1' as const
// Why: an older host refuses mail on a settled attachment, so the home must name the next step (ORCA-838).
export const ORCHESTRATION_FEDERATION_FOLLOW_UP_RUNTIME_CAPABILITY =
  'orchestration.federation-follow-up.v1' as const
// Why: an older home never pulls a member whose Dispatch failed, so the host must refuse its report by name (ORCA-1345).
export const ORCHESTRATION_FEDERATION_FAILED_MEMBER_MAIL_RUNTIME_CAPABILITY =
  'orchestration.federation-failed-member-mail.v1' as const
export const ORCHESTRATION_FEDERATION_CONTROL_MAIL_PROTOCOL_VERSION = 2 as const
export const ORCHESTRATION_FEDERATION_LIFECYCLE_SETTLEMENT_PROTOCOL_VERSION = 3 as const
export const ORCHESTRATION_FEDERATION_MEMBER_REOPEN_PROTOCOL_VERSION = 4 as const
export const ORCHESTRATION_FEDERATION_FOLLOW_UP_PROTOCOL_VERSION = 5 as const
export const ORCHESTRATION_FEDERATION_FAILED_MEMBER_MAIL_PROTOCOL_VERSION = 6 as const
export const ORCHESTRATION_CONTRACT_VERSION = 1 as const
export const ORCHESTRATION_CONTRACT_RUNTIME_CAPABILITY = 'orchestration.contract.v1' as const
export const FOLDER_WORKSPACE_PATH_STATUS_RUNTIME_CAPABILITY =
  'folder-workspace.path-status.v1' as const
export const LINEAR_ISSUE_ATTRIBUTE_FILTER_RUNTIME_CAPABILITY =
  'linear.issue-attribute-filter.v1' as const
// Why: signals the host exposes the Agent Session History scanner over RPC
// (aiVault.listSessions). Registered unconditionally for every build, so it is a
// STATIC capability advertised by getStatus() automatically — NOT a runtime
// conditional like browser.headless.v1.
export const AI_VAULT_RUNTIME_CAPABILITY = 'aiVault.v1' as const
export const AI_VAULT_SESSION_TITLES_RUNTIME_CAPABILITY = 'aiVault.session-titles.v1' as const
// Why: signals a host owns browser pages with no renderer (headless serve via the
// offscreen backend). Advertised only when that backend is actually available, so
// clients never fall back to a local desktop browser tab for a remote-owned page.
export const BROWSER_HEADLESS_RUNTIME_CAPABILITY = 'browser.headless.v1' as const
export const BROWSER_SCREENCAST_RUNTIME_CAPABILITY = 'browser.screencast.v1' as const
export const BROWSER_CERTIFICATE_TRUST_RUNTIME_CAPABILITY = 'browser.certificate-trust.v1' as const
// Why: older hosts discard browser.tabCreate's page field, so clients may only
// treat a preallocated page ID as canonical when this is advertised.
export const BROWSER_TAB_CREATE_KNOWN_ID_RUNTIME_CAPABILITY =
  'browser.tab-create-known-id.v1' as const
// Why: hosts without this strip terminal.send's inputKind (zod object drops
// unknown keys), so a mobile xterm query reply would land as ordinary
// floor-taking input. Mobile must not forward replies unless advertised.
export const TERMINAL_QUERY_REPLY_INPUT_RUNTIME_CAPABILITY =
  'terminal.query-reply-input.v1' as const
// Why: paired clients may unmount xterm only when the host can return a
// bounded, sequenced scrollback snapshot for lossless reveal.
export const TERMINAL_PAIRED_PARKING_RUNTIME_CAPABILITY = 'terminal.paired-parking.v1' as const
// Why: older hosts lack the targeted settings RPCs and strip agentPrompt from
// terminal creation, so mobile must hide Quick Commands unless both are present.
export const TERMINAL_QUICK_COMMANDS_RUNTIME_CAPABILITY = 'terminal.quick-commands.v1' as const
// Why: older hosts have no terminal.wake, so a client must say "unsupported" instead of calling it (ORCA-915).
export const TERMINAL_WAKE_RUNTIME_CAPABILITY = 'terminal.wake.v1' as const
// Why: older hosts strip worktree.create's clientMutationId, so mobile must only
// replay ambiguous cutovers when the host advertises idempotent create support.
export const WORKTREE_CREATE_IDEMPOTENCY_RUNTIME_CAPABILITY =
  'worktree.create-idempotency.v1' as const
export const CODEX_RESET_CREDIT_RUNTIME_CAPABILITY = 'accounts.codex-reset-credit.v1' as const
export const ACCOUNT_IMPORT_RUNTIME_CAPABILITY = 'accounts.import-host-credentials.v1' as const
// Why: an older host has no accounts.setClaudeLongLivedToken, so the CLI checks before reading a secret.
export const CLAUDE_LONG_LIVED_TOKEN_RUNTIME_CAPABILITY =
  'accounts.claude-long-lived-token.v1' as const
// Why: the Generate button on a paired host needs its accounts.*ClaudeSetupToken methods.
export const CLAUDE_SETUP_TOKEN_RUNTIME_CAPABILITY = 'accounts.claude-setup-token.v1' as const
// Why: Add with token on a paired host needs accounts.beginClaudeSetupTokenForNewAccount (ORCA-1215).
export const CLAUDE_TOKEN_ACCOUNT_RUNTIME_CAPABILITY = 'accounts.claude-token-account.v1' as const
// Why: older hosts cannot reconcile terminal.create's mutation after losing the reply, so clients may only retry unknown outcomes when advertised.
export const TERMINAL_CREATE_IDEMPOTENCY_RUNTIME_CAPABILITY =
  'terminal.create-idempotency.v2' as const
export const SESSION_TAB_CLOSE_INTENT_RUNTIME_CAPABILITY = 'session-tabs.close-intent.v1' as const
export const AGENT_SESSION_BOUNDARY_RUNTIME_CAPABILITY =
  'agent-session.session-boundary.v1' as const
export { REMOTE_SERVER_UPDATE_CAPABILITY } from './remote-server-update'
export { AGENT_SESSION_HOST_AUTHORITY_RUNTIME_CAPABILITY } from './agent-session-host-authority-capability'
export const AGENT_SESSION_OMP_RESUME_PATH_RUNTIME_CAPABILITY =
  'agent-session.omp-resume-path.v1' as const
// Why: older runtimes strip mutation owner fields, so clients must fence writes before RPC.
export const FILE_MUTATION_OWNERSHIP_RUNTIME_CAPABILITY = 'files.mutation-ownership.v1' as const
export const FILE_MUTATION_OWNERSHIP_UPDATE_REQUIRED_MESSAGE =
  'Remote file changes require a newer Orca server. Update the HUB and try again.'
export const WORKTREE_VISIBILITY_DEFAULTS_RUNTIME_CAPABILITY =
  'worktree.visibility-defaults.v1' as const
export const WORKTREE_VISIBILITY_SOURCE_DEFAULTS_RUNTIME_CAPABILITY =
  'worktree.visibility-source-defaults.v1' as const
// Why: hosts before this shipped mobile.tasks.v1 without any plane.* method in
// MOBILE_RPC_METHOD_ALLOWLIST, so a paired phone's Plane reads are refused at
// dispatch. Mobile must hide the Plane source unless this is advertised.
export const MOBILE_TASKS_PLANE_RUNTIME_CAPABILITY = 'mobile.tasks.plane.v1' as const
// Why: hosts before this allowlist only plane.updateWorkItem for the phone, so create/comment are refused at dispatch.
export const MOBILE_PLANE_BOARD_WRITES_RUNTIME_CAPABILITY = 'mobile.plane-board.writes.v1' as const
// Why: writes.v1 hosts still refuse plane.listMembers at dispatch, so the assignee picker keys on this.
export const MOBILE_PLANE_BOARD_MEMBERS_RUNTIME_CAPABILITY =
  'mobile.plane-board.members.v1' as const
// Why: no published host (lab.50-55) allowlists any comment-read method, so
// writes.v1 hosts still refuse the thread at dispatch and the phone can only
// read it where this is advertised.
export const MOBILE_PLANE_BOARD_COMMENT_READS_RUNTIME_CAPABILITY =
  'mobile.plane-board.comment-reads.v1' as const
// Why: writes.v1 hosts decode a null date as undefined and answer ok without clearing it.
export const MOBILE_PLANE_BOARD_DATE_CLEARS_RUNTIME_CAPABILITY =
  'mobile.plane-board.date-clears.v1' as const
// Why: two facts at once, and the phone needs both before it can stop reading
// `description` off the list — this host allowlists plane.getWorkItem, and its
// plane.listWorkItems honours `omitDescription`. A host with only one of the two
// would leave the detail blank, so they are advertised as one thing (ORCA-464).
export const MOBILE_PLANE_WORK_ITEM_DESCRIPTION_RUNTIME_CAPABILITY =
  'mobile.plane-board.work-item-description.v1' as const
// Why: writes.v1 hosts refuse plane.updateState at dispatch, so the phone keys its column UI (rename, later reorder) on this alone; create/delete get their own capability with their UI, so an old columns.v1 host never refuses a newer phone.
export const MOBILE_PLANE_BOARD_COLUMNS_RUNTIME_CAPABILITY =
  'mobile.plane-board.columns.v1' as const

// Why a capability: an old host strips `claudeAccountId`/`codexAccountId` from
// automation.create/update and answers ok, so the pin would be silently lost.
// It also tells clients terminal.createAgentSession accepts the launch accounts.
export const AUTOMATION_ACCOUNT_PIN_RUNTIME_CAPABILITY = 'automation.account-pin.v1' as const

// Why: older hosts refuse every plugins.* call from a phone at dispatch and lack
// plugins.releasePanel, so the phone hides plugin panels unless this is advertised.
export const MOBILE_PLUGIN_PANELS_RUNTIME_CAPABILITY = 'mobile.plugin-panels.v1' as const

// Why: older hosts refuse updater.requestMobileInstall at dispatch, so the phone shows status only unless this is advertised.
export const MOBILE_REMOTE_UPDATE_INSTALL_RUNTIME_CAPABILITY =
  'mobile.remote-update-install.v1' as const
// Why: older hosts refuse game.leads, leadStored, leadReopen and paneAdvisors from a phone at dispatch (ORCA-1183).
export const MOBILE_TEAM_CONTROL_RUNTIME_CAPABILITY = 'mobile.team-control.v1' as const
// Why: older hosts refuse game.sceneArt from a phone, so it draws the readable band instead (ORCA-1183).
export const MOBILE_TEAM_SCENE_RUNTIME_CAPABILITY = 'mobile.team-scene.v1' as const
// Why: older hosts refuse game.characters from a phone, so its Team sheet shows no level bar (ORCA-1197).
export const MOBILE_TEAM_LEVEL_RUNTIME_CAPABILITY = 'mobile.team-level.v1' as const
// Why: older hosts refuse game.ownerReplyToMember and game.ownerPost from a phone, so its Team thread is read-only (ORCA-1702).
export const MOBILE_TEAM_THREAD_RUNTIME_CAPABILITY = 'mobile.team-thread.v1' as const
// Why: an older host strips game.ownerPost's `to` and posts to the lead, so clients send an @mention there only with this (ORCA-1754).
export const GAME_TEAM_MENTIONS_RUNTIME_CAPABILITY = 'game.team-mentions.v1' as const
// Why: settings.update is strict, so an older host rejects agentTeamsPanel and statusColors (ORCA-1183).
export const MOBILE_AGENT_TEAMS_SETTINGS_RUNTIME_CAPABILITY =
  'mobile.agent-teams-settings.v1' as const
// Why apart from the v1 settings: a host with only v1 rejects agentTeamsNames, so the phone hides Names (ORCA-1304).
export const MOBILE_AGENT_TEAMS_NAMES_RUNTIME_CAPABILITY = 'mobile.agent-teams-names.v1' as const
// Why: an older host strips claudeAccountId/codexAccountId from session.tabs.createTerminal, so the phone hides its account choice (ORCA-1592).
export const MOBILE_NEW_TAB_ACCOUNT_RUNTIME_CAPABILITY = 'mobile.new-tab-account.v1' as const

// Why a literal: upstream's capability module pulls the agent-session tree into this widely
// imported file; protocol-version.test pins it to upstream's STRUCTURED_AGENT_SESSION_RUNTIME_CAPABILITY.
// Paired clients still get terminals: upstream's route also needs client-launch-mode, not advertised.
export const STRUCTURED_CHAT_RUNTIME_CAPABILITY = 'agent-session.structured.v1' as const
// Why: our create takes the first message, so upstream sends it inside create instead of a later send.
export const STRUCTURED_CHAT_CREATE_MESSAGE_RUNTIME_CAPABILITY =
  'agentSession.create.message.v1' as const
// Why: these let upstream's window save a chat's name on this host, compare-and-set when it knows the name it saw.
export const STRUCTURED_CHAT_RENAME_RUNTIME_CAPABILITY =
  'agent-session.structured.rename.v1' as const
export const STRUCTURED_CHAT_RENAME_EXPECTED_NAME_RUNTIME_CAPABILITY =
  'agent-session.rename.expected-name.v1' as const
// Why: an older host strips `screen` from terminal.read and answers with the tail alone, so the
// phone drives Claude's /model picker only where this is advertised (ORCA-1720).
export const TERMINAL_READ_SCREEN_RUNTIME_CAPABILITY = 'terminal.read-screen.v1' as const

export const RUNTIME_CAPABILITIES = [
  'runtime.status.compat.v1',
  STRUCTURED_CHAT_RUNTIME_CAPABILITY,
  STRUCTURED_CHAT_CREATE_MESSAGE_RUNTIME_CAPABILITY,
  STRUCTURED_CHAT_RENAME_RUNTIME_CAPABILITY,
  STRUCTURED_CHAT_RENAME_EXPECTED_NAME_RUNTIME_CAPABILITY,
  'runtime.environments.v1',
  REMOTE_RUNTIME_SHARED_CONTROL_CAPABILITY,
  ORCHESTRATION_FEDERATION_RUNTIME_CAPABILITY,
  ORCHESTRATION_FEDERATION_CONTROL_MAIL_RUNTIME_CAPABILITY,
  ORCHESTRATION_FEDERATION_LIFECYCLE_SETTLEMENT_RUNTIME_CAPABILITY,
  ORCHESTRATION_FEDERATION_MEMBER_REOPEN_RUNTIME_CAPABILITY,
  ORCHESTRATION_FEDERATION_FOLLOW_UP_RUNTIME_CAPABILITY,
  ORCHESTRATION_FEDERATION_FAILED_MEMBER_MAIL_RUNTIME_CAPABILITY,
  ORCHESTRATION_WORKER_LAUNCH_PREFERENCES_RUNTIME_CAPABILITY,
  ORCHESTRATION_WORKER_LAUNCH_CHOSEN_BY_RUNTIME_CAPABILITY,
  ORCHESTRATION_WORKER_SETUP_QUEUE_RUNTIME_CAPABILITY,
  ORCHESTRATION_FEDERATION_GAME_MEMBER_RUNTIME_CAPABILITY,
  ORCHESTRATION_FEDERATION_GAME_SCENE_RUNTIME_CAPABILITY,
  ORCHESTRATION_FEDERATION_GAME_EFFORT_PLAN_RUNTIME_CAPABILITY,
  ORCHESTRATION_FEDERATION_GAME_EFFORT_PLAN_PUSH_RUNTIME_CAPABILITY,
  ORCHESTRATION_FEDERATION_RELEASE_RUNTIME_CAPABILITY,
  ORCHESTRATION_FEDERATION_DETACH_RUNTIME_CAPABILITY,
  ORCHESTRATION_FEDERATION_STOP_ASLEEP_RUNTIME_CAPABILITY,
  ORCHESTRATION_FEDERATION_MEMBER_ACCOUNT_RUNTIME_CAPABILITY,
  ORCHESTRATION_FEDERATION_MEMBER_ACCOUNT_ALLOWED_RUNTIME_CAPABILITY,
  ORCHESTRATION_FEDERATION_MEMBER_ACCOUNT_READINGS_RUNTIME_CAPABILITY,
  ORCHESTRATION_FEDERATION_MEMBER_ACCOUNT_EXCLUDED_RUNTIME_CAPABILITY,
  GAME_MEMBER_MCP_SERVERS_RUNTIME_CAPABILITY,
  GAME_MEMBER_MCP_SERVERS_ALLOWED_RUNTIME_CAPABILITY,
  GAME_MEMBER_MCP_SERVERS_ACCOUNT_INPUTS_RUNTIME_CAPABILITY,
  GAME_MEMBER_MCP_GRANT_RUNTIME_CAPABILITY,
  GAME_MEMBER_PERMISSION_RUNTIME_CAPABILITY,
  ORCHESTRATION_WORKER_DONE_REVIEW_RUNTIME_CAPABILITY,
  ORCHESTRATION_CONTRACT_RUNTIME_CAPABILITY,
  BROWSER_SCREENCAST_RUNTIME_CAPABILITY,
  BROWSER_TAB_CREATE_KNOWN_ID_RUNTIME_CAPABILITY,
  'terminal.binary-stream.v1',
  'terminal.multiplex.v1',
  'workspace-ports.v1',
  'mobile.tasks.v1',
  MOBILE_TASKS_PLANE_RUNTIME_CAPABILITY,
  MOBILE_PLANE_BOARD_WRITES_RUNTIME_CAPABILITY,
  MOBILE_PLANE_BOARD_MEMBERS_RUNTIME_CAPABILITY,
  MOBILE_PLANE_BOARD_COMMENT_READS_RUNTIME_CAPABILITY,
  MOBILE_PLANE_BOARD_DATE_CLEARS_RUNTIME_CAPABILITY,
  MOBILE_PLANE_WORK_ITEM_DESCRIPTION_RUNTIME_CAPABILITY,
  MOBILE_PLANE_BOARD_COLUMNS_RUNTIME_CAPABILITY,
  PROJECT_HOST_SETUP_RUNTIME_CAPABILITY,
  TASK_SOURCE_CONTEXT_RUNTIME_CAPABILITY,
  WORKSPACE_RUN_CONTEXT_RUNTIME_CAPABILITY,
  WORKTREE_LINKED_WORK_ITEM_CONTEXT_RUNTIME_CAPABILITY,
  FOLDER_WORKSPACE_PATH_STATUS_RUNTIME_CAPABILITY,
  LINEAR_ISSUE_ATTRIBUTE_FILTER_RUNTIME_CAPABILITY,
  AI_VAULT_RUNTIME_CAPABILITY,
  AI_VAULT_SESSION_TITLES_RUNTIME_CAPABILITY,
  TERMINAL_QUERY_REPLY_INPUT_RUNTIME_CAPABILITY,
  TERMINAL_PAIRED_PARKING_RUNTIME_CAPABILITY,
  TERMINAL_QUICK_COMMANDS_RUNTIME_CAPABILITY,
  TERMINAL_WAKE_RUNTIME_CAPABILITY,
  WORKTREE_CREATE_IDEMPOTENCY_RUNTIME_CAPABILITY,
  TERMINAL_CREATE_IDEMPOTENCY_RUNTIME_CAPABILITY,
  SESSION_TAB_CLOSE_INTENT_RUNTIME_CAPABILITY,
  AGENT_SESSION_BOUNDARY_RUNTIME_CAPABILITY,
  REMOTE_SERVER_UPDATE_CAPABILITY,
  AGENT_SESSION_HOST_AUTHORITY_RUNTIME_CAPABILITY,
  AGENT_SESSION_OMP_RESUME_PATH_RUNTIME_CAPABILITY,
  FILE_MUTATION_OWNERSHIP_RUNTIME_CAPABILITY,
  WORKTREE_VISIBILITY_DEFAULTS_RUNTIME_CAPABILITY,
  WORKTREE_VISIBILITY_SOURCE_DEFAULTS_RUNTIME_CAPABILITY,
  ACCOUNT_IMPORT_RUNTIME_CAPABILITY,
  CLAUDE_LONG_LIVED_TOKEN_RUNTIME_CAPABILITY,
  CLAUDE_SETUP_TOKEN_RUNTIME_CAPABILITY,
  CLAUDE_TOKEN_ACCOUNT_RUNTIME_CAPABILITY,
  CODEX_RESET_CREDIT_RUNTIME_CAPABILITY,
  PAIRING_NETWORK_INTERFACES_RUNTIME_CAPABILITY,
  PAIRING_MOBILE_QR_RUNTIME_CAPABILITY,
  HOST_ACCOUNT_LOGIN_RUNTIME_CAPABILITY,
  HOST_ACCOUNT_REAUTH_RUNTIME_CAPABILITY,
  CUSTOM_ENDPOINT_EDIT_RUNTIME_CAPABILITY,
  GLOBAL_CONFIG_SYNC_RUNTIME_CAPABILITY,
  AUTOMATION_ACCOUNT_PIN_RUNTIME_CAPABILITY,
  MOBILE_PLUGIN_PANELS_RUNTIME_CAPABILITY,
  MOBILE_REMOTE_UPDATE_INSTALL_RUNTIME_CAPABILITY,
  MOBILE_TEAM_CONTROL_RUNTIME_CAPABILITY,
  MOBILE_TEAM_SCENE_RUNTIME_CAPABILITY,
  MOBILE_AGENT_TEAMS_SETTINGS_RUNTIME_CAPABILITY,
  MOBILE_AGENT_TEAMS_NAMES_RUNTIME_CAPABILITY,
  MOBILE_TEAM_LEVEL_RUNTIME_CAPABILITY,
  MOBILE_NEW_TAB_ACCOUNT_RUNTIME_CAPABILITY,
  TERMINAL_READ_SCREEN_RUNTIME_CAPABILITY,
  MOBILE_TEAM_THREAD_RUNTIME_CAPABILITY,
  GAME_TEAM_MENTIONS_RUNTIME_CAPABILITY
] as const

export type RuntimeCapability = (typeof RUNTIME_CAPABILITIES)[number] | (string & {})

// COMPAT(mobileProtocolAliases): added 2026-05-15 for mobile builds that
// still read desktop/mobile names; remove once mobile reads runtime names.
export const DESKTOP_PROTOCOL_VERSION = RUNTIME_PROTOCOL_VERSION
export const MIN_COMPATIBLE_MOBILE_VERSION = MIN_COMPATIBLE_RUNTIME_CLIENT_VERSION
