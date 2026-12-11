import { Pressable, StyleSheet, View } from 'react-native'
import { ChevronRight } from 'lucide-react-native'
import { Text } from '../theme/dynamic-type-text'
import { colors, MIN_TOUCH_TARGET, radii, spacing, typography } from '../theme/mobile-theme'
import { teamCardWordsOf } from '../team-drawer/team-card-words'
import { useTeamTones } from '../team-drawer/team-status-tone'
import type { SupportedUiLocale } from '../../../src/shared/ui-locale'

type Props = {
  /** Every ask on the host, as the Team tab's badge counts it. */
  count: number
  locale: SupportedUiLocale
  onOpen: () => void
}

/** One line on the Team view; the questions themselves live in the Inbox, as on the desktop (ORCA-1652). */
export function HostNeedsYouLine({ count, locale, onOpen }: Props) {
  const tone = useTeamTones().attention
  if (count === 0) {
    return null
  }
  const label = teamCardWordsOf(locale).needYou(count)
  return (
    <Pressable
      style={({ pressed }) => [styles.line, pressed && styles.pressed]}
      onPress={onOpen}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <View style={[styles.dot, { backgroundColor: tone }]} />
      <Text style={styles.label} numberOfLines={1}>
        {label}
      </Text>
      <ChevronRight size={16} color={colors.textSecondary} />
    </Pressable>
  )
}

const styles = StyleSheet.create({
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: MIN_TOUCH_TARGET,
    marginBottom: spacing.xl,
    paddingHorizontal: spacing.md,
    borderRadius: radii.card,
    backgroundColor: colors.bgPanel
  },
  pressed: {
    backgroundColor: colors.bgRaised
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4
  },
  label: {
    flex: 1,
    color: colors.textPrimary,
    fontSize: typography.bodySize,
    fontWeight: '600'
  }
})
