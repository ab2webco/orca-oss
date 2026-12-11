import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { ChevronDown, SquareChevronRight } from 'lucide-react-native'
import type { NativeChatRelayTurn } from '../../../src/shared/native-chat-relay-turns'
import { Text } from '../theme/dynamic-type-text'
import { colors } from '../theme/mobile-theme'
import { styles } from './mobile-native-chat-message-styles'

function relayLabel(relay: NativeChatRelayTurn): string {
  switch (relay.kind) {
    case 'dispatch-brief':
      return 'Task from the lead'
    case 'background-task':
      return relay.taskStatus === 'failed'
        ? 'Background task failed'
        : relay.taskStatus === 'killed'
          ? 'Background task stopped'
          : 'Background task'
    case 'plugin':
      return relay.source ? `${relay.source} plugin` : 'Plugin'
    case 'system':
      return relay.source ?? 'System'
  }
}

/** Desktop NativeChatRelayRow parity: a turn Orca, a plugin or a background task started, folded
 *  to one line that opens in place, so the chat reads as the person and the agent (ORCA-1687). */
export function MobileNativeChatRelayRow({
  relay
}: {
  relay: NativeChatRelayTurn
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  return (
    <View style={styles.row}>
      <Pressable
        style={styles.toolRunToggle}
        onPress={() => setOpen((value) => !value)}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
      >
        {open ? (
          <ChevronDown size={15} color={colors.textMuted} strokeWidth={2} />
        ) : (
          <SquareChevronRight size={15} color={colors.textMuted} strokeWidth={2} />
        )}
        <Text style={styles.relayLabel}>{relayLabel(relay)}</Text>
        <Text style={styles.toolRunLabel} numberOfLines={1}>
          {relay.summary}
        </Text>
      </Pressable>
      {open ? (
        <View style={styles.toolResult}>
          <Text style={styles.mono}>{relay.body}</Text>
        </View>
      ) : null}
    </View>
  )
}
