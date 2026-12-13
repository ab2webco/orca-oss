import { Pressable, StyleSheet, View } from 'react-native'
import type { CheckStatus } from '../../../src/shared/github/pull-request-types'
import { Text } from '../theme/dynamic-type-text'
import { colors, radii, spacing, typography } from '../theme/mobile-theme'
import { teamAgeText, type TeamMemberRow } from '../team-drawer/team-drawer-model'
import type { TeamCardWords } from '../team-drawer/team-card-words'
import { useTeamTones } from '../team-drawer/team-status-tone'
import {
  CI_TONE,
  ciText,
  teamMemberStatusOf,
  teamUsageText
} from '../team-drawer/team-member-status'
import type { SceneDefinition } from '../../../resources/claude-plugins/orca-game/hooks/scenes/scene-definition'
import { HOST_AVATAR_SIZE, HostTeamAvatar } from './HostTeamAvatar'

const CHIP_HIT_SLOP = { top: 10, bottom: 10, left: 6, right: 6 }

type Props = {
  member: TeamMemberRow
  now: number
  words: TeamCardWords
  expanded: boolean
  onToggle: () => void
  /** Opens the Inbox, where the member's question is answered. */
  onAnswer: () => void
  onOpenLink: (url: string) => void
  onOpenTerminal: (terminal: NonNullable<TeamMemberRow['terminal']>) => void
  /** Opens a paired-host member's terminal through the phone's own pairing with that host; null when unpaired. */
  onOpenRemote: (() => void) | null
  /** Pairs the phone with the member's host, offered when its desktop names that host and the phone is not paired. */
  onPair: (() => void) | null
  /** The host's Pixel scene the faces come from; null draws initials. */
  portraitScene: SceneDefinition | null
}

/** A member on the host's Team view, as the desktop's compact row: who, a few words and its PR; a tap opens the rest. */
export function HostMemberRow(props: Props) {
  const { member, now, words, expanded } = props
  const status = teamMemberStatusOf(member, now, words, useTeamTones())
  const pr = member.pr
  const ci = pr ? (pr.state === 'merged' ? words.merged : ciText(pr.ci, words)) : null
  return (
    <View style={[styles.row, expanded && styles.open]}>
      <Pressable
        style={styles.head}
        onPress={props.onToggle}
        accessibilityRole="button"
        accessibilityLabel={`${member.name}, ${status.short}`}
        aria-expanded={expanded}
      >
        <HostTeamAvatar name={member.name} role="member" scene={props.portraitScene} />
        <View style={styles.middle}>
          <Text style={styles.name} numberOfLines={1}>
            {member.name}
          </Text>
          <View style={styles.statusLine}>
            <View style={[styles.dot, { backgroundColor: status.tone }]} />
            <Text
              style={[styles.status, member.needsYou && { color: status.tone }]}
              numberOfLines={1}
            >
              {status.short}
            </Text>
          </View>
        </View>
        {pr ? (
          <Pressable
            style={({ pressed }) => [styles.chip, pressed && styles.pressed]}
            hitSlop={CHIP_HIT_SLOP}
            onPress={() => props.onOpenLink(pr.url)}
            accessibilityRole="link"
            accessibilityLabel={`Open PR ${pr.number}${ci ? `, ${ci}` : ''}`}
          >
            <View
              style={[
                styles.chipDot,
                { backgroundColor: CI_TONE[pr.ci as CheckStatus] ?? colors.textMuted }
              ]}
            />
            <Text style={styles.chipText}>{`#${pr.number}`}</Text>
          </Pressable>
        ) : null}
      </Pressable>
      {expanded ? <HostMemberDetails {...props} status={status} ci={ci} /> : null}
    </View>
  )
}

function HostMemberDetails({
  member,
  now,
  words,
  status,
  ci,
  ...props
}: Props & { status: { text: string; short: string }; ci: string | null }) {
  const meta = [
    member.ticket,
    member.model,
    member.phase ? words.phase[member.phase] : null,
    member.since === null ? null : teamAgeText(member.since, now, words.now),
    member.ticketStatus,
    member.hold?.kind === 'queued' ? member.hold.waitingOn : null
  ]
    .filter(Boolean)
    .join(' · ')
  const pr = member.pr
  const prLine = pr
    ? [
        `PR #${pr.number}`,
        ci,
        pr.gate ? words.reviewGate[pr.gate] : null,
        pr.comments ? words.comments(pr.comments) : null
      ]
        .filter(Boolean)
        .join(' · ')
    : null
  const asksInbox = member.needsYou && member.ask !== null && member.ask?.kind !== 'permission'
  const terminal = member.terminal
  // Why one: an unpaired host offers pairing instead of a dead Terminal.
  const hostAction = terminal
    ? {
        run: () => props.onOpenTerminal(terminal),
        short: words.terminal,
        label: words.openTerminal
      }
    : props.onOpenRemote
      ? { run: props.onOpenRemote, short: words.terminal, label: words.openTerminal }
      : member.remoteTerminal && props.onPair
        ? { run: props.onPair, short: words.pair, label: words.pair }
        : null
  return (
    <View style={styles.details}>
      {status.text !== status.short ? <Text style={styles.detail}>{status.text}</Text> : null}
      {meta ? <Text style={styles.meta}>{meta}</Text> : null}
      {member.title ? <Text style={styles.detail}>{member.title}</Text> : null}
      {member.summary ? <Text style={styles.meta}>{member.summary}</Text> : null}
      {member.account ? <Text style={styles.meta}>{teamUsageText(member.account)}</Text> : null}
      {prLine ? <Text style={styles.meta}>{prLine}</Text> : null}
      {asksInbox || hostAction ? (
        <View style={styles.actions}>
          {asksInbox ? (
            <Pressable
              style={({ pressed }) => [
                styles.button,
                styles.primary,
                pressed && styles.primaryPressed
              ]}
              onPress={props.onAnswer}
              accessibilityRole="button"
              accessibilityLabel={words.answerInInbox}
            >
              <Text style={styles.primaryLabel}>{words.answerInInbox}</Text>
            </Pressable>
          ) : null}
          {hostAction ? (
            <Pressable
              style={({ pressed }) => [styles.button, pressed && styles.pressed]}
              onPress={hostAction.run}
              accessibilityRole="button"
              accessibilityLabel={`${hostAction.label}, ${member.name}`}
            >
              <Text style={styles.buttonLabel}>{hostAction.short}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  // Why the negative margin: the avatar lines up with the group heading, and an open row's panel reaches past it.
  row: {
    marginHorizontal: -spacing.sm,
    paddingHorizontal: spacing.sm,
    borderRadius: radii.card
  },
  open: {
    backgroundColor: colors.bgPanel,
    paddingBottom: spacing.md
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm
  },
  middle: {
    flex: 1,
    gap: 2
  },
  name: {
    color: colors.textPrimary,
    fontSize: typography.bodySize,
    fontWeight: '600'
  },
  statusLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 2
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 3.5
  },
  status: {
    flex: 1,
    color: colors.textSecondary,
    fontSize: typography.metaSize + 1
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 1,
    height: 24,
    paddingHorizontal: spacing.sm,
    borderRadius: 12,
    backgroundColor: colors.bgRaised
  },
  chipDot: {
    width: 6,
    height: 6,
    borderRadius: 3
  },
  chipText: {
    color: colors.textSecondary,
    fontSize: typography.metaSize,
    fontWeight: '600'
  },
  details: {
    gap: spacing.xs,
    // Why: the details start under the name, past the avatar and its gap.
    paddingLeft: HOST_AVATAR_SIZE + spacing.md
  },
  detail: {
    color: colors.textPrimary,
    fontSize: typography.metaSize + 1
  },
  meta: {
    color: colors.textMuted,
    fontSize: typography.metaSize
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xs
  },
  button: {
    minHeight: 34,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radii.button,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderSubtle
  },
  pressed: {
    backgroundColor: colors.bgRaised
  },
  buttonLabel: {
    color: colors.textPrimary,
    fontSize: typography.metaSize + 1,
    fontWeight: '600'
  },
  primary: {
    backgroundColor: colors.textPrimary,
    borderColor: colors.textPrimary
  },
  primaryPressed: {
    opacity: 0.8
  },
  primaryLabel: {
    color: colors.bgBase,
    fontSize: typography.metaSize + 1,
    fontWeight: '600'
  }
})
