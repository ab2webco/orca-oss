import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import {
  ESC,
  tuiPanelSearchEdit,
  type ChatTuiPanel,
  type ChatTuiPanelRow
} from '../../../../shared/native-chat-tui-panel'
import {
  chooseTuiPanelRow,
  closeTuiPanel,
  pressTuiPanelBack,
  showMoreTuiPanel,
  submitTuiPanelText,
  TUI_MENU_HOLD_MS,
  type TuiPanelKeyDriver
} from '../../../../shared/native-chat-tui-panel-keys'
import { readTuiScreen } from '../../../../shared/native-chat-tui-dialog'

const OPEN_POLL_MS = 300
const IDLE_EVERY = 3
const SETTLE_POLL_MS = 50
const SETTLE_MAX_MS = 700

export type NativeChatTuiPanelControl = {
  panel: ChatTuiPanel
  busy: boolean
  choose: (row: ChatTuiPanelRow) => void
  back: () => void
  close: () => void
  setSearch: (next: string) => void
  /** Types `text` into the view, then Enter on its own: one write with both is not submitted. */
  submitText: (text: string) => void
  showMore: (direction: 'above' | 'below') => void
}

function notifyUnreachable(): void {
  toast.info(
    translate(
      'components.native-chat.tuiPanel.unreachable',
      "That row can't be picked from the chat. Open the terminal to pick it."
    )
  )
}
const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** Claude Code's overlays, first-run screens and menus as a chat panel, driven with the keys the TUI reads (ORCA-1687, S2; ORCA-1708). */
export function useNativeChatTuiPanel(args: {
  enabled: boolean
  readTerminalScreen: (() => string | null) | undefined
  sendRaw: (raw: string) => void
}): NativeChatTuiPanelControl | null {
  const { enabled, readTerminalScreen, sendRaw } = args
  const [panel, setPanel] = useState<ChatTuiPanel | null>(null)
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const aliveRef = useRef(true)
  const panelJsonRef = useRef('null')
  const sentSearchRef = useRef<string | null>(null)
  const beforeKeyRef = useRef<string | null>(null)
  const menuSinceRef = useRef<number | null>(null)

  const read = useCallback(
    (): ChatTuiPanel | null => readTuiScreen(readTerminalScreen?.() ?? null),
    [readTerminalScreen]
  )
  const refresh = useCallback((): ChatTuiPanel | null => {
    let next = enabled ? read() : null
    if (next?.kind !== 'tuiMenu') {
      menuSinceRef.current = null
    } else if (panelJsonRef.current === 'null') {
      menuSinceRef.current ??= Date.now()
      if (Date.now() - menuSinceRef.current < TUI_MENU_HOLD_MS) {
        next = null
      }
    }
    if (!next) {
      sentSearchRef.current = null
    }
    const json = JSON.stringify(next)
    if (json !== panelJsonRef.current) {
      panelJsonRef.current = json
      setPanel(next)
    }
    return next
  }, [enabled, read])

  useEffect(() => {
    aliveRef.current = true
    return () => {
      aliveRef.current = false
    }
  }, [])

  useEffect(() => {
    refresh()
    if (!enabled || !readTerminalScreen) {
      return undefined
    }
    let ticks = 0
    const interval = setInterval(() => {
      ticks += 1
      const idle = panelJsonRef.current === 'null'
      if (
        busyRef.current ||
        document.visibilityState !== 'visible' ||
        (idle && ticks % IDLE_EVERY !== 0)
      ) {
        return
      }
      refresh()
    }, OPEN_POLL_MS)
    return () => clearInterval(interval)
  }, [enabled, readTerminalScreen, refresh])

  const settle = useCallback(async (): Promise<void> => {
    const before = beforeKeyRef.current
    const end = Date.now() + SETTLE_MAX_MS
    while (Date.now() < end && aliveRef.current) {
      await wait(SETTLE_POLL_MS)
      if ((readTerminalScreen?.() ?? null) !== before) {
        await wait(SETTLE_POLL_MS)
        return
      }
    }
  }, [readTerminalScreen])

  const run = useCallback(
    (action: () => Promise<void>): void => {
      if (busyRef.current) {
        return
      }
      busyRef.current = true
      setBusy(true)
      void action().finally(() => {
        busyRef.current = false
        if (aliveRef.current) {
          setBusy(false)
          refresh()
        }
      })
    },
    [refresh]
  )

  const press = useCallback(
    (key: string): void => {
      if (aliveRef.current) {
        if (key === ESC) {
          sentSearchRef.current = null
        }
        beforeKeyRef.current = readTerminalScreen?.() ?? null
        sendRaw(key)
      }
    },
    [readTerminalScreen, sendRaw]
  )

  const driver = useMemo<TuiPanelKeyDriver>(
    () => ({
      read,
      press,
      settle,
      pause: () => wait(SETTLE_POLL_MS),
      alive: () => aliveRef.current
    }),
    [press, read, settle]
  )

  const choose = useCallback(
    (row: ChatTuiPanelRow): void =>
      run(async () => {
        if ((await chooseTuiPanelRow(driver, row)) === 'unreachable') {
          notifyUnreachable()
        }
      }),
    [driver, run]
  )
  const back = useCallback((): void => run(() => pressTuiPanelBack(driver)), [driver, run])
  const close = useCallback((): void => run(() => closeTuiPanel(driver)), [driver, run])

  const setSearch = useCallback(
    (next: string): void => {
      const keys = tuiPanelSearchEdit(sentSearchRef.current ?? panel?.search ?? '', next)
      sentSearchRef.current = next
      if (keys) {
        press(keys)
      }
    },
    [panel?.search, press]
  )

  const showMore = useCallback(
    (direction: 'above' | 'below'): void => run(() => showMoreTuiPanel(driver, direction)),
    [driver, run]
  )
  const submitText = useCallback(
    (text: string): void => run(() => submitTuiPanelText(driver, text)),
    [driver, run]
  )

  return enabled && panel
    ? { panel, busy, choose, back, close, setSearch, showMore, submitText }
    : null
}
