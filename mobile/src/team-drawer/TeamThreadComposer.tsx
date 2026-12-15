import { useState } from 'react'
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import {
  gameTeamMentionedTickets,
  gameTeamMentionMatches,
  gameTeamMentionQueryAt,
  type GameTeamMentionable
} from '../../../src/shared/orchestrator-game-team-mentions'
import { Text, TextInput } from '../theme/dynamic-type-text'
import { colors, MIN_TOUCH_TARGET, radii, spacing, typography } from '../theme/mobile-theme'
import type { TeamThreadPostInput } from './team-drawer-rpc'
import type { TeamThreadWords } from './team-thread-words'

const nameOf = (member: GameTeamMentionable): string => member.name || member.ticket

/**
 * The person's words to the team, pinned under the Thread like a group chat's box (ORCA-1754):
 * to the team (the lead) by default, or to one member named with `@`.
 */
export function TeamThreadComposer({
  words,
  bottomInset,
  members,
  mentions,
  onPost
}: {
  words: TeamThreadWords
  bottomInset: number
  members: readonly GameTeamMentionable[]
  /** The host sends an `@name` post to that member; else the lead gets it and passes it on. */
  mentions: boolean
  onPost: (post: TeamThreadPostInput) => Promise<void>
}) {
  const [draft, setDraft] = useState('')
  const [caret, setCaret] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const query = gameTeamMentionQueryAt(draft, caret)
  const matches = query ? gameTeamMentionMatches(members, query.query) : []
  const named = gameTeamMentionedTickets(draft, members)
  const to = mentions && named.length === 1 ? named[0] : undefined
  const toMember = to ? members.find((one) => one.ticket === to) : undefined
  const empty = draft.trim() === ''

  const pick = (member: GameTeamMentionable): void => {
    if (!query) {
      return
    }
    const inserted = `@${nameOf(member)} `
    setDraft(draft.slice(0, query.start) + inserted + draft.slice(caret))
    setCaret(query.start + inserted.length)
  }
  const submit = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      await onPost({ text: draft.trim(), ...(to ? { to } : {}) })
      setDraft('')
      setCaret(0)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <View style={[styles.composer, { paddingBottom: bottomInset + spacing.sm }]}>
      {matches.length > 0 ? (
        <ScrollView
          horizontal
          keyboardShouldPersistTaps="always"
          accessibilityLabel={words.members}
          contentContainerStyle={styles.matches}
        >
          {matches.map((member) => (
            <Pressable
              key={member.ticket}
              style={({ pressed }) => [styles.match, pressed && styles.pressed]}
              onPress={() => pick(member)}
              accessibilityRole="button"
              testID={`team-mention-${member.ticket}`}
            >
              <Text style={styles.matchName}>{`@${nameOf(member)}`}</Text>
              {member.name ? <Text style={styles.matchTicket}>{member.ticket}</Text> : null}
            </Pressable>
          ))}
        </ScrollView>
      ) : null}
      <Text style={styles.to} numberOfLines={1} testID="team-composer-to">
        {toMember ? words.toMember(nameOf(toMember)) : words.toTeam}
      </Text>
      <View style={styles.row}>
        <TextInput
          style={styles.input}
          value={draft}
          onChangeText={(text) => {
            setDraft(text)
            setCaret(text.length)
          }}
          onSelectionChange={(event) => setCaret(event.nativeEvent.selection.end)}
          placeholder={words.post}
          placeholderTextColor={colors.textMuted}
          multiline
          editable={!busy}
          accessibilityLabel={words.postLabel}
        />
        <Pressable
          style={({ pressed }) => [
            styles.send,
            pressed && styles.pressed,
            (busy || empty) && styles.disabled
          ]}
          onPress={() => void submit()}
          disabled={busy || empty}
          accessibilityRole="button"
          accessibilityLabel={words.sendPost}
          accessibilityState={{ disabled: busy || empty, busy }}
        >
          {busy ? (
            <ActivityIndicator size="small" color={colors.onAccent} />
          ) : (
            <Text style={styles.sendLabel}>{words.send}</Text>
          )}
        </Pressable>
      </View>
      {error ? (
        <Text style={styles.error} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  composer: {
    gap: spacing.xs,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderSubtle
  },
  matches: {
    gap: spacing.sm
  },
  match: {
    minHeight: MIN_TOUCH_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    borderRadius: radii.button,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderSubtle,
    backgroundColor: colors.bgRaised
  },
  matchName: {
    color: colors.textPrimary,
    fontSize: typography.bodySize,
    fontWeight: '600'
  },
  matchTicket: {
    color: colors.textMuted,
    fontSize: typography.metaSize,
    fontFamily: typography.monoFamily
  },
  to: {
    color: colors.textMuted,
    fontSize: typography.metaSize
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: spacing.sm
  },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: MIN_TOUCH_TARGET,
    maxHeight: 120,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radii.input,
    backgroundColor: colors.bgBase,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderSubtle,
    color: colors.textPrimary,
    fontSize: typography.bodySize
  },
  send: {
    minHeight: MIN_TOUCH_TARGET,
    minWidth: 64,
    paddingHorizontal: spacing.md,
    borderRadius: radii.button,
    backgroundColor: colors.accentBlue,
    alignItems: 'center',
    justifyContent: 'center'
  },
  pressed: {
    opacity: 0.85
  },
  sendLabel: {
    color: colors.onAccent,
    fontSize: typography.bodySize,
    fontWeight: '600'
  },
  disabled: {
    opacity: 0.45
  },
  error: {
    color: colors.statusRed,
    fontSize: typography.metaSize
  }
})
