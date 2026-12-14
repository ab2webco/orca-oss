import { StyleSheet, View } from 'react-native'
import Svg, { Rect } from 'react-native-svg'
import type { SceneDefinition } from '../../../resources/claude-plugins/orca-game/hooks/scenes/scene-definition'
import { Text } from '../theme/dynamic-type-text'
import { colors, typography } from '../theme/mobile-theme'
import { hostPortraitOf } from './host-team-portrait'

// Why 38: the desktop card face's size, so a 12-pixel sprite keeps the same margin.
export const HOST_AVATAR_SIZE = 38
const SIZE = HOST_AVATAR_SIZE

type Props = {
  name: string
  role: 'lead' | 'member'
  /** The host's Pixel scene; null draws the name's initial, as a card with no face. */
  scene: SceneDefinition | null
}

/** The desktop card's face: the character's sprite from the game's roster, else the name's initial. */
export function HostTeamAvatar({ name, role, scene }: Props) {
  if (!scene) {
    const initial = Array.from(name.trim())[0]?.toUpperCase() ?? '?'
    return (
      <View style={styles.tile} importantForAccessibility="no-hide-descendants">
        <Text style={styles.initial}>{initial}</Text>
      </View>
    )
  }
  const face = hostPortraitOf(scene, { role, name })
  // Why whole pixels, bottom-centred: as the desktop face, so every sprite pixel stays square.
  const px = Math.max(1, Math.floor(SIZE / Math.max(face.width, face.height)))
  const left = Math.round((SIZE - face.width * px) / 2)
  const top = SIZE - face.height * px
  return (
    <View style={styles.tile} importantForAccessibility="no-hide-descendants">
      <Svg width={SIZE} height={SIZE}>
        {face.runs.map((run) => (
          <Rect
            key={`${run.x}:${run.y}`}
            x={left + run.x * px}
            y={top + run.y * px}
            width={run.length * px}
            height={px}
            fill={run.fill}
          />
        ))}
      </Svg>
    </View>
  )
}

const styles = StyleSheet.create({
  tile: {
    width: SIZE,
    height: SIZE,
    borderRadius: 9,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.bgRaised
  },
  initial: {
    color: colors.textSecondary,
    fontSize: typography.bodySize,
    fontWeight: '600'
  }
})
