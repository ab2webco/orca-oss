import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ClaudeLiveUsageReadingStore } from './claude-token-account-usage'

const NOW = Date.UTC(2026, 11, 11, 13, 0, 0)
const window = (usedPercent: number, windowMinutes: number) => ({
  usedPercent,
  windowMinutes,
  resetsAt: NOW + windowMinutes * 30_000,
  resetDescription: null
})

describe('ClaudeLiveUsageReadingStore', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'orca-live-readings-'))
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
  })
  afterEach(() => {
    vi.useRealTimers()
    rmSync(dir, { recursive: true, force: true })
  })

  it('keeps the other window when a post carries only one', () => {
    const store = new ClaudeLiveUsageReadingStore(join(dir, 'r.json'))
    store.record('tess', { session: window(10, 300), weekly: window(20, 10_080), updatedAt: NOW })
    store.record('tess', { session: window(12, 300), weekly: null, updatedAt: NOW + 1 })

    expect(new ClaudeLiveUsageReadingStore(join(dir, 'r.json')).get('tess', NOW + 2)).toEqual({
      session: window(12, 300),
      weekly: window(20, 10_080),
      updatedAt: NOW + 1
    })
  })

  it('reads a corrupt or foreign file as no reading', () => {
    const file = join(dir, 'r.json')
    writeFileSync(file, '{"readingsByAccountId":{"tess":{"session":"high"}}')
    expect(new ClaudeLiveUsageReadingStore(file).get('tess', NOW)).toBeNull()
    writeFileSync(file, '{"readingsByAccountId":{"tess":{"session":{"usedPercent":"9"}}}}')
    expect(new ClaudeLiveUsageReadingStore(file).get('tess', NOW)).toBeNull()
  })

  it('leaves a reading whose windows all reset out of the file', () => {
    const file = join(dir, 'r.json')
    const store = new ClaudeLiveUsageReadingStore(file)
    const reset = { ...window(5, 300), resetsAt: NOW - 1 }
    store.record('old', { session: reset, weekly: null, updatedAt: NOW - 86_400_000 })
    store.record('tess', { session: window(10, 300), weekly: null, updatedAt: NOW })

    expect(Object.keys(JSON.parse(readFileSync(file, 'utf-8')).readingsByAccountId)).toEqual([
      'tess'
    ])
  })
})
