import type { CommandSpec } from '../args'
import { ACCOUNT_COMMAND_SPECS } from './account'
import { BROWSER_ADVANCED_COMMAND_SPECS } from './browser-advanced'
import { BROWSER_BASIC_COMMAND_SPECS } from './browser-basic'
import { AUTOMATION_COMMAND_SPECS } from './automations'
import { CORE_COMMAND_SPECS } from './core'
import { FILE_COMMAND_SPECS } from './file'
import { PROJECT_COMMAND_SPECS } from './project'
import { ORCHESTRATION_COMMAND_SPECS } from './orchestration'
import { COMPUTER_COMMAND_SPECS } from './computer'
import { ENVIRONMENT_COMMAND_SPECS } from './environment'
import { AGENT_HOOK_COMMAND_SPECS } from './agent-hooks'
import { DIAGNOSTICS_COMMAND_SPECS } from './diagnostics'
import { EMULATOR_COMMAND_SPECS } from './emulator'
import { MOBILE_COMMAND_SPECS } from './mobile'
import { INTROSPECTION_COMMAND_SPECS } from './introspection'
import { LINEAR_COMMAND_SPECS } from './linear'
import { PLANE_COMMAND_SPECS } from './plane'
import { VM_COMMAND_SPECS } from './vm'
import { SKILL_COMMAND_SPECS } from './skills'
import { SPEECH_COMMAND_SPECS } from './speech'
import { SONAR_COMMAND_SPECS } from './sonar'
import { ARTIFACT_COMMAND_SPECS } from './artifacts'
import { DASHBOARD_POPOUT_COMMAND_SPECS } from './dashboard-popout'
import { ORCHESTRATOR_GAME_COMMAND_SPECS } from './orchestrator-game'
import { ORCHESTRATOR_GAME_BOARD_COMMAND_SPECS } from './orchestrator-game-board'
import { ORCHESTRATOR_GAME_VIEW_COMMAND_SPECS } from './orchestrator-game-view'
import { ORCHESTRATOR_GAME_SCENE_THEME_COMMAND_SPECS } from './orchestrator-game-scene-theme'
import { ORCHESTRATOR_GAME_WATCH_COMMAND_SPECS } from './orchestrator-game-watch'
import { ORCHESTRATOR_GAME_REBIND_COMMAND_SPECS } from './orchestrator-game-rebind'
import { ORCHESTRATOR_GAME_REVIEW_COMMAND_SPECS } from './orchestrator-game-review'
import { ORCHESTRATOR_GAME_ADOPT_COMMAND_SPECS } from './orchestrator-game-adopt'
import { ORCHESTRATOR_GAME_RETIRE_LEAD_COMMAND_SPECS } from './orchestrator-game-retire-lead'
import { ORCHESTRATOR_GAME_ADOPT_HISTORY_COMMAND_SPECS } from './orchestrator-game-adopt-history'
import { ORCHESTRATOR_GAME_PLAN_COMMAND_SPECS } from './orchestrator-game-plan'
import { ORCHESTRATOR_GAME_STEER_COMMAND_SPECS } from './orchestrator-game-steer'
import { ORCHESTRATOR_GAME_HANDOFF_COMMAND_SPECS } from './orchestrator-game-handoff'
import { WORKTREE_PROCESSES_COMMAND_SPECS } from './worktree-processes'

export const COMMAND_SPECS: CommandSpec[] = [
  ...CORE_COMMAND_SPECS,
  ...WORKTREE_PROCESSES_COMMAND_SPECS,
  ...ARTIFACT_COMMAND_SPECS,
  ...DASHBOARD_POPOUT_COMMAND_SPECS,
  ...MOBILE_COMMAND_SPECS,
  ...ORCHESTRATOR_GAME_COMMAND_SPECS,
  ...ORCHESTRATOR_GAME_VIEW_COMMAND_SPECS,
  ...ORCHESTRATOR_GAME_SCENE_THEME_COMMAND_SPECS,
  ...ORCHESTRATOR_GAME_BOARD_COMMAND_SPECS,
  ...ORCHESTRATOR_GAME_WATCH_COMMAND_SPECS,
  ...ORCHESTRATOR_GAME_REBIND_COMMAND_SPECS,
  ...ORCHESTRATOR_GAME_REVIEW_COMMAND_SPECS,
  ...ORCHESTRATOR_GAME_ADOPT_COMMAND_SPECS,
  ...ORCHESTRATOR_GAME_RETIRE_LEAD_COMMAND_SPECS,
  ...ORCHESTRATOR_GAME_ADOPT_HISTORY_COMMAND_SPECS,
  ...ORCHESTRATOR_GAME_PLAN_COMMAND_SPECS,
  ...ORCHESTRATOR_GAME_STEER_COMMAND_SPECS,
  ...ORCHESTRATOR_GAME_HANDOFF_COMMAND_SPECS,
  ...ACCOUNT_COMMAND_SPECS,
  ...PROJECT_COMMAND_SPECS,
  ...FILE_COMMAND_SPECS,
  ...AUTOMATION_COMMAND_SPECS,
  ...BROWSER_BASIC_COMMAND_SPECS,
  ...BROWSER_ADVANCED_COMMAND_SPECS,
  ...ORCHESTRATION_COMMAND_SPECS,
  ...COMPUTER_COMMAND_SPECS,
  ...AGENT_HOOK_COMMAND_SPECS,
  ...DIAGNOSTICS_COMMAND_SPECS,
  ...INTROSPECTION_COMMAND_SPECS,
  ...ENVIRONMENT_COMMAND_SPECS,
  ...LINEAR_COMMAND_SPECS,
  ...PLANE_COMMAND_SPECS,
  ...VM_COMMAND_SPECS,
  ...SONAR_COMMAND_SPECS,
  ...EMULATOR_COMMAND_SPECS,
  ...SKILL_COMMAND_SPECS,
  ...SPEECH_COMMAND_SPECS
]
