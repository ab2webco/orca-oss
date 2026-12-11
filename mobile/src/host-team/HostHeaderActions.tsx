import { Pressable, StyleSheet, View } from 'react-native'
import { SquareTerminal } from 'lucide-react-native'
import { colors, spacing } from '../theme/mobile-theme'
import { HostTeamActions } from './HostTeamActions'

type Props = {
  connected: boolean
  /** null hides the Floating Workspace button. */
  onOpenFloating: (() => void) | null
  /** The Team view's + and ⋯; null on Workspaces, which has its own toolbar. */
  team: Omit<Parameters<typeof HostTeamActions>[0], 'connected'> | null
}

/** The host header's right side: the Team view's + and ⋯, then Floating Workspace. */
export function HostHeaderActions({ connected, onOpenFloating, team }: Props) {
  return (
    <View style={styles.row}>
      {team ? <HostTeamActions connected={connected} {...team} /> : null}
      {onOpenFloating ? (
        <Pressable
          style={[styles.button, !connected && styles.disabled]}
          onPress={onOpenFloating}
          disabled={!connected}
          accessibilityRole="button"
          accessibilityLabel="Floating Workspace"
          hitSlop={8}
        >
          <SquareTerminal size={18} color={connected ? colors.textPrimary : colors.textMuted} />
        </Pressable>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row' },
  button: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: spacing.xs
  },
  disabled: { opacity: 0.6 }
})
