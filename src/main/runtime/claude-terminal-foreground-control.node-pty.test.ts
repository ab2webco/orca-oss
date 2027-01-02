import { spawnSync } from 'node:child_process'
import { constants, copyFileSync, linkSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as pty from 'node-pty'
import { afterEach, describe, expect, it } from 'vitest'
import type { RuntimeTerminalSend } from '../../shared/runtime-types'
import type { ClaudeTerminalSwitchCapture } from '../claude-accounts/atomic-terminal-account-switch'
import {
  awaitClaudeTerminalSourceForeground,
  stopClaudeTerminalForegroundAgent,
  type ClaudeTerminalForegroundRuntime
} from './claude-terminal-foreground-control'

/**
 * The switch's stop step was only ever proven against port mocks that resolved
 * "the agent exited" on demand (ORCA-167). These cases run it against a real
 * PTY hosting a TUI that honors the real Claude quit contract: Ctrl+C is a
 * keystroke, not a signal, and only a second press inside the arm window quits.
 */
const ARM_WINDOW_MS = 2_000
const READY_MARKER = 'FAKE_CLAUDE_READY'
const QUIT_MARKER = 'FAKE_CLAUDE_QUIT'
const CLEARED_MARKER = 'FAKE_CLAUDE_INPUT_CLEARED'
const HINT = 'Press Ctrl-C again to exit'

const describePosix = process.platform === 'win32' ? describe.skip : describe
const hasBash = process.platform !== 'win32' && spawnSync('bash', ['--version']).status === 0
const itWithBash = hasBash ? it : it.skip

const FAKE_CLAUDE_TUI = `const ARM_WINDOW_MS = ${ARM_WINDOW_MS}
let armedAt = 0
let pendingInput = process.argv[2] === 'dirty'
// Why raw mode: it clears ISIG, so the tty never turns \\x03 into SIGINT — the
// same reason a single interrupt cannot kill a real Claude TUI.
process.stdin.setRawMode(true)
process.stdin.resume()
process.on('SIGINT', () => {})
process.stdout.write('${READY_MARKER}\\r\\n')
process.stdin.on('data', (chunk) => {
  for (const byte of chunk) {
    if (byte !== 0x03) {
      continue
    }
    // A composer holding typed text spends the first press clearing it, so that
    // press neither arms the exit nor prints the hint.
    if (pendingInput) {
      pendingInput = false
      process.stdout.write('${CLEARED_MARKER}\\r\\n')
      continue
    }
    const now = Date.now()
    if (armedAt !== 0 && now - armedAt <= ARM_WINDOW_MS) {
      process.stdout.write('${QUIT_MARKER} gap=' + (now - armedAt) + '\\r\\n')
      process.exit(0)
    }
    armedAt = now
    process.stdout.write('${HINT}\\r\\n')
  }
})
`

type LivePane = {
  runtime: ClaudeTerminalForegroundRuntime
  transcript(): string
  foreground(): string
  dispose(): void
}

const panes: LivePane[] = []
const tempDirs: string[] = []

afterEach(() => {
  while (panes.length > 0) {
    panes.pop()?.dispose()
  }
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function waitFor(predicate: () => boolean, timeoutMs = 15_000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (!predicate()) {
    if (Date.now() >= deadline) {
      throw new Error('Timed out waiting for the PTY to reach the expected state')
    }
    await delay(50)
  }
}

/**
 * `orca claude-teams` execs the Orca binary as Node and keeps it in front of the
 * Claude it spawns, so a lead's pane names the wrapper, never `claude` (ORCA-1838).
 */
const AGENT_TEAMS_WRAPPER = `const { spawnSync } = require('node:child_process')
const run = spawnSync(process.execPath, process.argv.slice(2), { stdio: 'inherit' })
process.exit(run.status ?? 1)
`

/** A Node the kernel names `orca`, as the Agent Teams wrapper's process is named. */
function orcaNamedNode(dir: string): string {
  const target = join(dir, 'orca')
  try {
    linkSync(process.execPath, target)
  } catch {
    copyFileSync(process.execPath, target, constants.COPYFILE_FICLONE)
  }
  return target
}

/** Starts a real PTY whose foreground job is the fake Claude TUI. */
async function startPaneRunningFakeClaude(
  options: { dirtyInput?: boolean; behindAgentTeamsWrapper?: boolean } = {}
): Promise<LivePane> {
  const dir = mkdtempSync(join(tmpdir(), 'orca-claude-stop-'))
  tempDirs.push(dir)
  const scriptPath = join(dir, 'fake-claude-tui.cjs')
  writeFileSync(scriptPath, FAKE_CLAUDE_TUI)
  const wrapperPath = join(dir, 'agent-teams-wrapper.cjs')
  writeFileSync(wrapperPath, AGENT_TEAMS_WRAPPER)

  const shell = 'bash'
  const proc = pty.spawn(shell, ['--noprofile', '--norc', '-i'], {
    name: 'xterm-256color',
    cols: 100,
    rows: 30,
    cwd: dir,
    env: { ...process.env, PS1: '$ ' } as Record<string, string>
  })

  let transcript = ''
  proc.onData((data) => {
    transcript += data
  })

  const pane: LivePane = {
    // Why not a port mock: both effects go through the real PTY, so the stop
    // only "works" if the keystrokes really quit the TUI and the foreground
    // really transitions back to the shell.
    runtime: {
      sendTerminal: async (_handle, action): Promise<RuntimeTerminalSend> => {
        const payload = `${action.text ?? ''}${action.enter ? '\r' : ''}${action.interrupt ? '\x03' : ''}`
        proc.write(payload)
        return { handle: _handle, accepted: true, bytesWritten: Buffer.byteLength(payload) }
      },
      // Mirrors LocalPtyProvider: both facts derive from the tty's foreground
      // process group, compared against the shell the pane spawned.
      inspectTerminalProcess: async () => ({
        foregroundProcess: proc.process,
        hasChildProcesses: proc.process !== shell
      })
    },
    transcript: () => transcript,
    foreground: () => proc.process,
    dispose: () => {
      try {
        proc.kill('SIGKILL')
      } catch {
        // The pane may already be gone.
      }
    }
  }
  panes.push(pane)

  // Job control gives the foreground job its own process group, which is what
  // makes the pane's foreground observable the way a real Orca pane's is.
  const tuiArgs = `"${scriptPath}" ${options.dirtyInput ? 'dirty' : 'idle'}`
  proc.write(
    options.behindAgentTeamsWrapper
      ? `"${orcaNamedNode(dir)}" "${wrapperPath}" ${tuiArgs}\n`
      : `"${process.execPath}" ${tuiArgs}\n`
  )
  await waitFor(() => transcript.includes(READY_MARKER))
  await waitFor(() => proc.process !== shell)
  return pane
}

/**
 * Why wait instead of reading the transcript once: node-pty reports the spawned
 * shell as the foreground the moment the fake's process group is gone, while the
 * quit line it wrote just before exiting can still be in flight to onData (ORCA-801).
 */
async function waitForQuitMarker(pane: LivePane): Promise<void> {
  await waitFor(() => pane.transcript().includes(QUIT_MARKER), 5_000).catch(() => undefined)
  expect(pane.transcript()).toContain(QUIT_MARKER)
}

function captureFor(terminal: string): ClaudeTerminalSwitchCapture {
  return {
    operationId: 'claude-switch-orca-167',
    terminal,
    ptyId: 'pty-orca-167',
    paneKey: null,
    sourceAccountId: 'source-account',
    targetAccountId: 'target-account',
    runtime: 'host',
    wslDistro: null,
    cwd: '/tmp/orca-167',
    sessionId: 'session-orca-167',
    launchConfig: { agentCommand: 'claude', agentArgs: '', agentEnv: {} },
    platform: process.platform,
    shell: 'posix',
    capturedAt: 0
  }
}

describePosix('stopClaudeTerminalForegroundAgent against a live PTY', () => {
  itWithBash('quits a TUI that only exits on a second Ctrl+C inside the arm window', async () => {
    const pane = await startPaneRunningFakeClaude()

    const stopped = await stopClaudeTerminalForegroundAgent(pane.runtime, captureFor('term_live'))

    expect(stopped).toBe(true)
    await waitForQuitMarker(pane)
    expect(pane.foreground()).toBe('bash')
  })

  itWithBash('retries the chord when the first press only clears typed input', async () => {
    const pane = await startPaneRunningFakeClaude({ dirtyInput: true })

    const stopped = await stopClaudeTerminalForegroundAgent(pane.runtime, captureFor('term_live'))

    expect(stopped).toBe(true)
    expect(pane.transcript()).toContain(CLEARED_MARKER)
    await waitForQuitMarker(pane)
    expect(pane.foreground()).toBe('bash')
  })

  itWithBash('leaves the TUI running when only one Ctrl+C is delivered', async () => {
    const pane = await startPaneRunningFakeClaude()
    const foregroundBefore = pane.foreground()

    await pane.runtime.sendTerminal('term_live', { interrupt: true })
    await waitFor(() => pane.transcript().includes(HINT))
    await delay(ARM_WINDOW_MS / 2)

    expect(pane.transcript()).not.toContain(QUIT_MARKER)
    expect(pane.foreground()).toBe(foregroundBefore)
  })
})

describePosix('a self-switch on a lead pane against a live PTY', () => {
  itWithBash(
    'sees the Agent Teams wrapper as the agent, then quits it back to the shell',
    async () => {
      const pane = await startPaneRunningFakeClaude({ behindAgentTeamsWrapper: true })
      // Why the basename: Linux names the foreground by argv[0], here the wrapper's full path.
      const foreground = pane.foreground()
      expect(foreground.split('/').pop(), `pane foreground was ${foreground}`).toBe('orca')

      const reclaimed = await awaitClaudeTerminalSourceForeground(
        pane.runtime,
        captureFor('term_lead')
      )
      expect(reclaimed).toBe(true)

      const stopped = await stopClaudeTerminalForegroundAgent(pane.runtime, captureFor('term_lead'))
      expect(stopped).toBe(true)
      await waitForQuitMarker(pane)
      expect(pane.foreground()).toBe('bash')
    },
    40_000
  )
})
