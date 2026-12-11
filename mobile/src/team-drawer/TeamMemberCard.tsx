import { Pressable, StyleSheet, View } from 'react-native'
import type { CheckStatus } from '../../../src/shared/github/pull-request-types'
import { Text } from '../theme/dynamic-type-text'
import { colors, MIN_TOUCH_TARGET, radii, spacing, typography } from '../theme/mobile-theme'
import { GAME_REVIEW_GATE_TONE } from '../../../src/shared/orchestrator-game-review-gate-shown'
import { teamAgeText, type TeamMemberRow } from './team-drawer-model'
import type { TeamCardWords } from './team-card-words'
import { MEMBER_STATE_ROLE, useTeamTones, type TeamTones } from './team-status-tone'

const PR_HIT_SLOP = { top: 12, bottom: 12 }

const CI_TONE: Partial<Record<CheckStatus, string>> = {
  success: colors.statusGreen,
  failure: colors.statusRed,
  pending: colors.statusAmber
}

const ciText = (ci: CheckStatus | 'none', words: TeamCardWords): string | null =>
  ({ success: words.ciGreen, failure: words.ciFailing, pending: words.ciRunning })[
    ci as 'success'
  ] ?? null

/** What the member does now; a limit or a logout outranks its tool. */
function statusOf(
  member: TeamMemberRow,
  now: number,
  words: TeamCardWords,
  tones: TeamTones
): { text: string; tone: string } {
  // Why the ask: a prompt in its pane is answered there, never in the Inbox (ORCA-1231).
  if (member.needsYou && member.ask !== null) {
    const ask = member.ask
    const text =
      ask?.kind === 'permission' ? words.permissionPrompt(ask.tool) : words.waitingForAnswer
    return { text, tone: tones.attention }
  }
  // Why these tones: the desktop's, paused at risk and a queued launch idle (team-panel-member-cards.ts).
  if (member.hold) {
    return member.hold.kind === 'paused'
      ? { text: words.condition.paused, tone: tones.warning }
      : { text: words.condition.queued, tone: tones.idle }
  }
  if (member.limit) {
    if (member.limit.loggedOut) {
      return { text: words.loggedOut, tone: tones.attention }
    }
    const resets = member.limit.resetsAt
    return {
      text:
        resets && resets > now ? words.limitResetsIn(teamAgeText(now, resets)) : words.limitReached,
      tone: tones.warning
    }
  }
  // Why (ORCA-1205): a stopped member's open PR says more than its idle state.
  if (member.idleCi === 'failure') {
    return { text: words.ciFailing, tone: tones.attention }
  }
  if (member.idleCi === 'pending') {
    return { text: words.ciRunning, tone: tones.idle }
  }
  return {
    text: member.live ?? words.state[member.state],
    tone: tones[MEMBER_STATE_ROLE[member.state]]
  }
}

function usageText(account: NonNullable<TeamMemberRow['account']>): string {
  const parts = [
    account.usedPercent === null ? null : `5 h ${account.usedPercent}%`,
    account.weeklyPercent === null ? null : `7 d ${account.weeklyPercent}%`
  ]
  return [account.email, ...parts].filter(Boolean).join(' · ')
}

type Props = {
  member: TeamMemberRow
  /** The paired desktop's name, for a member on that desktop. */
  hostName: string | null
  now: number
  words: TeamCardWords
  expanded: boolean
  onToggle: () => void
  onAnswer: () => void
  onOpenLink: (url: string) => void
  onOpenTerminal: (terminal: NonNullable<TeamMemberRow['terminal']>) => void
  /** On the host's Team view: a tap only expands, or goes to its question in Needs you; Terminal is its own button. */
  inHostGroup?: boolean
  /** Opens a paired-host member's terminal through the phone's own pairing with that host; null when unpaired. */
  onOpenRemote?: (() => void) | null
  /** Pairs the phone with the member's host, offered when its desktop names that host and the phone is not paired. */
  onPair?: (() => void) | null
}

export function TeamMemberCard({
  member,
  hostName,
  now,
  words,
  expanded,
  inHostGroup = false,
  onOpenRemote = null,
  onPair = null,
  onToggle,
  onAnswer,
  onOpenLink,
  onOpenTerminal
}: Props) {
  const tones = useTeamTones()
  const status = statusOf(member, now, words, tones)
  const meta = [
    member.model,
    member.phase ? words.phase[member.phase] : null,
    member.since === null ? null : teamAgeText(member.since, now, words.now),
    member.ticketStatus,
    member.hold?.kind === 'queued' ? member.hold.waitingOn : null
  ]
    .filter(Boolean)
    .join(' · ')
  const pr = member.pr
  const account = member.account
  const ci = pr ? (pr.state === 'merged' ? words.merged : ciText(pr.ci, words)) : null
  const ciTone = CI_TONE[pr?.ci as CheckStatus] ?? colors.textMuted
  const gate = pr?.gate ? words.reviewGate[pr.gate] : null
  const terminal = member.terminal
  const inPane = member.needsYou && member.ask?.kind === 'permission'
  // Why: on the host's Team view the question is answered in place, in Needs you above.
  const answersAbove = inHostGroup && member.needsYou && !inPane && member.ask !== null
  // Why one: the card's single action here; an unpaired host offers pairing instead of a dead Terminal.
  const hostAction = terminal
    ? { run: () => onOpenTerminal(terminal), short: words.terminal, label: words.openTerminal }
    : onOpenRemote
      ? { run: onOpenRemote, short: words.terminal, label: words.openTerminal }
      : member.remoteTerminal && onPair
        ? { run: onPair, short: words.pair, label: words.pair }
        : null
  return (
    <View style={styles.card}>
      <Pressable
        style={styles.head}
        onPress={answersAbove ? onAnswer : onToggle}
        accessibilityRole="button"
        accessibilityLabel={`${member.name}, ${status.text}`}
        aria-expanded={expanded}
      >
        <View style={styles.top}>
          <Text style={styles.name} numberOfLines={1}>
            {member.name}
          </Text>
          {member.ticket && member.ticket !== member.name ? (
            <Text style={styles.mono}>{member.ticket}</Text>
          ) : null}
          {!inHostGroup && (member.host ?? hostName) ? (
            <Text style={[styles.mono, styles.host]} numberOfLines={1}>
              {member.host ?? hostName}
            </Text>
          ) : null}
        </View>
        <View style={styles.statusLine}>
          <View style={[styles.dot, { backgroundColor: status.tone }]} />
          <Text
            style={[styles.status, member.needsYou && { color: status.tone }]}
            numberOfLines={expanded ? undefined : 1}
          >
            {status.text}
          </Text>
        </View>
        {meta && (expanded || !inHostGroup) ? (
          <Text style={styles.meta} numberOfLines={2}>
            {meta}
          </Text>
        ) : null}
        {account && (expanded || !inHostGroup) ? (
          <Text style={styles.meta} numberOfLines={1}>
            {usageText(account)}
          </Text>
        ) : null}
      </Pressable>
      {inPane && terminal && !inHostGroup ? (
        <Pressable
          style={[styles.action, styles.answer]}
          onPress={() => onOpenTerminal(terminal)}
          accessibilityRole="button"
          accessibilityLabel={words.answerInTerminal}
        >
          <Text style={styles.answerText}>{words.answerInTerminal}</Text>
        </Pressable>
      ) : member.needsYou && !inPane && member.ask !== null ? (
        <Pressable
          style={[styles.action, styles.answer]}
          onPress={onAnswer}
          accessibilityRole="button"
          accessibilityLabel={
            answersAbove ? `${words.answer}, ${member.name}` : words.answerInInbox
          }
        >
          <Text style={styles.answerText}>{answersAbove ? words.answer : words.answerInInbox}</Text>
        </Pressable>
      ) : null}
      {expanded && member.title ? <Text style={styles.title}>{member.title}</Text> : null}
      {expanded && member.summary ? <Text style={styles.meta}>{member.summary}</Text> : null}
      {pr ? (
        <Pressable
          style={styles.prButton}
          // Why hitSlop, not minHeight: a 44 pt row left a dead band under every PR line.
          hitSlop={PR_HIT_SLOP}
          onPress={() => onOpenLink(pr.url)}
          accessibilityRole="link"
          accessibilityLabel={`Open PR ${pr.number}${ci ? `, ${ci}` : ''}${gate ? `, ${gate}` : ''}`}
        >
          <Text style={styles.prLabel}>{`PR #${pr.number}`}</Text>
          {ci ? <Text style={[styles.ci, { color: ciTone }]}>{ci}</Text> : null}
          {pr.gate && gate ? (
            <Text style={[styles.ci, { color: tones[GAME_REVIEW_GATE_TONE[pr.gate]] }]}>
              {gate}
            </Text>
          ) : null}
          {pr.ciHistory.length > 0 ? (
            <View
              style={styles.heads}
              accessible
              accessibilityLabel={`CI per push: ${pr.ciHistory.map((one) => one.ci).join(', ')}`}
            >
              {pr.ciHistory.slice(-6).map((one) => (
                <View
                  key={one.headSha}
                  style={[
                    styles.dotSmall,
                    { backgroundColor: CI_TONE[one.ci] ?? colors.textMuted }
                  ]}
                />
              ))}
            </View>
          ) : null}
          {pr.comments ? <Text style={styles.meta}>{words.comments(pr.comments)}</Text> : null}
        </Pressable>
      ) : null}
      {inHostGroup && hostAction ? (
        // Why its own row: a tap on the card only expands it, as on the desktop Team view.
        <View style={styles.actions}>
          <Pressable
            style={({ pressed }) => [styles.actionButton, pressed && styles.actionPressed]}
            onPress={hostAction.run}
            accessibilityRole="button"
            accessibilityLabel={`${hostAction.label}, ${member.name}`}
          >
            <Text style={styles.actionLabel}>{hostAction.short}</Text>
          </Pressable>
        </View>
      ) : null}
      {expanded && !inHostGroup ? (
        terminal ? (
          <Pressable
            style={[styles.action, styles.outline]}
            onPress={() => onOpenTerminal(terminal)}
            accessibilityRole="button"
            accessibilityLabel={words.openTerminal}
          >
            <Text style={styles.outlineText}>{words.openTerminal}</Text>
          </Pressable>
        ) : member.host ? (
          <Text style={styles.meta}>{words.terminalOnHost(member.host)}</Text>
        ) : null
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  card: {
    padding: spacing.md,
    gap: spacing.xs,
    borderRadius: radii.card,
    backgroundColor: colors.bgBase,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderSubtle
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: spacing.xs
  },
  actionButton: {
    minHeight: 32,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radii.button,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderSubtle
  },
  actionPressed: {
    backgroundColor: colors.bgRaised
  },
  actionLabel: {
    color: colors.textPrimary,
    fontSize: typography.metaSize + 1,
    fontWeight: '600'
  },
  head: {
    gap: spacing.xs
  },
  top: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: spacing.sm
  },
  name: {
    flexShrink: 1,
    color: colors.textPrimary,
    fontSize: typography.bodySize + 1,
    fontWeight: '600'
  },
  mono: {
    color: colors.textMuted,
    fontFamily: typography.monoFamily,
    fontSize: typography.metaSize
  },
  host: {
    flex: 1,
    textAlign: 'right'
  },
  statusLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4
  },
  status: {
    flex: 1,
    color: colors.textSecondary,
    fontSize: typography.bodySize
  },
  meta: {
    color: colors.textMuted,
    fontSize: typography.metaSize
  },
  prButton: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    alignContent: 'center',
    columnGap: spacing.sm
  },
  prLabel: {
    color: colors.accentBlue,
    fontSize: typography.metaSize + 1,
    fontWeight: '600'
  },
  ci: {
    fontSize: typography.metaSize,
    fontWeight: '600'
  },
  heads: {
    flexDirection: 'row',
    gap: 3
  },
  dotSmall: {
    width: 6,
    height: 6,
    borderRadius: 3
  },
  title: {
    color: colors.textPrimary,
    fontSize: typography.bodySize
  },
  action: {
    minHeight: MIN_TOUCH_TARGET,
    alignSelf: 'flex-start',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radii.button
  },
  answer: {
    backgroundColor: colors.textPrimary
  },
  answerText: {
    color: colors.bgBase,
    fontSize: typography.metaSize + 1,
    fontWeight: '600'
  },
  outline: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderSubtle
  },
  outlineText: {
    color: colors.textPrimary,
    fontSize: typography.metaSize + 1,
    fontWeight: '600'
  }
})
