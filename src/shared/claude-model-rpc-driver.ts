import { readClaudeModelPicker } from './claude-model-picker-screen'
import type { ClaudeModelSessionDriver } from './claude-model-session-switch'

/** One runtime call with its result unwrapped, bound to the runtime that holds the pane. */
export type GameSteerCall = <TResult>(
  method: string,
  params: Record<string, unknown>
) => Promise<TResult>

export type GameSteerTiming = { pollMs: number; settleMaxMs: number; pickerWaitMs: number }

// Why slower than the chat's 50/700/4000: every read is a runtime call, on a paired host a network hop.
export const GAME_STEER_TIMING: GameSteerTiming = {
  pollMs: 120,
  settleMaxMs: 1_200,
  pickerWaitMs: 6_000
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** The pane's live screen through `terminal.read`; null when the host sends none (an older host). */
export async function readPaneScreen(
  call: GameSteerCall,
  terminal: string
): Promise<string | null> {
  const { terminal: read } = await call<{ terminal: { screen?: string[] } }>('terminal.read', {
    terminal,
    screen: true,
    limit: 1
  })
  return read.screen ? read.screen.join('\n') : null
}

/** Drives Claude's `/model` picker in a pane reached over the runtime: local, SSH or a paired host. */
export function claudeModelRpcDriver(
  call: GameSteerCall,
  terminal: string,
  client: { id: string; type: 'desktop' },
  timing: GameSteerTiming = GAME_STEER_TIMING
): ClaudeModelSessionDriver {
  const readScreen = (): Promise<string | null> => readPaneScreen(call, terminal)
  const until = async (done: () => Promise<boolean>, maxMs: number): Promise<void> => {
    const end = Date.now() + maxMs
    while (!(await done()) && Date.now() < end) {
      await wait(timing.pollMs)
    }
  }
  return {
    readScreen,
    press: (key) => call('terminal.send', { terminal, text: key, client }),
    settle: async () => {
      const before = await readScreen()
      await until(async () => (await readScreen()) !== before, timing.settleMaxMs)
      // Why one more beat: Claude redraws a row in more than one write.
      await wait(timing.pollMs)
    },
    waitForPicker: () =>
      until(async () => readClaudeModelPicker(await readScreen()) !== null, timing.pickerWaitMs)
  }
}
