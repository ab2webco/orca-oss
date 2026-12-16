import {
  CLAUDE_PICKER_EFFORTS,
  findClaudePickerRow,
  readClaudeModelPicker,
  type ClaudeModelPicker
} from './claude-model-picker-screen'
import type { CatalogOptionApply } from './agent-session-option-catalog'
import type { SessionOptionValue } from './native-chat-session-options'

const ESC = '\u001b'
const ARROW_UP = '\u001b[A'
const ARROW_DOWN = '\u001b[B'
const ARROW_RIGHT = '\u001b[C'
const ARROW_LEFT = '\u001b[D'
/** The picker's key for "this session only"; Enter or a digit would save the account default. */
export const CLAUDE_PICKER_SESSION_ONLY_KEY = 's'
export const CLAUDE_MODEL_PICKER_COMMAND = '/model'
const MAX_MOVES = 20
const EFFORTS: readonly string[] = CLAUDE_PICKER_EFFORTS

/** The model row to land on (null keeps the selected one) and the effort to set on it. */
export type ClaudeModelSessionTarget = {
  model: { id: string; label: string } | null
  effort: string | null
}

export type ClaudeModelSessionSwitch = 'switched' | 'no-picker' | 'no-session-key' | 'unreachable'

export type ClaudeModelSessionDriver = {
  /** The pane's screen as plain text; a promise where the screen is read over the wire. */
  readScreen: () => string | null | Promise<string | null>
  press: (key: string) => void | Promise<unknown>
  /** Resolves once the screen changed after a key, or a short wait passed. */
  settle: () => Promise<void>
  /** Resolves once the picker is up after `/model` was sent, or a wait passed. */
  waitForPicker: () => Promise<void>
}

const read = async (driver: ClaudeModelSessionDriver): Promise<ClaudeModelPicker | null> =>
  readClaudeModelPicker(await driver.readScreen())

async function step(
  driver: ClaudeModelSessionDriver,
  key: string,
  measure: (picker: ClaudeModelPicker) => number,
  before: ClaudeModelPicker
): Promise<ClaudeModelPicker | null> {
  await driver.press(key)
  await driver.settle()
  const after = await read(driver)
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
  const opened = await read(driver)
  const outcome: ClaudeModelSessionSwitch = !opened
    ? 'no-picker'
    : !opened.hasSessionOnlyKey
      ? 'no-session-key'
      : await steerPicker(driver, opened, target)
  if (outcome === 'switched') {
    await driver.press(CLAUDE_PICKER_SESSION_ONLY_KEY)
  } else if (outcome !== 'no-picker' || (await read(driver))) {
    // Why only over a drawn picker: one left open waits for an Enter that would save the default,
    // while with none drawn `/model` went in as a prompt, and Esc would end the turn it started.
    await driver.press(ESC)
  }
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
