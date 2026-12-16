import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject
} from 'react'
import { AppState } from 'react-native'
import { readTuiScreen } from '../../../src/shared/native-chat-tui-dialog'
import type { ChatTuiPanel, ChatTuiPanelRow } from '../../../src/shared/native-chat-tui-panel'
import {
  chooseTuiPanelRow,
  closeTuiPanel,
  pressTuiPanelBack,
  showMoreTuiPanel,
  submitTuiPanelText,
  TUI_MENU_HOLD_MS,
  type TuiPanelKeyDriver
} from '../../../src/shared/native-chat-tui-panel-keys'
import type { RpcClient } from '../transport/rpc-client'
import { mobileTuiPanelDriver, readMobilePaneScreen } from './mobile-native-chat-tui-screen'

// Why this slow: each read is a host round trip, over the relay too, and a screen Claude waits on stays up.
export const MOBILE_TUI_SCREEN_POLL_MS = 2_000
// Why still read mid-turn: a slash command can leave the hook status on `working` behind its menu.
const WORKING_EVERY = 3
const UNREACHABLE = "That row can't be picked from the chat. Open the terminal to pick it."

export type MobileNativeChatTuiScreenControl = {
  panel: ChatTuiPanel
  /** A key is on its way, or the chat cannot write to the pane right now. */
  busy: boolean
  choose: (row: ChatTuiPanelRow) => void
  back: () => void
  close: () => void
  showMore: (direction: 'above' | 'below') => void
  submitText: (text: string) => void
  openTerminal: () => void
}

/** Claude Code's first-run screens, dialogs and menus on the pane, as a card the phone can answer (ORCA-1708). */
export function useMobileNativeChatTuiScreen(args: {
  client: RpcClient | null
  /** The chat is in front of this pane. */
  watching: boolean
  /** The agent is mid-turn, so a screen is unlikely: read less often. */
  working: boolean
  /** The input lease is ours and the socket is up. */
  canSend: boolean
  terminal: string | null
  deviceTokenRef: MutableRefObject<string | null>
  /** The phone's own model switch drives /model on the pane; that picker is no screen to show. */
  pausedRef: MutableRefObject<boolean>
  onOpenTerminal: () => void
  onUnreachable: (message: string) => void
}): MobileNativeChatTuiScreenControl | null {
  const { client, watching, working, canSend, terminal, deviceTokenRef, pausedRef } = args
  const { onOpenTerminal, onUnreachable } = args
  const [panel, setPanel] = useState<ChatTuiPanel | null>(null)
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const aliveRef = useRef(true)
  const panelJsonRef = useRef('null')
  const menuSinceRef = useRef<number | null>(null)
  const workingRef = useRef(working)
  useLayoutEffect(() => {
    workingRef.current = working
  }, [working])

  const show = useCallback((next: ChatTuiPanel | null): void => {
    let shown = next
    if (next?.kind !== 'tuiMenu') {
      menuSinceRef.current = null
    } else if (panelJsonRef.current === 'null') {
      menuSinceRef.current ??= Date.now()
      if (Date.now() - menuSinceRef.current < TUI_MENU_HOLD_MS) {
        shown = null
      }
    }
    const json = JSON.stringify(shown)
    if (json !== panelJsonRef.current) {
      panelJsonRef.current = json
      setPanel(shown)
    }
  }, [])

  useEffect(() => {
    aliveRef.current = true
    return () => {
      aliveRef.current = false
    }
  }, [])

  useEffect(() => {
    show(null)
    if (!client || !terminal || !watching) {
      return undefined
    }
    let stopped = false
    let reading = false
    let ticks = 0
    const poll = async (): Promise<void> => {
      if (reading || busyRef.current || pausedRef.current || AppState.currentState !== 'active') {
        return
      }
      reading = true
      const screen = await readMobilePaneScreen(client, terminal)
      reading = false
      // Why keep the card on a failed read: one dropped round trip must not flash it away.
      if (!stopped && screen !== null && !busyRef.current && !pausedRef.current) {
        show(readTuiScreen(screen))
      }
    }
    void poll()
    const timer = setInterval(() => {
      ticks += 1
      if (!workingRef.current || ticks % WORKING_EVERY === 0) {
        void poll()
      }
    }, MOBILE_TUI_SCREEN_POLL_MS)
    return () => {
      stopped = true
      clearInterval(timer)
    }
  }, [client, pausedRef, show, terminal, watching])

  const run = useCallback(
    (action: (driver: TuiPanelKeyDriver) => Promise<void>): void => {
      if (busyRef.current || !client || !terminal || !canSend) {
        return
      }
      busyRef.current = true
      setBusy(true)
      const token = deviceTokenRef.current
      const driver = mobileTuiPanelDriver({
        client,
        terminal,
        ...(token ? { mobileClient: { id: token, type: 'mobile' as const } } : {}),
        alive: () => aliveRef.current
      })
      void action(driver)
        .catch(() => undefined)
        .then(() => readMobilePaneScreen(client, terminal))
        .then((screen) => {
          busyRef.current = false
          if (aliveRef.current) {
            setBusy(false)
            if (screen !== null) {
              show(readTuiScreen(screen))
            }
          }
        })
    },
    [canSend, client, deviceTokenRef, show, terminal]
  )

  return useMemo(
    () =>
      watching && panel
        ? {
            panel,
            busy: busy || !canSend,
            choose: (row) =>
              run(async (driver) => {
                if ((await chooseTuiPanelRow(driver, row)) === 'unreachable') {
                  onUnreachable(UNREACHABLE)
                }
              }),
            back: () => run(pressTuiPanelBack),
            close: () => run(closeTuiPanel),
            showMore: (direction) => run((driver) => showMoreTuiPanel(driver, direction)),
            submitText: (text) => run((driver) => submitTuiPanelText(driver, text)),
            openTerminal: onOpenTerminal
          }
        : null,
    [busy, canSend, onOpenTerminal, onUnreachable, panel, run, watching]
  )
}
