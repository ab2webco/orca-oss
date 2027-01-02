import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  MAIN_HANG_CAPTURE_LOCK_MAX_AGE_MS,
  mainHangCaptureLockPath
} from './main-hang-capture-lock'
import { describeProcessState } from './main-process-progress'
import {
  appendMainThreadHangResolution,
  descendantProcessRows,
  MAIN_HANG_RECORD_BUDGET_MS,
  writeMainThreadHangReport,
  type HangReportDeps
} from './main-thread-hang-report'

const PS_LISTING = [
  '    1     0 10-00:00:00 Ss   /sbin/launchd',
  '  633     1 1-02:00:00 S    /Applications/Orca Lab.app/Contents/MacOS/Orca Lab',
  '  700   633    05:12 S    git -C /repo status --porcelain=v2',
  '  701   700    05:12 S    ssh -o BatchMode=yes git@github.com',
  '  702   633    00:01 R    ps -A -o pid= -o ppid= -o etime= -o stat= -o args=',
  '  800     1    00:10 S    unrelated --token=abc123'
].join('\n')

// Why selfPid 1: the CLI's detached capture measures another process; the watchdog sets it to 633.
const fakeDeps = (overrides: Partial<HangReportDeps>): HangReportDeps => ({
  platform: 'win32',
  run: () => '',
  readText: () => '',
  listDir: () => [],
  sleep: () => {},
  now: () => Date.UTC(2026, 11, 23, 21, 22, 30),
  loadAverage: () => 2,
  cpuCount: () => 10,
  freeDiskBytes: () => 2_048 * 1024 * 1024,
  selfPid: 1,
  isAlive: () => true,
  ...overrides
})

const topSamples = (first: string, second: string): string =>
  [
    'Processes: 809 total, 3 running, 806 sleeping, 3447 threads',
    'Load Avg: 18.10, 12.54, 6.79',
    '',
    'PID   TIME     CSW',
    `633   ${first}`,
    'Processes: 827 total, 19 running, 808 sleeping, 3640 threads',
    '',
    'PID   TIME     CSW',
    `633   ${second}`
  ].join('\n')

const darwinRun =
  (
    top: string,
    swap = 'total = 18432.00M  used = 17600.00M  free = 832.00M  (encrypted)',
    state = 'S'
  ) =>
  (file: string, args: string[]): string => {
    if (file === 'ps') {
      return PS_LISTING
    }
    if (file === '/bin/ps') {
      return `${state}\n`
    }
    if (file === '/usr/bin/top') {
      return top
    }
    if (file === '/usr/sbin/sysctl') {
      return swap
    }
    if (file === '/usr/bin/log') {
      return 'Timestamp                       (process)[PID]    \n'
    }
    writeFileSync(String(args.at(-1)), 'Call graph:\n  Thread_1 com.apple.main-thread\n')
    return ''
  }

describe('descendantProcessRows', () => {
  it('lists children and grandchildren of the main pid only, without its own ps', () => {
    expect(descendantProcessRows(PS_LISTING, 633)).toEqual([
      '700   633    05:12 S    git -C /repo status --porcelain=v2',
      '701   700    05:12 S    ssh -o BatchMode=yes git@github.com'
    ])
  })

  it('redacts secrets on a child command line', () => {
    const rows = descendantProcessRows('9 1 00:01 S curl -H Authorization: Bearer abc.def', 1)
    expect(rows[0]).not.toContain('abc.def')
  })

  it('reads the Windows tab-separated listing', () => {
    expect(descendantProcessRows('633\t1\tOrca.exe\r\n640\t633\tgit.exe status\r\n', 633)).toEqual([
      '640\t633\tgit.exe status'
    ])
  })
})

describe('writeMainThreadHangReport', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'hang-report-'))
  })
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  const write = (deps: HangReportDeps, name = 'main-hang-633-a.txt'): string => {
    const reportPath = join(dir, 'logs', name)
    writeMainThreadHangReport(
      { reportPath, parentPid: 633, unresponsiveMs: 31_000, detectedAt: Date.UTC(2026, 10, 19) },
      deps
    )
    return reportPath
  }

  it('on macOS records child processes and the sample of every thread', () => {
    const run = vi.fn(darwinRun(topSamples('00:12.40 4567', '00:12.41 4570')))
    const reportPath = write(
      fakeDeps({ platform: 'darwin', run, readText: (path) => readFileSync(path, 'utf8') })
    )
    expect(run).toHaveBeenCalledWith(
      '/usr/bin/sample',
      ['633', '3', '-mayDie', '-file', `${reportPath}.sample`],
      30_000
    )
    const text = readFileSync(reportPath, 'utf8')
    expect(text).toContain('Orca Lab main process 633 stopped answering')
    expect(text).toContain('after 31000 ms without an answer')
    expect(text).toContain('git -C /repo status')
    expect(text).toContain('com.apple.main-thread')
    expect(readdirSync(join(dir, 'logs'))).toEqual(['main-hang-633-a.txt'])
  })

  it('on macOS reads the log last, so a failed read loses nothing of the record', () => {
    const base = darwinRun(topSamples('00:12.40 4567', '00:12.40 4567'))
    const reportPath = join(dir, 'logs', 'main-hang-633-a.txt')
    let before = ''
    const files: string[] = []
    write(
      fakeDeps({
        platform: 'darwin',
        readText: (path) => readFileSync(path, 'utf8'),
        run: (file, args) => {
          files.push(file)
          if (file === '/usr/bin/log') {
            before = readFileSync(reportPath, 'utf8')
            throw new Error('spawnSync /usr/bin/log ETIMEDOUT')
          }
          return base(file, args)
        }
      })
    )
    expect(files.at(-1)).toBe('/usr/bin/log')
    expect(before).toContain('Verdict: no-progress')
    expect(before).toContain('git -C /repo status')
    expect(before).toContain('com.apple.main-thread')
    const text = readFileSync(reportPath, 'utf8')
    expect(text.startsWith(before)).toBe(true)
    expect(text).toContain(
      '== macOS pause for low swap ==\nNot readable: spawnSync /usr/bin/log ETIMEDOUT'
    )
  })

  it('says the free disk space was not read when it cannot be', () => {
    const reportPath = write(
      fakeDeps({
        platform: 'darwin',
        run: darwinRun(topSamples('00:12.40 4567', '00:12.40 4567')),
        readText: (path) => readFileSync(path, 'utf8'),
        freeDiskBytes: () => {
          throw new Error('ENOENT')
        }
      })
    )
    expect(readFileSync(reportPath, 'utf8')).toContain('MB in use, free disk space not read\n')
  })

  it.each(['linux', 'win32'] as const)(
    'on %s reads neither the macOS log nor the disk',
    (platform) => {
      const run = vi.fn(() => PS_LISTING)
      const freeDiskBytes = vi.fn(() => 0)
      const text = readFileSync(write(fakeDeps({ platform, run, freeDiskBytes })), 'utf8')
      expect(run.mock.calls.flat()).not.toContain('/usr/bin/log')
      expect(freeDiskBytes).not.toHaveBeenCalled()
      expect(text).not.toContain('low swap')
      expect(text).not.toContain('disk')
    }
  )

  it('on Linux records each thread state, wait channel and syscall', () => {
    const files: Record<string, string> = {
      '/proc/633/task/633/comm': 'Orca Lab\n',
      '/proc/633/task/633/stat': '633 (Orca Lab) S 1 633',
      '/proc/633/task/633/wchan': 'do_wait',
      '/proc/633/task/633/syscall': '61 0x1 0x2'
    }
    const reportPath = write(
      fakeDeps({
        platform: 'linux',
        run: () => PS_LISTING,
        readText: (path) => {
          const value = files[path]
          if (value === undefined) {
            throw new Error('missing')
          }
          return value
        },
        listDir: () => ['633', '640']
      })
    )
    const text = readFileSync(reportPath, 'utf8')
    expect(text).toContain('633 Orca Lab state=S wchan=do_wait syscall=61')
    expect(text).toContain('640 ? state=? wchan=? syscall=?')
  })

  it('on Linux reads thread states before its ps child can wake the parked main thread', () => {
    // ps's exit SIGCHLD wakes every libuv loop with a child, spawnSync's included (ORCA-1303).
    let psExited = false
    const reportPath = write(
      fakeDeps({
        platform: 'linux',
        run: () => {
          psExited = true
          return PS_LISTING
        },
        readText: (path) => {
          if (path.endsWith('/stat')) {
            return `633 (MainThread) ${psExited ? 'R' : 'S'} 1 633`
          }
          return path.endsWith('/comm') ? 'MainThread' : 'ep_poll'
        },
        listDir: () => ['633']
      })
    )
    const text = readFileSync(reportPath, 'utf8')
    expect(text).toMatch(/^633 MainThread state=S /m)
    expect(text).toContain('git -C /repo status')
  })

  it('keeps the header when a capture fails', () => {
    const reportPath = write(
      fakeDeps({
        run: () => {
          throw new Error('powershell missing')
        }
      })
    )
    const text = readFileSync(reportPath, 'utf8')
    expect(text).toContain('(could not capture: powershell missing)')
    expect(text).toContain('not captured on this platform')
  })

  it('keeps only the five newest records', () => {
    const deps = fakeDeps({})
    for (let index = 0; index < 6; index += 1) {
      const path = write(deps, `main-hang-633-${index}.txt`)
      utimesSync(path, index, index)
    }
    write(deps, 'main-hang-633-9.txt')
    expect(readdirSync(join(dir, 'logs')).sort()).toEqual([
      'main-hang-633-2.txt',
      'main-hang-633-3.txt',
      'main-hang-633-4.txt',
      'main-hang-633-5.txt',
      'main-hang-633-9.txt'
    ])
  })

  it('removes a sample scratch file a force quit left behind, but not one still being written', () => {
    const deps = fakeDeps({})
    const orphan = write(deps, 'main-hang-633-1.txt.sample')
    utimesSync(orphan, 0, 0)
    write(deps, 'main-hang-633-2.txt.sample')
    write(deps, 'main-hang-633-3.txt')
    expect(readdirSync(join(dir, 'logs')).sort()).toEqual([
      'main-hang-633-2.txt.sample',
      'main-hang-633-3.txt'
    ])
  })

  it('appends when the main thread answers again', () => {
    const reportPath = write(fakeDeps({}))
    appendMainThreadHangResolution(reportPath, 42_000)
    expect(readFileSync(reportPath, 'utf8')).toContain('Main thread answered again after 42000 ms.')
  })

  // ORCA-1820: at 16:22 the main process made no progress (kill -CONT revived it); at 16:54 it was starved.
  describe('says whether the main process made no progress or was starved', () => {
    const verdictOf = (deps: HangReportDeps): string => {
      const text = readFileSync(write(deps), 'utf8')
      const section = text.split('== Progress of the main process ==\n')[1] ?? ''
      return section.split('\n\n')[0]
    }

    it('no progress on macOS when CPU time and context switches do not move, with the ps state', () => {
      const section = verdictOf(
        fakeDeps({
          platform: 'darwin',
          run: darwinRun(topSamples('00:12.40 4567', '00:12.40 4567+')),
          readText: (path) => readFileSync(path, 'utf8')
        })
      )
      expect(section).toMatch(
        /^Verdict: no-progress: its CPU time and context switches did not move at all in \d+ ms, so it is suspended or every thread is blocked/
      )
      expect(section).toContain(
        'Process state: S: sleeping, which blocked threads show; with no progress it can also be a pause, such as the one macOS puts on an app when swap runs out, and kill -CONT lifts that'
      )
      expect(section).toContain('First reading: CPU time 12400 ms, 4567 context switches')
      expect(section).toContain('swap 17600 of 18432 MB in use')
    })

    it('starved when it still moves while the machine has more runnable work than CPUs', () => {
      const section = verdictOf(
        fakeDeps({
          platform: 'darwin',
          run: darwinRun(topSamples('1:02:03 9000', '1:02:04 9006')),
          readText: (path) => readFileSync(path, 'utf8'),
          loadAverage: () => 118
        })
      )
      expect(section).toBe(
        [
          'Verdict: starved: its CPU time moved 1000 ms and its context switches 6, while the 1-minute load average (118.00) was at least the CPU count (10), which cannot tell a busy main thread from one that waits.',
          'Process state: S: sleeping, which blocked threads show',
          'First reading: CPU time 3723000 ms, 9000 context switches',
          "Second reading, after top's 2000 ms interval: CPU time 3724000 ms, 9006 context switches",
          'Machine: load average 118.00 over 1 minute on 10 CPUs, swap 17600 of 18432 MB in use, 2048 MB of disk free for swap'
        ].join('\n')
      )
      expect(section).toContain('load average 118.00 over 1 minute on 10 CPUs')
    })

    it('running when it moves and CPUs are free, without claiming why the main thread is stuck', () => {
      const section = verdictOf(
        fakeDeps({
          platform: 'darwin',
          run: darwinRun(topSamples('00:12.40 4567', '00:12.52 4610')),
          readText: (path) => readFileSync(path, 'utf8')
        })
      )
      expect(section).toMatch(
        /^Verdict: running: its CPU time moved 120 ms and its context switches 43, and the 1-minute load average \(2\.00\) was below the CPU count \(10\), which cannot tell a busy main thread from one that waits\.$/m
      )
    })

    // ORCA-1820 C6: no-progress needs both counters still; either one moving is progress.
    it('not no-progress when only the context switches move', () => {
      const section = verdictOf(
        fakeDeps({
          platform: 'darwin',
          run: darwinRun(topSamples('00:12.40 4567', '00:12.40 4569')),
          readText: (path) => readFileSync(path, 'utf8')
        })
      )
      expect(section).toMatch(
        /^Verdict: running: its CPU time moved 0 ms and its context switches 2,/
      )
    })

    it('not no-progress when only the CPU time moves', () => {
      const section = verdictOf(
        fakeDeps({
          platform: 'darwin',
          run: darwinRun(topSamples('00:12.40 4567', '00:12.43 4567')),
          readText: (path) => readFileSync(path, 'utf8')
        })
      )
      expect(section).toMatch(
        /^Verdict: running: its CPU time moved 30 ms and its context switches 0,/
      )
    })

    // ORCA-1820 N1: the gap is top's -s interval, not however long top took to start and print.
    it("gives top's interval as the gap, not the time top took", () => {
      let clock = 0
      const run = darwinRun(topSamples('00:12.40 4567', '00:12.40 4567'))
      const section = verdictOf(
        fakeDeps({
          platform: 'darwin',
          now: () => clock,
          run: (file, args) => {
            if (file === '/usr/bin/top') {
              clock += 7_000
            }
            return run(file, args)
          },
          readText: (path) => readFileSync(path, 'utf8')
        })
      )
      expect(section).toContain('did not move at all in 2000 ms')
      expect(section).toContain("Second reading, after top's 2000 ms interval:")
    })

    it('unknown from the in-process watchdog, which cannot see its own process suspended', () => {
      const section = verdictOf(
        fakeDeps({
          platform: 'darwin',
          run: darwinRun(topSamples('00:12.40 4567', '00:12.40 4567')),
          readText: (path) => readFileSync(path, 'utf8'),
          selfPid: 633
        })
      )
      expect(section).toMatch(
        /^Verdict: unknown: this recorder runs inside the process it measures/
      )
    })

    // ORCA-1820 C3: its verdict is always unknown, so top, sysctl and ps would only delay sample.
    it('the in-process watchdog runs none of the progress readings before sample', () => {
      const run = vi.fn(darwinRun(topSamples('00:12.40 4567', '00:12.40 4567')))
      const reportPath = write(
        fakeDeps({
          platform: 'darwin',
          run,
          readText: (path) => readFileSync(path, 'utf8'),
          selfPid: 633
        })
      )
      expect(run.mock.calls.map(([file]) => file)).toEqual(['ps', '/usr/bin/sample'])
      const text = readFileSync(reportPath, 'utf8')
      expect(text).toContain('Process state: not read: it measures its own process')
      expect(text).toContain('com.apple.main-thread')
    })

    it('unknown when top cannot be read, never a guess', () => {
      const section = verdictOf(
        fakeDeps({
          platform: 'darwin',
          run: darwinRun('top: no such process'),
          readText: (path) => readFileSync(path, 'utf8')
        })
      )
      expect(section).toMatch(
        /^Verdict: unknown: could not read its progress \(top printed 0 readings/
      )
    })

    it('names a signal stop from the process state', () => {
      const section = verdictOf(
        fakeDeps({
          platform: 'darwin',
          run: darwinRun(topSamples('00:12.40 4567', '00:12.40 4567'), undefined, 'TN'),
          readText: (path) => readFileSync(path, 'utf8')
        })
      )
      expect(section).toContain('Process state: TN: stopped by a signal; kill -CONT resumes it')
    })

    it('no progress on Linux from /proc, counting every thread', () => {
      let reads = 0
      const sleep = vi.fn()
      const section = verdictOf(
        fakeDeps({
          platform: 'linux',
          run: () => PS_LISTING,
          sleep,
          listDir: () => ['633', '640'],
          readText: (path) => {
            if (path === '/proc/633/stat') {
              reads += 1
              return '633 (Orca Lab) S 1 633 633 0 -1 4194560 100 0 0 0 1200 34 0 0 20 0 40'
            }
            if (path.endsWith('/status')) {
              return 'voluntary_ctxt_switches:\t50\nnonvoluntary_ctxt_switches:\t7\n'
            }
            if (path === '/proc/meminfo') {
              return 'SwapTotal:       2097152 kB\nSwapFree:        1048576 kB\n'
            }
            throw new Error('missing')
          }
        })
      )
      expect(reads).toBe(3)
      expect(sleep).toHaveBeenCalledWith(2_000)
      expect(section).toMatch(/^Verdict: no-progress: /)
      expect(section).toContain(
        'Process state: S: sleeping in an interruptible wait, which blocked threads show'
      )
      expect(section).toContain('CPU time 12340 ms, 114 context switches')
      expect(section).toContain('swap 1024 of 2048 MB in use')
    })

    it('unknown on Windows, where there is no reading, with no load average claimed', () => {
      const section = verdictOf(fakeDeps({ platform: 'win32', loadAverage: () => 0 }))
      expect(section).toMatch(/^Verdict: unknown: could not read its progress \(no CPU time/)
      expect(section).toContain('load average not read on win32')
    })
  })

  // ORCA-1820 C3: five 30 s commands made 150 s, past the 90 s at which the lock reads as left over.
  it('ends within its 60 s budget even when every command hangs until it is killed', () => {
    let clock = Date.UTC(2026, 11, 23, 21, 22, 30)
    const startedAt = clock
    const timeouts: number[] = []
    const reportPath = write(
      fakeDeps({
        platform: 'darwin',
        now: () => clock,
        run: (_file, _args, timeoutMs) => {
          timeouts.push(timeoutMs ?? 30_000)
          clock += timeoutMs ?? 30_000
          throw new Error('spawnSync ETIMEDOUT')
        }
      })
    )
    expect(MAIN_HANG_RECORD_BUDGET_MS).toBeLessThan(MAIN_HANG_CAPTURE_LOCK_MAX_AGE_MS)
    expect(clock - startedAt).toBeLessThanOrEqual(MAIN_HANG_RECORD_BUDGET_MS)
    // ORCA-1820 C-e: top, sysctl and both ps runs get short caps, so sample keeps its full 30 s.
    expect(timeouts).toEqual([10_000, 5_000, 5_000, 5_000, 30_000, 5_000])
    expect(readFileSync(reportPath, 'utf8')).toContain('(could not capture: spawnSync ETIMEDOUT)')
  })

  // ORCA-1820: on a loaded Mac the log read is slow, and macOS drops the pause line before a later try.
  it('gives the log read all that is left of the 60 s budget, not a shorter cap', () => {
    let clock = Date.UTC(2026, 11, 23, 21, 22, 30)
    const base = darwinRun(topSamples('00:12.40 4567', '00:12.40 4567'))
    const logTimeouts: (number | undefined)[] = []
    write(
      fakeDeps({
        platform: 'darwin',
        now: () => clock,
        readText: (path) => readFileSync(path, 'utf8'),
        run: (file, args, timeoutMs) => {
          if (file === '/usr/bin/log') {
            logTimeouts.push(timeoutMs)
          }
          clock += 2_000
          return base(file, args)
        }
      })
    )
    // top, sysctl, both ps runs and sample took 2 s each.
    expect(logTimeouts).toEqual([50_000])
  })

  // ORCA-1820 C-d: a command that ignores its timeout, or a machine that slept, uses up the budget.
  it('skips every command left once its 60 s budget has run out, and says so', () => {
    let clock = Date.UTC(2026, 11, 23, 21, 22, 30)
    const files: string[] = []
    const reportPath = write(
      fakeDeps({
        platform: 'darwin',
        now: () => clock,
        run: (file) => {
          files.push(file)
          clock += MAIN_HANG_RECORD_BUDGET_MS
          throw new Error('spawnSync ETIMEDOUT')
        }
      })
    )
    expect(files).toEqual(['/usr/bin/top'])
    const text = readFileSync(reportPath, 'utf8')
    expect(text).toContain(
      "(could not capture: skipped: the record's 60 s budget ran out)\n\n== Threads"
    )
    expect(text).toContain(
      "== Threads of the main process ==\n(could not capture: skipped: the record's 60 s budget ran out)\n"
    )
    expect(text).toContain("Not readable: skipped: the record's 60 s budget ran out")
  })

  describe('runs one capture of a process at a time', () => {
    const lockPath = (): string => mainHangCaptureLockPath(join(dir, 'logs'), 633)
    const holdLock = (ownerPid: number, startedAt = Date.now()): void => {
      mkdirSync(join(dir, 'logs'), { recursive: true })
      writeFileSync(
        lockPath(),
        JSON.stringify({
          ownerPid,
          reportPath: join(dir, 'logs', 'main-hang-633-other.txt'),
          startedAt
        })
      )
    }

    it('reads nothing while another process captures the same pid, and names its record', () => {
      holdLock(4242)
      const run = vi.fn(darwinRun(topSamples('00:12.40 4567', '00:12.40 4567')))
      const text = readFileSync(write(fakeDeps({ platform: 'darwin', run })), 'utf8')
      expect(run).not.toHaveBeenCalled()
      expect(text).toContain(
        `Another capture of process 633 is already running and writes ${join(dir, 'logs', 'main-hang-633-other.txt')}`
      )
    })

    it('is not blocked by a lock whose capture process died, and leaves no lock behind', () => {
      holdLock(4242)
      const run = vi.fn(darwinRun(topSamples('00:12.40 4567', '00:12.40 4567')))
      const text = readFileSync(
        write(
          fakeDeps({
            platform: 'darwin',
            run,
            readText: (path) => readFileSync(path, 'utf8'),
            isAlive: (pid) => pid !== 4242
          })
        ),
        'utf8'
      )
      expect(text).toContain('com.apple.main-thread')
      expect(readdirSync(join(dir, 'logs'))).toEqual(['main-hang-633-a.txt'])
    })

    it('is not blocked by a lock older than any capture, even if its pid was reused', () => {
      holdLock(4242, Date.now() - 10 * 60_000)
      const run = vi.fn(darwinRun(topSamples('00:12.40 4567', '00:12.40 4567')))
      write(fakeDeps({ platform: 'darwin', run, now: () => Date.now() }))
      expect(run).toHaveBeenCalledWith('/usr/bin/top', expect.any(Array), 10_000)
    })

    // ORCA-1820 N2: a crash leaves its lock; the next record removes it unless its capture still runs.
    it('removes capture locks a crashed capture left, but not one still held', () => {
      mkdirSync(join(dir, 'logs'), { recursive: true })
      const crashed = mainHangCaptureLockPath(join(dir, 'logs'), 900)
      const held = mainHangCaptureLockPath(join(dir, 'logs'), 901)
      const scratch = `${held}.4242-1.aside`
      for (const [path, ownerPid] of [
        [crashed, 4242],
        [held, 5151],
        [scratch, 4242]
      ] as const) {
        writeFileSync(
          path,
          JSON.stringify({ ownerPid, reportPath: 'x.txt', startedAt: Date.now() })
        )
      }
      utimesSync(scratch, 0, 0)
      write(fakeDeps({ isAlive: (pid) => pid !== 4242, now: () => Date.now() }))
      expect(readdirSync(join(dir, 'logs')).sort()).toEqual(
        ['main-hang-633-a.txt', 'main-hang-901-capture.lock'].sort()
      )
    })
  })
})

// ORCA-1820 N4: Linux t and D are not sleeps a blocked thread shows, and kill -CONT helps neither.
describe('describeProcessState', () => {
  it('names each Linux state for what it is', () => {
    expect(describeProcessState('t', 'linux')).toBe(
      't: stopped by a tracer such as a debugger; kill -CONT does not resume it'
    )
    expect(describeProcessState('D', 'linux')).toBe(
      'D: in an uninterruptible wait, usually on disk or network I/O; kill -CONT does not help'
    )
    expect(describeProcessState('T', 'linux')).toBe('T: stopped by a signal; kill -CONT resumes it')
    expect(describeProcessState('Z', 'linux')).toBe('Z: exited, not yet reaped by its parent')
    expect(describeProcessState('X', 'linux')).toBe('X: not described here; see man 5 proc')
  })

  it('names a pause for S without progress on macOS only', () => {
    expect(describeProcessState('S', 'darwin', true)).toContain('kill -CONT lifts that')
    expect(describeProcessState('S', 'linux', true)).toBe(describeProcessState('S', 'linux'))
  })

  it('names macOS U as an uninterruptible wait, not a sleep', () => {
    expect(describeProcessState('U', 'darwin')).toBe(
      'U: in an uninterruptible wait, usually on disk or network I/O; kill -CONT does not help'
    )
    expect(describeProcessState('Ss', 'darwin')).toMatch(
      /^Ss: sleeping, which blocked threads show$/
    )
  })
})
