import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { POSIX_KILL_PATTERN_GUARD } from './kill-pattern-guard-script'

type Proc = { pid: number | 'caller'; ppid: number; tty: string; comm: string; args: string }

// Why a fixed caller pid: the real one can equal a fixture pid inside a container.
const CALLER_PID = 90
// The guard lists each protected process as two spaces, its pid and its first 110 characters.
const LISTED_ARGS = 110

const APP = '/Applications/Orca.app/Contents'
const HELPER = `${APP}/Frameworks/Orca Helper.app/Contents/MacOS/Orca Helper`
const WRAPPER =
  '/usr/bin/login -flpq me /bin/bash --noprofile --norc -p -c exec -l -- "$@" orca-tcc-login /bin/zsh /bin/zsh -l'

// The 2026-12-16 macOS tree: the daemon's panes are login -flpq wrappers; the caller is the
// shell Claude's Bash tool ran, under the agent in pane ttys001.
const MAC_TREE: Proc[] = [
  { pid: 1, ppid: 0, tty: '??', comm: 'launchd', args: '/sbin/launchd' },
  { pid: 40, ppid: 1, tty: '??', comm: 'Orca', args: `${APP}/MacOS/Orca` },
  {
    pid: 41,
    ppid: 40,
    tty: '??',
    comm: 'Orca Helper',
    args: `${HELPER} ${APP}/Resources/app.asar.unpacked/out/main/daemon-entry.js --socket /tmp/d.sock`
  },
  {
    pid: 42,
    ppid: 40,
    tty: '??',
    comm: 'Orca Helper (GPU)',
    args: `${APP}/Frameworks/Orca Helper (GPU).app/Contents/MacOS/Orca Helper (GPU) --type=gpu-process --field-trial-handle=17`
  },
  {
    pid: 43,
    ppid: 40,
    tty: '??',
    comm: 'Orca Helper',
    args: `${HELPER} --type=utility --utility-sub-type=network.mojom.NetworkService --field-trial-handle=17`
  },
  { pid: 50, ppid: 41, tty: 'ttys001', comm: 'login', args: WRAPPER },
  { pid: 51, ppid: 50, tty: 'ttys001', comm: 'zsh', args: '-/bin/zsh -l' },
  {
    pid: 52,
    ppid: 51,
    tty: 'ttys001',
    comm: 'claude',
    args: 'claude --dangerously-skip-permissions'
  },
  {
    pid: 'caller',
    ppid: 52,
    tty: '??',
    comm: 'zsh',
    args: `/bin/zsh -c source snapshot.sh && eval 'pkill -f "next start" -f 3147'`
  },
  { pid: 60, ppid: 41, tty: 'ttys002', comm: 'login', args: WRAPPER },
  { pid: 61, ppid: 60, tty: 'ttys002', comm: 'zsh', args: '-/bin/zsh -l' },
  {
    pid: 62,
    ppid: 61,
    tty: 'ttys002',
    comm: 'node',
    args: 'node /work/web/node_modules/.bin/next start -p 3147'
  },
  { pid: 70, ppid: 1, tty: '??', comm: 'syslogd', args: '/usr/sbin/syslogd' }
]

// No pane holds the caller: the agent is a chat Orca's app runs with no tty.
const HEADLESS_TREE: Proc[] = MAC_TREE.filter((proc) => proc.pid !== 'caller').concat(
  { pid: 57, ppid: 40, tty: '??', comm: 'claude', args: '/Users/me/.local/bin/claude' },
  { pid: 'caller', ppid: 57, tty: '??', comm: 'zsh', args: '/bin/zsh -c pkill' }
)

// A pgrep over the fixture: options stop at the first operand, every operand is an ERE and -f
// matches the whole command line as the modeled machine shows it, so the temp folder's name adds
// no hit (ORCA-1810). Like BSD pgrep, and unlike procps, Darwin skips the caller's ancestors.
const FAKE_PGREP = String.raw`
const procs = JSON.parse(require('fs').readFileSync(process.env.FAKE_PROCS, 'utf8'))
const argv = process.argv.slice(2)
require('fs').appendFileSync(process.env.FAKE_PGREP_LOG, argv.join('|') + '\n')
const flags = new Set()
let i = 0
for (; i < argv.length; i++) {
  const arg = argv[i]
  if (arg === '--') { i++; break }
  if (!arg.startsWith('-') || arg === '-') break
  for (const flag of arg.slice(1)) {
    if (!'fxilv'.includes(flag)) { console.error('pgrep: illegal option -- ' + flag); process.exit(2) }
    flags.add(flag)
  }
}
const patterns = argv.slice(i)
if (patterns.length === 0) { console.error('usage: pgrep [-filvx] pattern ...'); process.exit(2) }
const byPid = new Map(procs.map((proc) => [proc.pid, proc]))
const skipped = new Set()
if (process.env.FAKE_OS === 'Darwin') {
  for (let pid = Number(process.env.FAKE_CALLER); byPid.has(pid); pid = byPid.get(pid).ppid) skipped.add(pid)
}
const hits = procs.filter((proc) => {
  if (skipped.has(proc.pid)) return false
  const subject = flags.has('f') ? proc.match : proc.comm
  const found = patterns.some((pattern) => {
    const re = new RegExp(flags.has('x') ? '^(?:' + pattern + ')$' : pattern, flags.has('i') ? 'i' : '')
    return re.test(subject)
  })
  return flags.has('v') ? !found : found
})
for (const proc of hits) console.log(flags.has('l') ? proc.pid + ' ' + proc.args : String(proc.pid))
process.exit(hits.length > 0 ? 0 : 1)
`

const FAKE_PS = String.raw`
const procs = JSON.parse(require('fs').readFileSync(process.env.FAKE_PROCS, 'utf8'))
for (const proc of procs) console.log(' ' + proc.pid + ' ' + proc.ppid + ' ' + proc.tty + ' ' + proc.args)
`

// macOS killall's -s dry run: every operand is a literal process name, and options are skipped.
const FAKE_KILLALL_DRY_RUN = String.raw`
const procs = JSON.parse(require('fs').readFileSync(process.env.FAKE_PROCS, 'utf8'))
const names = process.argv.slice(2).filter((arg) => !arg.startsWith('-'))
for (const proc of procs) if (names.includes(proc.comm)) console.log('kill -term ' + proc.pid)
`

const roots: string[] = []
afterEach(() =>
  roots.splice(0).forEach((root) => rmSync(dirname(root), { recursive: true, force: true }))
)

function setup(tree: Proc[], os = 'Darwin', folder = 'fixture') {
  const root = join(mkdtempSync(join(tmpdir(), 'kill-guard-')), folder)
  mkdirSync(root)
  roots.push(root)
  const guard = join(root, 'guard')
  const bin = join(root, 'bin')
  const tools = join(root, 'tools')
  for (const dir of [guard, bin, tools]) {
    mkdirSync(dir)
  }
  // Why no /usr/bin on PATH: the next pkill must be the recording stub, never the real one.
  for (const tool of ['dirname', 'awk']) {
    const found = [`/usr/bin/${tool}`, `/bin/${tool}`].find((path) => existsSync(path))
    symlinkSync(found ?? `/usr/bin/${tool}`, join(tools, tool))
  }
  const script = (path: string, body: string) => {
    writeFileSync(path, body)
    chmodSync(path, 0o755)
  }
  // Why a real bundle: the guard takes an app root only from an Electron bundle on disk.
  const bundle = join(root, 'Orca.app')
  mkdirSync(join(bundle, 'Contents/Frameworks/Electron Framework.framework'), { recursive: true })
  const procs = tree.map((proc) => ({
    ...proc,
    pid: proc.pid === 'caller' ? CALLER_PID : proc.pid,
    args: proc.args.replaceAll('/Applications/Orca.app', bundle),
    match: roots.reduce((args, dir) => args.replaceAll(dir, '/fixture'), proc.args)
  }))
  // Why bytes: the guard's awk substr counts bytes, so a non-ASCII temp path ends its line sooner.
  const listed = (pid: number) =>
    `  ${pid} ${Buffer.from(procs.find((proc) => proc.pid === pid)!.args)
      .subarray(0, LISTED_ARGS)
      .toString('utf8')}`
  writeFileSync(join(root, 'procs.json'), JSON.stringify(procs))
  for (const [name, source] of [
    ['pgrep', FAKE_PGREP],
    ['ps', FAKE_PS],
    ['killall-dry-run', FAKE_KILLALL_DRY_RUN]
  ] as const) {
    writeFileSync(join(root, `${name}.js`), source)
    script(join(bin, name), `#!/bin/sh\nexec "${process.execPath}" "${root}/${name}.js" "$@"\n`)
  }
  script(join(bin, 'uname'), `#!/bin/sh\necho ${os}\n`)
  expect(POSIX_KILL_PATTERN_GUARD.split('"$PPID"')).toHaveLength(3)
  for (const tool of ['pkill', 'killall']) {
    // Why: Linux killall of a path reads each /proc/<pid>/exe; the fixture's proc dir stands in.
    script(
      join(guard, tool),
      POSIX_KILL_PATTERN_GUARD.replace(
        'proc_root=/proc',
        `proc_root='${join(root, 'proc')}'`
      ).replaceAll('"$PPID"', `"${CALLER_PID}"`)
    )
    const dryRun = `[ "$1" = -s ] && exec "${process.execPath}" "${root}/killall-dry-run.js" "$@"\n`
    script(
      join(bin, tool),
      `#!/bin/sh\n${tool === 'killall' ? dryRun : ''}printf '%s|' ${tool} "$@" >> "${root}/log"\n`
    )
  }
  const run = (tool: 'pkill' | 'killall', ...args: string[]) => {
    for (const name of ['log', 'pgrep-log']) {
      rmSync(join(root, name), { force: true })
    }
    const result = spawnSync(join(guard, tool), args, {
      env: {
        PATH: `${guard}:${bin}:${tools}`,
        FAKE_PROCS: join(root, 'procs.json'),
        FAKE_PGREP_LOG: join(root, 'pgrep-log'),
        FAKE_CALLER: String(CALLER_PID),
        FAKE_OS: os
      },
      encoding: 'utf8'
    })
    const read = (name: string) =>
      existsSync(join(root, name)) ? readFileSync(join(root, name), 'utf8') : ''
    return {
      status: result.status,
      stderr: result.stderr,
      log: read('log'),
      pgrep: read('pgrep-log')
    }
  }
  return { root, listed, run }
}

describe.skipIf(process.platform === 'win32')('the pkill/killall guard (ORCA-1785)', () => {
  it('refuses the 2026-12-16 command, and pkill never runs', () => {
    const { run, listed } = setup(MAC_TREE)
    const result = run('pkill', '-f', 'next start', '-f', '3147')
    expect(result.log).toBe('')
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('Orca refused this pkill')
    expect(result.stderr).toMatch(/^ {2}60 \/usr\/bin\/login -flpq/m)
    expect(result.stderr).toContain(listed(42))
    expect(result.stderr).toContain(listed(43))
    expect(result.stderr).toContain('1 terminal pane wrapper(s) and 2 Orca process(es)')
    expect(result.stderr).toContain('pgrep -fl <pattern>')
    expect(result.stderr).toContain('kill <pid>')
  })

  it("passes a narrow pattern that matches nothing of Orca's to pkill unchanged", () => {
    const { run } = setup(MAC_TREE)
    const result = run('pkill', '-f', 'next start -p 3147')
    expect(result).toMatchObject({ status: 0, stderr: '', log: 'pkill|-f|next start -p 3147|' })
  })

  it('passes a pattern that matches nothing at all to pkill', () => {
    const { run } = setup(MAC_TREE)
    expect(run('pkill', '-x', 'no-such-process')).toMatchObject({
      status: 0,
      log: 'pkill|-x|no-such-process|'
    })
  })

  it('checks past a leading signal, and refuses a pattern naming the app', () => {
    const { run, listed } = setup(MAC_TREE)
    const result = run('pkill', '-9', '-f', 'Orca Helper')
    expect(result.status).toBe(1)
    expect(result.stderr).toContain(listed(43))
    expect(result.log).toBe('')
  })

  it('refuses killall of the pane wrappers and passes killall of a dev server', () => {
    const { run } = setup(MAC_TREE)
    const login = run('killall', 'login')
    expect(login.status).toBe(1)
    expect(login.stderr).toContain('2 terminal pane wrapper(s)')
    expect(run('killall', '-9', 'node')).toMatchObject({ status: 0, log: 'killall|-9|node|' })
  })

  it('refuses when pgrep cannot check the arguments', () => {
    const { run } = setup(MAC_TREE)
    const result = run('pkill', '-Z', 'next')
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('pgrep could not check')
    expect(result.log).toBe('')
  })

  it('reads a -c or -I after the first operand as a pattern, as BSD pkill does', () => {
    const { run } = setup(MAC_TREE)
    const trailing = run('pkill', '-f', 'orca-1785-none', '-c')
    expect(trailing.status).toBe(1)
    expect(trailing.stderr).toMatch(/^ {2}60 \/usr\/bin\/login -flpq/m)
    const cluster = run('pkill', '-fq', 'next')
    expect(cluster.status).toBe(1)
    expect(cluster.stderr).toContain('combined options')
    expect(trailing.log + cluster.log).toBe('')
    const late = setup(MAC_TREE).run('pkill', '-I', '-f', 'orca-1785-none', '-I')
    expect(late.pgrep).toBe('-f|orca-1785-none|-I\n')
  })

  it("matches killall's names literally, so parentheses in a helper's name still count", () => {
    const { run, listed } = setup(MAC_TREE)
    const result = run('killall', 'Orca Helper (GPU)')
    expect(result.status).toBe(1)
    expect(result.stderr).toContain(listed(42))
    expect(result.log).toBe('')
  })

  it('finds Orca through an app ancestor when no ancestor holds a tty', () => {
    const result = setup(HEADLESS_TREE).run('pkill', '-f', 'next start', '-f', '3147')
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('2 terminal pane wrapper(s) and 2 Orca process(es)')
    expect(result.log).toBe('')
  })

  it("counts the same whatever the temp folder is called, even when it holds the tests' patterns (ORCA-1810)", () => {
    // CI's kill-guard-fEDEju held -f, so the daemon's path matched the second -f pattern.
    const folder = `kill-guard-f3147-next-${'x'.repeat(64)}`
    const headless = setup(HEADLESS_TREE, 'Darwin', folder)
    const result = headless.run('pkill', '-f', 'next start', '-f', '3147')
    expect(result.stderr).toContain('2 terminal pane wrapper(s) and 2 Orca process(es)')
    expect(result.stderr).toContain(headless.listed(42))
    expect(result.log).toBe('')
    const desktop = setup(MAC_TREE, 'Darwin', folder)
    const helper = desktop.run('pkill', '-9', '-f', 'Orca Helper')
    expect(helper.stderr).toContain(desktop.listed(43))
    expect(helper.log).toBe('')
  })

  it('never takes the caller for Orca because its own command line names Orca.app', () => {
    const tree = MAC_TREE.map((proc) =>
      proc.pid === 'caller'
        ? { ...proc, args: `/bin/zsh -c eval 'pkill -f "Orca.app/Contents"'` }
        : proc
    )
    const { run, listed } = setup(tree)
    const result = run('pkill', '-f', 'Orca.app/Contents')
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('2 Orca process(es)')
    expect(result.stderr).toContain(listed(42))
    expect(result.stderr).toContain(listed(43))
    expect(result.log).toBe('')
  })

  it('refuses a match it cannot place under any Orca terminal', () => {
    const orphan = MAC_TREE.map((proc) => (proc.pid === 'caller' ? { ...proc, ppid: 1 } : proc))
    const result = setup(orphan).run('pkill', '-f', 'next start')
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('cannot find the terminal')
    expect(result.log).toBe('')
  })

  it("refuses a pattern that matches an agent in another pane, and passes the caller's own probe (ORCA-1799)", () => {
    const tree = MAC_TREE.concat(
      { pid: 63, ppid: 61, tty: 'ttys002', comm: 'claude', args: 'claude --model opus' },
      { pid: 64, ppid: 61, tty: 'ttys002', comm: 'node', args: 'node /usr/local/bin/gemini' },
      { pid: 58, ppid: 52, tty: '??', comm: 'claude', args: '/Users/me/.local/bin/claude -p probe' }
    )
    const { run } = setup(tree)
    const claude = run('pkill', '-f', 'claude')
    expect(claude.status).toBe(1)
    expect(claude.stderr).toContain('plus 1 agent session(s) Orca runs')
    expect(claude.stderr).toMatch(/^ {2}63 claude --model opus$/m)
    expect(claude.stderr).not.toMatch(/^ {2}58 /m)
    expect(claude.log).toBe('')
    expect(run('killall', 'claude').status).toBe(1)
    expect(run('pkill', '-f', 'bin/gemini').stderr).toMatch(
      /^ {2}64 node \/usr\/local\/bin\/gemini$/m
    )
    expect(run('pkill', '-f', 'claude -p probe')).toMatchObject({
      status: 0,
      log: 'pkill|-f|claude -p probe|'
    })
  })

  it('refuses a pattern that matches a Claude chat Orca runs with no terminal (ORCA-1799)', () => {
    const tree = MAC_TREE.concat({
      pid: 57,
      ppid: 40,
      tty: '??',
      comm: 'claude',
      args: '/Users/me/.local/bin/claude --output-format stream-json'
    })
    const result = setup(tree).run('pkill', '-f', 'stream-json')
    expect(result.status).toBe(1)
    expect(result.stderr).toMatch(/^ {2}57 \/Users\/me\/.local\/bin\/claude/m)
    expect(result.log).toBe('')
  })

  it("refuses killall of the pane shells macOS's login wrapper runs (ORCA-1799)", () => {
    const result = setup(MAC_TREE).run('killall', 'zsh')
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('2 terminal pane wrapper(s)')
    expect(result.stderr).toMatch(/^ {2}51 -\/bin\/zsh -l$/m)
    expect(result.stderr).toMatch(/^ {2}61 -\/bin\/zsh -l$/m)
    expect(result.log).toBe('')
  })

  it('leaves Git Bash on Windows unchanged', () => {
    const { run } = setup(MAC_TREE, 'MINGW64_NT-10.0-19045')
    expect(run('pkill', '-f', 'next start', '-f', '3147')).toMatchObject({
      status: 0,
      log: 'pkill|-f|next start|-f|3147|'
    })
  })

  it("on Linux protects an Electron install's processes, never a relay's node", () => {
    const electron = setup([])
    const dir = join(electron.root, 'Orca')
    mkdirSync(dir)
    writeFileSync(join(dir, 'resources.pak'), '')
    const linux = (host: string, helper: string): Proc[] => [
      { pid: 1, ppid: 0, tty: '?', comm: 'systemd', args: '/sbin/init' },
      { pid: 40, ppid: 1, tty: '?', comm: 'orca', args: host },
      { pid: 43, ppid: 1, tty: '?', comm: 'orca', args: helper },
      { pid: 44, ppid: 1, tty: '?', comm: 'orca (renderer)', args: `${dir}/orca --type=renderer` },
      { pid: 50, ppid: 40, tty: 'pts/1', comm: 'bash', args: '/bin/bash -l' },
      { pid: 52, ppid: 50, tty: 'pts/1', comm: 'claude', args: 'claude' },
      { pid: 'caller', ppid: 52, tty: '?', comm: 'bash', args: 'bash -c pkill' },
      { pid: 62, ppid: 50, tty: 'pts/1', comm: 'node', args: 'node next start' }
    ]
    const desktop = setup(
      linux(
        `${dir}/orca ${dir}/resources/app.asar/out/main/daemon-entry.js`,
        `${dir}/orca --type=gpu-process`
      ),
      'Linux'
    )
    expect(desktop.run('pkill', '-f', 'type=gpu').status).toBe(1)
    expect(desktop.run('killall', 'orca (renderer)').status).toBe(1)
    expect(desktop.run('killall', 'bash').stderr).toContain('1 terminal pane wrapper(s)')
    expect(desktop.run('pkill', '-f', 'next start').log).toBe('pkill|-f|next start|')
    expect(desktop.run('pkill', '-x', 'claude').stderr).toMatch(/^ {2}52 claude$/m)

    // psmisc killall signals whatever runs a file given by path, whatever its name or args.
    writeFileSync(join(dir, 'orca'), '')
    writeFileSync(join(desktop.root, 'node'), '')
    for (const [pid, exe] of [
      [40, join(dir, 'orca')],
      [43, join(dir, 'orca')],
      [62, join(desktop.root, 'node')]
    ] as const) {
      mkdirSync(join(desktop.root, 'proc', String(pid)), { recursive: true })
      symlinkSync(exe, join(desktop.root, 'proc', String(pid), 'exe'))
    }
    const byPath = desktop.run('killall', join(dir, 'orca'))
    expect(byPath.status).toBe(1)
    expect(byPath.stderr).toContain('2 Orca process(es)')
    expect(byPath.log).toBe('')
    expect(desktop.run('killall', join(desktop.root, 'node')).log).toBe(
      `killall|${join(desktop.root, 'node')}|`
    )

    const relay = setup(
      linux('/usr/bin/node /home/me/.orca-remote/relay.js', '/usr/bin/node /srv/api.js'),
      'Linux'
    )
    expect(relay.run('pkill', '-f', 'relay.js').status).toBe(1)
    expect(relay.run('pkill', '-f', 'api.js').log).toBe('pkill|-f|api.js|')
    // An SSH pane's agent sits under the relay, so the relay's panes keep the same agent check.
    expect(relay.run('pkill', '-x', 'claude').stderr).toMatch(/^ {2}52 claude$/m)
  })
})
