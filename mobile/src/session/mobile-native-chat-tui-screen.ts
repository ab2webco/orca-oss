import { readTuiScreen } from '../../../src/shared/native-chat-tui-dialog'
import type { ChatTuiPanel } from '../../../src/shared/native-chat-tui-panel'
import type { TuiPanelKeyDriver } from '../../../src/shared/native-chat-tui-panel-keys'
import type { RpcClient } from '../transport/rpc-client'
import { sendMobileNativeChatMessageWithOutcome } from './mobile-native-chat-send'

const READ_TIMEOUT_MS = 3_000
// Why longer than the desktop's: every screen read is a host round trip, over the relay too.
const SETTLE_POLL_MS = 150
const SETTLE_MAX_MS = 2_000
const SCROLL_PAUSE_MS = 120
// Why: a cursor past the pane's last line returns no tail rows, so a read ships only the screen.
const SCREEN_ONLY_CURSOR = Number.MAX_SAFE_INTEGER

type MobileTerminalClient = { id: string; type: 'mobile' }

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

/** The pane's screen as plain text from its host; null when the read failed or the host sends none. */
export async function readMobilePaneScreen(
  client: RpcClient,
  terminal: string
): Promise<string | null> {
  try {
    const response = await client.sendRequest(
      'terminal.read',
      { terminal, screen: true, cursor: SCREEN_ONLY_CURSOR },
      { timeoutMs: READ_TIMEOUT_MS, failWhenDisconnected: true }
    )
    const read = response.ok && isRecord(response.result) ? response.result.terminal : null
    const screen = isRecord(read) && Array.isArray(read.screen) ? read.screen : null
    return screen ? screen.join('\n') : null
  } catch {
    return null
  }
}

/** What Claude Code (or Codex) shows on the pane and waits on, read from its host (ORCA-1708). */
export async function readMobileTuiPanel(
  client: RpcClient,
  terminal: string
): Promise<ChatTuiPanel | null> {
  return readTuiScreen(await readMobilePaneScreen(client, terminal))
}

/** Drives a pane's overlay from the phone: reads its screen over the wire and writes keys to it. */
export function mobileTuiPanelDriver(args: {
  client: RpcClient
  terminal: string
  mobileClient?: MobileTerminalClient
  alive: () => boolean
}): TuiPanelKeyDriver {
  const { client, terminal, mobileClient, alive } = args
  let lastScreen: string | null = null
  let screenBeforeKey: string | null = null
  const readScreen = async (): Promise<string | null> => {
    lastScreen = await readMobilePaneScreen(client, terminal)
    return lastScreen
  }
  return {
    read: async () => readTuiScreen(await readScreen()),
    press: (key) => {
      // Why the screen from before the write: Claude can redraw before its ack reaches the phone.
      screenBeforeKey = lastScreen
      return sendMobileNativeChatMessageWithOutcome({
        client,
        terminal,
        text: key,
        enter: false,
        ...(mobileClient ? { mobileClient } : {})
      })
    },
    settle: async () => {
      const end = Date.now() + SETTLE_MAX_MS
      while (alive() && Date.now() < end) {
        await wait(SETTLE_POLL_MS)
        if ((await readScreen()) !== screenBeforeKey) {
          return
        }
      }
    },
    pause: () => wait(SCROLL_PAUSE_MS),
    alive
  }
}
