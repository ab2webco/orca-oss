import {
  gameStewardOffPlanOf,
  isGameStewardPickDecision,
  type GameMemberSteward,
  type GameStewardCache,
  type GameStewardDecision,
  type GameStewardPick
} from './orchestrator-game-member-steward'
import { GAME_PLAN_EFFORTS } from './orchestrator-game-effort-plan'
import { gameMemberLaunchOf } from './orchestrator-game-member-launch'

// What a member card says about its Orca steward (ORCA-1242): who picked the model and why, whether
// that follows the lead's plan, and its latest moves. Ids only; each client words them.

export const TEAM_STEWARD_NAME = 'Orca steward'
export const TEAM_STEWARD_STEPS_MAX = 5

/** Why the steward picked or kept the model the card names. */
export type TeamStewardCredit = {
  by: 'steward'
  /** The model before its latest switch; null when it kept it. */
  from: string | null
  /** The moment that decided it (edit, test-loop, plan, judged, …); null before its first decision. */
  reason: string | null
  phase: string | null
  /** A person's /model or Orca's launch pin it leaves alone. */
  kept: 'override' | 'pinned' | null
  /** Haiku could not judge, so it kept the model. */
  failed: boolean
  /** Its pick, when the session still serves another model long after (risk 4b). */
  notServed: string | null
}

export type TeamStewardStep = {
  at: number
  moment: string
  from: string
  to: string
  applied: boolean
  /** Whether it raised or lowered the pick, for the scene's visit. */
  lift: 'raise' | 'lower' | 'same'
}

/** The member's prompt cache at the steward's latest pick that read it (ORCA-1350). */
export type TeamStewardCache = Pick<
  GameStewardCache,
  'warm' | 'known' | 'ttl' | 'contextTokens' | 'why'
> & { at: number }

/** The card detail's steward rows; `plan` is how its latest pick stands against the lead's plan. */
export type TeamSteward = {
  phase: string | null
  plan: 'following' | 'deviated' | 'none'
  /** Whose plan it follows; absent when an older mod did not say (ORCA-1603). */
  planSource?: 'lead' | 'default'
  steps: TeamStewardStep[]
  cache?: TeamStewardCache
}

export const teamStewardLabelOf = (model: string): string =>
  gameMemberLaunchOf({ model, effort: null })?.model ?? model

export const teamStewardPickText = (pick: GameStewardPick): string =>
  [teamStewardLabelOf(pick.model), pick.effort].filter(Boolean).join(' · ')

// Why unknown ranks as Opus: as the plugin ranks it, so a model this build lacks never reads lowered.
export const modelRankOf = (model: string): number =>
  ['haiku', 'sonnet', 'opus', 'fable'].indexOf(
    /(haiku|sonnet|opus|fable)/i.exec(model)?.[1]?.toLowerCase() ?? 'opus'
  )
export const effortRankOf = (effort: string | null): number =>
  GAME_PLAN_EFFORTS.indexOf(effort as (typeof GAME_PLAN_EFFORTS)[number])

const liftOf = (from: GameStewardPick, to: GameStewardPick): TeamStewardStep['lift'] => {
  const by =
    modelRankOf(to.model) - modelRankOf(from.model) ||
    effortRankOf(to.effort) - effortRankOf(from.effort)
  return by > 0 ? 'raise' : by < 0 ? 'lower' : 'same'
}

const isSamePick = (a: GameStewardPick, b: GameStewardPick): boolean =>
  a.model === b.model && a.effort === b.effort

// Why from the pick, not the plugin: its gate words an unchanged pick as effort-only and any hold as
// moving the effort, and records from every plugin version carry from and to (ORCA-1363). A plugin
// before ORCA-1355 noted a switch that landed with a compaction as cold.
const cacheWhyOf = (decision: GameStewardDecision, why: string): string => {
  if (decision.moment === 'compacted' && why === 'cold') {
    return 'compacted'
  }
  if (!isSamePick(decision.from, decision.to)) {
    return why
  }
  return why === 'effort-only' ? 'unchanged' : why === 'warm-hold' ? 'warm-hold-kept' : why
}

const latestOf = (steward: GameMemberSteward) =>
  steward.decisions.findLast(isGameStewardPickDecision)

export function teamStewardCreditOf(steward: GameMemberSteward, label: string): TeamStewardCredit {
  const latest = latestOf(steward)
  const before = latest?.applied ? teamStewardLabelOf(latest.from.model) : null
  const notServed = steward.skipped && steward.model ? teamStewardLabelOf(steward.model) : null
  return {
    by: 'steward',
    from: before && before !== label && !notServed ? before : null,
    reason: latest?.moment ?? null,
    phase: steward.phase,
    kept: steward.standDown === 'override' ? 'override' : steward.pinned.model ? 'pinned' : null,
    failed: latest?.moment === 'judged' && latest.failure !== undefined,
    notServed
  }
}

/** Following while its latest pick came from the plan; off it as the lead's watch reads it. */
export function teamStewardOf(steward: GameMemberSteward | undefined): { steward?: TeamSteward } {
  if (!steward) {
    return {}
  }
  const steps = steward.decisions
    // Why: a decision that kept model and effort as they were is no move to show (ORCA-1606).
    .filter((one) => isGameStewardPickDecision(one) && !isSamePick(one.from, one.to))
    .slice(-TEAM_STEWARD_STEPS_MAX)
    .map((one) => ({
      at: one.at,
      moment: one.moment,
      from: teamStewardPickText(one.from),
      to: teamStewardPickText(one.to),
      applied: one.applied,
      lift: liftOf(one.from, one.to)
    }))
  const plan =
    steward.plan !== 'plan' ? 'none' : gameStewardOffPlanOf(steward) ? 'deviated' : 'following'
  // Why hidden while it stands down: those decisions carry no note, so the last would read as now.
  const noted = steward.standDown
    ? undefined
    : steward.decisions.findLast((one) => one.cache !== undefined && isGameStewardPickDecision(one))
  const note = noted?.cache
  const cache =
    noted && note
      ? {
          at: noted.at,
          warm: note.warm,
          known: note.known,
          ttl: note.ttl,
          contextTokens: note.contextTokens,
          why: cacheWhyOf(noted, note.why)
        }
      : undefined
  const planSource = steward.planSource === 'kind' ? 'default' : steward.planSource
  return {
    steward: {
      phase: steward.phase,
      plan,
      ...(plan !== 'none' && planSource ? { planSource } : {}),
      steps,
      ...(cache ? { cache } : {})
    }
  }
}

const ENGLISH_MOMENTS: Readonly<Record<string, string>> = {
  edit: 'editing code',
  'high-risk': 'editing a high-risk path',
  announce: 'the plan is approved, implementing next',
  'test-loop': 'the same test failed twice',
  'pr-ci': 'watching the PR and CI',
  captures: 'taking or reading captures',
  quota: 'a usage window is past 85 %',
  plan: "the lead's plan",
  judged: 'judged by Haiku',
  cold: 'the cache went cold',
  compacted: 'a compaction rewrote the history',
  'lead-watch': 'waiting on the members',
  'lead-review': "reading a member's report or diff",
  'lead-decide': 'launching, merging or answering',
  person: 'you asked the lead'
}

/** The steward's credit in English, as the CLI prints it; the renderer words its own. */
export function teamStewardCreditEnglish(credit: TeamStewardCredit): string {
  const name = TEAM_STEWARD_NAME
  if (credit.notServed) {
    return `picked ${credit.notServed}, not served: another plugin may skip its hooks (${name})`
  }
  if (credit.kept === 'override') {
    return `kept the model you chose (${name})`
  }
  if (credit.kept === 'pinned') {
    return `kept the model pinned at launch (${name})`
  }
  if (credit.failed) {
    return `could not judge, kept the model (${name})`
  }
  const why = credit.reason ? (ENGLISH_MOMENTS[credit.reason] ?? credit.reason) : null
  return why ? `${why} (${name})` : `Chosen by ${name}`
}
