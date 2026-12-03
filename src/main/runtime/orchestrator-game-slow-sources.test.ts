import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { GameSlowSources } from './orchestrator-game-slow-sources'

const never = <T>() => new Promise<T>(() => {})

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('GameSlowSources', () => {
  it('answers a source that answers in time, and marks nothing stale', async () => {
    const read = new GameSlowSources(1000).begin()

    await expect(read.read('review', 'r', async () => 'pr 12')).resolves.toBe('pr 12')
    expect(read.stale()).toEqual([])
  })

  it('answers null and marks the source stale once a hung read passes the budget', async () => {
    const read = new GameSlowSources(1000).begin()
    const answer = read.read('review', 'r', never)

    await vi.advanceTimersByTimeAsync(1000)

    await expect(answer).resolves.toBeNull()
    expect(read.stale()).toEqual(['review'])
  })

  it('answers the last known value while the source hangs', async () => {
    const sources = new GameSlowSources(1000)
    await sources.begin().read('review', 'r', async () => 'pr 12')
    const read = sources.begin()
    const answer = read.read('review', 'r', never)

    await vi.advanceTimersByTimeAsync(1000)

    await expect(answer).resolves.toBe('pr 12')
    expect(read.stale()).toEqual(['review'])
  })

  it('shares one deadline across the reads of one state read', async () => {
    const read = new GameSlowSources(1000).begin()
    const first = read.read('review', 'r', never)
    await vi.advanceTimersByTimeAsync(800)
    const second = read.read('project', 'p', never)

    await vi.advanceTimersByTimeAsync(200)

    await expect(Promise.all([first, second])).resolves.toEqual([null, null])
    expect(read.stale()).toEqual(['review', 'project'])
  })

  it('joins a read still running instead of asking the provider again, and keeps its late answer', async () => {
    const sources = new GameSlowSources(1000)
    let land: (value: string) => void = () => {}
    const load = vi.fn(() => new Promise<string>((resolve) => (land = resolve)))
    const first = sources.begin().read('review', 'r', load)
    await vi.advanceTimersByTimeAsync(1000)
    await first
    const second = sources.begin().read('review', 'r', load)

    land('pr 13')

    await expect(second).resolves.toBe('pr 13')
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('answers the last known value, stale, when the source fails', async () => {
    const sources = new GameSlowSources(1000)
    await sources.begin().read('workItem', 't', async () => 'ORCA-708')
    const read = sources.begin()

    await expect(
      read.read('workItem', 't', async () => {
        throw new Error('502')
      })
    ).resolves.toBe('ORCA-708')
    expect(read.stale()).toEqual(['workItem'])
  })

  it('answers null, not stale, when a source with nothing known fails, as an unconfigured tracker does', async () => {
    const read = new GameSlowSources(1000).begin()

    await expect(
      read.read('workItem', 't', async () => {
        throw new Error('no Plane token')
      })
    ).resolves.toBeNull()
    expect(read.stale()).toEqual([])
  })
})
