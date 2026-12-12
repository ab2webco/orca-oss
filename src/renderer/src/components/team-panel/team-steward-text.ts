import { translate } from '@/i18n/i18n'
import {
  TEAM_STEWARD_NAME,
  type TeamSteward,
  type TeamStewardCache,
  type TeamStewardCredit
} from '../../../../shared/team-panel-steward'
import { teamStewardLastMoveOf, teamStewardRecentOf } from '../../../../shared/team-steward-recent'
import { TEAM_STEWARD_ARROW } from '../../../../shared/team-steward-sign'
import type { TeamSceneStewardMove } from '../../../../shared/team-scene/team-scene-types'
import { TEAM_STEWARD_ARROW, type TeamStewardLift } from '../../../../shared/team-steward-sign'

// The Orca steward's words on a member card (ORCA-1242); the shared model carries only ids.

const steward = TEAM_STEWARD_NAME

export function teamStewardMomentText(moment: string): string {
  switch (moment) {
    case 'edit':
      return translate('teamPanel.steward.moment.edit', 'editing code')
    case 'high-risk':
      return translate('teamPanel.steward.moment.highRisk', 'editing a high-risk path')
    case 'announce':
      return translate(
        'teamPanel.steward.moment.announce',
        'the plan is approved, implementing next'
      )
    case 'test-loop':
      return translate('teamPanel.steward.moment.testLoop', 'the same test failed twice')
    case 'pr-ci':
      return translate('teamPanel.steward.moment.prCi', 'watching the PR and CI')
    case 'captures':
      return translate('teamPanel.steward.moment.captures', 'taking or reading captures')
    case 'quota':
      return translate('teamPanel.steward.moment.quota', 'a usage window is past 85 %')
    case 'plan':
      return translate('teamPanel.steward.moment.plan', "the lead's plan")
    case 'judged':
      return translate('teamPanel.steward.moment.judged', 'judged by Haiku')
    case 'cold':
      return translate('teamPanel.steward.moment.cold', 'the cache went cold')
    case 'compacted':
      return translate('teamPanel.steward.moment.compacted', 'a compaction rewrote the history')
    case 'lead-watch':
      return translate('teamPanel.steward.moment.leadWatch', 'waiting on the members')
    case 'lead-review':
      return translate('teamPanel.steward.moment.leadReview', "reading a member's report or diff")
    case 'lead-decide':
      return translate('teamPanel.steward.moment.leadDecide', 'launching, merging or answering')
    case 'person':
      return translate('teamPanel.steward.moment.person', 'you asked the lead')
    default:
      return moment
  }
}

/** Why the steward picked or kept the model, as the card's model choice reads it. */
export function teamStewardCreditText(credit: TeamStewardCredit): string {
  if (credit.notServed) {
    return translate(
      'teamPanel.steward.notServed',
      'picked {{model}}, not served: another plugin may skip its hooks ({{steward}})',
      { model: credit.notServed, steward }
    )
  }
  if (credit.kept === 'override') {
    return translate('teamPanel.steward.keptOverride', 'kept the model you chose ({{steward}})', {
      steward
    })
  }
  if (credit.kept === 'pinned') {
    return translate(
      'teamPanel.steward.keptPinned',
      'kept the model pinned at launch ({{steward}})',
      {
        steward
      }
    )
  }
  if (credit.failed) {
    return translate('teamPanel.steward.failed', 'could not judge, kept the model ({{steward}})', {
      steward
    })
  }
  if (!credit.reason) {
    return translate('teamPanel.steward.chosen', 'Chosen by {{steward}}', { steward })
  }
  const reason = teamStewardMomentText(credit.reason)
  return translate('teamPanel.steward.reason', '{{reason}} ({{steward}})', { reason, steward })
}

/** `↑ Up to Opus 5.5 · high`: the shared sign for a raise or lower, in words (ORCA-1692). */
export function teamStewardLiftText(lift: TeamStewardLift, to: string): string {
  const arrow = TEAM_STEWARD_ARROW[lift]
  return lift === 'raise'
    ? translate('teamPanel.steward.raised', '{{arrow}} Up to {{to}}', { arrow, to })
    : translate('teamPanel.steward.lowered', '{{arrow}} Down to {{to}}', { arrow, to })
}

/** Its line beside the member it visits in the scene: who it is, the sign, then why. */
export const teamStewardVisitText = ({ lift, to, moment }: TeamSceneStewardMove): string =>
  [TEAM_STEWARD_NAME, teamStewardLiftText(lift, to), teamStewardMomentText(moment)].join('\n')

function sourcedPlanText(row: TeamSteward, phase: string): string {
  const isLead = row.planSource === 'lead'
  if (row.plan === 'following') {
    return isLead
      ? translate('teamPanel.steward.followingLead', "Following the lead's plan · {{phase}}", {
          phase
        })
      : translate('teamPanel.steward.followingDefault', 'Following the default plan · {{phase}}', {
          phase
        })
  }
  return isLead
    ? translate('teamPanel.steward.deviatedLead', "Off the lead's plan · {{phase}}", { phase })
    : translate('teamPanel.steward.deviatedDefault', 'Off the default plan · {{phase}}', { phase })
}

/** How its latest pick stands against the lead's plan; null without a plan. */
export function teamStewardPlanText(row: TeamSteward): string | null {
  const phase = row.phase ?? '-'
  // Why: the card says whose plan it follows, the lead's or the kind default (ORCA-1603).
  if (row.plan !== 'none' && row.planSource) {
    return sourcedPlanText(row, phase)
  }
  switch (row.plan) {
    case 'following':
      return translate('teamPanel.steward.following', 'Following the plan · {{phase}}', { phase })
    case 'deviated':
      return translate('teamPanel.steward.deviated', 'Off the plan · {{phase}}', { phase })
    case 'none':
      return null
  }
}

/** Hour and minute, with the day too when it is not today, so yesterday's note never reads as now. */
export function teamStewardStampOf(at: number, now: number, locale: string): string {
  const date = new Date(at)
  const clock = { hour: '2-digit', minute: '2-digit' } as const
  const isToday = date.toDateString() === new Date(now).toDateString()
  return new Intl.DateTimeFormat(
    locale,
    isToday ? clock : { day: 'numeric', month: 'short', ...clock }
  ).format(date)
}

export const teamStewardTimingText = (): string =>
  translate(
    'teamPanel.steward.timing',
    'A new model applies from the next step, a new effort from the next turn.'
  )

function cacheWhyText(why: string): string {
  switch (why) {
    case 'effort-only':
      return translate('teamPanel.steward.cache.why.effortOnly', 'only the effort changed')
    case 'unchanged':
      return translate('teamPanel.steward.cache.why.unchanged', 'nothing changed')
    case 'warm-hold':
      return translate('teamPanel.steward.cache.why.warmHold', 'kept the model, moved only effort')
    case 'warm-hold-kept':
      return translate('teamPanel.steward.cache.why.warmHoldKept', 'kept the model and the effort')
    case 'cold':
      return translate(
        'teamPanel.steward.cache.why.cold',
        'the cache was cold, so the model switched'
      )
    case 'compacted':
      return translate(
        'teamPanel.steward.cache.why.compacted',
        'a compaction rewrote the cache, so the model switched with it'
      )
    case 'quota':
      return translate('teamPanel.steward.cache.why.quota', 'a usage window is past 85 %')
    case 'pays-back':
      return translate(
        'teamPanel.steward.cache.why.paysBack',
        'the switch pays for its cache rewrite'
      )
    case 'upward':
      return translate('teamPanel.steward.cache.why.upward', 'the work needed a bigger model')
    default:
      return why
  }
}

/** The member's prompt cache at the steward's latest pick that read it, and why the model stayed or moved (ORCA-1350). */
export function teamStewardCacheText(cache: TeamStewardCache, time: string): string {
  const why = cacheWhyText(cache.why)
  if (!cache.known) {
    return translate(
      'teamPanel.steward.cache.unknown',
      '{{time}} the cache was not read yet, counted warm: {{why}}',
      { time, why }
    )
  }
  const state = cache.warm
    ? translate('teamPanel.steward.cache.warm', 'warm')
    : translate('teamPanel.steward.cache.cold', 'cold')
  const ttl =
    cache.ttl === '1h'
      ? translate('teamPanel.steward.cache.ttl1h', '1 h')
      : translate('teamPanel.steward.cache.ttl5m', '5 min')
  const tokens = `${Math.round(cache.contextTokens / 1000)}k`
  return translate(
    'teamPanel.steward.cache.line',
    '{{time}} the cache was {{state}} · {{ttl}} · {{tokens}} tokens: {{why}}',
    { time, state, ttl, tokens, why }
  )
}

/**
 * `↑ Steward` beside the model for five minutes after its last move (ORCA-1692): the row's model
 * text already names the pick, so the mark adds only the direction and who moved it.
 */
export function teamStewardMarkText(row: TeamSteward | undefined, now: number): string | null {
  const move = teamStewardLastMoveOf(row?.steps ?? [])
  return move && teamStewardRecentOf(move, now)
    ? `${TEAM_STEWARD_ARROW[move.lift]} ${translate('teamPanel.card.detail.steward', 'Steward')}`
    : null
}
