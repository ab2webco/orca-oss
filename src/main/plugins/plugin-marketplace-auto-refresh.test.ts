import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  OFFICIAL_MARKETPLACE_GIT_SOURCE,
  type PluginMarketplace
} from '../../shared/plugins/plugin-marketplace'
import type { PluginMarketplaceFetchResult } from './plugin-marketplace-fetch'
import {
  MARKETPLACE_AUTO_REFRESH_INTERVAL_MS,
  MARKETPLACE_AUTO_REFRESH_STARTUP_DELAY_MS,
  PluginMarketplaceAutoRefresh
} from './plugin-marketplace-auto-refresh'
import { PluginMarketplaceService } from './plugin-marketplace-service'
import {
  PluginMarketplaceStore,
  type PluginMarketplaceRegisteredSource
} from './plugin-marketplace-store'

const HOUR = 60 * 60 * 1000
const OLD_COMMIT = 'a'.repeat(40)
const NEW_COMMIT = 'b'.repeat(40)
const NEWER_COMMIT = 'c'.repeat(40)
const roots: string[] = []

function catalog(ref: string): PluginMarketplace {
  return {
    name: 'Orca Lab',
    owner: 'ab2webco',
    plugins: [
      {
        id: 'ab2web.orca-sonar',
        source: { kind: 'git', url: 'https://github.com/ab2webco/orca-sonar.git', ref },
        categories: ['productivity']
      }
    ]
  }
}

function fetched(commit: string, ref: string): PluginMarketplaceFetchResult {
  return { marketplaceCommit: commit, marketplace: catalog(ref) }
}

/** Timers the test fires by hand, so each pass is awaited deterministically. */
function manualTimers(): {
  setTimer: (callback: () => void, delayMs: number) => { cancel(): void }
  pending: () => number[]
  fire: (scheduler: PluginMarketplaceAutoRefresh) => Promise<void>
} {
  let queue: { callback: () => void; delayMs: number }[] = []
  return {
    setTimer: (callback, delayMs) => {
      const entry = { callback, delayMs }
      queue.push(entry)
      return { cancel: () => (queue = queue.filter((candidate) => candidate !== entry)) }
    },
    pending: () => queue.map((entry) => entry.delayMs),
    fire: async (scheduler) => {
      const next = queue.shift()
      expect(next).toBeDefined()
      next!.callback()
      await scheduler.runOnce()
    }
  }
}

async function staleOfficialService(
  fetcher: (source: PluginMarketplaceRegisteredSource) => Promise<PluginMarketplaceFetchResult>
): Promise<PluginMarketplaceService> {
  const root = await mkdtemp(join(tmpdir(), 'orca-marketplace-auto-refresh-'))
  roots.push(root)
  const store = new PluginMarketplaceStore(root)
  const registered = await store.addSource(OFFICIAL_MARKETPLACE_GIT_SOURCE, Date.now() - 2 * HOUR)
  await store.writeSnapshot({
    source: registered,
    ...fetched(OLD_COMMIT, 'v0.3.0'),
    fetchedAt: Date.now() - 2 * HOUR
  })
  const service = new PluginMarketplaceService({ pluginsDataDir: root, fetcher })
  // Why: the seed returns the cached snapshot as-is, which is the stale state the
  // owner saw until a manual Refresh.
  await expect(service.seedOfficialSource()).resolves.toMatchObject({
    marketplace: { resolvedCommit: OLD_COMMIT }
  })
  return service
}

async function listedRef(service: PluginMarketplaceService): Promise<string | undefined> {
  const [listing] = await service.listPlugins()
  return listing?.source.ref
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

describe('PluginMarketplaceAutoRefresh', () => {
  it('refreshes a stale snapshot at startup and again after the interval', async () => {
    const fetcher = vi
      .fn<(source: PluginMarketplaceRegisteredSource) => Promise<PluginMarketplaceFetchResult>>()
      .mockResolvedValueOnce(fetched(NEW_COMMIT, 'v0.3.1'))
      .mockResolvedValueOnce(fetched(NEWER_COMMIT, 'v0.3.2'))
    const service = await staleOfficialService(fetcher)
    const timers = manualTimers()
    let now = Date.now()
    const onChanged = vi.fn()
    const scheduler = new PluginMarketplaceAutoRefresh({
      marketplace: service,
      isEnabled: () => true,
      onChanged,
      now: () => now,
      setTimer: timers.setTimer
    })

    scheduler.start()
    expect(timers.pending()).toEqual([MARKETPLACE_AUTO_REFRESH_STARTUP_DELAY_MS])
    expect(fetcher).not.toHaveBeenCalled()

    await timers.fire(scheduler)
    expect(fetcher).toHaveBeenCalledTimes(1)
    await expect(listedRef(service)).resolves.toBe('v0.3.1')
    expect(onChanged).toHaveBeenCalledTimes(1)
    expect(timers.pending()).toEqual([MARKETPLACE_AUTO_REFRESH_INTERVAL_MS])

    now += MARKETPLACE_AUTO_REFRESH_INTERVAL_MS
    await timers.fire(scheduler)
    expect(fetcher).toHaveBeenCalledTimes(2)
    await expect(listedRef(service)).resolves.toBe('v0.3.2')
    expect(onChanged).toHaveBeenCalledTimes(2)
    scheduler.stop()
    expect(timers.pending()).toEqual([])
  })

  it('keeps the cached listings when a refresh fails and backs off before retrying', async () => {
    const fetcher = vi
      .fn<(source: PluginMarketplaceRegisteredSource) => Promise<PluginMarketplaceFetchResult>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(fetched(NEW_COMMIT, 'v0.3.1'))
    const service = await staleOfficialService(fetcher)
    const timers = manualTimers()
    let now = Date.now()
    const onChanged = vi.fn()
    const onError = vi.fn()
    const scheduler = new PluginMarketplaceAutoRefresh({
      marketplace: service,
      isEnabled: () => true,
      onChanged,
      onError,
      now: () => now,
      setTimer: timers.setTimer
    })

    scheduler.start()
    await timers.fire(scheduler)
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(onError).toHaveBeenCalledTimes(1)
    await expect(listedRef(service)).resolves.toBe('v0.3.0')
    expect(onChanged).not.toHaveBeenCalled()

    now += MARKETPLACE_AUTO_REFRESH_INTERVAL_MS
    await timers.fire(scheduler)
    expect(fetcher).toHaveBeenCalledTimes(1)

    now += MARKETPLACE_AUTO_REFRESH_INTERVAL_MS
    await timers.fire(scheduler)
    expect(fetcher).toHaveBeenCalledTimes(2)
    await expect(listedRef(service)).resolves.toBe('v0.3.1')
    scheduler.stop()
  })

  it('skips a snapshot fetched moments ago and fetches sources one at a time', async () => {
    const root = await mkdtemp(join(tmpdir(), 'orca-marketplace-auto-refresh-'))
    roots.push(root)
    let inFlight = 0
    let maxInFlight = 0
    const fetcher = vi.fn(async () => {
      inFlight += 1
      maxInFlight = Math.max(maxInFlight, inFlight)
      await new Promise((resolve) => setTimeout(resolve, 5))
      inFlight -= 1
      return fetched(NEW_COMMIT, 'v0.3.1')
    })
    const service = new PluginMarketplaceService({ pluginsDataDir: root, fetcher })
    await service.addSource({ kind: 'git', url: 'https://github.com/one/plugins.git', ref: 'main' })
    await service.addSource({ kind: 'git', url: 'https://github.com/two/plugins.git', ref: 'main' })
    const timers = manualTimers()
    let now = Date.now()
    const scheduler = new PluginMarketplaceAutoRefresh({
      marketplace: service,
      isEnabled: () => true,
      now: () => now,
      setTimer: timers.setTimer
    })

    scheduler.start()
    await timers.fire(scheduler)
    expect(fetcher).toHaveBeenCalledTimes(2)

    now += 2 * HOUR
    await timers.fire(scheduler)
    expect(fetcher).toHaveBeenCalledTimes(4)
    expect(maxInFlight).toBe(1)
    scheduler.stop()
  })

  it('does nothing while the plugin system is off', async () => {
    const fetcher = vi.fn(async () => fetched(NEW_COMMIT, 'v0.3.1'))
    const service = await staleOfficialService(fetcher)
    const timers = manualTimers()
    const scheduler = new PluginMarketplaceAutoRefresh({
      marketplace: service,
      isEnabled: () => false,
      setTimer: timers.setTimer
    })

    scheduler.start()
    await timers.fire(scheduler)
    expect(fetcher).not.toHaveBeenCalled()
    await expect(listedRef(service)).resolves.toBe('v0.3.0')
    scheduler.stop()
  })
})
