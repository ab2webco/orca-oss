import { readWorktreeOrcaYaml } from '../worktree-orca-yaml'
import {
  gameFleetOf,
  liveLinkedItemOf,
  settle,
  withIdleLeader,
  type ReadLinkedStatus
} from './orchestrator-game-fleet'
import { readSceneFileOrCarried } from './orchestrator-game-scene-file-read'
import { trackerWorkItemOf } from './orchestrator-game-lead-work-item'
import type { OrchestratorGameStateInput } from './orchestrator-game-state-input'
import type { GameSourceHealth } from './orchestrator-game-slow-sources'
import {
  DEFAULT_ORCHESTRATOR_GAME_CONFIG,
  resolveOrchestratorGameConfig,
  resolveOrchestratorGameIntegrations,
  resolveOrchestratorGameRewardWeights
} from '../../shared/orchestrator-game-config'
import { resolveOrchestratorGamePanel } from '../../shared/orchestrator-game-panel-layers'
import { resolveStatusColors } from '../../shared/status-colors'
import { gamePanelPublishedOf } from '../../shared/orchestrator-game-panel'
import { gameLeadOverPairedHostsOf } from './orchestrator-game-paired-hosts'
import { builtInGameActivityRules, gameActivityOf } from '../../shared/orchestrator-game-activity'
import { compileGameActivityRule } from '../../shared/orchestrator-game-integrations'
import { gameActionsOf, renderGameWorkPrompt } from '../../shared/orchestrator-game-actions'
import {
  gameReviewsActionOf,
  gameStateActionsOf
} from '../../shared/orchestrator-game-lead-actions'
import {
  activityGameLinksOf,
  gameLinksOf,
  projectGameLinksOf
} from '../../shared/orchestrator-game-links'
import { GAME_LEAD_DEFAULT_NAME } from '../../shared/orchestrator-game-lead'
import {
  orchestratorGameScenePublishedOf,
  orchestratorGameScenesOf
} from '../../shared/orchestrator-game-scene'
import { desktopGameTimezoneOf } from '../../shared/orchestrator-game-render'
import { shownOrchestratorGameTerminalOf } from '../../shared/orchestrator-game-view'
import { orchestratorGameLocaleOf } from '../claude/orchestrator-game-launch'
import {
  gameReviewOf,
  type GameActivity,
  type GameStaleSource,
  type OrchestratorGameState
} from '../../shared/orchestrator-game-state'
import { settleGameStop } from '../../shared/orchestrator-game-stop-state'
import { sceneThemeWarningsOf } from '../../shared/orchestrator-game-scene-theme'

export async function buildOrchestratorGameState(
  input: OrchestratorGameStateInput
): Promise<OrchestratorGameState> {
  const project = input.worktree
    ? await readWorktreeOrcaYaml(input.worktree.path, input.worktree.connectionId)
    : null
  const layers = {
    global: input.settings?.orchestratorGame,
    project: project?.orchestratorGame,
    local: input.worktree?.repoId
      ? input.settings?.orchestratorGameProjects?.[input.worktree.repoId]
      : undefined
  }
  const resolved = resolveOrchestratorGameConfig(layers)
  const isMember = Boolean(input.callerParentPaneKey) || input.callerRole === 'member'
  const integrations = resolveOrchestratorGameIntegrations(layers)
  // Why not for a member: every member pane polls this, and its band takes the ticket from its own name.
  const tracker = resolved.config.tracker && input.worktree !== null && !isMember
  const readScenes = input.readScenes
  const {
    readStop,
    readInboxes,
    readLeadElsewhere,
    readOpenOwnerQuestions,
    readGitHubBudget,
    readMetrics
  } = input
  const timezone = desktopGameTimezoneOf(resolved.config.timezone)
  const leadOnly = <T>(read: (() => Promise<T>) | undefined): Promise<T | null> =>
    read && !isMember ? settle(read) : Promise.resolve(null)
  const slow = input.slowSources?.begin()
  const worktreeKey = input.worktree?.id ?? ''
  const slowly = <T>(
    source: GameStaleSource,
    key: string,
    read: () => Promise<T | null>,
    healthOf?: () => GameSourceHealth
  ) => (slow ? slow.read(source, key, read, healthOf) : settle(read))
  const { readLinkedStatus: readStatus, readMemberWork: readWork } = input
  const statusAs = (source: GameStaleSource): ReadLinkedStatus | undefined =>
    readStatus &&
    ((linked) => slowly(source, `linked:${JSON.stringify(linked)}`, () => readStatus(linked)))
  const readLinkedStatus = statusAs('workItem')
  const readMemberWork =
    readWork && ((id: string) => slowly('members', `member:${id}`, () => readWork(id)))
  const [
    review,
    plane,
    linear,
    sceneSources,
    sceneFile,
    stop,
    inboxes,
    leadElsewhere,
    suggested,
    openOwnerQuestions,
    githubBudget,
    merges,
    metrics,
    arcade,
    teamXp,
    duplicateLead
  ] = await Promise.all([
    input.worktree
      ? slowly('review', `review:${worktreeKey}`, input.readReview, input.readReviewHealth)
      : null,
    tracker ? slowly('workItem', `plane:${worktreeKey}`, input.readPlane) : null,
    tracker ? slowly('workItem', `linear:${worktreeKey}`, input.readLinear) : null,
    readScenes ? settle(readScenes) : Promise.resolve(null),
    readSceneFileOrCarried(resolved, input.worktree, input.readCarriedScene),
    readStop ? settleGameStop(readStop) : Promise.resolve(null),
    leadOnly(readInboxes),
    readLeadElsewhere ? settle(readLeadElsewhere) : Promise.resolve(null),
    input.suggestedView ? settle(input.suggestedView) : Promise.resolve(null),
    leadOnly(readOpenOwnerQuestions),
    readGitHubBudget ? settle(readGitHubBudget) : Promise.resolve(null),
    leadOnly(input.readMerges),
    leadOnly(readMetrics && (() => readMetrics(timezone))),
    leadOnly(input.readArcade),
    leadOnly(input.readTeamXp),
    leadOnly(input.readDuplicateLead)
  ])
  const scenes = orchestratorGameScenesOf(sceneSources ?? [])
  const config = {
    ...resolved.config,
    ...shownOrchestratorGameTerminalOf(resolved.config),
    ...(sceneFile?.scene
      ? { scene: sceneFile.scene.id }
      : sceneFile?.warning === undefined
        ? {}
        : { scene: DEFAULT_ORCHESTRATOR_GAME_CONFIG.scene }),
    timezone,
    ...(resolved.sceneTheme === null ? {} : { sceneTheme: resolved.sceneTheme })
  }
  const workItem =
    trackerWorkItemOf(plane, linear) ??
    (tracker ? await liveLinkedItemOf(input.worktree?.linkedWorkItem, readLinkedStatus) : null)
  const gameReview = gameReviewOf(review)
  const readProjectWork = input.readProjectWork
  // Why `tracker`: it is already off for a member, whose band shows no project work.
  const projectWork =
    tracker && readProjectWork
      ? await slowly('project', `project:${worktreeKey}`, () =>
          readProjectWork({ todo: integrations.todo, workItem })
        )
      : null
  const placeholders = {
    'workItem.identifier': workItem?.identifier,
    'workItem.provider': workItem?.provider,
    branch: input.worktree?.branch,
    'review.number': gameReview ? String(gameReview.number) : undefined
  }
  const projectLinks = projectGameLinksOf(integrations.links, placeholders)
  const role = isMember ? 'member' : 'lead'
  const placed = await gameLeadOverPairedHostsOf(layers, input, role)
  const actions = gameStateActionsOf({
    role,
    lead: placed.lead,
    project: gameActionsOf(integrations.actions, placeholders),
    orca: integrations.orcaActions
  })
  const workPrompt = integrations.todo === 'off' ? undefined : integrations.todo?.workPrompt
  const listActions = gameReviewsActionOf(actions, integrations.reviews.action)
  const todo = projectWork?.todo ?? null
  const projectState = projectWork && {
    reviews: projectWork.reviews && { ...projectWork.reviews, ...listActions.reviews },
    todo: todo && {
      ...todo,
      items: todo.items.map((one) => ({ ...one, prompt: renderGameWorkPrompt(workPrompt, one) }))
    },
    ...(projectWork.queue ? { queue: projectWork.queue } : {})
  }
  // Why: project rules first, so a repo can override what Orca's own integrations would link.
  const rules = [
    ...integrations.activity.flatMap((rule) => compileGameActivityRule(rule) ?? []),
    ...builtInGameActivityRules({ workItem, review: gameReview })
  ]
  const activityOf = (paneKey: string): GameActivity | null => {
    const found = input.mcpCallsOf ? gameActivityOf(input.mcpCallsOf(paneKey), rules) : null
    return input.activityMemory ? input.activityMemory.recall(paneKey, found) : found
  }
  const fleet = await gameFleetOf({
    agents: input.agents,
    members: input.members ?? [],
    found: isMember ? [] : input.found,
    leaderPaneKey: input.leaderPaneKey,
    teamHandles: input.teamHandles,
    terminalHandleOf: input.terminalHandleOf,
    activityOf,
    readMemberWork,
    readLinkedStatus: statusAs('members'),
    accountOf: input.accountOf,
    globalLoginOf: input.globalLoginOf,
    limitOf: input.limitOf,
    screenStateOf: input.screenStateOf,
    advisorOf: input.advisorOf,
    stewardOf: input.stewardOf,
    launchOf: input.launchOf,
    leadSessionModelOf: input.leadSessionModelOf,
    reportClaimsOf: input.reportClaimsOf,
    subagentsOf: input.subagentsOf,
    asleepHandleOf: input.asleepHandleOf,
    leadWorktreeId: input.worktree?.id ?? null
  })
  const agents =
    isMember || !input.leaderUnreported
      ? fleet
      : withIdleLeader(fleet, input.leaderPaneKey, input.terminalHandleOf)
  const leaderActivity = input.leaderPaneKey ? activityOf(input.leaderPaneKey) : null
  // Why its own field: an account on the lead's agent row would change the cards older clients draw.
  const leaderRow = input.agents.find((one) => one.paneKey === input.leaderPaneKey)
  const leadAccount =
    !isMember && input.leaderPaneKey && input.accountOf
      ? input.accountOf({
          paneKey: input.leaderPaneKey,
          agentType: leaderRow?.agentType ?? null,
          worktreeId: input.worktree?.id ?? null
        })
      : null
  // Why the lead's alone: another pane of the project would read its own count as the lead's.
  const leadCompactions =
    !isMember && !leadElsewhere && input.leaderPaneKey && input.leadCompactionsOf
      ? { leadCompactions: input.leadCompactionsOf(input.leaderPaneKey) }
      : {}
  const sceneList = (sceneFile?.scene ? [sceneFile.scene, ...scenes.scenes] : scenes.scenes).map(
    orchestratorGameScenePublishedOf
  )
  const locale = orchestratorGameLocaleOf(input.settings?.uiLanguage, input.systemLocale ?? '')
  // Why: a heading names the lead as its Team card does (ORCA-1140), and neither takes a roster name (ORCA-1304).
  const leadName = placed.lead.label ?? GAME_LEAD_DEFAULT_NAME
  const staleSources = slow?.stale() ?? []
  return {
    config,
    // Why: a hidden game's mode comes from the layer that hid it, not the one that chose the view.
    sources: config.show ? resolved.sources : { ...resolved.sources, mode: resolved.sources.show },
    // Why the scene file first: the mod's note shows only the first warning, and this one changes the art.
    warnings: [
      ...(sceneFile?.warning === undefined ? [] : [sceneFile.warning]),
      ...(sceneFile?.notes ?? []),
      ...(stop?.warning ? [stop.warning] : []),
      ...(project?.orchestratorGameWarnings ?? []),
      ...resolved.warnings,
      ...sceneThemeWarningsOf(resolved.sceneTheme, config.scene, sceneList),
      ...scenes.warnings,
      ...listActions.warnings
    ],
    ...(staleSources.length > 0 ? { staleSources } : {}),
    worktree: input.worktree
      ? {
          id: input.worktree.id,
          path: input.worktree.path,
          branch: input.worktree.branch,
          displayName: input.worktree.displayName,
          ...(input.worktree.folder ? { folder: true as const } : {})
        }
      : null,
    agents,
    ...placed,
    rewardWeights: resolveOrchestratorGameRewardWeights(layers),
    panel: gamePanelPublishedOf(resolveOrchestratorGamePanel(layers)),
    role,
    viewScopes: input.worktree?.repoId ? ['project', 'global'] : ['global'],
    ...(suggested ? { suggestedView: suggested } : {}),
    ...(leadElsewhere ? { leadElsewhere: { handle: leadElsewhere } } : {}),
    ...(duplicateLead ? { duplicateLead } : {}),
    ...(leadAccount ? { leadAccount } : {}),
    ...leadCompactions,
    review: gameReview,
    workItem,
    extensions: { scenes: sceneList },
    links: gameLinksOf({
      review: gameReview,
      workItem,
      extra: [...projectLinks, ...activityGameLinksOf(agents)]
    }),
    ...(leaderActivity ? { activity: leaderActivity } : {}),
    ...(stop ? { stopped: stop.stopped } : {}),
    ...(inboxes ? { inboxes } : {}),
    ...(openOwnerQuestions === null ? {} : { openOwnerQuestions }),
    ...(projectState ? { project: projectState } : {}),
    ...(githubBudget ? { githubBudget } : {}),
    ...(merges ? { merges } : {}),
    ...(arcade ? { arcade } : {}),
    ...(teamXp ? { teamXp } : {}),
    ...(metrics ? { metrics } : {}),
    ...(actions.length > 0 ? { actions } : {}),
    locale,
    ...(leadName ? { leadName } : {}),
    ...(input.appearance ? { appearance: input.appearance } : {}),
    statusColors: resolveStatusColors(input.settings?.statusColors)
  }
}
