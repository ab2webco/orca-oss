import { useState } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native'
import { Text, TextInput } from '../theme/dynamic-type-text'
import { colors, MIN_TOUCH_TARGET, radii, spacing, typography } from '../theme/mobile-theme'

/** A box and its Send, for an answer in a post or a message to the team; keeps the words when sending fails. */
export function TeamThreadTextBox({
  placeholder,
  label,
  sendLabel,
  send,
  onSend
}: {
  placeholder: string
  /** What the box is for, read by a screen reader. */
  label: string
  sendLabel: string
  send: string
  onSend: (text: string) => Promise<void>
}) {
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const empty = draft.trim() === ''
  const submit = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      await onSend(draft.trim())
      setDraft('')
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <View style={styles.box}>
      <View style={styles.row}>
        <TextInput
          style={styles.input}
          value={draft}
          onChangeText={setDraft}
          placeholder={placeholder}
          placeholderTextColor={colors.textMuted}
          multiline
          editable={!busy}
          accessibilityLabel={label}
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
          accessibilityLabel={sendLabel}
          accessibilityState={{ disabled: busy || empty, busy }}
        >
          {busy ? (
            <ActivityIndicator size="small" color={colors.onAccent} />
          ) : (
            <Text style={styles.sendLabel}>{send}</Text>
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
  box: {
    gap: spacing.xs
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
