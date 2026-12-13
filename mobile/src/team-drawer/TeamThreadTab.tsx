import { useMemo, useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { Text } from '../theme/dynamic-type-text'
import { colors, MIN_TOUCH_TARGET, spacing, typography } from '../theme/mobile-theme'
import type { TeamDrawerData, TeamLeadView } from './team-drawer-model'
import { teamThreadPeopleOf } from './team-thread-people'
import type { TeamThreadWords } from './team-thread-words'
import type { TeamWorkWords } from './team-work-words'
import { TeamThreadPost } from './TeamThreadPost'
import { TeamThreadTextBox } from './TeamThreadTextBox'

// Why 60: a phone draws every post in the sheet's one scroll view; earlier ones come on a tap.
const TEAM_THREAD_PAGE = 60

/** The lead's and its members' mail as one chat, oldest first, as the desktop's Thread (ORCA-1702). */
export function TeamThreadTab({
  team,
  view,
  now,
  words,
  workWords,
  onOpenLink
}: {
  team: TeamDrawerData
  view: TeamLeadView
  now: number
  words: TeamThreadWords
  workWords: TeamWorkWords
  onOpenLink: (url: string) => void
}) {
  const [shown, setShown] = useState(TEAM_THREAD_PAGE)
  const people = useMemo(() => teamThreadPeopleOf(view), [view])
  const { inbox } = team
  const posts = inbox.kind === 'ready' ? inbox.team.posts : []
  const byId = useMemo(() => new Map(posts.map((post) => [post.id, post])), [posts])
  if (inbox.kind !== 'ready') {
    return (
      <Text style={styles.note}>
        {inbox.kind === 'loading' ? words.reading : words.unavailable}
      </Text>
    )
  }
  const hidden = Math.max(0, posts.length - shown)
  const earlier = words.earlier(Math.min(hidden, TEAM_THREAD_PAGE))
  return (
    <View style={styles.tab} testID="team-thread">
      {inbox.team.fromThreads ? <Text style={styles.note}>{words.olderHost}</Text> : null}
      {posts.length === 0 ? <Text style={styles.note}>{words.empty}</Text> : null}
      {hidden > 0 ? (
        <Pressable
          style={({ pressed }) => [styles.earlier, pressed && styles.pressed]}
          onPress={() => setShown(shown + TEAM_THREAD_PAGE)}
          accessibilityRole="button"
          accessibilityLabel={earlier}
        >
          <Text style={styles.earlierText}>{earlier}</Text>
        </Pressable>
      ) : null}
      {posts.slice(hidden).map((post) => (
        <TeamThreadPost
          key={post.id}
          post={post}
          answered={post.replyTo ? byId.get(post.replyTo) : undefined}
          people={people}
          now={now}
          words={words}
          workWords={workWords}
          onOpenLink={onOpenLink}
          onReply={team.reply}
        />
      ))}
    </View>
  )
}

/** The person's words to the whole team, pinned under the Thread where the action dock sits. */
export function TeamThreadComposer({
  words,
  bottomInset,
  onPost
}: {
  words: TeamThreadWords
  bottomInset: number
  onPost: (text: string) => Promise<void>
}) {
  return (
    <View style={[styles.composer, { paddingBottom: bottomInset + spacing.sm }]}>
      <TeamThreadTextBox
        placeholder={words.post}
        label={words.postLabel}
        sendLabel={words.sendPost}
        send={words.send}
        onSend={onPost}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  composer: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderSubtle
  },
  tab: {
    gap: spacing.xs,
    marginBottom: spacing.lg
  },
  note: {
    color: colors.textMuted,
    fontSize: typography.metaSize + 1
  },
  earlier: {
    minHeight: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center'
  },
  earlierText: {
    color: colors.accentBlue,
    fontSize: typography.bodySize,
    fontWeight: '600'
  },
  pressed: {
    opacity: 0.7
  }
})
