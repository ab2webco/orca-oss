import {
  ARROW_DOWN,
  ARROW_UP,
  ENTER,
  ESC,
  type ChatTuiPanel,
  type ChatTuiPanelRow
} from './native-chat-tui-panel'

// Why held: the composer's model picker opens /model on the pane for about a second; a menu the
// person opened stays up until they answer it.
export const TUI_MENU_HOLD_MS = 1_500

/** Reads a pane's Claude Code overlay and writes the keys it reads, on the desktop or the phone. */
export type TuiPanelKeyDriver = {
  /** A promise where the screen is read over the wire (the phone). */
  read: () => ChatTuiPanel | null | Promise<ChatTuiPanel | null>
  press: (key: string) => void | Promise<unknown>
  /** Resolves once the screen changed after a key, or a short wait passed. */
  settle: () => Promise<void>
  /** The short gap between the presses of one scroll. */
  pause: () => Promise<void>
  alive: () => boolean
}

export type TuiPanelMove = 'done' | 'unreachable' | 'closed'

const MAX_MOVES = 60

/**
 * Presses ↑ or ↓ one row at a time until the row `targetKey` is the selected one, reading the
 * screen after each press: the list skips headings and scrolls, so a row index alone is not enough.
 */
export async function moveTuiPanelSelection(args: {
  targetKey: string
  /** A promise where the screen is read over the wire (the phone). */
  read: () => ChatTuiPanel | null | Promise<ChatTuiPanel | null>
  press: (key: string) => void | Promise<unknown>
  settle: () => Promise<void>
}): Promise<TuiPanelMove> {
  const first = args.read()
  // Why not a plain await: a desktop read is synchronous, and its first key goes out in the click's own task.
  let panel = first instanceof Promise ? await first : first
  const view = panel ? `${panel.kind}\u0000${panel.title}` : null
  for (let move = 0; move <= MAX_MOVES; move += 1) {
    if (!panel || `${panel.kind}\u0000${panel.title}` !== view) {
      return 'closed'
    }
    const current = panel.rows.findIndex((row) => row.selected)
    const target = panel.rows.findIndex((row) => row.key === args.targetKey)
    if (target === -1) {
      return 'unreachable'
    }
    if (current === target) {
      return 'done'
    }
    const before = panel.rows[current]?.key ?? null
    await args.press(current < target ? ARROW_DOWN : ARROW_UP)
    await args.settle()
    panel = await args.read()
    if (panel && (panel.rows.find((row) => row.selected)?.key ?? null) === before) {
      return 'unreachable'
    }
  }
  return 'unreachable'
}

/** Moves the selection onto `row`, then Enter. */
export async function chooseTuiPanelRow(
  driver: TuiPanelKeyDriver,
  row: ChatTuiPanelRow
): Promise<TuiPanelMove> {
  const moved = await moveTuiPanelSelection({ targetKey: row.key, ...driver })
  if (moved === 'done') {
    await driver.press(ENTER)
    await driver.settle()
  }
  return moved
}

export async function pressTuiPanelBack(driver: TuiPanelKeyDriver): Promise<void> {
  await driver.press(ESC)
  await driver.settle()
}

// Esc steps out one level at a time (search text, search, a sub-view), so press until it is gone.
export async function closeTuiPanel(driver: TuiPanelKeyDriver): Promise<void> {
  for (let presses = 0; presses < 4 && (await driver.read()) !== null; presses += 1) {
    await driver.press(ESC)
    await driver.settle()
  }
}

/** Scrolls the list past its last (or first) row by up to one page. */
export async function showMoreTuiPanel(
  driver: TuiPanelKeyDriver,
  direction: 'above' | 'below'
): Promise<void> {
  const current = await driver.read()
  const edge = direction === 'below' ? current?.rows.at(-1) : current?.rows[0]
  if (!current || !edge) {
    return
  }
  if ((await moveTuiPanelSelection({ targetKey: edge.key, ...driver })) !== 'done') {
    return
  }
  const hidden = direction === 'below' ? current.moreBelow : current.moreAbove
  const steps = Math.min(hidden, Math.max(1, current.rows.length - 1))
  for (let step = 0; step < steps && driver.alive(); step += 1) {
    await driver.press(direction === 'below' ? ARROW_DOWN : ARROW_UP)
    await driver.pause()
  }
  await driver.settle()
}

/** Types `text` into the view, then Enter on its own: one write with both is not submitted. */
export async function submitTuiPanelText(driver: TuiPanelKeyDriver, text: string): Promise<void> {
  await driver.press(text)
  await driver.settle()
  await driver.press(ENTER)
  await driver.settle()
}
