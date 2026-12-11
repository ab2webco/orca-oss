import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Pressable, StyleSheet, View, type ScrollView } from 'react-native'
import { ChevronRight } from 'lucide-react-native'
import { Text } from '../theme/dynamic-type-text'
import { colors, MIN_TOUCH_TARGET, radii, spacing, typography } from '../theme/mobile-theme'
import { useTeamTones } from '../team-drawer/team-status-tone'
import { gameInboxListStyles } from '../game-inbox/GameInboxList'
import { GameInboxQuestionCard } from '../game-inbox/GameInboxQuestionCard'
import type { OwnerQuestionReply } from '../game-inbox/game-owner-questions-rpc'
import type { GameOwnerQuestionProject } from '../../../src/shared/orchestrator-game-owner-questions'
import { hostNeedsYouOf, hostQuestionIdOfMember, type HostNeedsYouItem } from './host-team-model'

// Why two: a third full card pushed the leads below the fold on a 375 pt phone; the Inbox has the rest.
const SHOWN = 2

const MARK_MS = 2400

export type NeedsYouFocus = {
  /** Marked for a moment after the tap. */
  focusedId: string | null
  /** The last one a row pointed to: it stays shown past the first two while it is answered. */
  shownId: string | null
  onSectionLayout: (y: number) => void
  onCardLayout: (id: string, y: number) => void
}

/** The host's open questions; a waiting member's row scrolls the Team view to its own and marks it, else opens the Inbox. */
export function useNeedsYouFocus(
  projects: readonly GameOwnerQuestionProject[],
  openInbox: () => void
) {
  const items = useMemo(() => hostNeedsYouOf(projects), [projects])
  const scrollRef = useRef<ScrollView>(null)
  const sectionY = useRef(0)
  const cardY = useRef(new Map<string, number>())
  // Why: a question past the first two has no layout until the mark shows it, so its scroll waits for it.
  const pending = useRef<string | null>(null)
  // Why an object: a second tap on the same row marks it again after the mark faded.
  const [focused, setFocused] = useState<{ id: string } | null>(null)
  const [shownId, setShownId] = useState<string | null>(null)

  const scrollTo = useCallback((id: string): boolean => {
    const y = cardY.current.get(id)
    if (y === undefined) {
      return false
    }
    const top = Math.max(0, sectionY.current + y - spacing.md)
    scrollRef.current?.scrollTo({ y: top, animated: true })
    return true
  }, [])

  useEffect(() => {
    if (!focused) {
      return
    }
    const timer = setTimeout(() => setFocused(null), MARK_MS)
    return () => clearTimeout(timer)
  }, [focused])

  const answer = useCallback(
    (member: { ticket: string | null }) => {
      const id = hostQuestionIdOfMember(items, member)
      if (!id) {
        openInbox()
        return
      }
      setFocused({ id })
      setShownId(id)
      pending.current = scrollTo(id) ? null : id
    },
    [items, openInbox, scrollTo]
  )

  const focus: NeedsYouFocus = {
    focusedId: focused?.id ?? null,
    shownId,
    onSectionLayout: (y) => {
      sectionY.current = y
    },
    onCardLayout: (id, y) => {
      cardY.current.set(id, y)
      if (pending.current === id && scrollTo(id)) {
        pending.current = null
      }
    }
  }
  return { items, scrollRef, focus, answer }
}

type Props = {
  items: HostNeedsYouItem[]
  /** Members waiting with no question of their own; the tap opens their lead's Team. */
  waiting: { names: string[]; onOpen: () => void } | null
  now: number
  onAnswer: (worktreeId: string, id: string, reply: OwnerQuestionReply) => Promise<void>
  onOpenInbox: () => void
  onOpenLink: (url: string) => void
  /** The question a member's row points to, shown and marked; layouts let the list scroll to it. */
  focus: NeedsYouFocus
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
export function HostNeedsYouSection({ items, waiting, now, onAnswer, focus, ...props }: Props) {
  const tones = useTeamTones()
  const total = items.length + (waiting?.names.length ?? 0)
  if (total === 0) {
    return null
  }
  const multiProject = new Set(items.map((one) => one.repoName)).size > 1
  const shown = items.filter((one, i) => i < SHOWN || one.question.id === focus.shownId)
  const more = items.length - shown.length
  return (
    <View
      style={gameInboxListStyles.section}
      onLayout={(event) => focus.onSectionLayout(event.nativeEvent.layout.y)}
    >
      <View style={styles.header}>
        <Text style={gameInboxListStyles.sectionHeading}>{`Needs you · ${total}`}</Text>
        {more > 0 ? (
          <Pressable
            onPress={props.onOpenInbox}
            accessibilityRole="button"
            accessibilityLabel="Inbox"
            hitSlop={8}
          >
            <Text style={styles.link}>Inbox ›</Text>
          </Pressable>
        ) : null}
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
      {shown.map((item) => (
        <View
          key={item.question.id}
          style={[
            styles.question,
            item.question.id === focus.focusedId && { borderColor: tones.attention }
          ]}
          aria-selected={item.question.id === focus.focusedId}
          onLayout={(event) => focus.onCardLayout(item.question.id, event.nativeEvent.layout.y)}
        >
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
  // Why the negative margin: the mark's border must not shift the card when it appears.
  question: {
    gap: spacing.xs,
    margin: -1,
    borderWidth: 1,
    borderColor: 'transparent',
    borderRadius: radii.card + 1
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
