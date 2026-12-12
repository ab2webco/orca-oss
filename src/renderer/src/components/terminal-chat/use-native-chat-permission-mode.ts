import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { sendRuntimePtyInput } from '@/runtime/runtime-terminal-inspection'
import { getSettingsForAgentTabRuntimeOwner } from '@/lib/agent-paste-draft'
import { translate } from '@/i18n/i18n'
import {
  readPermissionModeFromScreen,
  SHIFT_TAB,
  switchNativeChatPermissionMode,
  type NativeChatPermissionMode
} from './native-chat-permission-mode'

const POLL_MS = 1500
const SETTLE_MS = 180

export type NativeChatPermissionModeControl = {
  mode: NativeChatPermissionMode
  switching: boolean
  select: (target: NativeChatPermissionMode) => void
}

/** The pane's permission mode as Claude Code's footer shows it, and a way to change it (ORCA-1687, S1). */
export function useNativeChatPermissionMode(args: {
  enabled: boolean
  terminalTabId: string
  targetPtyId: string | null
  readTerminalScreen: (() => string | null) | undefined
}): NativeChatPermissionModeControl | null {
  const { enabled, terminalTabId, targetPtyId, readTerminalScreen } = args
  const [mode, setMode] = useState<NativeChatPermissionMode | null>(null)
  const [switching, setSwitching] = useState(false)
  const switchingRef = useRef(false)

  const refresh = useCallback((): NativeChatPermissionMode | null => {
    const next = readPermissionModeFromScreen(readTerminalScreen?.())
    // Why keep the last mode when unreadable: a dialog over the footer is not a mode change.
    if (next !== null) {
      setMode(next)
    }
    return next
  }, [readTerminalScreen])

  useEffect(() => {
    if (!enabled || !readTerminalScreen) {
      setMode(null)
      return
    }
    refresh()
    const interval = setInterval(() => {
      if (!switchingRef.current) {
        refresh()
      }
    }, POLL_MS)
    return () => clearInterval(interval)
  }, [enabled, readTerminalScreen, refresh])

  const select = useCallback(
    (target: NativeChatPermissionMode): void => {
      if (switchingRef.current || !targetPtyId || !readTerminalScreen) {
        return
      }
      switchingRef.current = true
      setSwitching(true)
      const settings = getSettingsForAgentTabRuntimeOwner(terminalTabId)
      void switchNativeChatPermissionMode({
        target,
        read: readTerminalScreen,
        press: () => {
          sendRuntimePtyInput(settings, targetPtyId, SHIFT_TAB)
        },
        settle: () => new Promise((resolve) => setTimeout(resolve, SETTLE_MS))
      })
        .then((result) => {
          if (result === 'unavailable') {
            toast.info(
              translate(
                'components.native-chat.permissionMode.unavailable',
                "This session can't switch to that mode."
              )
            )
          } else if (result === 'unreadable') {
            toast.info(
              translate(
                'components.native-chat.permissionMode.unreadable',
                'Answer the open prompt first, then change the mode.'
              )
            )
          }
        })
        .finally(() => {
          switchingRef.current = false
          setSwitching(false)
          refresh()
        })
    },
    [readTerminalScreen, refresh, targetPtyId, terminalTabId]
  )

  return enabled && mode !== null ? { mode, switching, select } : null
}
