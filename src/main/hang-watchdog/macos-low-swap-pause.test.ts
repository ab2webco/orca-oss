import { describe, expect, it, vi } from 'vitest'
import { LOW_SWAP_LOG_TIMEOUT_MS, macosLowSwapPauseSection } from './macos-low-swap-pause'

const HEADER = 'Timestamp                       (process)[PID]    '
// Why built from XNU's format string: no real pause line has been seen on a live Mac (ORCA-1820).
const pauseLine = (pid: number, verb = 'suspending'): string =>
  `2026-12-23 16:22:01.123456-0500  localhost kernel[0]: memorystatus: ${verb} Orca Lab [${pid}] due to swap exhaustion`

const section = (run: () => string, selfPid = 1): string =>
  macosLowSwapPauseSection(633, { run, selfPid })

describe('macosLowSwapPauseSection', () => {
  it('asks the kernel log for this pid only, in a bounded window and with its own time limit', () => {
    const run = vi.fn(() => HEADER)
    macosLowSwapPauseSection(633, { run, selfPid: 1 })
    expect(run.mock.calls).toEqual([
      [
        '/usr/bin/log',
        [
          'show',
          '--last',
          '10m',
          '--style',
          'syslog',
          '--predicate',
          'process == "kernel" AND eventMessage CONTAINS "memorystatus: suspending " AND eventMessage CONTAINS " [633] due to swap exhaustion"'
        ],
        LOW_SWAP_LOG_TIMEOUT_MS
      ]
    ])
  })

  it('quotes the line macOS logged and names what lifts the pause', () => {
    const text = section(() => `${HEADER}\n${pauseLine(633)}\n`)
    expect(text).toMatch(/^Found: macOS paused process 633 because swap ran out/)
    expect(text).toContain('kill -CONT 633')
    expect(text).toContain(pauseLine(633))
  })

  it('does not take a pause of another process, or a throttle or kill, for a pause of this one', () => {
    const lines = [pauseLine(1633), pauseLine(63), pauseLine(633, 'throttling')]
    expect(section(() => [HEADER, ...lines].join('\n'))).toMatch(/^No line found/)
  })

  it('says an empty read does not show that it was not paused', () => {
    const text = section(() => `${HEADER}\n`)
    expect(text).toMatch(/^No line found in the last 10 minutes of the kernel log/)
    expect(text).toContain('does not show that it was not paused')
  })

  it('reports a log it cannot read as not readable, never as no line found', () => {
    const text = section(() => {
      throw new Error(
        "Command failed: /usr/bin/log show\nlog: Must be admin to run 'show' command\n"
      )
    })
    expect(text).toMatch(/^Not readable: .*Must be admin to run 'show' command/)
    expect(text).not.toContain('\n')
    expect(text).not.toContain('No line found')
  })

  it('reports output without the log header as not readable', () => {
    expect(section(() => '')).toMatch(/^Not readable: /)
  })

  it('spawns nothing from the in-process watchdog, which a pause would stop too', () => {
    const run = vi.fn(() => HEADER)
    expect(macosLowSwapPauseSection(633, { run, selfPid: 633 })).toMatch(/^Not read: /)
    expect(run).not.toHaveBeenCalled()
  })
})
