import { StyleSheet, View } from 'react-native'
import { Text } from '../theme/dynamic-type-text'
import { colors, typography } from '../theme/mobile-theme'

const SIZE = 28

/** An agent's initial in a circle, the compact rows' avatar. */
export function HostTeamAvatar({ name }: { name: string }) {
  const initial = Array.from(name.trim())[0]?.toUpperCase() ?? '?'
  return (
    <View style={styles.circle} accessible={false} importantForAccessibility="no-hide-descendants">
      <Text style={styles.initial}>{initial}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  circle: {
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.bgRaised
  },
  initial: {
    color: colors.textSecondary,
    fontSize: typography.metaSize + 1,
    fontWeight: '600'
  }
})
