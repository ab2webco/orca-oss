import { Pressable, StyleSheet, View } from 'react-native'
import { ChevronRight } from 'lucide-react-native'
import { Text } from '../theme/dynamic-type-text'
import { colors, MIN_TOUCH_TARGET, radii, spacing, typography } from '../theme/mobile-theme'
import { gameInboxListStyles } from '../game-inbox/GameInboxList'
import { GameInboxQuestionCard } from '../game-inbox/GameInboxQuestionCard'
import type { OwnerQuestionReply } from '../game-inbox/game-owner-questions-rpc'
import type { HostNeedsYouItem } from './host-team-model'

// Why two: a third full card pushed the leads below the fold on a 375 pt phone; the Inbox has the rest.
const SHOWN = 2

type Props = {
  items: HostNeedsYouItem[]
  /** Members waiting with no question of their own; the tap opens their lead's Team. */
  waiting: { names: string[]; onOpen: () => void } | null
  now: number
  onAnswer: (worktreeId: string, id: string, reply: OwnerQuestionReply) => Promise<void>
  onOpenInbox: () => void
  onOpenLink: (url: string) => void
}

function PointerRow({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      style={({ pressed }) => [styles.pointer, pressed && styles.pressed]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Text style={styles.pointerLabel} numberOfLines={1}>
        {label}
      </Text>
      <ChevronRight size={14} color={colors.textSecondary} />
    </Pressable>
  )
}

/** Every ask on the host, on top: members waiting in their terminals, then the questions, answered in place. */
export function HostNeedsYouSection({ items, waiting, now, onAnswer, ...props }: Props) {
  const total = items.length + (waiting?.names.length ?? 0)
  if (total === 0) {
    return null
  }
  const multiProject = new Set(items.map((one) => one.repoName)).size > 1
  const more = items.length - SHOWN
  return (
    <View style={gameInboxListStyles.section}>
      <View style={styles.header}>
        <Text style={gameInboxListStyles.sectionHeading}>{`Needs you · ${total}`}</Text>
        <Pressable
          onPress={props.onOpenInbox}
          accessibilityRole="button"
          accessibilityLabel="Inbox"
          hitSlop={8}
        >
          <Text style={styles.link}>Inbox ›</Text>
        </Pressable>
      </View>
      {waiting ? (
        <PointerRow
          label={
            waiting.names.length === 1
              ? `${waiting.names[0]} is waiting on you`
              : `${waiting.names.length} members are waiting on you`
          }
          onPress={waiting.onOpen}
        />
      ) : null}
      {items.slice(0, SHOWN).map((item) => (
        <View key={item.question.id} style={styles.question}>
          {multiProject ? <Text style={styles.caption}>{item.repoName}</Text> : null}
          <GameInboxQuestionCard
            question={item.question}
            worktreeId={item.worktreeId}
            now={now}
            onAnswer={(reply) =>
              item.worktreeId
                ? onAnswer(item.worktreeId, item.question.id, reply)
                : Promise.reject(new Error('Answer this one from Orca on the desktop.'))
            }
            onOpenLink={props.onOpenLink}
          />
        </View>
      ))}
      {more > 0 ? (
        <PointerRow label={`${more} more waiting in the Inbox`} onPress={props.onOpenInbox} />
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  link: {
    color: colors.textSecondary,
    fontSize: typography.metaSize,
    fontWeight: '500'
  },
  question: {
    gap: spacing.xs
  },
  caption: {
    color: colors.textMuted,
    fontSize: typography.metaSize
  },
  pointer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.md,
    borderRadius: radii.card,
    backgroundColor: colors.bgPanel
  },
  pressed: {
    backgroundColor: colors.bgRaised
  },
  pointerLabel: {
    flex: 1,
    color: colors.textPrimary,
    fontSize: typography.bodySize,
    fontWeight: '500'
  }
})
