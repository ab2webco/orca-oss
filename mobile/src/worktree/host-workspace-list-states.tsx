import { ActivityIndicator, StyleSheet, View } from 'react-native'
import { useKeyboardHeight } from '../components/use-keyboard-height'
import { Text } from '../theme/dynamic-type-text'
import { colors, spacing, typography } from '../theme/mobile-theme'
import {
  selectHostWorkspaceListState,
  type HostWorkspaceListStateInput
} from './host-workspace-list-state'

export function HostWorkspaceListStates(
  props: HostWorkspaceListStateInput & {
    search: string
    activeFilterCount: number
  }
) {
  const state = selectHostWorkspaceListState(props)
  // Why: a search with no match shows its message while the keyboard is up; centre it above (ORCA-1765).
  const keyboardHeight = useKeyboardHeight()
  if (state === 'loading') {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="small" color={colors.textSecondary} />
      </View>
    )
  }
  if (state === 'catalog-error') {
    return (
      <View style={styles.centered}>
        <Text style={styles.emptyText}>Could not load workspaces from this host</Text>
        <Text style={styles.catalogErrorDetail}>
          {`worktree.ps failed (${props.catalogError}) — retrying automatically`}
        </Text>
      </View>
    )
  }
  if (state === 'empty') {
    return (
      <View
        testID="host-workspace-list-empty"
        style={[styles.centered, { paddingBottom: keyboardHeight }]}
      >
        <Text style={styles.emptyText}>
          {props.search
            ? 'No matching worktrees'
            : props.activeFilterCount > 0
              ? 'No worktrees match filters'
              : 'No worktrees'}
        </Text>
      </View>
    )
  }
  return null
}

const styles = StyleSheet.create({
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center'
  },
  emptyText: {
    color: colors.textSecondary,
    fontSize: typography.bodySize
  },
  catalogErrorDetail: {
    marginTop: spacing.xs,
    paddingHorizontal: spacing.lg,
    color: colors.textMuted,
    fontSize: typography.metaSize,
    textAlign: 'center'
  }
})
