import type { CheckStatus } from '../../../src/shared/github/pull-request-types'
import { colors } from '../theme/mobile-theme'
import { teamAgeText, type TeamMemberRow } from './team-drawer-model'
import type { TeamCardWords } from './team-card-words'
import { MEMBER_STATE_ROLE, type TeamTones } from './team-status-tone'

export const CI_TONE: Partial<Record<CheckStatus, string>> = {
  success: colors.statusGreen,
  failure: colors.statusRed,
  pending: colors.statusAmber
}

export const ciText = (ci: CheckStatus | 'none', words: TeamCardWords): string | null =>
  ({ success: words.ciGreen, failure: words.ciFailing, pending: words.ciRunning })[
    ci as 'success'
  ] ?? null

/** What the member does now, as a sentence and in a few words; a limit or a logout outranks its tool. */
export function teamMemberStatusOf(
  member: TeamMemberRow,
  now: number,
  words: TeamCardWords,
  tones: TeamTones
): { text: string; short: string; tone: string } {
  // Why the ask: a prompt in its pane is answered there, never in the Inbox (ORCA-1231).
  if (member.needsYou && member.ask !== null) {
    const ask = member.ask
    return ask?.kind === 'permission'
      ? {
          text: words.permissionPrompt(ask.tool),
          short: words.permissionShort,
          tone: tones.attention
        }
      : { text: words.waitingForAnswer, short: words.state.waiting, tone: tones.attention }
  }
  // Why these tones: the desktop's, paused at risk and a queued launch idle (team-panel-member-cards.ts).
  if (member.hold) {
    const paused = member.hold.kind === 'paused'
    const text = paused ? words.condition.paused : words.condition.queued
    return { text, short: text, tone: paused ? tones.warning : tones.idle }
  }
  if (member.limit) {
    if (member.limit.loggedOut) {
      return { text: words.loggedOut, short: words.loggedOut, tone: tones.attention }
    }
    const resets = member.limit.resetsAt
    return {
      text:
        resets && resets > now ? words.limitResetsIn(teamAgeText(now, resets)) : words.limitReached,
      short: words.limitReached,
      tone: tones.warning
    }
  }
  // Why (ORCA-1205): a stopped member's open PR says more than its idle state.
  if (member.idleCi === 'failure') {
    return { text: words.ciFailing, short: words.ciFailing, tone: tones.attention }
  }
  if (member.idleCi === 'pending') {
    return { text: words.ciRunning, short: words.ciRunning, tone: tones.idle }
  }
  const state = words.state[member.state]
  return {
    text: member.live ?? state,
    short: state,
    tone: tones[MEMBER_STATE_ROLE[member.state]]
  }
}

/** The member's account with its 5 h and 7 d usage. */
export function teamUsageText(account: NonNullable<TeamMemberRow['account']>): string {
  const parts = [
    account.usedPercent === null ? null : `5 h ${account.usedPercent}%`,
    account.weeklyPercent === null ? null : `7 d ${account.weeklyPercent}%`
  ]
  return [account.email, ...parts].filter(Boolean).join(' · ')
}
