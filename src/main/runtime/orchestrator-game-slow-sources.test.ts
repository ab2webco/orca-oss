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

  it('keeps a source stale after a hang while it fails fast, until a load answers (ORCA-1552)', async () => {
    const sources = new GameSlowSources(1000)
    let fail: (error: Error) => void = () => {}
    const hung = sources.begin()
    const first = hung.read(
      'review',
      'r',
      () => new Promise<string>((_, reject) => (fail = reject))
    )
    await vi.advanceTimersByTimeAsync(1000)
    await first
    fail(new Error('gh killed after 30s'))
    await vi.advanceTimersByTimeAsync(0)
    const backingOff = sources.begin()
    const answered = sources.begin()

    await expect(
      backingOff.read('review', 'r', async () => {
        throw new Error('backing off')
      })
    ).resolves.toBeNull()
    await expect(answered.read('review', 'r', async () => 'pr 14')).resolves.toBe('pr 14')
    const after = sources.begin()
    await after.read('review', 'r', async () => {
      throw new Error('one fast failure')
    })

    expect(hung.stale()).toEqual(['review'])
    expect(backingOff.stale()).toEqual(['review'])
    expect(answered.stale()).toEqual([])
    // Why stale: the answer before it is now the last known value, as before ORCA-1552.
    expect(after.stale()).toEqual(['review'])
  })

  it('treats a load whose health says failed as a failure, so a hang streak stays stale', async () => {
    const sources = new GameSlowSources(1000)
    let land: (value: null) => void = () => {}
    const failed = () => 'failed' as const
    const hung = sources.begin()
    const first = hung.read('review', 'r', () => new Promise<null>((r) => (land = r)), failed)
    await vi.advanceTimersByTimeAsync(1000)
    await first
    // Why null: the review read's own cache turns the killed gh call into a null answer.
    land(null)
    await vi.advanceTimersByTimeAsync(0)
    const read = sources.begin()

    await expect(read.read('review', 'r', async () => null, failed)).resolves.toBeNull()

    expect(read.stale()).toEqual(['review'])
  })

  it('answers an older value its load served, marked stale, and keeps it as the last known', async () => {
    const sources = new GameSlowSources(1000)
    const read = sources.begin()

    await expect(
      read.read(
        'review',
        'r',
        async () => 'pr 12',
        () => 'older'
      )
    ).resolves.toBe('pr 12')
    const next = sources.begin()
    const hanging = next.read('review', 'r', never)
    await vi.advanceTimersByTimeAsync(1000)

    expect(read.stale()).toEqual(['review'])
    await expect(hanging).resolves.toBe('pr 12')
  })

  it('never marks a fast failure with nothing known that its health reports', async () => {
    const read = new GameSlowSources(1000).begin()

    await expect(
      read.read(
        'review',
        'r',
        async () => null,
        () => 'failed'
      )
    ).resolves.toBeNull()
    expect(read.stale()).toEqual([])
  })
})
