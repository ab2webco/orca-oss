import type { HandlerGroup } from './handler-group-manifest'

/** The Agent Teams game's `orca game …` commands, one group per handler module. */
export const ORCHESTRATOR_GAME_HANDLER_GROUPS: readonly HandlerGroup[] = [
  {
    name: 'orchestrator-game',
    keys: ['game state', 'game lead', 'game open-link'],
    load: async () => (await import('./handlers/orchestrator-game.js')).ORCHESTRATOR_GAME_HANDLERS
  },
  {
    name: 'orchestrator-game-launch',
    keys: ['game launch'],
    load: async () =>
      (await import('./handlers/orchestrator-game-launch.js')).ORCHESTRATOR_GAME_LAUNCH_HANDLERS
  },
  {
    name: 'orchestrator-game-codex-review',
    keys: ['game review'],
    load: async () =>
      (await import('./handlers/orchestrator-game-codex-review.js'))
        .ORCHESTRATOR_GAME_REVIEW_WITH_CODEX_HANDLERS
  },
  {
    name: 'orchestrator-game-red-check',
    keys: ['game red-check'],
    load: async () =>
      (await import('./handlers/orchestrator-game-red-check.js'))
        .ORCHESTRATOR_GAME_RED_CHECK_HANDLERS
  },
  {
    name: 'orchestrator-game-triage',
    keys: ['game triage'],
    load: async () =>
      (await import('./handlers/orchestrator-game-triage.js')).ORCHESTRATOR_GAME_TRIAGE_HANDLERS
  },
  {
    name: 'orchestrator-game-fleet',
    keys: ['game fleet', 'game wave', 'game sweep', 'game push', 'game stop'],
    load: async () =>
      (await import('./handlers/orchestrator-game-fleet.js')).ORCHESTRATOR_GAME_FLEET_HANDLERS
  },
  {
    name: 'orchestrator-game-steer',
    keys: ['game say', 'game interrupt', 'game model'],
    load: async () =>
      (await import('./handlers/orchestrator-game-steer.js')).ORCHESTRATOR_GAME_STEER_HANDLERS
  },
  {
    name: 'orchestrator-game-pr-cap-check',
    keys: ['game pr-cap-check'],
    load: async () =>
      (await import('./handlers/orchestrator-game-pr-cap-check.js'))
        .ORCHESTRATOR_GAME_PR_CAP_HANDLERS
  },
  {
    name: 'orchestrator-game-watch',
    keys: ['game watch'],
    load: async () =>
      (await import('./handlers/orchestrator-game-watch.js')).ORCHESTRATOR_GAME_WATCH_HANDLERS
  },
  {
    name: 'orchestrator-game-settle',
    keys: ['game settle'],
    load: async () =>
      (await import('./handlers/orchestrator-game-settle.js')).ORCHESTRATOR_GAME_SETTLE_HANDLERS
  },
  {
    name: 'orchestrator-game-view',
    keys: ['game view', 'game hide-tab'],
    load: async () =>
      (await import('./handlers/orchestrator-game-view.js')).ORCHESTRATOR_GAME_VIEW_HANDLERS
  },
  {
    name: 'orchestrator-game-move',
    keys: ['game move'],
    load: async () =>
      (await import('./handlers/orchestrator-game-move.js')).ORCHESTRATOR_GAME_MOVE_HANDLERS
  },
  {
    name: 'orchestrator-game-rebind',
    keys: ['game rebind'],
    load: async () =>
      (await import('./handlers/orchestrator-game-rebind.js')).ORCHESTRATOR_GAME_REBIND_HANDLERS
  },
  {
    name: 'orchestrator-game-adopt',
    keys: ['game adopt'],
    load: async () =>
      (await import('./handlers/orchestrator-game-adopt.js')).ORCHESTRATOR_GAME_ADOPT_HANDLERS
  },
  {
    name: 'orchestrator-game-adopt-history',
    keys: ['game adopt-history'],
    load: async () =>
      (await import('./handlers/orchestrator-game-adopt-history.js'))
        .ORCHESTRATOR_GAME_ADOPT_HISTORY_HANDLERS
  },
  {
    name: 'orchestrator-game-drop',
    keys: ['game drop'],
    load: async () =>
      (await import('./handlers/orchestrator-game-drop.js')).ORCHESTRATOR_GAME_DROP_HANDLERS
  },
  {
    name: 'orchestrator-game-cancel-launch',
    keys: ['game cancel-launch'],
    load: async () =>
      (await import('./handlers/orchestrator-game-cancel-launch.js'))
        .ORCHESTRATOR_GAME_CANCEL_LAUNCH_HANDLERS
  },
  {
    name: 'orchestrator-game-remove',
    keys: ['game remove'],
    load: async () =>
      (await import('./handlers/orchestrator-game-remove.js')).ORCHESTRATOR_GAME_REMOVE_HANDLERS
  },
  {
    name: 'orchestrator-game-accounts',
    keys: ['game accounts'],
    load: async () =>
      (await import('./handlers/orchestrator-game-accounts.js')).ORCHESTRATOR_GAME_ACCOUNTS_HANDLERS
  },
  {
    name: 'orchestrator-game-member',
    keys: ['game member'],
    load: async () =>
      (await import('./handlers/orchestrator-game-member.js')).ORCHESTRATOR_GAME_MEMBER_HANDLERS
  },
  {
    name: 'orchestrator-game-plan',
    keys: ['game plan', 'game steward-log'],
    load: async () =>
      (await import('./handlers/orchestrator-game-plan.js')).ORCHESTRATOR_GAME_PLAN_HANDLERS
  },
  {
    name: 'orchestrator-game-steward-report',
    keys: ['game steward-report'],
    load: async () =>
      (await import('./handlers/orchestrator-game-steward-report.js'))
        .ORCHESTRATOR_GAME_STEWARD_REPORT_HANDLERS
  },
  {
    name: 'orchestrator-game-history',
    keys: ['game history'],
    load: async () =>
      (await import('./handlers/orchestrator-game-history.js')).ORCHESTRATOR_GAME_HISTORY_HANDLERS
  },
  {
    name: 'orchestrator-game-metrics',
    keys: ['game metrics'],
    load: async () =>
      (await import('./handlers/orchestrator-game-metrics.js')).ORCHESTRATOR_GAME_METRICS_HANDLERS
  },
  {
    name: 'orchestrator-game-events',
    keys: ['game events', 'game event'],
    load: async () =>
      (await import('./handlers/orchestrator-game-events.js')).ORCHESTRATOR_GAME_EVENT_HANDLERS
  },
  {
    name: 'orchestrator-game-hold',
    keys: ['game resume'],
    load: async () =>
      (await import('./handlers/orchestrator-game-hold.js')).ORCHESTRATOR_GAME_HOLD_HANDLERS
  },
  {
    name: 'orchestrator-game-resume-members',
    keys: ['game resume-members'],
    load: async () =>
      (await import('./handlers/orchestrator-game-resume-members.js'))
        .ORCHESTRATOR_GAME_RESUME_MEMBERS_HANDLERS
  },
  {
    name: 'orchestrator-game-arcade-credits',
    keys: ['game arcade'],
    load: async () =>
      (await import('./handlers/orchestrator-game-arcade-credits.js'))
        .ORCHESTRATOR_GAME_ARCADE_CREDIT_HANDLERS
  },
  {
    name: 'orchestrator-game-team-xp',
    keys: ['game xp'],
    load: async () =>
      (await import('./handlers/orchestrator-game-team-xp.js')).ORCHESTRATOR_GAME_TEAM_XP_HANDLERS
  },
  {
    name: 'orchestrator-game-inbox',
    keys: ['game inbox'],
    load: async () =>
      (await import('./handlers/orchestrator-game-inbox.js')).ORCHESTRATOR_GAME_INBOX_HANDLERS
  },
  {
    name: 'orchestrator-game-owner-questions',
    keys: [
      'game ask-owner',
      'game owner-questions',
      'game owner-question',
      'game answer-owner',
      'game withdraw-owner'
    ],
    load: async () =>
      (await import('./handlers/orchestrator-game-owner-questions.js'))
        .ORCHESTRATOR_GAME_OWNER_QUESTION_HANDLERS
  },
  {
    name: 'orchestrator-game-decisions',
    keys: ['game decision add', 'game decision list', 'game decision done'],
    load: async () =>
      (await import('./handlers/orchestrator-game-decisions.js'))
        .ORCHESTRATOR_GAME_DECISION_HANDLERS
  },
  {
    name: 'orchestrator-game-retire-lead',
    keys: ['game retire-lead'],
    load: async () =>
      (await import('./handlers/orchestrator-game-retire-lead.js'))
        .ORCHESTRATOR_GAME_RETIRE_LEAD_HANDLERS
  },
  {
    name: 'orchestrator-game-handoff',
    keys: ['game handoff'],
    load: async () =>
      (await import('./handlers/orchestrator-game-handoff.js')).ORCHESTRATOR_GAME_HANDOFF_HANDLERS
  },
  {
    name: 'orchestrator-game-rotate-lead',
    keys: ['game rotate-lead'],
    load: async () =>
      (await import('./handlers/orchestrator-game-rotate-lead.js'))
        .ORCHESTRATOR_GAME_ROTATE_LEAD_HANDLERS
  },
  {
    name: 'orchestrator-game-leads',
    keys: ['game leads'],
    load: async () =>
      (await import('./handlers/orchestrator-game-leads.js')).ORCHESTRATOR_GAME_LEADS_HANDLERS
  },
  {
    name: 'orchestrator-game-scenes',
    keys: ['game scene new', 'game scene validate', 'game scene list'],
    load: async () =>
      (await import('./handlers/orchestrator-game-scenes.js')).ORCHESTRATOR_GAME_SCENE_HANDLERS
  },
  {
    name: 'orchestrator-game-scene-theme',
    keys: ['game scene theme'],
    load: async () =>
      (await import('./handlers/orchestrator-game-scene-theme.js'))
        .ORCHESTRATOR_GAME_SCENE_THEME_HANDLERS
  },
  {
    name: 'orchestrator-game-arcade',
    keys: ['game game validate'],
    load: async () =>
      (await import('./handlers/orchestrator-game-arcade.js')).ORCHESTRATOR_GAME_ARCADE_HANDLERS
  }
]
