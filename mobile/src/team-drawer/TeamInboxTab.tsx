import type { ReactNode } from 'react'
import type { MemberTerminalAction } from '../host-team/member-terminal-action'
import { Pressable, StyleSheet, View } from 'react-native'
import type {
  GameAnsweredItem,
  GameWaitingItem
} from '../../../src/shared/orchestrator-game-inbox-threads'
import { GameInboxQuestionCard } from '../game-inbox/GameInboxQuestionCard'
import { Text } from '../theme/dynamic-type-text'
import { colors, radii, spacing, typography } from '../theme/mobile-theme'
import type { TeamDrawerData, TeamMemberRow } from './team-drawer-model'
import { inboxMetaStyles as metaStyles, timeAgoOf } from './team-inbox-meta'
import { TeamInboxThreadRow } from './TeamInboxThreadRow'
import type { TeamInboxWords } from './team-inbox-words'
import { TeamPostText } from './TeamPostText'
import { isGameTeamInternalSubject } from '../../../src/shared/orchestrator-game-team-readable'

type Props = {
  team: TeamDrawerData
  /** Members waiting on you in their terminals with no question of their own. */
  waiting: TeamMemberRow[]
  now: number
  words: TeamInboxWords
  onOpenLink: (url: string) => void
  /** The host screen's rule: this computer's pane, a paired computer's, or Pair. */
  terminalActionOf: (member: TeamMemberRow) => MemberTerminalAction | null
}

/** A member waiting on you in its terminal: there is nothing to answer here, so it opens the terminal. */
function WaitingMemberCard({
  member,
  words,
  action
}: {
  member: TeamMemberRow
  words: TeamInboxWords
  action: MemberTerminalAction | null
}) {
  return (
    <View style={styles.card}>
      {member.ticket ? (
        <View style={metaStyles.meta}>
          <Text style={metaStyles.ticket}>{member.ticket}</Text>
        </View>
      ) : null}
      <Text style={styles.title}>{words.memberWaits(member.name)}</Text>
      {action?.kind === 'open' ? (
        <Pressable
          style={({ pressed }) => [styles.open, pressed && styles.openPressed]}
          onPress={action.run}
          accessibilityRole="button"
          accessibilityLabel={`${words.openTerminal}, ${member.name}`}
        >
          <Text style={styles.openLabel}>{words.openTerminal}</Text>
        </Pressable>
      ) : member.host ? (
        <>
          <Text style={metaStyles.age}>{words.terminalOn(member.host)}</Text>
          {action?.kind === 'pair' ? (
            <Pressable
              style={({ pressed }) => [styles.open, pressed && styles.openPressed]}
              onPress={action.run}
              accessibilityRole="button"
              accessibilityLabel={`${words.pair}, ${member.host}`}
            >
              <Text style={styles.openLabel}>{words.pair}</Text>
            </Pressable>
          ) : null}
        </>
      ) : null}
    </View>
  )
}

function WaitingCard({
  item,
  now,
  words
}: {
  item: GameWaitingItem
  now: number
  words: TeamInboxWords
}) {
  return (
    <View style={styles.card}>
      <View style={metaStyles.meta}>
        <Text style={metaStyles.ticket}>{item.ticket}</Text>
        <Text style={styles.kind}>{words.kind[item.kind]}</Text>
        <Text style={metaStyles.age}>{timeAgoOf(item.at, now, words.justNow) ?? ''}</Text>
      </View>
      {/* Why: a "Re: …" line, a SHA or a path is the agents' bookkeeping, not words for the person (ORCA-1754). */}
      {item.subject && !isGameTeamInternalSubject(item.subject) && item.body !== item.subject ? (
        <Text style={styles.title}>{item.subject}</Text>
      ) : null}
      {item.body ? (
        <TeamPostText text={item.body} showMore={words.showMore} showLess={words.showLess} />
      ) : null}
      {item.answerer !== 'lead' ? (
        <Text style={metaStyles.age}>{words.answeredBy(item.answerer)}</Text>
      ) : null}
    </View>
  )
}

function AnsweredCard({
  item,
  now,
  words
}: {
  item: GameAnsweredItem
  now: number
  words: TeamInboxWords
}) {
  return (
    <View style={styles.card}>
      <View style={metaStyles.meta}>
        <Text style={metaStyles.ticket}>{item.ticket}</Text>
        <Text style={styles.kind}>{words.kind[item.kind]}</Text>
        <Text style={metaStyles.age}>{timeAgoOf(item.answeredAt, now, words.justNow) ?? ''}</Text>
      </View>
      <TeamPostText text={item.question} showMore={words.showMore} showLess={words.showLess} />
      <View style={styles.answer}>
        <TeamPostText
          text={item.overriddenBy?.text ?? item.answer}
          showMore={words.showMore}
          showLess={words.showLess}
        />
      </View>
      {item.overriddenBy ? <Text style={metaStyles.age}>{words.youReplaced}</Text> : null}
    </View>
  )
}

function Section({
  title,
  tone,
  children
}: {
  title: string
  tone?: 'danger'
  children: ReactNode
}) {
  return (
    <View style={styles.section}>
      <Text style={[styles.sectionTitle, tone === 'danger' && styles.danger]}>{title}</Text>
      {children}
    </View>
  )
}

/** The lead's Inbox on the phone: the desktop sheet's lists, read-only except the owner's answers. */
export function TeamInboxTab({ team, waiting, now, words, ...props }: Props) {
  const { questions, inbox } = team
  const { onOpenLink } = props
  const forYou = questions.length + waiting.length
  return (
    <View>
      <Section title={words.forYou(forYou)} tone={forYou > 0 ? 'danger' : undefined}>
        {waiting.map((member) => (
          <WaitingMemberCard
            key={member.key}
            member={member}
            words={words}
            action={props.terminalActionOf(member)}
          />
        ))}
        {forYou > 0 ? (
          questions.map((question) => (
            <GameInboxQuestionCard
              key={question.id}
              question={question}
              worktreeId={team.answerWorktreeId}
              now={now}
              words={words}
              onAnswer={(reply) => team.answer(question.id, reply)}
              onOpenLink={onOpenLink}
            />
          ))
        ) : (
          <Text style={styles.empty}>{words.noQuestions}</Text>
        )}
      </Section>
      {inbox.kind === 'loading' ? <Text style={styles.empty}>{words.reading}</Text> : null}
      {inbox.kind === 'unavailable' ? <Text style={styles.empty}>{words.updateOrca}</Text> : null}
      {inbox.kind === 'ready' ? (
        <>
          <Section title={words.waitingOnLead(inbox.threads.waiting.length)}>
            {inbox.threads.waiting.length > 0 ? (
              inbox.threads.waiting.map((item) => (
                <WaitingCard key={item.id} item={item} now={now} words={words} />
              ))
            ) : (
              <Text style={styles.empty}>{words.nothingWaits}</Text>
            )}
          </Section>
          <Section title={words.threads(inbox.threads.threads.length)}>
            {inbox.threads.threads.length > 0 ? (
              inbox.threads.threads.map((thread) => (
                <TeamInboxThreadRow key={thread.ticket} thread={thread} now={now} words={words} />
              ))
            ) : (
              <Text style={styles.empty}>{words.noMemberWrote}</Text>
            )}
          </Section>
          {inbox.threads.answered.length > 0 ? (
            <Section title={words.answered(inbox.threads.answered.length)}>
              {inbox.threads.answered.map((item) => (
                <AnsweredCard key={item.id} item={item} now={now} words={words} />
              ))}
            </Section>
          ) : null}
        </>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  section: {
    gap: spacing.sm,
    marginBottom: spacing.lg
  },
  sectionTitle: {
    color: colors.textSecondary,
    fontSize: typography.metaSize,
    fontWeight: '700',
    textTransform: 'uppercase'
  },
  danger: {
    color: colors.statusRed
  },
  open: {
    alignSelf: 'flex-start',
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radii.button,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderSubtle
  },
  openPressed: {
    backgroundColor: colors.bgRaised
  },
  openLabel: {
    color: colors.textPrimary,
    fontSize: typography.bodySize,
    fontWeight: '600'
  },
  empty: {
    color: colors.textMuted,
    fontSize: typography.bodySize,
    marginBottom: spacing.lg
  },
  card: {
    backgroundColor: colors.bgPanel,
    borderRadius: radii.card,
    padding: spacing.md,
    gap: spacing.xs
  },
  kind: {
    color: colors.statusAmber,
    fontSize: typography.metaSize,
    fontWeight: '600'
  },
  title: {
    color: colors.textPrimary,
    fontSize: typography.bodySize + 1,
    fontWeight: '600'
  },
  answer: {
    borderLeftWidth: 2,
    borderLeftColor: colors.borderSubtle,
    paddingLeft: spacing.sm
  }
})
