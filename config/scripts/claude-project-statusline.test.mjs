import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { spawnWithLateStdin } from './late-stdin-spawn.test-support.mjs'

const projectDir = resolve(import.meta.dirname, '../..')
const helperScript = join(projectDir, '.claude/helpers/statusline.cjs')
const settingsPath = join(projectDir, '.claude/settings.json')
const mcpConfigPath = join(projectDir, '.mcp.json')
const payload = JSON.stringify({ session_id: 's-1', model: { display_name: 'Opus 5.5' } })
const tempDirs = []

afterAll(() => {
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
})

// A project copy holding the helper, and a HOME with or without Orca's script.
function fixture({ withOrca }) {
  const root = mkdtempSync(join(tmpdir(), 'claude-statusline-'))
  tempDirs.push(root)
  const helpers = join(root, 'project', '.claude', 'helpers')
  mkdirSync(helpers, { recursive: true })
  copyFileSync(helperScript, join(helpers, 'statusline.cjs'))
  const home = join(root, 'home')
  if (withOrca) {
    const hooks = join(home, '.orca', 'agent-hooks')
    mkdirSync(hooks, { recursive: true })
    const script = join(hooks, 'claude-statusline.sh')
    writeFileSync(script, '#!/bin/sh\ninput=$(cat)\nprintf "orca-line %s" "${input%%,*}"\n')
    chmodSync(script, 0o755)
  } else {
    mkdirSync(home, { recursive: true })
  }
  return { helper: join(helpers, 'statusline.cjs'), home }
}

function run({ helper, home }) {
  return spawnSync(process.execPath, [helper], {
    input: payload,
    encoding: 'utf8',
    env: { ...process.env, HOME: home, USERPROFILE: home },
    timeout: 20_000
  })
}

describe('project Claude statusline', () => {
  it('points the project statusLine at the helper', () => {
    const settings = JSON.parse(readFileSync(settingsPath, 'utf8'))
    expect(settings.statusLine.command).toBe(
      'node "${CLAUDE_PROJECT_DIR:-.}/.claude/helpers/statusline.cjs"'
    )
  })

  it('leaves no graft wiring in the project harness', () => {
    expect(readFileSync(settingsPath, 'utf8')).not.toMatch(/graft/i)
    expect(readFileSync(mcpConfigPath, 'utf8')).not.toMatch(/graft/i)
  })

  it.skipIf(process.platform === 'win32')("prints Orca's line when its script is installed", () => {
    const result = run(fixture({ withOrca: true }))
    expect(result.status).toBe(0)
    expect(result.stdout).toBe('orca-line {"session_id":"s-1"')
  })

  // A loaded machine can start the helper before Claude writes its payload; Orca's line still gets it.
  it('passes the payload on when it reaches stdin after the helper started', async () => {
    const { helper, home } = fixture({ withOrca: true })
    const result = await spawnWithLateStdin([helper], payload, {
      env: { ...process.env, HOME: home, USERPROFILE: home }
    })
    expect(result.status).toBe(0)
    expect(result.stdout).toBe('orca-line {"session_id":"s-1"')
  })

  it("prints nothing when Orca's script is not installed", () => {
    const result = run(fixture({ withOrca: false }))
    expect(result.status).toBe(0)
    expect(result.stdout).toBe('')
  })
})
