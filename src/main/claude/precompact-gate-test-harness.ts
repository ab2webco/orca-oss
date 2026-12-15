import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll } from 'vitest'
import { getPreCompactGateScript } from './precompact-gate-script'

export const dir = mkdtempSync(join(tmpdir(), 'orca-precompact-gate-'))
const isWindows = process.platform === 'win32'
const scriptPath = join(dir, isWindows ? 'gate.cmd' : 'gate.sh')
writeFileSync(scriptPath, getPreCompactGateScript('local'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

export const MIN = 60_000
export const HOLD = 2
export const ALLOW = 0

export type Turn = {
  model?: string
  context: number
  ageMs: number
  written?: { ephemeral1h: number; ephemeral5m: number }
  sidechain?: boolean
}

// Why this shape: a Claude Code 2.1.325 transcript line, keys in its order, with decoy keys in a
// tool input before the usage and a nested iterations usage after it.
export function assistantLine(turn: Turn): string {
  const written = turn.written ?? { ephemeral1h: 4000, ephemeral5m: 0 }
  const creation = written.ephemeral1h + written.ephemeral5m
  return JSON.stringify({
    parentUuid: 'p',
    isSidechain: turn.sidechain ?? false,
    type: 'assistant',
    message: {
      model: turn.model ?? 'claude-opus-5-5',
      id: 'msg_1',
      type: 'message',
      role: 'assistant',
      content: [
        {
          type: 'tool_use',
          name: 'Agent',
          input: {
            model: 'haiku',
            timestamp: '2001-01-01T00:00:00.000Z',
            usage: { input_tokens: 1 }
          }
        }
      ],
      stop_reason: 'tool_use',
      usage: {
        input_tokens: 10,
        cache_creation_input_tokens: creation,
        cache_read_input_tokens: turn.context - 10 - creation - 50,
        output_tokens: 50,
        cache_creation: {
          ephemeral_5m_input_tokens: written.ephemeral5m,
          ephemeral_1h_input_tokens: written.ephemeral1h
        },
        iterations: [{ input_tokens: 999_999_999, output_tokens: 1 }]
      }
    },
    requestId: 'req_1',
    uuid: 'u',
    timestamp: new Date(Date.now() - turn.ageMs).toISOString(),
    userType: 'external',
    cwd: '/work',
    sessionId: 's',
    version: '2.1.325'
  })
}

let fileCount = 0
export function transcriptOf(lines: string[]): string {
  const path = join(dir, `t${fileCount++}.jsonl`)
  writeFileSync(path, lines.map((line) => `${line}\n`).join(''))
  return path
}

/** A fresh folder holding `settings.json` (raw text, or an object written as JSON). */
export function settingsDir(settings: unknown, name = 'settings.json'): string {
  const path = join(dir, `s${fileCount++}`)
  mkdirSync(path, { recursive: true })
  const text = typeof settings === 'string' ? settings : JSON.stringify(settings, null, 2)
  writeFileSync(join(path, name), text)
  return path
}

/** A project folder whose `.claude/` holds the given settings files. */
export function projectDir(files: Record<string, unknown>): string {
  const path = join(dir, `p${fileCount++}`)
  mkdirSync(join(path, '.claude'), { recursive: true })
  for (const [name, settings] of Object.entries(files)) {
    writeFileSync(join(path, '.claude', name), JSON.stringify(settings))
  }
  return path
}

// What every managed account's settings carry today (auto-compact-window-seed.ts).
export const SEEDED_400K = {
  hooks: { PreCompact: [{ matcher: 'auto', hooks: [{ type: 'command', command: 'gate' }] }] },
  modelSettings: {
    'claude-opus-5-5': { autoCompactWindow: 400_000 },
    'claude-sonnet-5-5': { autoCompactWindow: 400_000 }
  }
}
export const seededConfigDir = settingsDir(SEEDED_400K)

// Why these keys: the PreCompact input Claude Code 2.1.325 sent in the ORCA-1030 probe.
export function hookInput(transcriptPath: string, cwd = '/work'): string {
  return JSON.stringify({
    session_id: 's',
    transcript_path: transcriptPath,
    cwd,
    prompt_id: 'p',
    hook_event_name: 'PreCompact',
    trigger: 'auto',
    custom_instructions: null
  })
}

/** Runs the gate as Claude Code does; the managed account's 400k vault unless env says otherwise. */
export function runGate(input: string, env: Record<string, string> = {}): number | null {
  const [command, args] = isWindows
    ? ['cmd.exe', ['/d', '/c', scriptPath]]
    : ['/bin/sh', [scriptPath]]
  const result = spawnSync(command, args, {
    input,
    env: {
      PATH: process.env.PATH ?? '',
      SystemRoot: process.env.SystemRoot ?? '',
      ORCA_PANE_KEY: 'pane',
      CLAUDE_CONFIG_DIR: seededConfigDir,
      ...env
    },
    timeout: 15_000
  })
  return result.status
}

export const gate = (
  turns: Turn[],
  env: Record<string, string> = {},
  cwd = '/work'
): number | null => runGate(hookInput(transcriptOf(turns.map(assistantLine)), cwd), env)
