import { useMemo, useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { gameTeamReadableText } from '../../../src/shared/orchestrator-game-team-readable'
import { MobileMarkdown } from '../components/MobileMarkdown'
import { Text } from '../theme/dynamic-type-text'
import { colors, spacing, typography } from '../theme/mobile-theme'

// Why 168: about eight lines of body text, as the desktop cuts at.
const CUT_HEIGHT = 168

/**
 * A Team thread or Inbox post's words as the phone's chat draws them (ORCA-1754), cut at a few
 * lines with Show more; SHAs and repo paths are dropped where the person reads.
 */
export function TeamPostText({
  text,
  showMore,
  showLess
}: {
  text: string
  showMore: string
  showLess: string
}) {
  const content = useMemo(() => gameTeamReadableText(text), [text])
  const [height, setHeight] = useState(0)
  const [full, setFull] = useState(false)
  const cut = height > CUT_HEIGHT
  return (
    <View>
      <View style={!full && styles.cut}>
        <View onLayout={(event) => setHeight(event.nativeEvent.layout.height)}>
          <MobileMarkdown content={content} />
        </View>
      </View>
      {cut ? (
        <Pressable
          onPress={() => setFull(!full)}
          accessibilityRole="button"
          accessibilityState={{ expanded: full }}
          hitSlop={8}
          testID="team-post-more"
        >
          <Text style={styles.more}>{full ? showLess : showMore}</Text>
        </Pressable>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  cut: {
    maxHeight: CUT_HEIGHT,
    overflow: 'hidden'
  },
  more: {
    color: colors.accentBlue,
    fontSize: typography.metaSize + 1,
    fontWeight: '600',
    paddingTop: spacing.xs
  }
})
