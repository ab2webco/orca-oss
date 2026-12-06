import { spawnSync } from 'node:child_process'
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import {
  cacheEnvOf,
  cacheTtlOf
} from '../../../resources/claude-plugins/orca-game/hooks/steward-cache'
import {
  getPreCompactGateScript,
  PRECOMPACT_GATE_CEILING,
  PRECOMPACT_GATE_DUE
} from './precompact-gate-script'

const dir = mkdtempSync(join(tmpdir(), 'orca-precompact-gate-'))
const isWindows = process.platform === 'win32'
const scriptPath = join(dir, isWindows ? 'gate.cmd' : 'gate.sh')
writeFileSync(scriptPath, getPreCompactGateScript('local'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const MIN = 60_000
const WARM_BAND = Math.round((PRECOMPACT_GATE_DUE + PRECOMPACT_GATE_CEILING) / 2)
const BELOW_DUE = PRECOMPACT_GATE_DUE - 50_000

type Turn = {
  model?: string
  context: number
  ageMs: number
  written?: { ephemeral1h: number; ephemeral5m: number }
  sidechain?: boolean
}

// Why this shape: a Claude Code 2.1.325 transcript line, keys in its order, with decoy keys in a
// tool input before the usage and a nested iterations usage after it.
function assistantLine(turn: Turn): string {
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
function transcriptOf(lines: string[]): string {
  const path = join(dir, `t${fileCount++}.jsonl`)
  writeFileSync(path, lines.map((line) => `${line}\n`).join(''))
  return path
}

// Why these keys: the PreCompact input Claude Code 2.1.325 sent in the ORCA-1030 probe.
function hookInput(transcriptPath: string): string {
  return JSON.stringify({
    session_id: 's',
    transcript_path: transcriptPath,
    cwd: '/work',
    prompt_id: 'p',
    hook_event_name: 'PreCompact',
    trigger: 'auto',
    custom_instructions: null
  })
}

function runGate(input: string, env: Record<string, string> = {}): number | null {
  const [command, args] = isWindows
    ? ['cmd.exe', ['/d', '/c', scriptPath]]
    : ['/bin/sh', [scriptPath]]
  const result = spawnSync(command, args, {
    input,
    env: {
      PATH: process.env.PATH ?? '',
      SystemRoot: process.env.SystemRoot ?? '',
      ORCA_PANE_KEY: 'pane',
      ...env
    },
    timeout: 15_000
  })
  return result.status
}

const gate = (turns: Turn[], env: Record<string, string> = {}): number | null =>
  runGate(hookInput(transcriptOf(turns.map(assistantLine))), env)

const HOLD = 2
const ALLOW = 0

describe('PreCompact gate bands (ORCA-1030)', () => {
  it('holds below the due point, even while the cache is warm', () => {
    expect(gate([{ context: BELOW_DUE, ageMs: 1 * MIN }])).toBe(HOLD)
    expect(gate([{ context: BELOW_DUE, ageMs: 120 * MIN }])).toBe(HOLD)
  })

  it('between the due point and the ceiling, allows only while the cache is warm', () => {
    expect(gate([{ context: WARM_BAND, ageMs: 10 * MIN }])).toBe(ALLOW)
    expect(gate([{ context: WARM_BAND, ageMs: 61 * MIN }])).toBe(HOLD)
  })

  it('always allows at or above the ceiling', () => {
    expect(gate([{ context: PRECOMPACT_GATE_CEILING, ageMs: 120 * MIN }])).toBe(ALLOW)
  })

  it('places the ceiling below the 1M blocking limit and the due point at 75% of it', () => {
    expect(PRECOMPACT_GATE_CEILING).toBe(850_000)
    expect(PRECOMPACT_GATE_DUE).toBe(637_500)
  })

  it('judges the last main-thread assistant turn, skipping sidechain and synthetic lines', () => {
    const turns: Turn[] = [
      { context: WARM_BAND, ageMs: 120 * MIN },
      { context: BELOW_DUE, ageMs: 1 * MIN },
      { context: PRECOMPACT_GATE_CEILING + 1, ageMs: 1 * MIN, sidechain: true },
      { context: PRECOMPACT_GATE_CEILING + 1, ageMs: 1 * MIN, model: '<synthetic>' }
    ]
    expect(gate(turns)).toBe(HOLD)
  })
})

describe('PreCompact gate fails open', () => {
  it('allows a model whose window it does not know', () => {
    expect(gate([{ context: BELOW_DUE, ageMs: 1 * MIN, model: 'claude-sonnet-4-6' }])).toBe(ALLOW)
  })

  it('allows a missing transcript, garbage, an empty payload and a session outside Orca', () => {
    expect(runGate(hookInput(join(dir, 'missing.jsonl')))).toBe(ALLOW)
    expect(runGate(hookInput(transcriptOf(['{not json', '\u0000\u0001'])))).toBe(ALLOW)
    expect(runGate('')).toBe(ALLOW)
    expect(runGate('not json at all')).toBe(ALLOW)
    const held = hookInput(transcriptOf([assistantLine({ context: BELOW_DUE, ageMs: MIN })]))
    expect(runGate(held, { ORCA_PANE_KEY: '' })).toBe(ALLOW)
  })

  it('reads only the tail, so a turn older than the last 256 KiB is not seen', () => {
    const path = transcriptOf([assistantLine({ context: BELOW_DUE, ageMs: MIN })])
    const filler = `${JSON.stringify({ type: 'user', message: { content: 'x'.repeat(4096) } })}\n`
    appendFileSync(path, filler.repeat(70))
    expect(runGate(hookInput(path))).toBe(ALLOW)
  })
})

describe('PreCompact gate TTL agrees with steward-cache', () => {
  const envCases: Record<string, string>[] = [
    {},
    { ANTHROPIC_API_KEY: 'sk' },
    { ANTHROPIC_API_KEY: 'sk', CLAUDE_CODE_PROMPT_CACHE_TTL: '1h' },
    { ANTHROPIC_API_KEY: 'sk', ENABLE_PROMPT_CACHING_1H: '1' },
    { CLAUDE_CODE_USE_BEDROCK: '1' },
    { CLAUDE_CODE_USE_VERTEX: '0' },
    { FORCE_PROMPT_CACHING_5M: '1', CLAUDE_CODE_PROMPT_CACHE_TTL: '1h' },
    { CLAUDE_CODE_PROMPT_CACHE_TTL: '5m' }
  ]
  it.each(envCases)('before any write names a TTL, env %o', (env) => {
    const expected = cacheEnvOf(env).ttl === '1h' ? ALLOW : HOLD
    const written = { ephemeral1h: 0, ephemeral5m: 0 }
    expect(gate([{ context: WARM_BAND, ageMs: 10 * MIN, written }], env)).toBe(expected)
  })

  it.each([
    [{ ephemeral1h: 4000, ephemeral5m: 0 }, { ANTHROPIC_API_KEY: 'sk' }],
    [{ ephemeral1h: 0, ephemeral5m: 4000 }, {}]
  ])('the last write %o wins over the login %o', (written, env) => {
    const expected = cacheTtlOf(written, cacheEnvOf(env).login) === '1h' ? ALLOW : HOLD
    expect(gate([{ context: WARM_BAND, ageMs: 10 * MIN, written }], env)).toBe(expected)
  })
})
