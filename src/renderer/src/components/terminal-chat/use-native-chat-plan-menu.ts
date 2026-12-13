import { useCallback, useEffect, useRef, useState } from 'react'
import { readPlanMenuFromScreen, type NativeChatPlanMenu } from './native-chat-plan-menu'

const POLL_MS = 400
// Why paced: Claude Code's input treats a digit, the text and Enter written together as one paste,
// so the feedback row is picked first, then the text, then Enter, each as its own write.
const FEEDBACK_TEXT_DELAY_MS = 400
const FEEDBACK_ENTER_DELAY_MS = 250

/** The plan menu Claude Code is showing, read from the screen while a plan card is up. */
export function useNativeChatPlanMenu(
  active: boolean,
  readTerminalScreen: (() => string | null) | undefined
): {
  menu: NativeChatPlanMenu | null
  sendFeedback: (key: string, text: string, write: (raw: string) => void) => void
} {
  const [menu, setMenu] = useState<NativeChatPlanMenu | null>(null)
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])

  useEffect(() => {
    if (!active || !readTerminalScreen) {
      setMenu(null)
      return
    }
    const read = (): void => {
      const next = readPlanMenuFromScreen(readTerminalScreen())
      setMenu((previous) => (JSON.stringify(previous) === JSON.stringify(next) ? previous : next))
    }
    read()
    const interval = setInterval(read, POLL_MS)
    return () => clearInterval(interval)
  }, [active, readTerminalScreen])

  useEffect(
    () => () => {
      timers.current.forEach(clearTimeout)
      timers.current = []
    },
    []
  )

  const sendFeedback = useCallback(
    (key: string, text: string, write: (raw: string) => void): void => {
      // Why one line: a newline would submit the feedback early.
      const line = text.replace(/\s+/g, ' ').trim()
      if (!line) {
        return
      }
      write(key)
      timers.current.push(
        setTimeout(() => {
          write(line)
          timers.current.push(setTimeout(() => write('\r'), FEEDBACK_ENTER_DELAY_MS))
        }, FEEDBACK_TEXT_DELAY_MS)
      )
    },
    []
  )

  return { menu, sendFeedback }
}
