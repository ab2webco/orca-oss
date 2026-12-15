import { useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { BookmarkCheck } from 'lucide-react-native'
import type {
  GameTeamAuthor,
  GameTeamPost
} from '../../../src/shared/orchestrator-game-team-thread'
import { gameTeamPostSubjectOf } from '../../../src/shared/orchestrator-game-team-post-subject'
import {
  gameTeamReadableText,
  isGameTeamInternalSubject
} from '../../../src/shared/orchestrator-game-team-readable'
import type { TeamPrRow } from '../../../src/shared/team-panel-model-types'
import { Text } from '../theme/dynamic-type-text'
import { colors, radii, spacing, typography } from '../theme/mobile-theme'
import { inboxMetaStyles as metaStyles, timeAgoOf } from './team-inbox-meta'
import { TEAM_STATUS_ROLE, useTeamTones } from './team-status-tone'
import type { TeamThreadReply } from './team-drawer-rpc'
import type { TeamThreadWords } from './team-thread-words'
import type { TeamWorkWords } from './team-work-words'
import { TeamThreadTextBox } from './TeamThreadTextBox'
import { TeamPostText } from './TeamPostText'
import { TeamAskOptions } from './TeamAskOptions'

/** Who the lead and each ticket's member are, and each ticket's PR, as the Team tab and PRs tab read them. */
export type TeamThreadPeople = {
  lead: string | null
  byTicket: ReadonlyMap<string, string>
  prByTicket: ReadonlyMap<string, TeamPrRow>
}

export type TeamThreadPostProps = {
  post: GameTeamPost
  /** The post this one answers, when it is in the thread. */
  answered: GameTeamPost | undefined
  /** Drawn indented under the post it answers (ORCA-1754). */
  reply?: boolean
  /** The person's words this post answers, when they are not right above it. */
  quote?: string | null
  people: TeamThreadPeople
  now: number
  words: TeamThreadWords
  workWords: TeamWorkWords
  onOpenLink: (url: string) => void
  /** null: the host cannot take an answer from the phone. */
  onReply: ((reply: TeamThreadReply) => Promise<void>) | null
}

function nameOf(author: GameTeamAuthor, people: TeamThreadPeople, words: TeamThreadWords) {
  switch (author.kind) {
    case 'lead':
      return people.lead || words.lead
    case 'member':
      return people.byTicket.get(author.ticket) || author.ticket
    case 'owner':
      return words.you
    case 'other':
      return author.label
  }
}

// Why a letter: the phone has no portrait painter; the scene band is the only place faces are drawn.
function Avatar({ name, owner }: { name: string; owner: boolean }) {
  return (
    <View style={[styles.avatar, owner && styles.avatarOwner]} aria-hidden>
      <Text style={[styles.avatarText, owner && styles.avatarTextOwner]}>
        {name.trim().charAt(0).toUpperCase() || '?'}
      </Text>
    </View>
  )
}

function PrCard({
  row,
  words,
  workWords,
  onOpenLink
}: {
  row: TeamPrRow
  words: TeamThreadWords
  workWords: TeamWorkWords
  onOpenLink: (url: string) => void
}) {
  const tones = useTeamTones()
  return (
    <Pressable
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
      onPress={() => onOpenLink(row.url)}
      accessibilityRole="link"
      accessibilityLabel={`${row.label} ${row.title}, ${workWords.reason[row.reason]}`}
    >
      <View style={metaStyles.meta}>
        <Text style={styles.mono}>{row.label}</Text>
        {row.repo ? <Text style={[styles.mono, styles.muted]}>{row.repo}</Text> : null}
        <View style={[styles.dot, { backgroundColor: tones[TEAM_STATUS_ROLE[row.status]] }]} />
        <Text style={metaStyles.age}>{workWords.reason[row.reason]}</Text>
      </View>
      <Text style={metaStyles.body} numberOfLines={2}>
        {row.title}
      </Text>
      {row.diff ? (
        <Text style={styles.mono}>
          <Text style={styles.added}>{`+${row.diff.additions}`}</Text>
          {'  '}
          <Text style={styles.deleted}>{`−${row.diff.deletions}`}</Text>
          {`  ${words.files(row.diff.files)}`}
        </Text>
      ) : null}
    </Pressable>
  )
}

/** The person's words a reply answers: one line until tapped. */
function OwnerQuote({ words, quote }: { words: string; quote: TeamThreadWords['quote'] }) {
  const [open, setOpen] = useState(false)
  return (
    <Pressable
      onPress={() => setOpen(!open)}
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      testID="team-thread-quote"
      style={styles.quote}
    >
      <Text style={metaStyles.age} numberOfLines={open ? undefined : 1}>
        {quote(words)}
      </Text>
    </Pressable>
  )
}

/** One post of the Team thread on the phone, as the desktop's Thread draws it. */
export function TeamThreadPost(props: TeamThreadPostProps) {
  const { post, answered, people, now, words, workWords, onOpenLink, onReply } = props
  const name = nameOf(post.author, people, words)
  const to = (post.to ?? []).map((ticket) => `@${people.byTicket.get(ticket) || ticket}`)
  const age = timeAgoOf(post.at, now) ?? ''
  if (post.kind === 'started' || post.kind === 'system') {
    const line =
      post.kind === 'started'
        ? words.started(name, post.ticket ?? '')
        : gameTeamReadableText(post.subject)
    return (
      <View testID={`team-thread-post-${post.id}`} style={styles.quiet}>
        <Text style={[styles.quietText, post.failure && styles.error]} numberOfLines={1}>
          {line}
        </Text>
        <Text style={metaStyles.age}>{age}</Text>
      </View>
    )
  }
  const head = (
    <View style={metaStyles.meta}>
      <Text style={styles.name}>{name}</Text>
      {to.length > 0 ? (
        <Text style={metaStyles.age} numberOfLines={1}>
          {words.to(to.join(', '))}
        </Text>
      ) : null}
      {post.kind === 'memory' ? (
        <View style={styles.chip}>
          <BookmarkCheck size={12} color={colors.textSecondary} />
          <Text style={metaStyles.age}>{words.savedToMemory}</Text>
        </View>
      ) : null}
      {post.ticket && post.author.kind === 'member' && post.ticket !== name ? (
        <Text style={metaStyles.ticket}>{post.ticket}</Text>
      ) : null}
      {words.kind[post.kind] ? <Text style={styles.tag}>{words.kind[post.kind]}</Text> : null}
      <Text style={metaStyles.age}>{age}</Text>
    </View>
  )
  if (post.kind === 'memory') {
    const count = post.lesson?.count ?? 1
    return (
      <View testID={`team-thread-post-${post.id}`} style={styles.post}>
        <Avatar name={name} owner={false} />
        <View style={styles.column}>
          {head}
          <Text style={styles.memory} numberOfLines={2}>
            {count > 1 ? `${post.body} · ${words.seen(count)}` : post.body}
          </Text>
        </View>
      </View>
    )
  }
  const card =
    (post.kind === 'report' || post.kind === 'ready') && post.ticket
      ? people.prByTicket.get(post.ticket)
      : undefined
  const refs = post.prs.filter((ref) => ref !== card?.url && ref !== card?.label)
  const titled = gameTeamPostSubjectOf(post, answered !== undefined)
  const subject = titled && !isGameTeamInternalSubject(titled) ? titled : null
  const failure = post.failure
    ? `${post.failure.kind === 'rejected' ? words.rejected : words.failed}${post.failure.reason ? `: ${post.failure.reason}` : ''}`
    : null
  return (
    <View testID={`team-thread-post-${post.id}`} style={[styles.post, props.reply && styles.reply]}>
      <Avatar name={name} owner={post.author.kind === 'owner'} />
      <View style={styles.column}>
        {head}
        {props.quote ? <OwnerQuote words={props.quote} quote={words.quote} /> : null}
        {subject ? <Text style={styles.subject}>{subject}</Text> : null}
        {post.body ? (
          <TeamPostText text={post.body} showMore={words.showMore} showLess={words.showLess} />
        ) : null}
        {card ? (
          <PrCard row={card} words={words} workWords={workWords} onOpenLink={onOpenLink} />
        ) : null}
        {refs.length > 0 ? (
          <View style={metaStyles.meta}>
            {refs.map((ref) => (
              <Text key={ref} style={[styles.mono, styles.muted]} numberOfLines={1}>
                {ref}
              </Text>
            ))}
          </View>
        ) : null}
        {failure ? <Text style={styles.error}>{failure}</Text> : null}
        {post.waiting && post.author.kind === 'member' ? (
          onReply ? (
            <View style={styles.answer}>
              <TeamAskOptions
                options={post.options}
                recommended={words.recommended}
                answerOption={words.answerOption}
                onAnswer={(text) =>
                  onReply({ id: post.id, text, ticket: post.ticket ?? undefined })
                }
              />
              <TeamThreadTextBox
                placeholder={
                  (post.options?.length ?? 0) > 0
                    ? words.other
                    : words.yourAnswer(post.author.ticket)
                }
                label={words.yourAnswer(post.author.ticket)}
                sendLabel={words.sendAnswer}
                send={words.send}
                onSend={(text) => onReply({ id: post.id, text, ticket: post.ticket ?? undefined })}
              />
            </View>
          ) : (
            <Text style={metaStyles.age}>{words.answerOnDesktop}</Text>
          )
        ) : null}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  post: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingVertical: spacing.sm
  },
  reply: {
    marginLeft: 14,
    paddingLeft: spacing.sm,
    borderLeftWidth: 2,
    borderLeftColor: colors.borderSubtle
  },
  quote: {
    borderLeftWidth: 2,
    borderLeftColor: colors.borderSubtle,
    paddingLeft: spacing.sm
  },
  answer: {
    gap: spacing.sm
  },
  column: {
    flex: 1,
    minWidth: 0,
    gap: spacing.xs
  },
  avatar: {
    width: 28,
    height: 28,
    borderRadius: 7,
    backgroundColor: colors.bgRaised,
    alignItems: 'center',
    justifyContent: 'center'
  },
  avatarOwner: {
    backgroundColor: colors.accentBlue
  },
  avatarText: {
    color: colors.textSecondary,
    fontSize: typography.metaSize,
    fontWeight: '700'
  },
  avatarTextOwner: {
    color: colors.onAccent
  },
  name: {
    color: colors.textPrimary,
    fontSize: typography.bodySize,
    fontWeight: '600'
  },
  tag: {
    color: colors.textSecondary,
    fontSize: typography.metaSize - 1,
    fontWeight: '700',
    textTransform: 'uppercase'
  },
  subject: {
    color: colors.textPrimary,
    fontSize: typography.bodySize,
    fontWeight: '600'
  },
  quiet: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xs
  },
  quietText: {
    flex: 1,
    minWidth: 0,
    color: colors.textMuted,
    fontSize: typography.metaSize
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.textMuted
  },
  memory: {
    color: colors.textSecondary,
    fontSize: typography.metaSize + 1
  },
  card: {
    gap: spacing.xs,
    padding: spacing.sm,
    borderRadius: radii.row,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderSubtle,
    backgroundColor: colors.bgRaised
  },
  pressed: {
    opacity: 0.7
  },
  mono: {
    color: colors.textPrimary,
    fontSize: typography.metaSize,
    fontFamily: typography.monoFamily
  },
  muted: {
    color: colors.textMuted
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4
  },
  added: {
    color: colors.statusGreen
  },
  deleted: {
    color: colors.statusRed
  },
  error: {
    color: colors.statusRed,
    fontSize: typography.metaSize
  }
})
