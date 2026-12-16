import { useCallback, useRef, useState, type MutableRefObject } from 'react'
import { readClaudeModelPicker } from '../../../src/shared/claude-model-picker-screen'
import {
  CLAUDE_MODEL_PICKER_COMMAND,
  switchClaudeModelForSession,
  type ClaudeModelSessionDriver,
  type ClaudeModelSessionSwitch,
  type ClaudeModelSessionTarget
} from '../../../src/shared/claude-model-session-switch'
import { TERMINAL_READ_SCREEN_RUNTIME_CAPABILITY } from '../../../src/shared/protocol-version'
import type { RpcClient } from '../transport/rpc-client'
import {
  sendMobileNativeChatMessageWithOutcome,
  type MobileNativeChatSendOutcome
} from './mobile-native-chat-send'

// Why longer than the desktop's: every screen read is a host round trip, over the relay too.
const POLL_MS = 120
const SETTLE_MAX_MS = 2_000
const PICKER_WAIT_MS = 6_000
const READ_TIMEOUT_MS = 3_000

export type MobileClaudeSessionSwitch = ClaudeModelSessionSwitch | 'host-too-old' | 'not-sent'

type MobileTerminalClient = { id: string; type: 'mobile' }

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

async function hostReadsScreens(client: RpcClient): Promise<boolean | null> {
  try {
    const response = await client.sendRequest('status.get', undefined, {
      timeoutMs: READ_TIMEOUT_MS,
      failWhenDisconnected: true
    })
    if (!response.ok || !isRecord(response.result)) {
      return null
    }
    const capabilities = response.result.capabilities
    return (
      Array.isArray(capabilities) && capabilities.includes(TERMINAL_READ_SCREEN_RUNTIME_CAPABILITY)
    )
  } catch {
    return null
  }
}

/** Reads the pane's screen from its host and writes keys to it, for any host the phone pairs with. */
export function mobileClaudePickerDriver(args: {
  client: RpcClient
  terminal: string
  mobileClient?: MobileTerminalClient
}): ClaudeModelSessionDriver {
  const { client, terminal, mobileClient } = args
  let lastScreen: string | null = null
  let screenBeforeKey: string | null = null
  const readScreen = async (): Promise<string | null> => {
    try {
      const response = await client.sendRequest(
        'terminal.read',
        { terminal, screen: true },
        { timeoutMs: READ_TIMEOUT_MS, failWhenDisconnected: true }
      )
      const read = response.ok && isRecord(response.result) ? response.result.terminal : null
      const screen = isRecord(read) && Array.isArray(read.screen) ? read.screen : null
      lastScreen = screen ? screen.join('\n') : null
    } catch {
      lastScreen = null
    }
    return lastScreen
  }
  const until = async (done: () => Promise<boolean>, maxMs: number): Promise<void> => {
    const end = Date.now() + maxMs
    while (!(await done()) && Date.now() < end) {
      await wait(POLL_MS)
    }
  }
  return {
    readScreen,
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
    settle: () => until(async () => (await readScreen()) !== screenBeforeKey, SETTLE_MAX_MS),
    waitForPicker: () =>
      until(async () => readClaudeModelPicker(await readScreen()) !== null, PICKER_WAIT_MS)
  }
}

/** Opens Claude's /model picker on the pane and picks `target` with its session-only key. */
export async function switchMobileClaudeModelForSession(args: {
  client: RpcClient
  terminal: string
  mobileClient?: MobileTerminalClient
  /** Types a command into the pane through the chat's send seam. */
  typeCommand: (command: string) => Promise<MobileNativeChatSendOutcome>
  target: ClaudeModelSessionTarget
}): Promise<MobileClaudeSessionSwitch> {
  const supported = await hostReadsScreens(args.client)
  if (supported === null) {
    return 'not-sent'
  }
  if (!supported) {
    return 'host-too-old'
  }
  if ((await args.typeCommand(CLAUDE_MODEL_PICKER_COMMAND)) === 'rejected') {
    return 'not-sent'
  }
  return switchClaudeModelForSession(mobileClaudePickerDriver(args), args.target)
}

export function mobileClaudeSessionSwitchError(
  outcome: Exclude<MobileClaudeSessionSwitch, 'switched'>
): string {
  switch (outcome) {
    case 'host-too-old':
      return 'Update Orca on this computer to switch the model for this chat only. Nothing was changed.'
    case 'not-sent':
      return 'Model not changed (the computer did not answer)'
    case 'no-session-key':
      return "This Claude Code saves a model pick as the default for every new session, so the chat didn't switch. Update Claude Code to switch only this chat."
    case 'unreachable':
      return "That model or effort can't be picked in Claude's /model menu. Open the terminal to pick it."
    case 'no-picker':
      return "Claude's /model menu did not open. Open the terminal to check the model."
  }
}

/** The phone's session-only switch and the failure it keeps on the model sheet until dismissed. */
export function useMobileClaudeSessionSwitch(args: {
  client: RpcClient | null
  enabled: boolean
  handleRef: MutableRefObject<string | null>
  deviceTokenRef: MutableRefObject<string | null>
  typeCommand: (command: string) => Promise<MobileNativeChatSendOutcome>
}): {
  switchForSession: (target: ClaudeModelSessionTarget) => Promise<boolean>
  /** True while a switch drives /model on the pane. */
  switchingRef: MutableRefObject<boolean>
  failure: string | null
  dismissFailure: () => void
} {
  const { client, enabled, handleRef, deviceTokenRef, typeCommand } = args
  // Why not the composer banner: it sits under the open sheet and clears itself after 4 s.
  const [failure, setFailure] = useState<string | null>(null)
  const switchingRef = useRef(false)
  const switchForSession = useCallback(
    async (target: ClaudeModelSessionTarget): Promise<boolean> => {
      setFailure(null)
      const terminal = handleRef.current
      if (!client || !terminal || !enabled) {
        setFailure('Model not changed (disconnected)')
        return false
      }
      const deviceToken = deviceTokenRef.current
      switchingRef.current = true
      const outcome = await switchMobileClaudeModelForSession({
        client,
        terminal,
        ...(deviceToken ? { mobileClient: { id: deviceToken, type: 'mobile' as const } } : {}),
        typeCommand,
        target
      }).finally(() => {
        switchingRef.current = false
      })
      if (outcome !== 'switched') {
        setFailure(mobileClaudeSessionSwitchError(outcome))
      }
      return outcome === 'switched'
    },
    [client, deviceTokenRef, enabled, handleRef, typeCommand]
  )
  const dismissFailure = useCallback(() => setFailure(null), [])
  return { switchForSession, switchingRef, failure, dismissFailure }
}
