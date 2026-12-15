import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import {
  ARROW_DOWN,
  ARROW_UP,
  ENTER,
  ESC,
  moveTuiPanelSelection,
  tuiPanelSearchEdit,
  type ChatTuiPanel,
  type ChatTuiPanelRow
} from './native-chat-tui-panel'
import { readTuiScreen } from './native-chat-tui-dialog'

const OPEN_POLL_MS = 300
const IDLE_EVERY = 3
const SETTLE_POLL_MS = 50
const SETTLE_MAX_MS = 700
// Why held: the composer's model picker opens /model on the pane for about a second; a menu the
// person opened stays up until they answer it.
export const TUI_MENU_HOLD_MS = 1_500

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

  const choose = useCallback(
    (row: ChatTuiPanelRow): void =>
      run(async () => {
        const moved = await moveTuiPanelSelection({ targetKey: row.key, read, press, settle })
        if (moved === 'done') {
          press(ENTER)
          await settle()
        } else if (moved === 'unreachable') {
          notifyUnreachable()
        }
      }),
    [press, read, run, settle]
  )

  const back = useCallback(
    (): void =>
      run(async () => {
        press(ESC)
        await settle()
      }),
    [press, run, settle]
  )

  // Esc steps out one level at a time (search text, search, a sub-view), so press until it is gone.
  const close = useCallback(
    (): void =>
      run(async () => {
        for (let presses = 0; presses < 4 && read() !== null; presses += 1) {
          press(ESC)
          await settle()
        }
      }),
    [press, read, run, settle]
  )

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
    (direction: 'above' | 'below'): void =>
      run(async () => {
        const current = read()
        const edge = direction === 'below' ? current?.rows.at(-1) : current?.rows[0]
        if (!current || !edge) {
          return
        }
        if (
          (await moveTuiPanelSelection({ targetKey: edge.key, read, press, settle })) !== 'done'
        ) {
          return
        }
        const hidden = direction === 'below' ? current.moreBelow : current.moreAbove
        const steps = Math.min(hidden, Math.max(1, current.rows.length - 1))
        for (let step = 0; step < steps && aliveRef.current; step += 1) {
          press(direction === 'below' ? ARROW_DOWN : ARROW_UP)
          await wait(SETTLE_POLL_MS)
        }
        await settle()
      }),
    [press, read, run, settle]
  )

  const submitText = useCallback(
    (text: string): void =>
      run(async () => {
        press(text)
        await settle()
        press(ENTER)
        await settle()
      }),
    [press, run, settle]
  )

  return enabled && panel
    ? { panel, busy, choose, back, close, setSearch, showMore, submitText }
    : null
}
