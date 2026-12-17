import { describe, expect, it, vi } from 'vitest'
import type { OrcaRuntimeService } from '../../orca-runtime'
import { runQueuedStart } from './orchestration-worker-setup-queue'

/** A runtime with just what a queued start touches, recording the board posts. */
function runtimeOf() {
  const postEvent = vi.fn(async () => ({ posted: true }))
  const runtime = {
    getOrchestrationDb: () => ({
      insertMessage: (message: { to: string }) => ({ to_handle: message.to, type: 'status' })
    }),
    notifyMessageArrived: () => undefined,
    getGameBoard: () => ({ postEvent })
  } as unknown as OrcaRuntimeService
  return { runtime, postEvent }
}

const onHost = { host: 'm1', caller: { terminalHandle: 'lead_h' } }

const run = (runtime: OrcaRuntimeService, start: () => Promise<unknown>) =>
  runQueuedStart({
    runtime,
    runId: 'run_1',
    taskId: 'task_1',
    label: 'm1 · Pip',
    slot: { release: () => undefined, watching: false },
    start,
    onHost
  })

describe('a queued start on a paired host sets or clears its start block (ORCA-1798)', () => {
  it('sets the block when the start stalls at agent startup after the launch returned', async () => {
    const { runtime, postEvent } = runtimeOf()

    await run(runtime, async () => ({
      state: 'failed',
      lastError: 'Agent startup blocked: claude-folder-trust-prompt.'
    }))

    expect(postEvent).toHaveBeenCalledWith({
      terminalHandle: 'lead_h',
      kind: 'failed',
      text: 'Queued start of m1 · Pip failed: Agent startup blocked: claude-folder-trust-prompt.',
      host: 'm1'
    })
  })

  it('clears it only when the start reached ready', async () => {
    const ready = runtimeOf()
    await run(ready.runtime, async () => ({ state: 'ready' }))
    expect(ready.postEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'claimed',
        text: 'Queued start of m1 · Pip [ready]',
        host: 'm1'
      })
    )

    const unknown = runtimeOf()
    await run(unknown.runtime, async () => ({ state: 'outcome_unknown' }))
    expect(unknown.postEvent).not.toHaveBeenCalled()
  })

  it('posts nothing for a failure that was not a startup prompt', async () => {
    const { runtime, postEvent } = runtimeOf()

    await run(runtime, async () => {
      throw new Error('disk full')
    })

    expect(postEvent).not.toHaveBeenCalled()
  })
})
