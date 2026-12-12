import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { GameMemberSteward } from '../../shared/orchestrator-game-member-steward'
import { getManagedStatusLineScript } from './statusline-script'
import {
  publishStatuslineStewardMark,
  statuslineStewardFileText,
  statuslineStewardMarkPath,
  statuslineStewardPaneKey
} from './statusline-steward-mark'

const T0 = Date.UTC(2026, 11, 11, 13, 20)
const decision = (at: number, over: object = {}) => ({
  at,
  moment: 'edit',
  phase: 'implement',
  from: { model: 'claude-opus-5-5', effort: 'medium' },
  to: { model: 'claude-opus-5-5', effort: 'high' },
  applied: true,
  source: 'plan',
  why: 'edit',
  ...over
})
const steward = (decisions: object[]): GameMemberSteward =>
  ({
    session: 's',
    ticket: 'ORCA-1',
    model: 'claude-opus-5-5',
    effort: 'high',
    phase: 'implement',
    plan: 'plan',
    standDown: null,
    pinned: { model: false, effort: false },
    stepsSeen: 1,
    decisions
  }) as unknown as GameMemberSteward

// ORCA-1692: the status line shows the steward's last move for five minutes, from a file Orca keeps.
describe('statuslineStewardFileText', () => {
  it('writes the expiry, the columns and the text for a recent raise, and nothing otherwise', () => {
    const text = statuslineStewardFileText(steward([decision(T0)]), T0 + 1000, false)
    const [expires, columns, ...mark] = text!.trim().split(' ')
    expect(Number(expires)).toBe((T0 + 5 * 60_000) / 1000)
    expect(mark.join(' ')).toMatch(/^↑ high · steward \d\d:\d\d$/)
    expect(Number(columns)).toBe([...mark.join(' ')].length)
    expect(statuslineStewardFileText(steward([decision(T0)]), T0 + 5 * 60_000, false)).toBeNull()
    expect(
      statuslineStewardFileText(steward([decision(T0, { applied: false })]), T0, false)
    ).toBeNull()
    expect(statuslineStewardFileText(null, T0, false)).toBeNull()
  })

  it('is ASCII for Windows, where cmd would print the arrow and the dot as mojibake', () => {
    const lowered = decision(T0, {
      from: { model: 'claude-opus-5-5', effort: 'high' },
      to: { model: 'claude-haiku-5-5', effort: 'low' }
    })
    expect(statuslineStewardFileText(steward([lowered]), T0, true)).toMatch(
      /^\d+ 3\d - Haiku 5\.5, low \/ steward \d\d:\d\d\r?\n$/
    )
    expect(statuslineStewardFileText(steward([lowered]), T0, true)).toMatch(/^[\x20-\x7e\r\n]+$/)
  })
})

describe('the pane key', () => {
  it("is the script's: the leaf after the last colon, path-safe", () => {
    expect(statuslineStewardPaneKey('tab-1:0000-aaaa')).toBe('0000-aaaa')
    expect(statuslineStewardPaneKey('tab-1:../x')).toBeNull()
    expect(statuslineStewardPaneKey('tab-1:')).toBeNull()
  })
})

describe('publishStatuslineStewardMark', () => {
  afterEach(() => vi.useRealTimers())

  it('keeps the file while the move is recent, and clears it when it ages out or the report drops', () => {
    vi.useFakeTimers()
    const pane = `tab-9:pub-${process.pid}-${Date.now()}`
    const path = statuslineStewardMarkPath(pane)!
    try {
      publishStatuslineStewardMark(pane, steward([decision(T0)]), T0 + 1000)
      expect(readFileSync(path, 'utf8')).toContain('steward')
      vi.advanceTimersByTime(5 * 60_000 + 1000)
      expect(existsSync(path)).toBe(false)
      publishStatuslineStewardMark(pane, steward([decision(T0)]), T0 + 1000)
      expect(existsSync(path)).toBe(true)
      publishStatuslineStewardMark(pane, null, T0 + 2000)
      expect(existsSync(path)).toBe(false)
    } finally {
      rmSync(path, { force: true })
    }
  })
})

describe.skipIf(process.platform === 'win32')('the posix script reading the file', () => {
  const dirs: string[] = []
  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  function run(file: string | null, withPane = true): Promise<string> {
    const dir = mkdtempSync(join(tmpdir(), 'orca-steward-line-'))
    dirs.push(dir)
    const script = join(dir, 'line.sh')
    writeFileSync(script, getManagedStatusLineScript('posix'))
    writeFileSync(join(dir, 'orca-claude-statusline-intro-leaf1'), '')
    if (file !== null) {
      writeFileSync(join(dir, 'orca-claude-statusline-steward-leaf1'), file)
    }
    return new Promise((resolve, reject) => {
      const child = spawn('sh', [script], {
        env: {
          PATH: process.env.PATH ?? '',
          TMPDIR: dir,
          ...(withPane ? { ORCA_PANE_KEY: 't:leaf1' } : {})
        }
      })
      let out = ''
      child.stdout.on('data', (chunk: Buffer) => (out += chunk.toString()))
      child.on('error', reject)
      child.on('close', () => resolve(out))
      child.stdin.write(JSON.stringify({ model: { display_name: 'Fable' } }))
      child.stdin.end()
    })
  }
  const soon = (): number => Math.floor(Date.now() / 1000) + 300

  it('prints a fresh mark, and nothing for an expired, malformed, missing or out-of-Orca one', async () => {
    expect(await run(`${soon()} 22 ↑ high · steward 08:20\n`)).toContain('↑ high · steward 08:20')
    expect(
      await run(`${Math.floor(Date.now() / 1000) - 1} 22 ↑ high · steward 08:20\n`)
    ).not.toContain('steward')
    expect(await run(`soon 22 ↑ high · steward 08:20\n`)).not.toContain('steward')
    expect(await run(`${soon()} 0 ↑ high · steward 08:20\n`)).not.toContain('steward')
    expect(await run(null)).not.toContain('steward')
    expect(await run(`${soon()} 22 ↑ high · steward 08:20\n`, false)).not.toContain('steward')
  })
})
