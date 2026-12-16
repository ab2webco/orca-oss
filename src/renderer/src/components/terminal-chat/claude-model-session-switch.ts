import { readClaudeModelPicker } from '../../../../shared/claude-model-picker-screen'
import type {
  ClaudeModelSessionDriver,
  ClaudeModelSessionSwitch
} from '../../../../shared/claude-model-session-switch'
import { translate } from '@/i18n/i18n'
import { sendRuntimePtyInput } from '@/runtime/runtime-terminal-inspection'
import type { NativeChatResolvedTarget } from './native-chat-composer-target'
import { screenTextFromSerialized } from '../../../../shared/native-chat-tui-panel'

const POLL_MS = 50
const SETTLE_MAX_MS = 700
const PICKER_WAIT_MS = 4_000

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** Reads the pane's screen and writes keys to its PTY, local, SSH or on a paired host alike. */
export function claudePickerDriver(
  target: NativeChatResolvedTarget,
  readTerminalScreen: (() => string | null) | undefined,
  signal: AbortSignal
): ClaudeModelSessionDriver {
  const readScreen = (): string | null => {
    const raw = readTerminalScreen?.() ?? null
    return raw === null ? null : screenTextFromSerialized(raw)
  }
  const until = async (done: () => boolean, maxMs: number): Promise<void> => {
    const end = Date.now() + maxMs
    while (!done() && Date.now() < end && !signal.aborted) {
      await wait(POLL_MS)
    }
  }
  return {
    readScreen,
    press: (key) => {
      if (!signal.aborted) {
        sendRuntimePtyInput(target.settings, target.ptyId, key)
      }
    },
    settle: async () => {
      const before = readScreen()
      await until(() => readScreen() !== before, SETTLE_MAX_MS)
      // Why one more beat: Claude redraws a row in more than one write.
      await wait(POLL_MS)
    },
    waitForPicker: () => until(() => readClaudeModelPicker(readScreen()) !== null, PICKER_WAIT_MS)
  }
}

export function sessionSwitchError(outcome: Exclude<ClaudeModelSessionSwitch, 'switched'>): string {
  if (outcome === 'no-session-key') {
    return translate(
      'components.native-chat.sessionSwitch.noSessionOnlyPicker',
      "This Claude Code saves a model pick as the default for every new session, so the chat didn't switch. Update Claude Code to switch only this chat."
    )
  }
  if (outcome === 'unreachable') {
    return translate(
      'components.native-chat.sessionSwitch.pickerUnreachable',
      "That model or effort can't be picked in Claude's /model menu. Open the terminal to pick it."
    )
  }
  return translate(
    'components.native-chat.sessionSwitch.pickerDidNotOpen',
    "Claude's /model menu did not open. Open the terminal to check the model."
  )
}
