import { describe, expect, it, vi } from 'vitest'
import screens from '../../renderer/src/components/native-chat/__fixtures__/claude-model-picker.json'
import firstRun from '../../renderer/src/components/terminal-chat/__fixtures__/claude-2.1.348-first-run-and-menus.json'
import { readClaudeModelPicker } from '../../shared/claude-model-picker-screen'
import { readTuiScreen } from '../../shared/native-chat-tui-dialog'
import { OrcaRuntimeService } from './orca-runtime'

vi.mock('electron', () => ({
  BrowserWindow: { fromId: vi.fn(() => null) },
  webContents: { fromId: vi.fn(() => null) },
  ipcMain: { on: vi.fn(), removeListener: vi.fn() },
  app: { getPath: vi.fn(() => '/tmp') }
}))

const WORKTREE = 'repo-1::/tmp/worktree-a'

async function claudePane(
  // The size the fixture was captured at, so rows do not wrap.
  size = { cols: 100, rows: 40 }
): Promise<{ runtime: OrcaRuntimeService; handle: string }> {
  const runtime = new OrcaRuntimeService()
  runtime.setPtyController({
    write: () => true,
    kill: () => true,
    getForegroundProcess: async () => null,
    getSize: () => size
  })
  runtime.attachWindow(1)
  runtime.syncWindowGraph(1, {
    tabs: [
      {
        tabId: 'tab-1',
        worktreeId: WORKTREE,
        title: 'Claude',
        activeLeafId: 'pane:1',
        layout: null
      }
    ],
    leaves: [
      {
        tabId: 'tab-1',
        worktreeId: WORKTREE,
        leafId: 'pane:1',
        paneRuntimeId: 1,
        ptyId: 'pty-1'
      }
    ]
  })
  const [terminal] = (await runtime.listTerminals()).terminals
  return { runtime, handle: terminal!.handle }
}

describe('terminal.read with screen (ORCA-1720)', () => {
  it("returns the pane's live screen, where Claude's /model picker reads after an in-place redraw", async () => {
    const { runtime, handle } = await claudePane()
    runtime.onPtyData('pty-1', screens.open346, 1)
    const opened = await runtime.readTerminal(handle, { screen: true })
    expect(readClaudeModelPicker(opened.screen?.join('\n'))).toMatchObject({
      effort: 'medium',
      hasSessionOnlyKey: true
    })

    // Claude repaints the picker in place after ↓↓↓ and ←.
    runtime.onPtyData('pty-1', `\u001b[H\u001b[2J${screens.moved346}`, 2)
    const moved = readClaudeModelPicker(
      (await runtime.readTerminal(handle, { screen: true })).screen?.join('\n')
    )
    expect(moved?.rows.findIndex((row) => row.selected)).toBe(3)
    expect(moved?.effort).toBe('low')
  })

  it('sends no screen unless the read asks for it, so the reply stays what older clients read', async () => {
    const { runtime, handle } = await claudePane()
    runtime.onPtyData('pty-1', screens.open346, 1)

    const read = await runtime.readTerminal(handle)

    expect(read.screen).toBeUndefined()
    expect(read.tail.length).toBeGreaterThan(0)
  })
})

// Why (ORCA-1708): the phone polls this read every 2 s while a chat is open, to show the screen
// Claude waits on as a card; a cursor past the last line keeps each reply to the screen alone.
describe('terminal.read for the phone screen card (ORCA-1708)', () => {
  it.each([
    ['onboardingTheme', 'themeDialog'],
    ['onboardingLoginUrl', 'login'],
    ['apiKeyDialog', 'apiKeyDialog'],
    ['configMenu', 'tuiMenu'],
    ['idle', null]
  ] as const)('returns %s as lines the screen readers take, with no tail', async (key, kind) => {
    const { runtime, handle } = await claudePane({ cols: 100, rows: 32 })
    runtime.onPtyData('pty-1', firstRun[key], 1)

    const read = await runtime.readTerminal(handle, {
      screen: true,
      cursor: Number.MAX_SAFE_INTEGER
    })

    expect(read.tail).toEqual([])
    expect(readTuiScreen(read.screen?.join('\n'))?.kind ?? null).toBe(kind)
  })
})
