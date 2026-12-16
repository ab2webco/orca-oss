/**
 * Puts a fake `claude` on PATH for the structured Claude chat specs: the SDK's stream-json launch
 * runs the SDK tests' stand-in CLI, and any other launch (a terminal pane) records its argv and
 * waits like an interactive agent (ORCA-1775).
 */

import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

const STREAM_JSON_CLI = path.join(
  process.cwd(),
  'src/main/claude/__tests__/fake-claude-stream-json-cli.mjs'
)

/** The conversation id the stand-in CLI reports for every chat. */
export const FAKE_CLAUDE_SESSION_ID = '00000000-0000-4000-8000-000000000001'

export type FakeClaude = {
  binDir: string
  /** One line per terminal launch: its argv joined by spaces. */
  terminalArgvPath: string
  env: Record<string, string>
}

export function installFakeClaude(): FakeClaude {
  const binDir = mkdtempSync(path.join(tmpdir(), 'claude-chat-bin-'))
  const terminalArgvPath = path.join(binDir, 'terminal-argv.log')
  const wrapper = path.join(binDir, 'claude')
  writeFileSync(
    wrapper,
    [
      '#!/bin/sh',
      'for arg in "$@"; do',
      `  [ "$arg" = "stream-json" ] && FAKE_CLAUDE_ASSISTANT=1 exec "${process.execPath}" "${STREAM_JSON_CLI}" "$@"`,
      'done',
      // Why: Orca probes `claude --version` detached; a sleeping probe outlives an app quit inside its timeout and holds the worker's pipe.
      '[ "$1" = "--version" ] && echo "2.1.200 (Claude Code)" && exit 0',
      `printf '%s\\n' "$*" >> "${terminalArgvPath}"`,
      'echo "fake claude terminal: $*"',
      'exec sleep 600',
      ''
    ].join('\n')
  )
  chmodSync(wrapper, 0o755)
  const pathKey = Object.keys(process.env).find((key) => key.toLowerCase() === 'path') ?? 'PATH'
  const env = { [pathKey]: [binDir, process.env[pathKey] ?? ''].join(path.delimiter) }
  return { binDir, terminalArgvPath, env }
}

export function readFakeClaudeTerminalLaunches(fake: FakeClaude): string[] {
  return existsSync(fake.terminalArgvPath)
    ? readFileSync(fake.terminalArgvPath, 'utf8').split('\n').filter(Boolean)
    : []
}
