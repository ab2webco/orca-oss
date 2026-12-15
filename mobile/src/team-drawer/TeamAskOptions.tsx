import { useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { gameTeamAskOptionsOf } from '../../../src/shared/orchestrator-game-team-ask'
import { Text } from '../theme/dynamic-type-text'
import { colors, MIN_TOUCH_TARGET, radii, spacing, typography } from '../theme/mobile-theme'

/** A waiting question's options as buttons, its recommended one marked (ORCA-1754); the text box below is Other. */
export function TeamAskOptions({
  options,
  recommended,
  answerOption,
  onAnswer
}: {
  options: readonly string[] | undefined
  recommended: string
  answerOption: (option: string) => string
  onAnswer: (option: string) => Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const choices = gameTeamAskOptionsOf(options)
  if (choices.length === 0) {
    return null
  }
  const choose = async (option: string): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      await onAnswer(option)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <View style={styles.box}>
      <View style={styles.options}>
        {choices.map((choice) => (
          <Pressable
            key={choice.label}
            style={({ pressed }) => [
              styles.option,
              choice.recommended && styles.recommended,
              pressed && styles.pressed,
              busy && styles.disabled
            ]}
            disabled={busy}
            onPress={() => void choose(choice.label)}
            accessibilityRole="button"
            accessibilityLabel={`${answerOption(choice.label)}${choice.recommended ? `, ${recommended}` : ''}`}
            testID={`team-ask-option-${choice.label}`}
          >
            <Text style={[styles.label, choice.recommended && styles.labelRecommended]}>
              {choice.label}
            </Text>
            {choice.recommended ? (
              <Text style={[styles.mark, styles.labelRecommended]}>{recommended}</Text>
            ) : null}
          </Pressable>
        ))}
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
  options: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm
  },
  option: {
    minHeight: MIN_TOUCH_TARGET,
    maxWidth: '100%',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radii.button,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.textMuted,
    backgroundColor: colors.bgRaised,
    justifyContent: 'center'
  },
  recommended: {
    backgroundColor: colors.accentBlue,
    borderColor: colors.accentBlue
  },
  pressed: {
    opacity: 0.8
  },
  disabled: {
    opacity: 0.45
  },
  label: {
    color: colors.textPrimary,
    fontSize: typography.bodySize,
    fontWeight: '500'
  },
  labelRecommended: {
    color: colors.onAccent
  },
  mark: {
    fontSize: typography.metaSize - 1,
    fontWeight: '700',
    textTransform: 'uppercase'
  },
  error: {
    color: colors.statusRed,
    fontSize: typography.metaSize
  }
})
