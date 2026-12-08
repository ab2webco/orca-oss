import { describe, expect, it, vi } from 'vitest'
import type { PtyProcessInfo } from '../providers/pty-process-info'
import { toAppSshPtyId } from '../../shared/ssh-pty-id'
import { OrcaRuntimeService } from './orca-runtime'

type Deferred = {
  connectionId: string | null | undefined
  resolve: (sessions: PtyProcessInfo[]) => void
  reject: (error: Error) => void
}

type InventoryProbe = {
  refreshPtyWorktreeRecordsWithControllerInventory: (
    resolvedWorktrees: never[],
    targetWorktreeId: string | null,
    deadline?: number,
    connectionId?: string | null
  ) => Promise<{ allLivePtyIds: ReadonlySet<string> } | null>
}

function session(id: string): PtyProcessInfo {
  return { id, cwd: '', title: 'shell' }
}

function runtimeWithDeferredInventory(): {
  runtime: OrcaRuntimeService
  probe: InventoryProbe
  calls: Deferred[]
} {
  const calls: Deferred[] = []
  const runtime = new OrcaRuntimeService(undefined, undefined, {
    canRecoverPersistentLocalPtys: () => true
  })
  runtime.setPtyController({
    write: () => true,
    kill: () => true,
    getForegroundProcess: async () => null,
    listProcesses: (connectionId) =>
      new Promise<PtyProcessInfo[]>((resolve, reject) => {
        calls.push({ connectionId, resolve, reject })
      })
  })
  return { runtime, probe: runtime as unknown as InventoryProbe, calls }
}

async function waitForCalls(calls: Deferred[], count: number): Promise<void> {
  await vi.waitFor(() => expect(calls).toHaveLength(count))
}

describe('overlapping controller inventories', () => {
  it('resolves two overlapping restored-authority refreshes', async () => {
    const { runtime, calls } = runtimeWithDeferredInventory()

    const first = runtime.refreshRestoredOrchestrationAuthority()
    await waitForCalls(calls, 1)
    const second = runtime.refreshRestoredOrchestrationAuthority()
    await waitForCalls(calls, 2)
    calls[0].resolve([session('local-pty')])
    calls[1].resolve([session('local-pty')])

    await expect(first).resolves.toBeUndefined()
    await expect(second).resolves.toBeUndefined()
  })

  it('resolves a restored-authority refresh that an aggregate mobile refresh overlaps', async () => {
    const { runtime, calls } = runtimeWithDeferredInventory()

    const authority = runtime.refreshRestoredOrchestrationAuthority()
    await waitForCalls(calls, 1)
    const mobile = runtime.listAllMobileSessionTabs()
    await waitForCalls(calls, 2)
    expect(calls.map((call) => call.connectionId)).toEqual([null, undefined])
    calls[0].resolve([session('local-pty')])
    calls[1].resolve([session('local-pty')])

    await expect(authority).resolves.toBeUndefined()
    await expect(mobile).resolves.toEqual([])
  })

  it('answers a superseded list with the newer list instead of its own stale one', async () => {
    const { probe, calls } = runtimeWithDeferredInventory()

    const older = probe.refreshPtyWorktreeRecordsWithControllerInventory([], null, undefined, null)
    const newer = probe.refreshPtyWorktreeRecordsWithControllerInventory([], null, undefined, null)
    await waitForCalls(calls, 2)
    calls[0].resolve([session('exited-pty')])
    calls[1].resolve([session('fresh-pty')])

    expect([...((await older)?.allLivePtyIds ?? [])]).toEqual(['fresh-pty'])
    expect([...((await newer)?.allLivePtyIds ?? [])]).toEqual(['fresh-pty'])
  })

  it('narrows a newer aggregate list to the provider an older list asked for', async () => {
    const { probe, calls } = runtimeWithDeferredInventory()
    const remotePty = toAppSshPtyId('ssh-1', 'pty-1')

    const local = probe.refreshPtyWorktreeRecordsWithControllerInventory([], null, undefined, null)
    const aggregate = probe.refreshPtyWorktreeRecordsWithControllerInventory([], null)
    await waitForCalls(calls, 2)
    calls[0].resolve([session('exited-pty')])
    calls[1].resolve([session('local-pty'), session(remotePty)])

    expect([...((await local)?.allLivePtyIds ?? [])]).toEqual(['local-pty'])
    expect([...((await aggregate)?.allLivePtyIds ?? [])].sort()).toEqual(
      ['local-pty', remotePty].sort()
    )
  })

  it('narrows a newer aggregate list to the one SSH connection an older list asked for', async () => {
    const { probe, calls } = runtimeWithDeferredInventory()
    const ownRemotePty = toAppSshPtyId('ssh-1', 'pty-1')
    const otherRemotePty = toAppSshPtyId('ssh-2', 'pty-1')

    const ssh = probe.refreshPtyWorktreeRecordsWithControllerInventory([], null, undefined, 'ssh-1')
    const aggregate = probe.refreshPtyWorktreeRecordsWithControllerInventory([], null)
    await waitForCalls(calls, 2)
    calls[0].resolve([session(toAppSshPtyId('ssh-1', 'pty-exited'))])
    calls[1].resolve([session('local-pty'), session(ownRemotePty), session(otherRemotePty)])

    expect([...((await ssh)?.allLivePtyIds ?? [])]).toEqual([ownRemotePty])
    await aggregate
  })

  it('returns null by its own deadline when the newer list it would reuse never settles', async () => {
    const { probe, calls } = runtimeWithDeferredInventory()

    const local = probe.refreshPtyWorktreeRecordsWithControllerInventory(
      [],
      null,
      Date.now() + 50,
      null
    )
    const aggregate = probe.refreshPtyWorktreeRecordsWithControllerInventory([], null)
    await waitForCalls(calls, 2)
    calls[0].resolve([session('local-pty')])

    const hung = new Promise((resolve) => setTimeout(() => resolve('still waiting'), 1_000))
    await expect(Promise.race([local, hung])).resolves.toBeNull()
    calls[1].resolve([])
    await aggregate
  })

  it('keeps an older aggregate list for every provider a newer SSH list did not cover', async () => {
    const { probe, calls } = runtimeWithDeferredInventory()
    const staleRemotePty = toAppSshPtyId('ssh-1', 'pty-old')
    const freshRemotePty = toAppSshPtyId('ssh-1', 'pty-new')
    const otherRemotePty = toAppSshPtyId('ssh-2', 'pty-1')

    const aggregate = probe.refreshPtyWorktreeRecordsWithControllerInventory([], null)
    const ssh = probe.refreshPtyWorktreeRecordsWithControllerInventory([], null, undefined, 'ssh-1')
    await waitForCalls(calls, 2)
    calls[0].resolve([session('local-pty'), session(staleRemotePty), session(otherRemotePty)])
    calls[1].resolve([session(freshRemotePty)])

    expect([...((await aggregate)?.allLivePtyIds ?? [])].sort()).toEqual(
      ['local-pty', otherRemotePty, freshRemotePty].sort()
    )
    expect([...((await ssh)?.allLivePtyIds ?? [])]).toEqual([freshRemotePty])
  })

  it('returns null when the newer list it would reuse fails', async () => {
    const { probe, calls } = runtimeWithDeferredInventory()

    const aggregate = probe.refreshPtyWorktreeRecordsWithControllerInventory([], null)
    const ssh = probe.refreshPtyWorktreeRecordsWithControllerInventory([], null, undefined, 'ssh-1')
    await waitForCalls(calls, 2)
    calls[0].resolve([session('local-pty')])
    calls[1].reject(new Error('relay gone'))

    await expect(aggregate).resolves.toBeNull()
    await expect(ssh).resolves.toBeNull()
  })

  it('returns null when listProcesses outlives the deadline', async () => {
    const { probe, calls } = runtimeWithDeferredInventory()

    const inventory = probe.refreshPtyWorktreeRecordsWithControllerInventory(
      [],
      null,
      Date.now() + 20,
      null
    )
    await waitForCalls(calls, 1)

    await expect(inventory).resolves.toBeNull()
  })
})
