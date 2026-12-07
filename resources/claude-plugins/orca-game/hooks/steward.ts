import type { EngineInterface } from 'claude-code'

import { withCache } from './steward-cache'
import { STEWARD_RETURNING_PHASES, cacheNowOf, outputPerTurnOf } from './steward-cache-track'
import { askStewardJudge, STEWARD_JUDGE_AFTER_TOOLS, stewardJudgeAllowed } from './steward-judge'
import { isLeadPhase, stewardLeadMomentOf, stewardLeadPromptMomentOf } from './steward-lead-rules'
import { readStewardPlan, readStewardTicket } from './steward-plan-read'
import { STEWARD_MOMENT_WHY, type StewardDecision } from './steward-record'
import {
  isSamePick,
  stewardChoiceOf,
  stewardMomentOf,
  stewardStartPhaseOf,
  STEWARD_HIGH_RISK_PATHS,
  withPins,
  withQuota,
  type StewardPhase
} from './steward-rules'
import {
  cacheNoteOf,
  isMember,
  isSteering,
  note,
  remainingTurnsOf,
  runtime,
  saveRecord
} from './steward-runtime'
import { readStewardTrackerTicket, stewardBriefTicketOf } from './steward-ticket'

// The Orca steward (ORCA-1242): in a member pane, at key moments, it picks the main loop's model
// and effort from the lead's plan and the floors, and re-applies that pick on every main step,
// since a step's rewrite lasts one step. It stands down when Jev routed or the step was overridden.
// In the lead pane it moves effort between watching, reviewing and deciding (ORCA-1606).

const PLAN_EVERY_MS = 120_000
const TOOL_LINES = 10
const ANNOUNCE_TOOLS: ReadonlySet<string> = new Set(['ExitPlanMode', 'TodoWrite'])

type Judged = { confidence: number; why: string; tokens: { input: number; output: number } }

/** Leaving a phase logs the requests it took, so STEWARD_PHASE_TURNS can be tuned from data. */
function phaseTurnsOf(phase: StewardPhase): StewardDecision['phaseTurns'] {
  const run = runtime.phaseRun
  if (run.phase === phase) {
    return undefined
  }
  runtime.phaseRun = { phase, from: runtime.stepsSeen }
  return run.phase === null ? undefined : { phase: run.phase, turns: runtime.stepsSeen - run.from }
}

/** Applies a moment's choice: the plan's or the kind table's, a judgment's, quota, pins, floors, the cache. */
async function decide(
  $: EngineInterface,
  phase: StewardPhase,
  moment: StewardDecision['moment'],
  judged?: Judged
): Promise<void> {
  const base = runtime.base
  const current = runtime.pick ?? base
  if (base === null || current === null) {
    return
  }
  const choice = stewardChoiceOf({
    phase,
    plan: runtime.plan,
    current,
    hasEdited: runtime.track.hasEdited,
    isHighRisk: runtime.track.hasRiskyEdit === true,
    planSource: runtime.planSource,
    ...(judged ? { confidence: judged.confidence } : {})
  })
  const next = withPins(withQuota(choice.pick, runtime.quota), base, runtime.pins)
  const state = cacheNowOf(runtime.cache, await $.clock.now(), runtime.env)
  const phaseTurns = phaseTurnsOf(phase)
  const gate = withCache({
    current,
    next,
    cache: state,
    quota: runtime.quota,
    remainingTurns: remainingTurnsOf(phase),
    outputTokensPerTurn: outputPerTurnOf(runtime.cache),
    login: runtime.env.login,
    returns: STEWARD_RETURNING_PHASES.has(phase),
    isRisk: moment === 'high-risk' || moment === 'test-loop'
  })
  const to = gate.pick
  runtime.pick = to
  runtime.cache = { ...runtime.cache, held: gate.held }
  runtime.track = { ...runtime.track, phase }
  // Why the lead only: its moves carry nothing Orca reads, while a member's credit the card and carry
  // its usage and phase turns; the card hides a member's no-op instead (ORCA-1606).
  const isNoOp = runtime.role === 'lead' && isSamePick(current, to) && gate.held === null && !judged
  if (isNoOp) {
    await saveRecord($)
    return
  }
  void note($, {
    moment,
    phase,
    from: current,
    to,
    applied: runtime.standDown === null && !isSamePick(current, to),
    source: judged ? 'haiku' : choice.source,
    why: judged?.why ?? STEWARD_MOMENT_WHY[moment],
    ...(choice.isFloored ? { isFloored: true as const } : {}),
    ...(judged ? { confidence: judged.confidence, tokens: judged.tokens } : {}),
    cache: cacheNoteOf(state, gate),
    ...(phaseTurns ? { phaseTurns } : {})
  })
}

// Why: parallel tool calls each see the judgment due before the first one counts it.
let isJudging = false

/** Asks Haiku what the work is; any failure keeps the current pick and only the log says so. */
async function judge($: EngineInterface): Promise<void> {
  if (isJudging) {
    return
  }
  isJudging = true
  try {
    await judgeOnce($)
  } finally {
    isJudging = false
  }
}

async function judgeOnce($: EngineInterface): Promise<void> {
  const now = await $.clock.now()
  const current = runtime.pick ?? runtime.base
  if (current === null || !stewardJudgeAllowed(runtime.budget, now)) {
    return
  }
  runtime.budget = { calls: runtime.budget.calls + 1, lastAt: now }
  await runtime.ticketRead
  const answer = await askStewardJudge($, {
    ticket: runtime.ticket,
    title: runtime.title,
    description: runtime.description,
    tools: runtime.tools
  })
  if (answer.verdict !== null) {
    await decide($, answer.verdict.phase, 'judged', { ...answer.verdict, tokens: answer.tokens })
    return
  }
  await note($, {
    moment: 'judged',
    phase: runtime.track.phase,
    from: current,
    to: current,
    applied: false,
    source: 'haiku',
    why: 'the steward could not judge',
    failure: answer.failure
  })
}

/** No plan names the work and the member has used a few tools, so Haiku has something to read. */
const isJudgeDue = (): boolean =>
  runtime.planState === 'none' && runtime.toolCalls >= STEWARD_JUDGE_AFTER_TOOLS

/** The tracker's title and description replace the brief's or the poll's title once read. */
async function readTicketText($: EngineInterface, ticket: string): Promise<void> {
  const read = await readStewardTrackerTicket($, ticket).catch(() => null)
  if (read !== null && runtime.ticket === ticket) {
    runtime.title = read.title
    runtime.description = read.description
  }
}

/** Names the member's ticket from its state poll, else its brief, and starts the tracker read. */
async function nameTicket($: EngineInterface): Promise<void> {
  const named = (await readStewardTicket($)) ?? runtime.brief
  if (named === null) {
    return
  }
  const brief = runtime.brief?.ticket === named.ticket.toUpperCase() ? runtime.brief : null
  // Why the brief's first: the poll reads a display name, cut to fit or only the worktree's name.
  runtime.ticket = brief?.ticket ?? named.ticket
  runtime.title = brief?.title ?? named.title
  runtime.ticketRead = readTicketText($, runtime.ticket)
}

/** Reads the lead's plan once the first state poll names the ticket, then every two minutes. */
export async function refreshPlan($: EngineInterface): Promise<void> {
  const now = await $.clock.now()
  if (runtime.planReadAt !== null && now - runtime.planReadAt < PLAN_EVERY_MS) {
    return
  }
  if (runtime.ticket === null) {
    await nameTicket($)
  }
  if (runtime.ticket === null) {
    return
  }
  runtime.planReadAt = now
  const read = await readStewardPlan($, runtime.ticket)
  if (read === null) {
    return
  }
  const isFirst = runtime.planState === 'none-yet'
  const isChanged = JSON.stringify(read.phases) !== JSON.stringify(runtime.plan)
  runtime.plan = read.phases
  runtime.planState = read.state
  runtime.planSource = read.source
  runtime.riskyPaths = [...STEWARD_HIGH_RISK_PATHS, ...read.highRiskPaths]
  const phase = runtime.track.phase ?? stewardStartPhaseOf(read.phases ?? [])
  if (read.state === 'none') {
    await (isFirst && isJudgeDue() ? judge($) : saveRecord($))
  } else if (phase !== null && (isFirst || isChanged)) {
    await decide($, phase, 'plan')
  }
}

const leadPhaseNow = () => (isLeadPhase(runtime.track.phase) ? runtime.track.phase : null)

/** The lead's first step of a turn: the person's prompt asks for a decision, a watch line watches. */
export async function noteLeadTurnStart($: EngineInterface): Promise<void> {
  const origin = runtime.promptOrigin
  runtime.promptOrigin = null
  const moment = origin === null ? null : stewardLeadPromptMomentOf(leadPhaseNow(), origin)
  if (moment !== null) {
    await decide($, moment.phase, moment.reason)
  }
}

function onLeadToolCall($: EngineInterface, tool: string, e: object): void {
  const command: unknown = Reflect.get(e, 'command')
  const moment = stewardLeadMomentOf(leadPhaseNow(), {
    tool,
    ...(typeof command === 'string' ? { command } : {})
  })
  if (moment !== null) {
    void decide($, moment.phase, moment.reason).catch(() => undefined)
  }
}

function onToolCall($: EngineInterface, tool: string, e: object, isError: boolean): void {
  if (runtime.role === 'lead') {
    onLeadToolCall($, tool, e)
    return
  }
  const command: unknown = Reflect.get(e, 'command')
  const path: unknown = Reflect.get(e, 'file_path')
  const call = {
    tool,
    ...(typeof command === 'string' ? { command } : {}),
    ...(typeof path === 'string' ? { path } : {}),
    isError
  }
  runtime.tools = [...runtime.tools, `${tool} ${call.path ?? call.command ?? ''}`.slice(0, 120)]
  runtime.tools = runtime.tools.slice(-TOOL_LINES)
  runtime.toolCalls += 1
  const moment = stewardMomentOf(runtime.track, call, runtime.riskyPaths)
  runtime.track = moment.track
  const isPlanned = runtime.planState === 'plan'
  const isEditing = runtime.track.phase === 'implement' || runtime.track.phase === 'test-fix'
  if (moment.phase !== undefined && moment.reason !== undefined) {
    void decide($, moment.phase, moment.reason).catch(() => undefined)
  } else if (isJudgeDue() && (runtime.budget.calls === 0 || ANNOUNCE_TOOLS.has(tool))) {
    // Why after a few tools: they show what the member does, which the ticket alone cannot.
    void judge($).catch(() => undefined)
  } else if (tool === 'ExitPlanMode' && isPlanned && !isEditing) {
    // Why ExitPlanMode alone: a plan approved means editing is next; a todo list is only bookkeeping.
    void decide($, 'implement', 'announce').catch(() => undefined)
  }
}

async function onTurnComplete($: EngineInterface): Promise<void> {
  const usage = await $.session.usage().catch(() => null)
  const used = Math.max(0, ...(usage?.rateLimits ?? []).map((one) => one.percentUsed))
  const crossed = runtime.quota < 85 && used >= 85
  runtime.quota = used
  if (crossed && runtime.track.phase !== null) {
    await decide($, runtime.track.phase, 'quota')
  }
  if (runtime.role === 'member') {
    await refreshPlan($)
  }
  await saveRecord($)
}

/** The member's first prompt is its lead's brief, which names the ticket on every host. */
export async function noteStewardPrompt(
  $: EngineInterface,
  text: string,
  originKind: string
): Promise<void> {
  runtime.promptOrigin = originKind
  if (runtime.brief === null && (await isMember($))) {
    runtime.brief = stewardBriefTicketOf(text)
  }
}

/** A main-loop tool call that just ran: a key moment when it moves the member to another phase. */
export function noteStewardToolCall(
  $: EngineInterface,
  e: { tool: unknown; agentId?: string },
  answered: { isError?: true }
): void {
  if (e.agentId === undefined && isSteering()) {
    onToolCall($, String(e.tool), e, answered.isError === true)
  }
}

export function noteStewardTurnComplete($: EngineInterface, agentId: string | undefined): void {
  if (agentId === undefined && isSteering()) {
    void onTurnComplete($).catch(() => undefined)
  }
}
