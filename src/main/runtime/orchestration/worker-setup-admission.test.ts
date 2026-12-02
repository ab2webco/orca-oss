import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MemoryPressureReading } from '../../../shared/memory-pressure-types'
import { hasSetupHeadroom, WorkerSetupAdmission } from './worker-setup-admission'

const GIB = 1024 ** 3

function reading(overrides: Partial<MemoryPressureReading> = {}): MemoryPressureReading {
  return {
    totalMemory: 16 * GIB,
    availableMemory: 8 * GIB,
    swapTotal: null,
    swapUsed: null,
    kernelLevel: null,
    source: 'meminfo',
    readAt: 0,
    ...overrides
  }
}

describe('hasSetupHeadroom', () => {
  it('follows the macOS kernel level, not the available figure', () => {
    expect(
      hasSetupHeadroom(reading({ source: 'sysctl', kernelLevel: 'normal', availableMemory: GIB }))
    ).toBe(true)
    expect(hasSetupHeadroom(reading({ source: 'sysctl', kernelLevel: 'warn' }))).toBe(false)
    expect(hasSetupHeadroom(reading({ source: 'sysctl', kernelLevel: 'critical' }))).toBe(false)
  })

  it('needs a fifth of physical memory and at least 2 GiB elsewhere', () => {
    expect(hasSetupHeadroom(reading({ availableMemory: 3.3 * GIB }))).toBe(true)
    expect(hasSetupHeadroom(reading({ availableMemory: 3 * GIB }))).toBe(false)
    expect(hasSetupHeadroom(reading({ totalMemory: 8 * GIB, availableMemory: 1.9 * GIB }))).toBe(
      false
    )
  })

  it('never holds on a reading it cannot trust', () => {
    expect(hasSetupHeadroom(reading({ source: 'fallback', availableMemory: 0 }))).toBe(true)
  })
})

describe('WorkerSetupAdmission', () => {
  let memory: MemoryPressureReading
  let admission: WorkerSetupAdmission

  beforeEach(() => {
    vi.useFakeTimers()
    memory = reading()
    admission = new WorkerSetupAdmission({
      readMemory: async () => memory,
      maxHoldMs: 60_000,
      retryMs: 1_000
    })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  const request = (taskId: string, start = vi.fn(), host = 'local') => ({
    host,
    taskId,
    label: taskId.toUpperCase(),
    start
  })

  it('claims a free slot without queueing and refuses a busy or low-memory one (ORCA-792)', async () => {
    const first = await admission.claimIfFree({ host: 'local', taskId: 'a', label: 'A' })
    expect(first).toMatchObject({ admitted: true })
    await expect(
      admission.claimIfFree({ host: 'local', taskId: 'b', label: 'B' })
    ).resolves.toEqual({ admitted: false, waitingOn: 'A' })
    expect(admission.queued()).toEqual([])
    if (first.admitted) {
      first.release()
    }
    memory = reading({ availableMemory: GIB })
    await expect(
      admission.claimIfFree({ host: 'local', taskId: 'c', label: 'C' })
    ).resolves.toMatchObject({ admitted: false, waitingOn: expect.stringContaining('memory') })
    expect(admission.startingTaskIds()).toEqual([])
  })

  it('runs four setups on one host one at a time, in order', async () => {
    const starts = ['b', 'c', 'd'].map(() => vi.fn())
    const results = await Promise.all([
      admission.admit(request('a')),
      admission.admit(request('b', starts[0])),
      admission.admit(request('c', starts[1])),
      admission.admit(request('d', starts[2]))
    ])

    expect(results[0]).toMatchObject({ admitted: true })
    expect(results.slice(1)).toEqual([
      { admitted: false, position: 1, waitingOn: 'the setup slot, held by A' },
      { admitted: false, position: 2, waitingOn: 'the setup slot, held by A' },
      { admitted: false, position: 3, waitingOn: 'the setup slot, held by A' }
    ])
    expect(admission.queued().map((one) => one.taskId)).toEqual(['b', 'c', 'd'])

    const first = results[0]
    if (!first.admitted) {
      throw new Error('expected an admission')
    }
    first.release()
    await vi.advanceTimersByTimeAsync(0)
    expect(starts[0]).toHaveBeenCalledTimes(1)
    expect(starts[1]).not.toHaveBeenCalled()
    expect(admission.queued()).toEqual([
      {
        host: 'local',
        taskId: 'c',
        label: 'C',
        position: 1,
        waitingOn: 'the setup slot, held by B'
      },
      {
        host: 'local',
        taskId: 'd',
        label: 'D',
        position: 2,
        waitingOn: 'the setup slot, held by B'
      }
    ])

    const releaseB = starts[0].mock.calls[0][0] as () => void
    releaseB()
    releaseB()
    await vi.advanceTimersByTimeAsync(0)
    expect(starts[1]).toHaveBeenCalledTimes(1)
    expect(starts[2]).not.toHaveBeenCalled()
  })

  it('holds the head on low memory even with the slot free, and admits once memory returns', async () => {
    memory = reading({ availableMemory: GIB })
    const start = vi.fn()

    expect(await admission.admit(request('a', start))).toEqual({
      admitted: false,
      position: 1,
      waitingOn: 'memory pressure: 1.0 GB free, a setup needs 3.2 GB'
    })
    await vi.advanceTimersByTimeAsync(5_000)
    expect(start).not.toHaveBeenCalled()

    memory = reading()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(start).toHaveBeenCalledTimes(1)
    expect(admission.queued()).toEqual([])
  })

  it('keeps one setup at a time on an SSH host without reading local memory', async () => {
    memory = reading({ availableMemory: 0 })
    const remote = await admission.admit(request('a', vi.fn(), 'ssh:conn-1'))
    const second = await admission.admit(request('b', vi.fn(), 'ssh:conn-1'))
    const otherHost = await admission.admit(request('c', vi.fn(), 'ssh:conn-2'))

    expect(remote).toMatchObject({ admitted: true })
    expect(second).toEqual({ admitted: false, position: 1, waitingOn: 'the setup slot, held by A' })
    expect(otherHost).toMatchObject({ admitted: true })
  })

  it('frees a slot held past the maximum hold', async () => {
    const start = vi.fn()
    await admission.admit(request('a'))
    await admission.admit(request('b', start))

    await vi.advanceTimersByTimeAsync(59_000)
    expect(start).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(start).toHaveBeenCalledTimes(1)
  })

  it('frees the slot when a drained start throws', async () => {
    const next = vi.fn()
    const first = await admission.admit(request('a'))
    await admission.admit(
      request(
        'b',
        vi.fn(() => {
          throw new Error('start failed')
        })
      )
    )
    await admission.admit(request('c', next))
    if (!first.admitted) {
      throw new Error('expected an admission')
    }

    first.release()
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(0)
    expect(next).toHaveBeenCalledTimes(1)
  })

  it('names the tasks whose start holds a slot, so a drained start is not taken for paused', async () => {
    const first = await admission.admit(request('a'))
    await admission.admit(request('b'))
    expect(admission.startingTaskIds()).toEqual(['a'])

    if (!first.admitted) {
      throw new Error('expected an admission')
    }
    first.release()
    await vi.advanceTimersByTimeAsync(0)
    expect(admission.startingTaskIds()).toEqual(['b'])
  })

  it('answers a repeated request for a queued task with its place, not a second entry', async () => {
    await admission.admit(request('a'))
    await admission.admit(request('b'))

    expect(await admission.admit(request('b'))).toEqual({
      admitted: false,
      position: 1,
      waitingOn: 'the setup slot, held by A'
    })
    expect(admission.queued()).toHaveLength(1)
  })

  it('puts a start its paired host refused as busy first in line, and runs it at the retry (ORCA-1536)', async () => {
    const host = 'peer:env_koombea'
    const first = request('a', vi.fn(), host)
    const later = vi.fn()
    const admitted = await admission.admit(first)
    expect(admitted).toMatchObject({ admitted: true })

    expect(admission.deferBusy(first, 'koombea, busy with Juniper · ORCA-1484')).toEqual({
      host,
      taskId: 'a',
      label: 'A',
      position: 1,
      waitingOn: 'koombea, busy with Juniper · ORCA-1484'
    })
    expect(admission.startingTaskIds()).toEqual([])
    await expect(admission.admit(request('b', later, host))).resolves.toEqual({
      admitted: false,
      position: 2,
      waitingOn: 'koombea, busy with Juniper · ORCA-1484'
    })
    // Why: the slot it held is free, yet the host said busy, so nothing runs before the retry.
    if (admitted.admitted) {
      admitted.release()
    }
    await vi.advanceTimersByTimeAsync(999)
    expect(first.start).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    expect(first.start).toHaveBeenCalledTimes(1)
    expect(later).not.toHaveBeenCalled()
    expect(admission.queued()).toEqual([
      { host, taskId: 'b', label: 'B', position: 1, waitingOn: 'the setup slot, held by A' }
    ])
  })

  describe('withdraw takes a queued start out (ORCA-1480)', () => {
    it('never runs a withdrawn start, and the one behind it moves up and runs next', async () => {
      const withdrawn = vi.fn()
      const next = vi.fn()
      const first = await admission.admit(request('a'))
      await admission.admit(request('b', withdrawn))
      await admission.admit(request('c', next))

      expect(admission.withdraw('b')).toEqual({
        host: 'local',
        taskId: 'b',
        label: 'B',
        position: 1,
        waitingOn: 'the setup slot, held by A'
      })
      expect(admission.queued()).toMatchObject([{ taskId: 'c', position: 1 }])
      expect(admission.withdraw('b')).toBeNull()
      if (!first.admitted) {
        throw new Error('expected an admission')
      }
      first.release()
      await vi.advanceTimersByTimeAsync(0)
      expect(withdrawn).not.toHaveBeenCalled()
      expect(next).toHaveBeenCalledTimes(1)
    })

    it('withdraws a start held on low memory, so the retry never runs it', async () => {
      memory = reading({ availableMemory: GIB })
      const start = vi.fn()
      await admission.admit(request('a', start))

      expect(admission.withdraw('a')).toMatchObject({
        waitingOn: expect.stringContaining('memory pressure')
      })
      memory = reading()
      await vi.advanceTimersByTimeAsync(1_000)
      expect(start).not.toHaveBeenCalled()
    })

    it('leaves a start that holds the slot alone: only its release frees it', async () => {
      await admission.admit(request('a'))

      expect(admission.withdraw('a')).toBeNull()
      expect(admission.startingTaskIds()).toEqual(['a'])
    })
  })

  describe('a STOP holds queued starts (ORCA-1484)', () => {
    const STOP = "the project's STOP"

    it('keeps a start queued past a freed slot while its STOP is set, and starts it on wake once cleared', async () => {
      let stopped = false
      const start = vi.fn()
      const first = await admission.admit(request('a'))
      await admission.admit({ ...request('b', start), heldBy: async () => (stopped ? STOP : null) })
      if (!first.admitted) {
        throw new Error('expected an admission')
      }

      stopped = true
      first.release()
      await vi.advanceTimersByTimeAsync(0)
      expect(start).not.toHaveBeenCalled()
      expect(admission.queued()).toEqual([
        { host: 'local', taskId: 'b', label: 'B', position: 1, waitingOn: STOP }
      ])

      admission.wake()
      await vi.advanceTimersByTimeAsync(0)
      expect(start).not.toHaveBeenCalled()

      stopped = false
      admission.wake()
      await vi.advanceTimersByTimeAsync(0)
      expect(start).toHaveBeenCalledTimes(1)
      expect(admission.queued()).toEqual([])
      expect(admission.startingTaskIds()).toEqual(['b'])
    })

    it('queues a start whose STOP is already set, even with the slot free', async () => {
      const start = vi.fn()

      expect(await admission.admit({ ...request('a', start), heldBy: async () => STOP })).toEqual({
        admitted: false,
        position: 1,
        waitingOn: STOP
      })
      await vi.advanceTimersByTimeAsync(60_000)
      expect(start).not.toHaveBeenCalled()
    })

    it("lets another project's start run past a held one, which keeps its place", async () => {
      const held = vi.fn()
      const other = vi.fn()
      const first = await admission.admit(request('a'))
      await admission.admit({ ...request('b', held), heldBy: async () => STOP })
      await admission.admit(request('c', other))
      if (!first.admitted) {
        throw new Error('expected an admission')
      }

      first.release()
      await vi.advanceTimersByTimeAsync(0)
      expect(other).toHaveBeenCalledTimes(1)
      expect(held).not.toHaveBeenCalled()
      expect(admission.queued().map((one) => one.taskId)).toEqual(['b'])
    })

    it('admits a new start at once when only held starts wait ahead of it', async () => {
      await admission.admit({ ...request('a'), heldBy: async () => STOP })

      expect(await admission.admit(request('b'))).toMatchObject({ admitted: true })
      await expect(
        admission.claimIfFree({ host: 'local', taskId: 'c', label: 'C' })
      ).resolves.toEqual({ admitted: false, waitingOn: 'B' })
    })

    it('holds a start whose STOP cannot be read', async () => {
      const start = vi.fn()

      expect(
        await admission.admit({
          ...request('a', start),
          heldBy: () => Promise.reject(new Error('EACCES'))
        })
      ).toMatchObject({ admitted: false, waitingOn: 'a STOP that cannot be read' })
      admission.wake()
      await vi.advanceTimersByTimeAsync(0)
      expect(start).not.toHaveBeenCalled()
    })
  })
})
