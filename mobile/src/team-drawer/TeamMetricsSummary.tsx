import { StyleSheet, View } from 'react-native'
import { Text } from '../theme/dynamic-type-text'
import { colors, MIN_TOUCH_TARGET, radii, spacing, typography } from '../theme/mobile-theme'
import { formatLeadTime, type TeamMetrics } from './team-drawer-model'
import type { TeamCardWords } from './team-card-words'

/** The Team tab's merge counts and median lead time, one row each. */
export function TeamMetricsSummary({
  metrics,
  words
}: {
  metrics: TeamMetrics
  words: TeamCardWords
}) {
  const tiles = [
    metrics.latestDay
      ? { label: words.mergedOn(metrics.latestDay.day), value: metrics.latestDay.merged }
      : null,
    { label: words.mergedIn(metrics.windowDays), value: metrics.mergedInWindow },
    metrics.leadTimeMedianMs === null
      ? null
      : { label: words.medianLeadTime, value: formatLeadTime(metrics.leadTimeMedianMs) }
  ].filter((one) => one !== null)
  return (
    <View style={styles.metrics}>
      {tiles.map((tile) => (
        <View key={tile.label} style={styles.metricRow}>
          <Text style={styles.metricLabel} numberOfLines={1}>
            {tile.label}
          </Text>
          <Text style={styles.metricValue}>{String(tile.value)}</Text>
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  // Why rows: side-by-side tiles at 320 pt split the date label and orphaned the third tile.
  metrics: {
    flexDirection: 'column',
    borderRadius: radii.card,
    backgroundColor: colors.bgPanel,
    paddingHorizontal: spacing.md
  },
  metricRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    minHeight: MIN_TOUCH_TARGET,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderSubtle
  },
  metricLabel: {
    flex: 1,
    color: colors.textSecondary,
    fontSize: typography.bodySize
  },
  metricValue: {
    color: colors.textPrimary,
    fontSize: typography.bodySize,
    fontWeight: '700'
  }
})
