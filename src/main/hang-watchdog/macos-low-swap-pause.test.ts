import { describe, expect, it, vi } from 'vitest'
import { LOW_SWAP_LOG_TIMEOUT_MS, macosLowSwapPauseSection } from './macos-low-swap-pause'

const HEADER = 'Timestamp                       (process)[PID]    '
// Why built from format strings: no real pause line has been seen on a live Mac (ORCA-1820). The macOS
// 27.2 kernel binary doubles the prefix; the published XNU source has it once.
const DOUBLE_PREFIX = 'memorystatus: memorystatus:'
const pauseLine = (pid: number, verb = 'suspending', prefix = DOUBLE_PREFIX): string =>
  `2026-12-23 16:22:01.123456-0500  localhost kernel[0]: ${prefix} ${verb} Orca Lab [${pid}] due to swap exhaustion`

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

  it.each([
    ['the macOS 27.2 kernel', DOUBLE_PREFIX],
    ['the published XNU source', 'memorystatus:']
  ])('quotes the line as %s writes it and names what lifts the pause', (_source, prefix) => {
    const line = pauseLine(633, 'suspending', prefix)
    const text = section(() => `${HEADER}\n${line}\n`)
    expect(text).toMatch(/^Found: macOS paused process 633 because swap ran out/)
    expect(text).toContain('kill -CONT 633')
    expect(text).toContain(line)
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

  it('reports a log it cannot read as not readable, in the words of log alone', () => {
    const text = section(() => {
      throw new Error(
        `Command failed: /usr/bin/log show --predicate "memorystatus: suspending " " [633] due to swap exhaustion"\nlog: Must be admin to run 'show' command\n`
      )
    })
    // Why exact: Node echoes the command, whose predicate reads like a pause that was found.
    expect(text).toBe("Not readable: log: Must be admin to run 'show' command")
  })

  it('reports a log that fails without a word as not readable, without the predicate', () => {
    const text = section(() => {
      throw new Error('Command failed: /usr/bin/log show " [633] due to swap exhaustion"')
    })
    expect(text).toBe('Not readable: log failed without saying why')
  })

  it('names a log read that ran out of time', () => {
    const text = section(() => {
      throw new Error('spawnSync /usr/bin/log ETIMEDOUT')
    })
    expect(text).toBe('Not readable: spawnSync /usr/bin/log ETIMEDOUT')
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
