import type { RpcAnyMethod } from '../core'
import { STATUS_METHODS } from './status'
import { AI_VAULT_METHODS } from './ai-vault'
import { AUTOMATION_METHODS } from './automations'
import { REPO_METHODS } from './repo'
import { WORKTREE_METHODS } from './worktree'
import { TERMINAL_METHODS } from './terminal'
import { TERMINAL_ORPHAN_METHODS } from './terminal-orphan'
import { BROWSER_CORE_METHODS } from './browser-core'
import { BROWSER_EXTRA_METHODS } from './browser-extras'
import { BROWSER_SCREENCAST_METHODS } from './browser-screencast'
import { ORCHESTRATION_METHODS } from './orchestration'
import { NOTIFICATION_METHODS } from './notifications'
import { STATS_METHODS } from './stats'
import { DIAGNOSTICS_METHODS } from './diagnostics'
import { ACCOUNT_METHODS } from './accounts'
import { CLAUDE_LONG_LIVED_TOKEN_METHODS } from './accounts-long-lived-token'
import { PREFLIGHT_METHODS } from './preflight'
import { COMPUTER_METHODS } from './computer'
import { SESSION_TAB_METHODS } from './session-tabs'
import { NATIVE_CHAT_METHODS } from './native-chat'
import { agentSessionRpcMethods } from '../../../agent-session-adapter/agent-session-rpc-methods'
import { FILE_METHODS } from './files'
import { GIT_METHODS } from './git'
import { GITHUB_METHODS } from './github'
import { GITLAB_METHODS } from './gitlab'
import { HOSTED_REVIEW_METHODS } from './hosted-review'
import { LINEAR_METHODS } from './linear'
import { LINEAR_AGENT_ACCESS_METHODS } from './linear-agent-access'
import { JIRA_METHODS } from './jira'
import { PLANE_METHODS } from './plane'
import { SSH_METHODS } from './ssh'
import { SPEECH_METHODS } from './speech'
import { CLIENT_UI_METHODS } from './client-ui'
import { CLIENT_EVENT_METHODS } from './client-events'
import { EVENT_METHODS } from './events'
import { WORKSPACE_PORT_METHODS } from './workspace-ports'
import { PLUGIN_METHODS } from './plugins'
import { SKILL_METHODS } from './skills'
import { CLIPBOARD_METHODS } from './clipboard'
import { HOST_CAPABILITY_METHODS } from './host-capabilities'
import { EMULATOR_METHODS } from './emulator'
import { PAIRING_METHODS } from './pairing'
import { UPDATER_METHODS } from './updater'
import { AGENT_SESSION_METHODS } from './agent-session'
import { ARTIFACT_METHODS } from './artifacts'
import { DASHBOARD_POPOUT_METHODS } from './dashboard-popout'
import { ORCHESTRATOR_GAME_METHODS } from './orchestrator-game'
import { ORCHESTRATOR_GAME_SCENE_THEME_METHODS } from './orchestrator-game-scene-theme'
import { ORCHESTRATOR_GAME_QUEUE_DEPARTURE_METHODS } from './orchestrator-game-queue-departure'
import { ORCHESTRATOR_GAME_PR_CAP_METHODS } from './orchestrator-game-pr-cap'
import { ORCHESTRATOR_GAME_MEMBER_BRANCHES_METHODS } from './orchestrator-game-member-branches'
import { ORCHESTRATOR_GAME_SCENE_ART_METHODS } from './orchestrator-game-scene-art'
import { ORCHESTRATOR_GAME_BOARD_METHODS } from './orchestrator-game-board'
import { ORCHESTRATOR_GAME_INBOX_SETTLE_METHODS } from './orchestrator-game-inbox-settle'
import { ORCHESTRATOR_GAME_OWNER_POST_METHODS } from './orchestrator-game-owner-post'
import { ORCHESTRATOR_GAME_INBOX_THREADS_METHODS } from './orchestrator-game-inbox-threads'
import { ORCHESTRATOR_GAME_OWNER_WITHDRAW_METHODS } from './orchestrator-game-owner-withdraw'
import { ORCHESTRATOR_GAME_LAUNCH_CANCEL_METHODS } from './orchestrator-game-launch-cancel'
import { ORCHESTRATOR_GAME_LEADS_METHODS } from './orchestrator-game-leads'
import { ORCHESTRATOR_GAME_LEAD_RETIRE_METHODS } from './orchestrator-game-lead-retire'
import { ORCHESTRATOR_GAME_PANE_ADVISORS_METHODS } from './orchestrator-game-pane-advisors'
import { ORCHESTRATOR_GAME_PANE_ACCOUNTS_METHODS } from './orchestrator-game-pane-accounts'
import { ORCHESTRATOR_GAME_MEMBER_MCP_METHODS } from './orchestrator-game-member-mcp'
import { ORCHESTRATOR_GAME_MEMBER_REPO_SCOPE_METHODS } from './orchestrator-game-member-repo-scope'
import { ORCHESTRATOR_GAME_REVIEW_START_METHODS } from './orchestrator-game-review-start'
import { ORCHESTRATOR_GAME_RED_CHECK_METHODS } from './orchestrator-game-red-check'
import { ORCHESTRATOR_GAME_LEAD_WATCH_METHODS } from './orchestrator-game-lead-watch'
import { ORCHESTRATOR_GAME_EFFORT_PLAN_METHODS } from './orchestrator-game-effort-plan'
import { ORCHESTRATOR_GAME_MEMBER_MCP_GRANT_METHODS } from './orchestrator-game-member-mcp-grant'
import { ORCHESTRATOR_GAME_STEWARD_LOG_METHODS } from './orchestrator-game-steward-log'
import { ORCHESTRATOR_GAME_DECISION_METHODS } from './orchestrator-game-decisions'
import { ORCHESTRATOR_GAME_HANDOFF_METHODS } from './orchestrator-game-handoff'
import { AGENT_CLI_UPDATE_METHODS } from './host-management/agent-cli-update'

// Why: a flat manifest keeps registration order explicit and provides one
// grep-point for "what methods does the RPC server expose?" — useful when
// auditing the security boundary or wiring new CLI commands.
export const ALL_RPC_METHODS: readonly RpcAnyMethod[] = [
  ...STATUS_METHODS,
  ...AGENT_CLI_UPDATE_METHODS,
  ...AI_VAULT_METHODS,
  ...ARTIFACT_METHODS,
  ...DASHBOARD_POPOUT_METHODS,
  ...ORCHESTRATOR_GAME_METHODS,
  ...ORCHESTRATOR_GAME_SCENE_THEME_METHODS,
  ...ORCHESTRATOR_GAME_QUEUE_DEPARTURE_METHODS,
  ...ORCHESTRATOR_GAME_PR_CAP_METHODS,
  ...ORCHESTRATOR_GAME_MEMBER_BRANCHES_METHODS,
  ...ORCHESTRATOR_GAME_SCENE_ART_METHODS,
  ...ORCHESTRATOR_GAME_BOARD_METHODS,
  ...ORCHESTRATOR_GAME_INBOX_SETTLE_METHODS,
  ...ORCHESTRATOR_GAME_OWNER_POST_METHODS,
  ...ORCHESTRATOR_GAME_INBOX_THREADS_METHODS,
  ...ORCHESTRATOR_GAME_OWNER_WITHDRAW_METHODS,
  ...ORCHESTRATOR_GAME_LAUNCH_CANCEL_METHODS,
  ...ORCHESTRATOR_GAME_LEADS_METHODS,
  ...ORCHESTRATOR_GAME_LEAD_RETIRE_METHODS,
  ...ORCHESTRATOR_GAME_PANE_ADVISORS_METHODS,
  ...ORCHESTRATOR_GAME_PANE_ACCOUNTS_METHODS,
  ...ORCHESTRATOR_GAME_MEMBER_MCP_METHODS,
  ...ORCHESTRATOR_GAME_MEMBER_REPO_SCOPE_METHODS,
  ...ORCHESTRATOR_GAME_REVIEW_START_METHODS,
  ...ORCHESTRATOR_GAME_RED_CHECK_METHODS,
  ...ORCHESTRATOR_GAME_LEAD_WATCH_METHODS,
  ...ORCHESTRATOR_GAME_EFFORT_PLAN_METHODS,
  ...ORCHESTRATOR_GAME_MEMBER_MCP_GRANT_METHODS,
  ...ORCHESTRATOR_GAME_STEWARD_LOG_METHODS,
  ...ORCHESTRATOR_GAME_DECISION_METHODS,
  ...ORCHESTRATOR_GAME_HANDOFF_METHODS,
  ...AUTOMATION_METHODS,
  ...REPO_METHODS,
  ...WORKTREE_METHODS,
  ...AGENT_SESSION_METHODS,
  ...TERMINAL_METHODS,
  ...TERMINAL_ORPHAN_METHODS,
  ...BROWSER_CORE_METHODS,
  ...BROWSER_SCREENCAST_METHODS,
  ...BROWSER_EXTRA_METHODS,
  ...ORCHESTRATION_METHODS,
  ...NOTIFICATION_METHODS,
  ...STATS_METHODS,
  ...DIAGNOSTICS_METHODS,
  ...ACCOUNT_METHODS,
  ...CLAUDE_LONG_LIVED_TOKEN_METHODS,
  ...PREFLIGHT_METHODS,
  ...COMPUTER_METHODS,
  ...SESSION_TAB_METHODS,
  ...NATIVE_CHAT_METHODS,
  ...agentSessionRpcMethods(),
  ...FILE_METHODS,
  ...GIT_METHODS,
  ...GITHUB_METHODS,
  ...GITLAB_METHODS,
  ...HOSTED_REVIEW_METHODS,
  ...LINEAR_METHODS,
  ...LINEAR_AGENT_ACCESS_METHODS,
  ...JIRA_METHODS,
  ...PLANE_METHODS,
  ...SSH_METHODS,
  ...SPEECH_METHODS,
  ...WORKSPACE_PORT_METHODS,
  ...PLUGIN_METHODS,
  ...SKILL_METHODS,
  ...CLIPBOARD_METHODS,
  ...HOST_CAPABILITY_METHODS,
  ...CLIENT_EVENT_METHODS,
  ...EVENT_METHODS,
  ...CLIENT_UI_METHODS,
  ...EMULATOR_METHODS,
  ...PAIRING_METHODS,
  ...UPDATER_METHODS
]
