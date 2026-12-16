import { describe, expect, it } from 'vitest'
import { isTooBroadForRepositoryTrust } from './claude-repository-trust-scope'

describe('isTooBroadForRepositoryTrust (ORCA-1798)', () => {
  it.each([
    ['/', null],
    ['C:/', null],
    ['C:\\', null],
    ['/root', null],
    ['/Users', null],
    ['/Users/fab', null],
    ['/home/fab', null],
    ['C:\\Users\\fab', null],
    ['/srv/data/fab', '/srv/data/fab'],
    ['/srv/data', '/srv/data/fab'],
    ['c:/srv/data', 'C:/srv/data/fab'],
    ['/work/../', null]
  ])('refuses %s (home %s)', (path, home) => {
    expect(isTooBroadForRepositoryTrust(path, home)).toBe(true)
  })

  it.each([
    ['/Users/fab/orca/workspaces/orca-oss', '/Users/fab'],
    ['/home/fab/repo', '/home/fab'],
    ['/srv/data/fab/repo', '/srv/data/fab'],
    ['C:\\Users\\fab\\repo', 'C:\\Users\\fab'],
    ['/work/repo', null]
  ])('allows %s (home %s)', (path, home) => {
    expect(isTooBroadForRepositoryTrust(path, home)).toBe(false)
  })
})
