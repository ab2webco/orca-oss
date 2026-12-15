import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAgentHookMemorySftp } from '../agent-hooks/agent-hook-memory-sftp.test-fixture'
import { createManagedCommandMatcher } from '../agent-hooks/installer-utils'
import { ClaudeHookService } from './hook-service'

vi.mock('electron', () => ({ app: { getPath: () => '/tmp/userData' } }))

const GATE_FILE =
  process.platform === 'win32' ? 'claude-precompact-gate.cmd' : 'claude-precompact-gate.sh'
const isGate = createManagedCommandMatcher(GATE_FILE)
const USER_HOOK = { type: 'command', command: '/usr/local/bin/my-precompact' }

type Hook = { command: string; args?: string[]; timeout?: number }
type Definition = { matcher?: string; hooks: Hook[] }
type Settings = { hooks?: Record<string, Definition[]> }

const gateHook = (hook: Hook): boolean => isGate(hook.command) || hook.args?.some(isGate) === true

function gateEntries(settings: Settings): Definition[] {
  return (settings.hooks?.PreCompact ?? []).filter((definition) => definition.hooks.some(gateHook))
}

let home = ''
const settingsPath = (): string => join(home, '.claude', 'settings.json')
const readSettings = (): Settings => JSON.parse(readFileSync(settingsPath(), 'utf-8')) as Settings
const service = (version: string | null): ClaudeHookService =>
  new ClaudeHookService({ detectVersion: () => version })

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'orca-precompact-install-'))
  vi.stubEnv('HOME', home)
  vi.stubEnv('USERPROFILE', home)
})

afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(home, { recursive: true, force: true })
})

describe('PreCompact gate install (ORCA-1030, Claude Code 2.1.325 contract)', () => {
  it('registers the gate on automatic compaction only, beside a hook the person owns', () => {
    mkdirSync(join(home, '.claude'), { recursive: true })
    writeFileSync(
      settingsPath(),
      JSON.stringify({ hooks: { PreCompact: [{ hooks: [USER_HOOK] }] } })
    )
    service('2.1.325').install()
    service('2.1.325').install()

    const settings = readSettings()
    expect(settings.hooks?.PreCompact?.[0]).toEqual({ hooks: [USER_HOOK] })
    const entries = gateEntries(settings)
    expect(entries).toHaveLength(1)
    // Why `auto`: Claude Code 2.1.325 matches PreCompact on manual|auto, so a typed /compact is never held.
    expect(entries[0].matcher).toBe('auto')
    expect(entries[0].hooks).toHaveLength(1)
    expect(entries[0].hooks[0].timeout).toBe(5)
    expect(existsSync(join(home, '.orca', 'lab-hooks', GATE_FILE))).toBe(true)
  })

  it('keeps the status hook off PreCompact, so the gate is the only PreCompact command Orca owns', () => {
    service('2.1.325').install()
    const commands = (readSettings().hooks?.PreCompact ?? []).flatMap((d) => d.hooks)
    expect(commands.every(gateHook)).toBe(true)
  })

  it('skips the gate for a client older than the unknown-key floor', () => {
    service('2.1.100').install()
    expect(gateEntries(readSettings())).toHaveLength(0)
  })

  it('removes only its own entry on remove()', () => {
    mkdirSync(join(home, '.claude'), { recursive: true })
    writeFileSync(
      settingsPath(),
      JSON.stringify({ hooks: { PreCompact: [{ hooks: [USER_HOOK] }] } })
    )
    const svc = service('2.1.325')
    svc.install()
    svc.remove()
    expect(readSettings().hooks?.PreCompact).toEqual([{ hooks: [USER_HOOK] }])
  })

  it('reaches every managed account vault, new ones included', () => {
    const merged = service('2.1.325').ensureInjectedVaultInstrumentation(null)
    const entries = gateEntries(JSON.parse(merged!) as Settings)
    expect(entries).toHaveLength(1)
    expect(entries[0].matcher).toBe('auto')
  })

  it('writes the POSIX gate to an SSH or WSL host whose Claude version the relay probed', async () => {
    const { sftp, fs } = createAgentHookMemorySftp()
    await service('2.1.325').installRemote(sftp, '/home/dev', '2.1.325')

    const remote = JSON.parse(fs.files.get('/home/dev/.claude/settings.json')!) as Settings
    const entries = gateEntries(remote)
    expect(entries).toHaveLength(1)
    expect(entries[0].matcher).toBe('auto')
    expect(entries[0].hooks[0].command).toContain(
      '"$HOME/.orca/lab-hooks/claude-precompact-gate.sh"'
    )
    const script = fs.files.get('/home/dev/.orca/lab-hooks/claude-precompact-gate.sh')
    expect(script?.startsWith('#!/bin/sh')).toBe(true)
    expect(fs.modes.get('/home/dev/.orca/lab-hooks/claude-precompact-gate.sh')).toBe(0o755)
  })

  it('leaves an unprobed remote without the gate', async () => {
    const { sftp, fs } = createAgentHookMemorySftp()
    await service('2.1.325').installRemote(sftp, '/home/dev', null)
    const remote = JSON.parse(fs.files.get('/home/dev/.claude/settings.json')!) as Settings
    expect(remote.hooks?.PreCompact).toBeUndefined()
    expect(fs.files.has('/home/dev/.orca/lab-hooks/claude-precompact-gate.sh')).toBe(false)
  })

  it.skipIf(process.platform === 'win32')(
    'holds through the installed command, so the wrapper hands exit 2 back to Claude Code',
    () => {
      service('2.1.325').install()
      const command = gateEntries(readSettings())[0].hooks[0].command
      const transcript = join(home, 't.jsonl')
      const usage = { input_tokens: 100_000, output_tokens: 1 }
      const message = { model: 'claude-opus-5-5', usage }
      const line = { type: 'assistant', message, timestamp: new Date().toISOString() }
      writeFileSync(transcript, `${JSON.stringify(line)}\n`)
      const input = JSON.stringify({ transcript_path: transcript, trigger: 'auto' })
      // Why the window: with none named the gate allows, since it cannot read Claude Code's own.
      const env = {
        PATH: process.env.PATH ?? '',
        HOME: home,
        ORCA_PANE_KEY: 'pane',
        CLAUDE_CODE_AUTO_COMPACT_WINDOW: '400000'
      }
      expect(spawnSync('/bin/sh', ['-c', command], { input, env, timeout: 15_000 }).status).toBe(2)
    }
  )
})
