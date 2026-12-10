import { ActivityIndicator, StyleSheet, View } from 'react-native'
import { Text } from '../theme/dynamic-type-text'
import { colors, radii, spacing, typography } from '../theme/mobile-theme'

/** Two lead-shaped placeholders while the first read is on its way, so the leads do not jump in. */
export function HostTeamSkeleton({ label }: { label: string }) {
  return (
    <View style={styles.skeleton} accessibilityLabel={label} accessibilityRole="progressbar">
      <View style={styles.line}>
        <ActivityIndicator size="small" color={colors.textSecondary} />
        <Text style={styles.label}>{label}</Text>
      </View>
      {[0, 1].map((key) => (
        <View key={key} style={styles.card}>
          <View style={[styles.bar, { width: '40%' }]} />
          <View style={[styles.bar, { width: '85%' }]} />
          <View style={[styles.bar, { width: '60%' }]} />
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  skeleton: {
    gap: spacing.sm
  },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm
  },
  label: {
    color: colors.textSecondary,
    fontSize: typography.metaSize
  },
  // Why the lead card's frame: the placeholder takes the place the card will fill.
  card: {
    padding: spacing.md,
    gap: spacing.sm,
    borderRadius: radii.card,
    backgroundColor: colors.bgBase,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderSubtle
  },
  bar: {
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.bgRaised
  }
})
