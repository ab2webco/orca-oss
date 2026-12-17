import type { CommandHandler } from '../dispatch'
import { printResult } from '../format'
import { RuntimeClientError } from '../runtime-client'
import { isDevCliInvocation, resolveCoordinatorTerminalHandle } from './orchestration'
import { gamePausedRefusalOf } from './orchestrator-game-paused-refusal'
import { gameFleetReportOf } from '../../shared/orchestrator-game-fleet-verbs'
import { gameHostRefusalOf } from '../../shared/orchestrator-game-host-load'
import { openPrCapRefusalOf } from '../../shared/orchestrator-game-open-prs'
import { DEFAULT_GAME_LEAD, renderGameLaunchPrompt } from '../../shared/orchestrator-game-lead'
import { withGameMemberNotes } from '../../shared/orchestrator-game-member-notes'
import {
  gameLaunchChoiceOf,
  parseGameLaunchFlags,
  remoteAccountParamsOf,
  remotePlacementOf,
  requiredTicket,
  taskPromptOf
} from './orchestrator-game-launch-options'
import {
  gameKindEffortPlanSeedOf,
  gameLaunchLeadPlanOf,
  gameMemberModelParamsOf
} from './orchestrator-game-launch-kind'
import { gamePlaybookBriefLine } from '../../shared/orchestrator-game-playbook'
import {
  globalLoginHolderOf,
  remoteGlobalLoginOf,
  resolveGameMemberAccount
} from './orchestrator-game-launch-account'
import {
  formatGameLaunch,
  assertLaunchUnderway,
  type GameLaunchResult
} from './orchestrator-game-launch-result'
import { callWithLaunchRetry } from './orchestrator-game-launch-retry'
import { boundRunId } from './orchestrator-game-launch-run'
import { refuseAuthorAccount } from './orchestrator-game-review-launch'
import type {
  GameLaunchArgs,
  GameMemberWhere,
  WorkerStartResult
} from './orchestrator-game-launch-types'
import { checkGameMemberMcpServers, gameLaunchMcpGrantOf } from './orchestrator-game-launch-mcp'
import { memberWorktreeParamsOf } from './orchestrator-game-launch-worktree'
import { checkGameMemberRepoScope } from './orchestrator-game-launch-repo-scope'
import { forgetOnRefusal } from './orchestrator-game-launch-refusal'
import { recordGameStartOutcome } from './orchestrator-game-launch-outcome'
import {
  launchBusyRefusalOf,
  launchLowDiskWarningOf,
  refuseStartBlockedHost,
  refuseUnlessPast
} from './orchestrator-game-launch-gates'
import { readCallerGameState, recordGameMember } from './orchestrator-game-board-call'
import { refuseWhileStopped } from './orchestrator-game-hold'
import { gameLessonBriefFor, withGameLessons } from './orchestrator-game-lessons-call'
import { memberDisplayNameOf } from '../../shared/orchestrator-game-member-names'
import {
  givingNameBackOnFailure,
  memberNameFor,
  namesInUseOf,
  nameReusedWorktree,
  type GameLaunchStart
} from './orchestrator-game-member-name-reserve'
import {
  formatSetupQueue,
  runtimeCapabilitiesOf,
  setupAdmissionOf
} from './orchestrator-game-setup-queue'

export { readCallerGameState }

const DISPLAY_NAME_MAX = 60

/** One member for one ticket, reporting to the calling lead; the caller owns the cap. */
export async function launchGameMember(args: GameLaunchArgs): Promise<GameLaunchResult> {
  const { client, state, ticket, repo } = args
  await checkGameMemberRepoScope({ client, state, repo, remote: args.remote ?? null })
  const where = args.remote
    ? { ...args.remote, worktree: 'new-top-level' }
    : await memberWorktreeParamsOf({ client, state, ticket, repo })
  const inUse = [...namesInUseOf(state), ...(args.namesTaken ?? [])]
  const name = await memberNameFor(client, state, ticket, inUse)
  return givingNameBackOnFailure(client, ticket, (start) =>
    startGameMember(args, where, name, start)
  )
}

async function startGameMember(
  args: GameLaunchArgs,
  where: GameMemberWhere,
  name: string | null,
  start: GameLaunchStart
): Promise<GameLaunchResult> {
  const { client, state, ticket, repo } = args
  const lead = state.lead ?? DEFAULT_GAME_LEAD
  const choice = gameLaunchChoiceOf(args.overrides ?? {}, lead, args.remote)
  const review = args.review
  const itemId = review?.ticket ?? ticket
  const item = state.project?.todo?.items.find((one) => one.id.toUpperCase() === itemId)
  // Why the ticket then a space: the character's name must read back from the title.
  const title = memberDisplayNameOf(
    name,
    review ? `${itemId} ${review.label ?? 'review'}` : item ? `${item.id} ${item.title}` : ticket,
    DISPLAY_NAME_MAX,
    item?.id ?? itemId
  )
  // Why: a host resolves the typed selector against its own roster and refuses a local pin.
  const memberAccount = args.remote
    ? { pin: {}, account: null }
    : await resolveGameMemberAccount(client, choice, {
        agents: state.agents,
        launched: args.launched,
        globalLoginHolder: globalLoginHolderOf(
          state.agents,
          choice.agent,
          args.onGlobalLogin ?? []
        ),
        ...(review?.authorAccount ? { exclude: review.authorAccount.id } : {})
      })
  refuseAuthorAccount(review, memberAccount.account)
  const excluded = review?.authorAccount ? [review.authorAccount.email] : []
  const overrides = args.overrides ?? {}
  const mcp = await checkGameMemberMcpServers({
    client,
    state,
    ticket,
    choice,
    required: lead.mcpServers,
    skip: args.flags.get('skip-mcp-check') === true,
    repo,
    remote: args.remote ?? null,
    account: memberAccount.account,
    excluded,
    ...gameLaunchMcpGrantOf({
      lead,
      agent: choice.agent,
      overrides,
      kind: review ? 'review' : null,
      itemTitle: item?.title ?? '',
      ticket
    })
  })
  const from = await resolveCoordinatorTerminalHandle(args.flags, args.cwd, client)
  const capabilities = await runtimeCapabilitiesOf(client)
  const itemTitle = item?.title ?? ''
  const model = gameMemberModelParamsOf(choice, overrides, itemTitle, capabilities)
  const seed = gameKindEffortPlanSeedOf(choice.agent, model, overrides, itemTitle, args.leadPlan)
  const project = state.worktree?.displayName ?? 'this project'
  const runId = await boundRunId(
    client,
    from,
    `${lead.label ?? 'Lead'} of ${project}: one member per ticket`
  )
  const taskParams = {
    spec: withGameLessons(
      withGameMemberNotes(
        // Why not rendered: the brief is filled already, and its JSON braces are no placeholders.
        review?.brief ??
          renderGameLaunchPrompt(args.prompt ?? lead.launchPrompt, {
            id: item?.id ?? ticket,
            title: itemTitle,
            url: item?.url ?? '',
            status: item?.status
          }),
        gamePlaybookBriefLine(lead.playbooks, overrides, itemTitle),
        lead.memberRules
      ),
      await gameLessonBriefFor(client, item?.id ?? itemId)
    ),
    taskTitle: title,
    callerTerminalHandle: from
  }
  const task = await callWithLaunchRetry((requestId) =>
    client.call<{ task: { id: string } }>(
      'orchestration.taskCreate',
      taskParams,
      requestId ? { orchestrationRequestId: requestId } : undefined
    )
  )
  await recordGameMember(client, {
    ticket,
    name: title,
    runId,
    taskId: task.result.task.id,
    agent: choice.agent,
    accountId: memberAccount.account?.id,
    account: memberAccount.account?.email,
    lastState: 'launching',
    // Why null without --mcp: a relaunch of the ticket must not keep an earlier launch's grant.
    mcpGrant: mcp ? mcp.granted : null,
    ...seed
  })
  const createsWorktree = where.worktree === 'new-child' || where.worktree === 'new-top-level'
  const workerParams = {
    task: task.result.task.id,
    ...where,
    // Why: workerStart refuses creation options for the existing worktree a relaunch reuses (ORCA-894).
    ...(createsWorktree ? { name: ticket.toLowerCase() } : {}),
    // Why only a new one: a reused reviewer worktree is pinned to the head by its brief.
    ...(createsWorktree && review?.baseBranch ? { baseBranch: review.baseBranch } : {}),
    displayName: title,
    agent: choice.agent,
    ...model,
    ...memberAccount.pin,
    ...(args.remote ? remoteAccountParamsOf(choice, capabilities, excluded) : {}),
    // Why only remote: a paired host's member reads its plan there, not from this lead's store (ORCA-1603).
    ...(args.remote && seed.effortPlan
      ? { gameEffortPlan: { ticket, plan: seed.effortPlan } }
      : {}),
    run: runId,
    from,
    devMode: isDevCliInvocation(),
    ...setupAdmissionOf(capabilities),
    ...(mcp ? { mcpGrant: mcp.granted } : {}),
    game: true
  }
  start.asked = true
  const worker = await callWithLaunchRetry((requestId) =>
    client.call<WorkerStartResult>(
      'orchestration.workerStart',
      workerParams,
      requestId ? { orchestrationRequestId: requestId } : undefined
    )
  ).catch(forgetOnRefusal({ client, state, ticket, worktree: where.worktree }))
  await recordGameMember(client, {
    ticket,
    dispatchId: worker.result.dispatchId,
    worktreeId: worker.result.effects?.find((one) => one.kind === 'worktree')?.id,
    lastState: worker.result.state
  })
  // Why: a pane that failed to report ready may still come up under this name.
  const panes = worker.result.effects?.filter((one) => one.kind === 'terminal') ?? []
  start.hasPane = panes.some((one) => one.action !== 'closed_after_failed_start')
  const folder =
    state.worktree?.folder && where.worktree === `id:${state.worktree.id}`
      ? state.worktree.path
      : null
  if (!createsWorktree && !folder && worker.result.state !== 'failed') {
    await nameReusedWorktree(client, where.worktree, title)
  }
  const { account: hostAccount, globalLogin: hostGlobalLogin, ...started } = worker.result
  const launched: GameLaunchResult = {
    ticket,
    ...(name === null ? {} : { name }),
    agent: choice.agent,
    ...(memberAccount.account
      ? { account: memberAccount.account.email, accountId: memberAccount.account.id }
      : {}),
    ...(memberAccount.globalLogin ? { globalLogin: true as const } : {}),
    ...(memberAccount.why ? { accountWhy: memberAccount.why } : {}),
    ...(hostAccount ? { account: hostAccount.email } : {}),
    ...(args.remote && hostGlobalLogin ? remoteGlobalLoginOf(args.remote.on, hostGlobalLogin) : {}),
    ...(folder ? { folder } : {}),
    ...(mcp ? { mcp } : {}),
    ...started
  }
  return recordGameStartOutcome(client, launched, args.remote?.on ?? null, state)
}

export const ORCHESTRATOR_GAME_LAUNCH_HANDLERS: Record<string, CommandHandler> = {
  'game launch': async ({ flags, client, cwd, json }) => {
    const ticket = requiredTicket(flags)
    const prompt = taskPromptOf(flags)
    const overrides = parseGameLaunchFlags(flags)
    const leadPlan = gameLaunchLeadPlanOf(flags)
    const rawRepo = flags.get('repo')
    const repo = typeof rawRepo === 'string' && rawRepo.trim() !== '' ? rawRepo.trim() : null
    const remote = remotePlacementOf(flags, repo)
    const response = await readCallerGameState(client)
    refuseWhileStopped(response.result, ticket)
    const paused = response.result.pausedMembers?.find((one) => one.ticket === ticket)
    if (paused) {
      throw new RuntimeClientError('invalid_argument', gamePausedRefusalOf(paused))
    }
    const queued = response.result.queuedMembers?.find((one) => one.ticket === ticket)
    if (queued) {
      throw new RuntimeClientError('invalid_argument', `${ticket} is ${formatSetupQueue(queued)}.`)
    }
    gameLaunchChoiceOf(overrides, response.result.lead ?? DEFAULT_GAME_LEAD)
    const fleet = gameFleetReportOf(response.result)
    const refusal = gameHostRefusalOf(fleet.hosts ?? [], fleet, remote?.on ?? null, ticket)
    if (refusal) {
      throw new RuntimeClientError('cap_reached', refusal)
    }
    refuseUnlessPast(flags, openPrCapRefusalOf(response.result, ticket), {
      flag: 'past-pr-cap',
      label: 'Launching past the open-PR cap'
    })
    refuseUnlessPast(
      flags,
      launchBusyRefusalOf(response.result, fleet.hosts, remote?.on ?? null, ticket),
      { flag: 'past-busy', label: 'Launching on a busy host' }
    )
    await refuseStartBlockedHost(flags, client, fleet.hosts, remote?.on ?? null, ticket)
    const lowDisk = launchLowDiskWarningOf(response.result, fleet.hosts, remote?.on ?? null, ticket)
    if (lowDisk) {
      console.error(lowDisk)
    }
    const launched = await launchGameMember({
      client,
      state: response.result,
      ticket,
      repo,
      flags,
      cwd,
      prompt,
      overrides,
      remote,
      ...(leadPlan ? { leadPlan } : {})
    })
    assertLaunchUnderway(launched)
    printResult({ ...response, result: launched }, json, formatGameLaunch)
  }
}
