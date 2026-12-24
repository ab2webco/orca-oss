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
import { mainHangCaptureLockPath } from './main-hang-capture-lock'
import {
  appendMainThreadHangResolution,
  descendantProcessRows,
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
    expect(run).toHaveBeenCalledWith('/usr/bin/sample', [
      '633',
      '3',
      '-mayDie',
      '-file',
      `${reportPath}.sample`
    ])
    const text = readFileSync(reportPath, 'utf8')
    expect(text).toContain('Orca Lab main process 633 stopped answering')
    expect(text).toContain('after 31000 ms without an answer')
    expect(text).toContain('git -C /repo status')
    expect(text).toContain('com.apple.main-thread')
    expect(readdirSync(join(dir, 'logs'))).toEqual(['main-hang-633-a.txt'])
  })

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
        'Process state: S: sleeping, which blocked threads show; whether a Mach task suspension shows the same is not measured'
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
      expect(section).toMatch(/^Verdict: starved: /)
      expect(section).toContain(
        'Second reading, 0 ms later: CPU time 3724000 ms, 9006 context switches'
      )
      expect(section).toContain('load average 118.00 over 1 minute on 10 CPUs')
    })

    it('running when it moves and CPUs are free, so its main thread waits on something', () => {
      const section = verdictOf(
        fakeDeps({
          platform: 'darwin',
          run: darwinRun(topSamples('00:12.40 4567', '00:12.52 4610')),
          readText: (path) => readFileSync(path, 'utf8')
        })
      )
      expect(section).toMatch(/^Verdict: running: /)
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
      expect(section).toContain('Process state: S: sleeping or waiting, which blocked threads show')
      expect(section).toContain('CPU time 12340 ms, 114 context switches')
      expect(section).toContain('swap 1024 of 2048 MB in use')
    })

    it('unknown on Windows, where there is no reading, with no load average claimed', () => {
      const section = verdictOf(fakeDeps({ platform: 'win32', loadAverage: () => 0 }))
      expect(section).toMatch(/^Verdict: unknown: could not read its progress \(no CPU time/)
      expect(section).toContain('load average not read on win32')
    })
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
      expect(run).toHaveBeenCalledWith('/usr/bin/top', expect.any(Array))
    })
  })
})
