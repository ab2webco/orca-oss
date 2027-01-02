import { Pressable, StyleSheet, View } from 'react-native'
import { teamStewardSignedOf } from '../../../src/shared/team-steward-recent'
import type { CheckStatus } from '../../../src/shared/github/pull-request-types'
import { Text } from '../theme/dynamic-type-text'
import { colors, MIN_TOUCH_TARGET, radii, spacing, typography } from '../theme/mobile-theme'
import { GAME_REVIEW_GATE_TONE } from '../../../src/shared/orchestrator-game-review-gate-shown'
import { teamAgeText, type TeamMemberRow } from './team-drawer-model'
import type { TeamCardWords } from './team-card-words'
import { useTeamTones } from './team-status-tone'
import { CI_TONE, ciText, teamMemberStatusOf, teamUsageText } from './team-member-status'
import type { MemberTerminalAction } from '../host-team/member-terminal-action'

const PR_HIT_SLOP = { top: 12, bottom: 12 }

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
  /** Opens the member's terminal here or on a paired host, or offers pairing; null when none applies. */
  terminalAction: MemberTerminalAction | null
}

export function TeamMemberCard({
  member,
  hostName,
  now,
  words,
  expanded,
  onToggle,
  onAnswer,
  onOpenLink,
  terminalAction
}: Props) {
  const tones = useTeamTones()
  const status = teamMemberStatusOf(member, now, words, tones)
  const meta = [
    // Why in place of the model: beside it the pick read twice (ORCA-1692, Sprout's capture).
    teamStewardSignedOf(member.steward, now) ?? member.model,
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
  const open = terminalAction?.kind === 'open' ? terminalAction.run : null
  const inPane = member.needsYou && member.ask?.kind === 'permission'
  return (
    <View style={styles.card}>
      <Pressable
        style={styles.head}
        onPress={onToggle}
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
          {(member.host ?? hostName) ? (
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
        {meta ? (
          <Text style={styles.meta} numberOfLines={2}>
            {meta}
          </Text>
        ) : null}
        {account ? (
          <Text style={styles.meta} numberOfLines={1}>
            {teamUsageText(account)}
          </Text>
        ) : null}
      </Pressable>
      {inPane && open ? (
        <Pressable
          style={[styles.action, styles.answer]}
          onPress={open}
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
          accessibilityLabel={words.answerInInbox}
        >
          <Text style={styles.answerText}>{words.answerInInbox}</Text>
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
      {expanded ? (
        open ? (
          <Pressable
            style={[styles.action, styles.outline]}
            onPress={open}
            accessibilityRole="button"
            accessibilityLabel={words.openTerminal}
          >
            <Text style={styles.outlineText}>{words.openTerminal}</Text>
          </Pressable>
        ) : member.host ? (
          <>
            <Text style={styles.meta}>{words.terminalOnHost(member.host)}</Text>
            {terminalAction ? (
              <Pressable
                style={[styles.action, styles.outline]}
                onPress={terminalAction.run}
                accessibilityRole="button"
                accessibilityLabel={`${words.pair}, ${member.host}`}
              >
                <Text style={styles.outlineText}>{words.pair}</Text>
              </Pressable>
            ) : null}
          </>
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
