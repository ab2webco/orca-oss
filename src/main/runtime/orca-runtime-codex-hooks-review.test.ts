import { describe, expect, it, vi } from 'vitest'
import screens from './__fixtures__/codex-hooks-review-0.177.4.json'
import { OrcaRuntimeService } from './orca-runtime'
import type { RuntimeTerminalAgentStatusEvent } from './orca-runtime'
import { RpcDispatcher } from './rpc/dispatcher'
import { TERMINAL_METHODS } from './rpc/methods/terminal'

vi.mock('electron', () => ({
  BrowserWindow: { fromId: vi.fn(() => null) },
  webContents: { fromId: vi.fn(() => null) },
  ipcMain: { on: vi.fn(), removeListener: vi.fn() },
  app: { getPath: vi.fn(() => '/tmp') }
}))

const WORKTREE = 'repo-1::/tmp/worktree-a'

async function codexPane(
  write: (ptyId: string, data: string) => boolean = () => true,
  onTerminalAgentStatus?: (event: RuntimeTerminalAgentStatusEvent) => void
): Promise<{ runtime: OrcaRuntimeService; handle: string }> {
  const runtime = new OrcaRuntimeService(null, undefined, { onTerminalAgentStatus })
  runtime.setPtyController({
    write,
    kill: () => true,
    getForegroundProcess: async () => 'codex',
    // The size the fixture was captured at.
    getSize: () => ({ cols: 120, rows: 40 })
  })
  runtime.attachWindow(1)
  runtime.syncWindowGraph(1, {
    tabs: [
      { tabId: 'tab-1', worktreeId: WORKTREE, title: 'Codex', activeLeafId: 'pane:1', layout: null }
    ],
    leaves: [
      { tabId: 'tab-1', worktreeId: WORKTREE, leafId: 'pane:1', paneRuntimeId: 1, ptyId: 'pty-1' }
    ]
  })
  const [terminal] = (await runtime.listTerminals()).terminals
  return { runtime, handle: terminal!.handle }
}

// The bytes Codex 0.177.4 printed for a CODEX_HOME with two unreviewed hooks: its composer first,
// then the "Hooks need review" dialog over it, footed `enter confirm · esc skip` (ORCA-1734).
describe('a Codex pane on "Hooks need review" (ORCA-1734)', () => {
  it('reads as a pane waiting on the person, not idle', async () => {
    const { runtime, handle } = await codexPane()
    runtime.onPtyData('pty-1', screens.hooksReview, 1)

    await expect(runtime.getTerminalAgentStatus(handle)).resolves.toMatchObject({
      status: 'permission'
    })
  })

  it('stops a start wait as blocked on the hooks review, so no brief is pasted into it', async () => {
    const { runtime, handle } = await codexPane()
    runtime.onPtyData('pty-1', screens.hooksReview, 1)

    await expect(
      runtime.waitForTerminal(handle, { condition: 'tui-idle', timeoutMs: 1000 })
    ).resolves.toMatchObject({ satisfied: false, blockedReason: 'codex-hooks-review-prompt' })
  })

  it('is ready again once the person continues without trusting', async () => {
    const { runtime, handle } = await codexPane()
    runtime.onPtyData('pty-1', screens.hooksReview, 1)
    runtime.onPtyData('pty-1', screens.afterContinue, 2)

    const wait = await runtime.waitForTerminal(handle, { condition: 'tui-idle', timeoutMs: 1000 })
    expect(wait.blockedReason).toBeUndefined()
    expect(wait.satisfied).toBe(true)
    await expect(runtime.getTerminalAgentStatus(handle)).resolves.not.toMatchObject({
      status: 'permission'
    })
  })

  it("sends the lead's `terminal send --text 3 --enter` as keys, which the dialog reads", async () => {
    const write = vi.fn((_ptyId: string, _data: string) => true)
    const { runtime, handle } = await codexPane(write)
    runtime.onPtyData('pty-1', screens.hooksReview, 1)

    const response = await new RpcDispatcher({ runtime, methods: TERMINAL_METHODS }).dispatch({
      id: 'req-1',
      authToken: 'tok',
      method: 'terminal.send',
      params: {
        terminal: handle,
        text: '3',
        enter: true,
        agentPrompt: true,
        client: { id: 'orca-cli', type: 'desktop' }
      }
    })

    expect(response.ok).toBe(true)
    // A bracketed paste of "3" leaves "1. Review hooks" selected, and its Enter opens that view.
    expect(write.mock.calls.map(([, data]) => data).join('')).toBe('3\r')
  })

  it('reports the pane as blocked on the dialog, since Codex fires no hook before its first prompt', async () => {
    const statuses: RuntimeTerminalAgentStatusEvent['payload'][] = []
    const { runtime } = await codexPane(undefined, (event) => statuses.push(event.payload))

    runtime.onPtyData('pty-1', screens.hooksReview, 1)
    expect(statuses).toEqual([
      { state: 'blocked', prompt: '', agentType: 'codex', toolName: 'Hooks need review' }
    ])

    runtime.onPtyData('pty-1', screens.afterContinue, 2)
    // The check runs on its throttle's trailing edge for output with no prompt keyword.
    await vi.waitFor(() => expect(statuses).toHaveLength(2))
    expect(statuses.at(-1)).toEqual({
      state: 'done',
      prompt: '',
      agentType: 'codex',
      sessionBoundary: true
    })
  })

  // Why: a full repaint can blank the dialog's rows in the line tail; reading "done" there showed a
  // member on the dialog as finished (flaky E2E, 4 of 12 runs). Only Codex's composer answers it.
  it('stays on the dialog when a repaint drops it from the tail, until Codex draws its composer', async () => {
    const statuses: RuntimeTerminalAgentStatusEvent['payload'][] = []
    const { runtime, handle } = await codexPane(undefined, (event) => statuses.push(event.payload))
    runtime.onPtyData('pty-1', screens.hooksReview, 1)

    runtime.onPtyData('pty-1', ERASE_DIALOG_ROWS, 200)
    await new Promise((resolve) => setTimeout(resolve, 120))
    expect(statuses.map((status) => status.state)).toEqual(['blocked'])
    expect(runtime.isTerminalOnCodexHooksReview(handle)).toBe(true)
    await expect(runtime.getTerminalAgentStatus(handle)).resolves.toMatchObject({
      status: 'permission'
    })

    runtime.onPtyData('pty-1', screens.afterContinue, 400)
    await vi.waitFor(() =>
      expect(statuses.map((status) => status.state)).toEqual(['blocked', 'done'])
    )
    expect(runtime.isTerminalOnCodexHooksReview(handle)).toBe(false)
  })
})

// The start of a repaint: Codex clears the dialog's rows before it draws them again.
const ERASE_DIALOG_ROWS = Array.from({ length: 12 }, (_, row) => `\x1b[${row + 1};1H\x1b[2K`).join(
  ''
)
