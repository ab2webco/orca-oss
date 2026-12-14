// Why: upstream Orca and Orca Lab both wrote ~/.orca/agent-hooks and the same settings.json
// statusLine, so upstream's forward-only claude-statusline.sh left Lab's line blank (ORCA-1733).
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SFTPWrapper } from 'ssh2'
import type * as HookEventVersionsModule from './hook-event-versions'

vi.mock('electron', () => ({ app: { getPath: () => '/tmp/userData' } }))
vi.mock('./hook-event-versions', async (importActual) => {
  const actual = await importActual<typeof HookEventVersionsModule>()
  return { ...actual, detectClaudeCodeVersion: () => '2.1.218' }
})

import { ClaudeHookService } from './hook-service'

const STATUSLINE_FILE =
  process.platform === 'win32' ? 'claude-statusline.cmd' : 'claude-statusline.sh'

// Upstream 1.4.309's statusLine and hook commands (src/main/agent-hooks/installation/commands/
// runtime-home-hook-command.ts at tag v1.4.309), reduced to the parts its ownership check reads.
const UPSTREAM_STATUSLINE_COMMAND =
  'if [ -f "${HOME-}/.orca/agent-hooks/claude-statusline.sh" ] && [ -r "${HOME-}/.orca/agent-hooks/claude-statusline.sh" ]; then /bin/sh "${HOME-}/.orca/agent-hooks/claude-statusline.sh"; else cat >/dev/null; fi'
const UPSTREAM_HOOK_COMMAND =
  '[ -n "${ORCA_PANE_KEY-}" ] || exit 0; /bin/sh "${HOME-}/.orca/agent-hooks/claude-hook.sh"'
const UPSTREAM_FORWARD_ONLY_STATUSLINE =
  '#!/bin/sh\n# upstream: POST to /statusline/claude, print nothing\ncat >/dev/null\n'

// Upstream's managed-hook-command-ownership.ts isManagedScriptPathValue: a script is its own only
// inside a folder named exactly `agent-hooks`. Lab's entries must never satisfy it.
function upstreamClaimsCommand(command: string): boolean {
  return /(?:^|\/)agent-hooks\/[^/"' ]+/.test(command.replaceAll('\\', '/'))
}

type Settings = {
  statusLine?: { type: string; command: string }
  hooks?: Record<string, { hooks?: { command: string; args?: string[] }[] }[]>
}

let home: string

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'orca-lab-hooks-'))
  vi.stubEnv('HOME', home)
  vi.stubEnv('USERPROFILE', home)
})

afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(home, { recursive: true, force: true })
})

function writeUpstreamState(): string {
  const settingsPath = join(home, '.claude', 'settings.json')
  mkdirSync(join(home, '.claude'), { recursive: true })
  writeFileSync(
    settingsPath,
    JSON.stringify({
      statusLine: { type: 'command', command: UPSTREAM_STATUSLINE_COMMAND },
      hooks: {
        Stop: [{ hooks: [{ type: 'command', command: UPSTREAM_HOOK_COMMAND }] }]
      }
    })
  )
  mkdirSync(join(home, '.orca', 'agent-hooks'), { recursive: true })
  writeFileSync(
    join(home, '.orca', 'agent-hooks', STATUSLINE_FILE),
    UPSTREAM_FORWARD_ONLY_STATUSLINE
  )
  writeFileSync(join(home, '.orca', 'agent-hooks', 'claude-statusline.installed'), '')
  return settingsPath
}

// Upstream's boot: it rewrites its forward-only script and, when it claims the statusLine slot
// (statusline-install.ts at v1.4.309), puts its own command there; a slot it reads as the
// user's is left alone.
function bootUpstream(settingsPath: string): void {
  writeFileSync(
    join(home, '.orca', 'agent-hooks', STATUSLINE_FILE),
    UPSTREAM_FORWARD_ONLY_STATUSLINE
  )
  const settings = JSON.parse(readFileSync(settingsPath, 'utf-8')) as Settings
  if (upstreamClaimsCommand(settings.statusLine?.command ?? '')) {
    settings.statusLine = { type: 'command', command: UPSTREAM_STATUSLINE_COMMAND }
    writeFileSync(settingsPath, JSON.stringify(settings))
  }
}

function allHookCommands(settings: Settings): string[] {
  return Object.values(settings.hooks ?? {}).flatMap((definitions) =>
    definitions.flatMap((definition) =>
      (definition.hooks ?? []).flatMap((hook) => [hook.command, ...(hook.args ?? [])])
    )
  )
}

describe('Lab owns its Claude hook and status-line scripts (ORCA-1733)', () => {
  it('takes back a status line upstream overwrote and points it at a script only Lab writes', () => {
    const settingsPath = writeUpstreamState()

    expect(new ClaudeHookService().install().state).toBe('installed')

    const settings = JSON.parse(readFileSync(settingsPath, 'utf-8')) as Settings
    const command = settings.statusLine?.command ?? ''
    expect(command).toContain('.orca/lab-hooks/claude-statusline')
    expect(upstreamClaimsCommand(command)).toBe(false)
    const labScript = readFileSync(join(home, '.orca', 'lab-hooks', STATUSLINE_FILE), 'utf-8')
    expect(labScript).toContain(
      process.platform === 'win32' ? '/statusline/claude' : 'orca_statusline_append'
    )
    // Upstream's own file is left to upstream.
    expect(readFileSync(join(home, '.orca', 'agent-hooks', STATUSLINE_FILE), 'utf-8')).toBe(
      UPSTREAM_FORWARD_ONLY_STATUSLINE
    )
  })

  // Why run the command: the owner's symptom was a blank line, which only the shell output shows.
  it.skipIf(process.platform === 'win32')(
    'still prints the status line after upstream boots again',
    () => {
      const settingsPath = writeUpstreamState()
      new ClaudeHookService().install()
      bootUpstream(settingsPath)
      const command =
        (JSON.parse(readFileSync(settingsPath, 'utf-8')) as Settings).statusLine?.command ?? ''

      const output = execFileSync('/bin/sh', ['-c', command], {
        input: JSON.stringify({ model: { display_name: 'Opus 5.5' } }),
        env: { HOME: home, PATH: process.env.PATH ?? '/usr/bin:/bin', COLUMNS: '120' },
        encoding: 'utf-8',
        timeout: 10_000
      })

      expect(output).toContain('Opus 5.5')
    }
  )

  it('replaces upstream hook entries with Lab ones upstream never claims', () => {
    const settingsPath = writeUpstreamState()

    new ClaudeHookService().install()

    const commands = allHookCommands(JSON.parse(readFileSync(settingsPath, 'utf-8')) as Settings)
    expect(commands).not.toContain(UPSTREAM_HOOK_COMMAND)
    expect(commands.some((command) => command.includes('lab-hooks'))).toBe(true)
    expect(commands.filter(upstreamClaimsCommand)).toEqual([])
    expect(existsSync(join(home, '.orca', 'lab-hooks', 'claude-precompact-gate.sh'))).toBe(
      process.platform !== 'win32'
    )
  })

  it('keeps an opt-out recorded before the move: an empty slot with the old marker stays empty', () => {
    const settingsPath = join(home, '.claude', 'settings.json')
    mkdirSync(join(home, '.claude'), { recursive: true })
    writeFileSync(settingsPath, JSON.stringify({}))
    mkdirSync(join(home, '.orca', 'agent-hooks'), { recursive: true })
    writeFileSync(join(home, '.orca', 'agent-hooks', 'claude-statusline.installed'), '')

    new ClaudeHookService().install()

    expect((JSON.parse(readFileSync(settingsPath, 'utf-8')) as Settings).statusLine).toBeUndefined()
  })

  it('repairs a pinned account vault that holds upstream status line', () => {
    const merged = new ClaudeHookService().ensureInjectedVaultInstrumentation(
      JSON.stringify({
        statusLine: { type: 'command', command: UPSTREAM_STATUSLINE_COMMAND }
      })
    )

    const settings = JSON.parse(merged ?? '{}') as Settings
    expect(settings.statusLine?.command).toContain('.orca/lab-hooks/claude-statusline')
    expect(upstreamClaimsCommand(settings.statusLine?.command ?? '')).toBe(false)
  })

  it('writes the SSH host hook into Lab folder and sweeps upstream entry there', async () => {
    const files = new Map<string, string>([
      [
        '/home/dev/.claude/settings.json',
        JSON.stringify({
          hooks: {
            Stop: [{ hooks: [{ type: 'command', command: UPSTREAM_HOOK_COMMAND }] }]
          }
        })
      ]
    ])
    const sftp = createFakeSftp(files)

    const status = await new ClaudeHookService().installRemote(sftp, '/home/dev', '2.1.218')

    expect(status.state).toBe('installed')
    expect(files.has('/home/dev/.orca/lab-hooks/claude-hook.sh')).toBe(true)
    expect(files.has('/home/dev/.orca/lab-hooks/claude-precompact-gate.sh')).toBe(true)
    expect(files.has('/home/dev/.orca/agent-hooks/claude-hook.sh')).toBe(false)
    const commands = allHookCommands(
      JSON.parse(files.get('/home/dev/.claude/settings.json')!) as Settings
    )
    expect(commands).not.toContain(UPSTREAM_HOOK_COMMAND)
    expect(commands.filter(upstreamClaimsCommand)).toEqual([])
  })
})

function createFakeSftp(files: Map<string, string>): SFTPWrapper {
  const missing = (path: string) => ({ code: 2, message: `ENOENT ${path}` })
  const stats = { mode: 0o100644 }
  return {
    readFile: (path: string, _enc: unknown, cb: (err: unknown, data?: string) => void) => {
      const content = files.get(path)
      cb(content === undefined ? missing(path) : null, content)
    },
    writeFile: (
      path: string,
      data: string | Buffer,
      _opts: unknown,
      cb: (err: unknown) => void
    ) => {
      files.set(path, data.toString())
      cb(null)
    },
    rename: (from: string, to: string, cb: (err: unknown) => void) => {
      files.set(to, files.get(from) ?? '')
      files.delete(from)
      cb(null)
    },
    unlink: (path: string, cb: (err: unknown) => void) => {
      files.delete(path)
      cb(null)
    },
    chmod: (_path: string, _mode: number, cb: (err: unknown) => void) => cb(null),
    stat: (path: string, cb: (err: unknown, s?: unknown) => void) =>
      files.has(path) ? cb(null, stats) : cb(missing(path)),
    lstat: (path: string, cb: (err: unknown, s?: unknown) => void) =>
      files.has(path) ? cb(null, stats) : cb(missing(path)),
    mkdir: (_path: string, cb: (err: unknown) => void) => cb(null),
    readdir: (_path: string, cb: (err: unknown, list?: unknown[]) => void) => cb(null, [])
  } as unknown as SFTPWrapper
}
