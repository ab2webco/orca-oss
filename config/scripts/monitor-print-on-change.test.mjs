import { execFileSync, spawn, spawnSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, afterEach, describe, expect, it } from 'vitest'

const projectDir = resolve(import.meta.dirname, '../..')
const sweepScript = join(projectDir, '.claude/hooks/coordinator-sweep.sh')
const watchdogScript = join(projectDir, '.claude/hooks/agent-watchdog.sh')
const tempDirs = []
const running = []

function tempDir(prefix) {
  // Why realpath: git prints resolved worktree paths, and macOS tmpdir is a symlink.
  const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)))
  tempDirs.push(dir)
  return dir
}

function writeStub(bin, name, body) {
  const path = join(bin, name)
  writeFileSync(path, body)
  chmodSync(path, 0o755)
}

const countLines = (path, text) =>
  existsSync(path)
    ? readFileSync(path, 'utf8')
        .split('\n')
        .filter((l) => l.includes(text)).length
    : 0

async function waitFor(condition, what) {
  const deadline = Date.now() + 20_000
  while (!condition()) {
    if (Date.now() > deadline) {
      throw new Error(`timed out waiting for ${what}`)
    }
    await new Promise((r) => setTimeout(r, 50))
  }
}

/** Starts a monitor loop the way the lead's Monitor runs it: no flag, ticking every 0.2 s. */
function startLoop(script, env) {
  const child = spawn('bash', [script], { cwd: projectDir, env: { ...process.env, ...env } })
  const out = { text: '' }
  child.stdout.on('data', (d) => (out.text += d))
  child.stderr.on('data', (d) => (out.text += d))
  const exited = new Promise((r) => child.on('exit', r))
  // Why close: it fires once every process holding the loop's output has ended, orphans included.
  const closed = new Promise((r) => child.on('close', r))
  running.push(child)
  return {
    out,
    lines: (prefix) => out.text.split('\n').filter((l) => l.startsWith(prefix)),
    child,
    exited,
    closed
  }
}

const pr = (number) => ({
  number,
  url: `https://github.com/o/r/pull/${number}`,
  mergeStateStatus: 'CLEAN',
  statusCheckRollup: [{ __typename: 'CheckRun', name: 'verify', conclusion: 'SUCCESS' }],
  baseRefName: 'main',
  body: ''
})

/** A sweep with gh answering the open PRs in prs.json and logging each tick's PR read. */
function sweepHost(prs) {
  const bin = tempDir('orca-monitor-bin-')
  const payload = join(bin, 'prs.json')
  const ticks = join(bin, 'ticks.log')
  const slow = join(bin, 'slow')
  writeFileSync(payload, JSON.stringify(prs))
  writeStub(
    bin,
    'gh',
    `#!/bin/sh\ncase "$*" in\n  *mergeStateStatus*) echo tick >> '${ticks}'; if [ -f '${slow}' ]; then echo slow-read >> '${ticks}'; sleep 1; fi; cat '${payload}' ;;\n  *) true ;;\nesac\n`
  )
  writeStub(bin, 'orca', `#!/bin/sh\necho '{"ok":true,"result":[]}'\n`)
  const scratch = tempDir('orca-monitor-tmp-')
  const env = {
    PATH: `${bin}:${process.env.PATH}`,
    ORCA_CLI_COMMAND: join(bin, 'orca'),
    ORCA_SWEEP_ROOT: tempDir('orca-monitor-root-'),
    ORCA_SWEEP_INTERVAL: '0.2',
    TMPDIR: scratch
  }
  return {
    env,
    ticks: () => countLines(ticks, 'tick'),
    setPrs: (next) => writeFileSync(payload, JSON.stringify(next)),
    slowReads: () => writeFileSync(slow, ''),
    slowReadsStarted: () => countLines(ticks, 'slow-read'),
    scratch
  }
}

afterEach(async () => {
  for (const child of running.splice(0)) {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGTERM')
      await new Promise((r) => child.on('exit', r))
    }
  }
})

afterAll(() => {
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('coordinator-sweep monitor prints only on change (ORCA-1660)', () => {
  // Why: each printed line is a lead turn, and a quiet project woke the lead every tick.
  it('prints the first tick, nothing while the line holds, and the line again once it changes', async () => {
    const host = sweepHost([pr(901)])
    const loop = startLoop(sweepScript, host.env)
    await waitFor(() => host.ticks() >= 4, 'four ticks')
    await waitFor(() => loop.lines('SWEEP').length >= 1, 'the first line')
    expect(loop.lines('SWEEP')).toHaveLength(1)
    expect(loop.lines('SWEEP')[0]).toContain('mergeable:#901')

    host.setPrs([pr(901), pr(902)])
    const seen = host.ticks()
    await waitFor(() => host.ticks() >= seen + 4, 'four more ticks')
    const lines = loop.lines('SWEEP')
    expect(lines, loop.out.text).toHaveLength(2)
    expect(lines[1]).toContain('mergeable:#901 #902')
  })

  it('repeats an unchanged line once the heartbeat has passed', async () => {
    const host = sweepHost([pr(903)])
    const loop = startLoop(sweepScript, { ...host.env, ORCA_SWEEP_HEARTBEAT: '0' })
    await waitFor(() => loop.lines('SWEEP').length >= 3, 'three heartbeat lines')
    expect(new Set(loop.lines('SWEEP').map((l) => l.replace(/^SWEEP \d\d:\d\d /, ''))).size).toBe(1)
  })

  // Why: a monitor armed again by a new lead session must show its first tick, not inherit silence.
  it('gives each loop its own state and removes it when the loop ends', async () => {
    const host = sweepHost([pr(904)])
    const first = startLoop(sweepScript, host.env)
    await waitFor(() => first.lines('SWEEP').length === 1, 'the first loop line')
    const second = startLoop(sweepScript, host.env)
    await waitFor(() => second.lines('SWEEP').length === 1, 'the second loop line')

    for (const loop of [first, second]) {
      loop.child.kill('SIGTERM')
      await loop.exited
    }
    expect(readdirSync(host.scratch).filter((f) => f.startsWith('orca-sweep.'))).toEqual([])
  })

  // Why: bash exits on SIGTERM without waiting for a running tick, which then wrote the state
  // file back after the loop removed it, so every stopped monitor left one in /tmp (ORCA-1744).
  it('leaves no state behind when it is stopped in the middle of a tick', async () => {
    const host = sweepHost([pr(906)])
    const loop = startLoop(sweepScript, host.env)
    await waitFor(() => loop.lines('SWEEP').length === 1, 'the first line')
    host.slowReads()
    await waitFor(() => host.slowReadsStarted() >= 1, 'a tick in its PR read')

    loop.child.kill('SIGTERM')
    await loop.closed
    expect(readdirSync(host.scratch).filter((f) => f.startsWith('orca-sweep.'))).toEqual([])
  })

  it('keeps --tick printing its line every time it is run by hand', () => {
    const host = sweepHost([pr(905)])
    for (let i = 0; i < 2; i++) {
      const out = execFileSync('bash', [sweepScript, '--tick'], {
        cwd: projectDir,
        encoding: 'utf8',
        env: { ...process.env, ...host.env }
      })
      expect(out).toContain('mergeable:#905')
    }
  })
})

describe('agent-watchdog monitor prints only on change (ORCA-1660)', () => {
  /** A repo with one member worktree whose agent pane answers the state in agent-state.txt. */
  function watchdogHost() {
    const bin = tempDir('orca-watchdog-bin-')
    const root = join(tempDir('orca-watchdog-root-'), 'repo')
    execFileSync('git', ['init', '--quiet', '-b', 'main', root])
    execFileSync('git', [
      '-C',
      root,
      '-c',
      'user.name=t',
      '-c',
      'user.email=t@t',
      'commit',
      '--quiet',
      '--allow-empty',
      '-m',
      'init'
    ])
    const worktree = join(root, '..', 'member')
    execFileSync('git', ['-C', root, 'worktree', 'add', '--quiet', '-b', 'member', worktree])
    const agentState = join(bin, 'agent-state.txt')
    const ticks = join(bin, 'ticks.log')
    writeFileSync(agentState, '')
    // Why half the list reads: dead_marker and agent_state each read the list once per tick.
    writeStub(
      bin,
      'orca',
      `#!/bin/sh
case "$*" in
  'terminal list'*) echo tick >> '${ticks}'; echo '{"result":{"terminals":[{"handle":"t1","worktreePath":"${worktree}","liveness":"running"}]}}' ;;
  'terminal state'*) s=$(cat '${agentState}'); if [ -n "$s" ]; then echo "{\\"result\\":{\\"agentSession\\":{\\"session\\":{\\"state\\":\\"$s\\"}}}}"; else echo '{}'; fi ;;
  *) echo '{}' ;;
esac
`
    )
    const env = {
      PATH: `${bin}:${process.env.PATH}`,
      ORCA_CLI_COMMAND: join(bin, 'orca'),
      ORCA_WATCHDOG_ROOT: root,
      ORCA_WATCHDOG_INTERVAL: '0.2',
      ORCA_WATCHDOG_STALL: '1000',
      TMPDIR: tempDir('orca-watchdog-tmp-')
    }
    return {
      env,
      root,
      worktree,
      ticks: () => Math.floor(countLines(ticks, 'tick') / 2),
      setAgentState: (s) => writeFileSync(agentState, s)
    }
  }

  it('reports an idle fleet and a waiting member once each, not every tick', async () => {
    const host = watchdogHost()
    const loop = startLoop(watchdogScript, host.env)
    await waitFor(() => host.ticks() >= 4, 'four ticks')
    await waitFor(() => loop.lines('WATCHDOG').length >= 1, 'the first line')
    expect(loop.lines('WATCHDOG'), loop.out.text).toHaveLength(1)
    expect(loop.lines('WATCHDOG')[0]).toContain('todos los worktrees avanzando')

    host.setAgentState('awaiting-input')
    const seen = host.ticks()
    await waitFor(() => host.ticks() >= seen + 6, 'more ticks')
    const lines = loop.lines('WATCHDOG')
    expect(lines, loop.out.text).toHaveLength(2)
    expect(lines[1]).toContain('WATCHDOG esperando instrucciones | member')
  })

  it('keeps its stall state when it runs from a linked worktree, where .git is a file', () => {
    const host = watchdogHost()
    const result = spawnSync('bash', [watchdogScript, '--once'], {
      encoding: 'utf8',
      env: { ...process.env, ...host.env, ORCA_WATCHDOG_ROOT: host.worktree }
    })
    expect(result.stderr).toBe('')
    expect(
      readFileSync(join(host.root, '.git/worktrees/member/orca-watchdog-state'), 'utf8')
    ).toContain('repo|')
  })

  it('repeats an unchanged report once the heartbeat has passed', async () => {
    const host = watchdogHost()
    const loop = startLoop(watchdogScript, { ...host.env, ORCA_WATCHDOG_HEARTBEAT: '0' })
    await waitFor(() => loop.lines('WATCHDOG').length >= 3, 'three heartbeat lines')
  })
})
