import { describe, expect, it, vi } from 'vitest'
import { OrcaRuntimeService } from './orca-runtime'
import { activityAt } from './orchestration/dispatch-activity-observation'

const NOW = Date.parse('2027-01-01T12:00:00Z')
const HOUR = 3_600_000

type Hook = { paneKey: string; state: string; receivedAt: number; restoredUnconfirmed?: boolean }

const probeOf = (hooks: Hook[], lastOutputAt: number | null) => {
  const runtime = new OrcaRuntimeService(null)
  const internals = runtime as unknown as {
    getTerminalAgentStatusPtyId(handle: string): string
    getPaneKeyForTerminalHandle(handle: string): string | null
    getPtyLastOutputAt(ptyId: string): number | null
    observeDispatchActivity(handle: string): ReturnType<typeof Object>
  }
  vi.spyOn(internals, 'getTerminalAgentStatusPtyId').mockReturnValue('pty-1')
  vi.spyOn(internals, 'getPaneKeyForTerminalHandle').mockReturnValue('tab-1:member')
  vi.spyOn(internals, 'getPtyLastOutputAt').mockReturnValue(lastOutputAt)
  Object.assign(runtime, { getAgentStatusSnapshotFn: () => hooks })
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  return () => internals.observeDispatchActivity('term_member') as Parameters<typeof activityAt>[0]
}

describe('the activity probe a dispatch is judged by', () => {
  it('keeps a settled hook older than the fresh window as the last activity, ignoring a later redraw', () => {
    const settledAt = NOW - 2 * HOUR
    const observe = probeOf(
      [{ paneKey: 'tab-1:member', state: 'done', receivedAt: settledAt }],
      NOW - 1000
    )
    expect(activityAt(observe(), NOW)).toBe(settledAt)
    vi.useRealTimers()
  })

  it('falls back to output when the stale hook was working', () => {
    const observe = probeOf(
      [{ paneKey: 'tab-1:member', state: 'working', receivedAt: NOW - 2 * HOUR }],
      NOW - 1000
    )
    expect(activityAt(observe(), NOW)).toBe(NOW - 1000)
    vi.useRealTimers()
  })

  it('falls back to output with no hook, or a restored working one not yet confirmed', () => {
    const none = probeOf([], NOW - 1000)
    expect(activityAt(none(), NOW)).toBe(NOW - 1000)
    const restored = probeOf(
      [
        {
          paneKey: 'tab-1:member',
          state: 'working',
          receivedAt: NOW - 2 * HOUR,
          restoredUnconfirmed: true
        }
      ],
      NOW - 1000
    )
    expect(activityAt(restored(), NOW)).toBe(NOW - 1000)
    vi.useRealTimers()
  })

  it.each(['done', 'waiting'])(
    'dates activity by a restored %s hook after a restart, while the fresh hook still skips it',
    (state) => {
      const settledAt = NOW - 2 * HOUR
      const observe = probeOf(
        [{ paneKey: 'tab-1:member', state, receivedAt: settledAt, restoredUnconfirmed: true }],
        NOW - 1000
      )
      const observation = observe()
      expect(observation.hook).toBeNull()
      expect(activityAt(observation, NOW)).toBe(settledAt)
      vi.useRealTimers()
    }
  )
})
