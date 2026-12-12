import {
  CLAUDE_PICKER_EFFORTS,
  findClaudePickerRow,
  readClaudeModelPicker,
  type ClaudeModelPicker
} from '../../../../shared/claude-model-picker-screen'
import { translate } from '@/i18n/i18n'
import { sendRuntimePtyInput } from '@/runtime/runtime-terminal-inspection'
import type { CatalogOptionApply } from '../../../../shared/agent-session-option-catalog'
import type { SessionOptionValue } from '../../../../shared/native-chat-session-options'
import type { NativeChatResolvedTarget } from './native-chat-composer-target'
import { ARROW_DOWN, ARROW_UP, ESC, screenTextFromSerialized } from './native-chat-tui-panel'

const ARROW_RIGHT = '\u001b[C'
const ARROW_LEFT = '\u001b[D'
/** The picker's key for "this session only"; Enter or a digit would save the account default. */
export const CLAUDE_PICKER_SESSION_ONLY_KEY = 's'
export const CLAUDE_MODEL_PICKER_COMMAND = '/model'
const MAX_MOVES = 20
const POLL_MS = 50
const SETTLE_MAX_MS = 700
const PICKER_WAIT_MS = 4_000
const EFFORTS: readonly string[] = CLAUDE_PICKER_EFFORTS

/** The model row to land on (null keeps the selected one) and the effort to set on it. */
export type ClaudeModelSessionTarget = {
  model: { id: string; label: string } | null
  effort: string | null
}

export type ClaudeModelSessionSwitch = 'switched' | 'no-picker' | 'no-session-key' | 'unreachable'

export type ClaudeModelSessionDriver = {
  readScreen: () => string | null
  press: (key: string) => void
  /** Resolves once the screen changed after a key, or a short wait passed. */
  settle: () => Promise<void>
  /** Resolves once the picker is up after `/model` was sent, or a wait passed. */
  waitForPicker: () => Promise<void>
}

const read = (driver: ClaudeModelSessionDriver): ClaudeModelPicker | null => {
  const raw = driver.readScreen()
  return readClaudeModelPicker(raw === null ? null : screenTextFromSerialized(raw))
}

async function step(
  driver: ClaudeModelSessionDriver,
  key: string,
  measure: (picker: ClaudeModelPicker) => number,
  before: ClaudeModelPicker
): Promise<ClaudeModelPicker | null> {
  driver.press(key)
  await driver.settle()
  const after = read(driver)
  // Why: a key that moved nothing (the list's end, the top effort) can never reach the target.
  return after && measure(after) !== measure(before) ? after : null
}

/**
 * Switches one Claude pane's model and effort through the `/model` picker's session-only key, so
 * the account's settings.json keeps its default (ORCA-1719). The picker must already be asked for.
 */
export async function switchClaudeModelForSession(
  driver: ClaudeModelSessionDriver,
  target: ClaudeModelSessionTarget
): Promise<ClaudeModelSessionSwitch> {
  await driver.waitForPicker()
  const opened = read(driver)
  const outcome: ClaudeModelSessionSwitch = !opened
    ? 'no-picker'
    : !opened.hasSessionOnlyKey
      ? 'no-session-key'
      : await steerPicker(driver, opened, target)
  // Why Esc on every miss: a picker left open waits for an Enter, which would save the default.
  driver.press(outcome === 'switched' ? CLAUDE_PICKER_SESSION_ONLY_KEY : ESC)
  return outcome
}

const selectedRow = (picker: ClaudeModelPicker): number =>
  picker.rows.findIndex((row) => row.selected)
const effortLevel = (picker: ClaudeModelPicker): number => EFFORTS.indexOf(picker.effort ?? '')

async function steerPicker(
  driver: ClaudeModelSessionDriver,
  opened: ClaudeModelPicker,
  target: ClaudeModelSessionTarget
): Promise<'switched' | 'unreachable'> {
  const row = target.model ? findClaudePickerRow(opened, target.model) : selectedRow(opened)
  if (row === null) {
    return 'unreachable'
  }
  const onRow = await steer(driver, opened, selectedRow, row, [ARROW_UP, ARROW_DOWN])
  const goal = target.effort ? EFFORTS.indexOf(target.effort) : null
  const done =
    onRow && goal !== null
      ? await steer(driver, onRow, effortLevel, goal, [ARROW_LEFT, ARROW_RIGHT])
      : onRow
  return done ? 'switched' : 'unreachable'
}

/** Presses `lower` or `raise` until `measure` reads `goal`; null when a key stops moving it. */
async function steer(
  driver: ClaudeModelSessionDriver,
  picker: ClaudeModelPicker,
  measure: (picker: ClaudeModelPicker) => number,
  goal: number,
  [lower, raise]: [string, string]
): Promise<ClaudeModelPicker | null> {
  let current = picker
  for (let moves = 0; measure(current) !== goal; moves += 1) {
    if (moves >= MAX_MOVES || measure(current) === -1 || goal === -1) {
      return null
    }
    const next = await step(driver, measure(current) < goal ? raise : lower, measure, current)
    if (!next) {
      return null
    }
    current = next
  }
  return current
}

/** Where the picker should land for this option; null for options the typed command applies. */
export function sessionOnlyTargetOf(
  args: {
    optionId: string
    value: SessionOptionValue
    apply: CatalogOptionApply
  },
  labelOf: (id: string) => string
): ClaudeModelSessionTarget | null {
  const midSession = args.apply.midSession
  if (midSession?.kind !== 'command' || !midSession.sessionOnlyPicker) {
    return null
  }
  if (args.optionId === 'model') {
    const id = String(args.value)
    return { model: { id, label: labelOf(id) }, effort: null }
  }
  // Why no row: the picker opens on the session's own model, and steering to Orca's tracked
  // model would switch the model back whenever that record is stale.
  return { model: null, effort: String(args.value) }
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** Reads the pane's screen and writes keys to its PTY, local, SSH or on a paired host alike. */
export function claudePickerDriver(
  target: NativeChatResolvedTarget,
  readTerminalScreen: (() => string | null) | undefined,
  signal: AbortSignal
): ClaudeModelSessionDriver {
  const readScreen = (): string | null => readTerminalScreen?.() ?? null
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
    waitForPicker: () =>
      until(() => {
        const raw = readScreen()
        return readClaudeModelPicker(raw === null ? null : screenTextFromSerialized(raw)) !== null
      }, PICKER_WAIT_MS)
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
