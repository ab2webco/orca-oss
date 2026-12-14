import { Pressable, StyleSheet, View } from 'react-native'
import { Text } from '../theme/dynamic-type-text'
import { colors, typography } from '../theme/mobile-theme'
import { hubStyles } from '../source-control/mobile-source-control-hub-styles'
import { deviceUiLocale } from '../locale/device-ui-locale'
import { hostScreenWordsOf } from '../locale/host-screen-words'

export type HostView = 'team' | 'workspaces'

const VIEWS: HostView[] = ['team', 'workspaces']

/** The host's two views, as the desktop rail has them; Team first, with what needs you counted. */
export function HostViewSegments({
  active,
  needsYou,
  onSelect
}: {
  active: HostView
  needsYou: number
  onSelect: (view: HostView) => void
}) {
  const words = hostScreenWordsOf(deviceUiLocale())
  return (
    // Why the hub's segments: the same control the workspace's Source Control already uses.
    <View style={hubStyles.segments} accessibilityRole="tablist">
      {VIEWS.map((view) => {
        const label = words[view]
        const selected = view === active
        const count = view === 'team' ? needsYou : 0
        return (
          <Pressable
            key={view}
            style={({ pressed }) => [
              hubStyles.segment,
              styles.segment,
              selected && hubStyles.segmentActive,
              pressed && !selected && hubStyles.segmentPressed
            ]}
            onPress={() => onSelect(view)}
            accessibilityRole="tab"
            aria-selected={selected}
            accessibilityLabel={count > 0 ? words.viewNeedsYou(label, count) : label}
          >
            <Text style={[hubStyles.segmentText, selected && hubStyles.segmentTextActive]}>
              {label}
            </Text>
            {count > 0 ? (
              <View style={styles.badge}>
                <Text style={styles.badgeLabel}>{String(count)}</Text>
              </View>
            ) : null}
          </Pressable>
        )
      })}
    </View>
  )
}

const styles = StyleSheet.create({
  segment: {
    flexDirection: 'row',
    gap: 6
  },
  // Why accent: the count badge the host's Inbox row used before it moved here.
  badge: {
    minWidth: 18,
    paddingHorizontal: 5,
    borderRadius: 9,
    alignItems: 'center',
    backgroundColor: colors.accentBlue
  },
  badgeLabel: {
    color: colors.onAccent,
    fontSize: typography.metaSize,
    fontWeight: '700'
  }
})
