import { useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import {
  Blocks,
  Crown,
  FolderPlus,
  List,
  MoreHorizontal,
  Plus,
  UserCircle,
  UserPlus
} from 'lucide-react-native'
import { ActionSheetModal, type ActionSheetAction } from '../components/ActionSheetModal'
import { colors, spacing } from '../theme/mobile-theme'
import { deviceUiLocale } from '../locale/device-ui-locale'
import { hostScreenWordsOf } from '../locale/host-screen-words'

type Props = {
  connected: boolean
  /** null when no lead runs on the host, so there is no team to add to. */
  onAddMember: (() => void) | null
  onStartFreshLead: () => void
  onNewWorkspace: () => void
  onOpenPlugins: () => void
  onOpenTasks: () => void
  onOpenAccounts: () => void
}

/** The Team view's + and ⋯ in the host header: what to start, and the host's other places. */
export function HostTeamActions(props: Props) {
  const [open, setOpen] = useState<'add' | 'more' | null>(null)
  const close = () => setOpen(null)
  const words = hostScreenWordsOf(deviceUiLocale())
  const add: ActionSheetAction[] = [
    ...(props.onAddMember
      ? [{ label: words.addMember, icon: UserPlus, onPress: props.onAddMember }]
      : [{ label: words.startFreshLead, icon: Crown, onPress: props.onStartFreshLead }]),
    { label: words.newWorkspace, icon: FolderPlus, onPress: props.onNewWorkspace }
  ]
  const more: ActionSheetAction[] = [
    { label: words.plugins, icon: Blocks, onPress: props.onOpenPlugins },
    { label: words.tasks, icon: List, onPress: props.onOpenTasks },
    { label: words.accounts, icon: UserCircle, onPress: props.onOpenAccounts }
  ]
  const tint = props.connected ? colors.textPrimary : colors.textMuted
  return (
    <View style={styles.row}>
      <Pressable
        style={styles.button}
        onPress={() => setOpen('add')}
        disabled={!props.connected}
        accessibilityRole="button"
        accessibilityLabel={words.add}
        hitSlop={6}
      >
        <Plus size={18} color={tint} />
      </Pressable>
      <Pressable
        style={styles.button}
        onPress={() => setOpen('more')}
        disabled={!props.connected}
        accessibilityRole="button"
        accessibilityLabel={words.more}
        hitSlop={6}
      >
        <MoreHorizontal size={18} color={tint} />
      </Pressable>
      <ActionSheetModal visible={open === 'add'} actions={add} onClose={close} />
      <ActionSheetModal visible={open === 'more'} actions={more} onClose={close} />
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', marginLeft: spacing.xs },
  button: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' }
})
