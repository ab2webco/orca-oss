import { withTimeout } from '../../shared/promise-timeout-fallback'
import { parseAppSshPtyId } from '../../shared/ssh-pty-id'
import type { PtyProcessInfo } from '../providers/pty-process-info'

/** `undefined` lists every provider, `null` the local one, a string one SSH target. */
export type PtyInventoryConnection = string | null | undefined

type InventoryRun = Readonly<{
  generation: number
  sessions: Promise<PtyProcessInfo[]>
}>

type InventoryView = Readonly<{
  base: InventoryRun
  /** Set when a newer aggregate list answers a single provider's request. */
  onlyProvider: string | null
  /** Provider lists that started after an aggregate base and replace its slice. */
  overrides: readonly (readonly [string, InventoryRun])[]
}>

function providerKey(connectionId: string | null): string {
  return connectionId === null ? 'local' : `ssh:${connectionId}`
}

function sessionProviderKey(session: PtyProcessInfo): string {
  return providerKey(parseAppSshPtyId(session.id)?.connectionId ?? null)
}

function sameView(a: InventoryView, b: InventoryView): boolean {
  return (
    a.base === b.base &&
    a.onlyProvider === b.onlyProvider &&
    a.overrides.length === b.overrides.length &&
    a.overrides.every(([key, run], index) => {
      const other = b.overrides[index]
      return other[0] === key && other[1] === run
    })
  )
}

/**
 * Overlapping controller inventories: a list that a newer one superseded reuses the newest list
 * covering its scope instead of failing its caller.
 */
export class PtyControllerInventoryRuns {
  private sequence = 0
  private aggregate: InventoryRun | null = null
  private readonly byProvider = new Map<string, InventoryRun>()

  /**
   * Lists `connectionId`'s sessions and hands the newest view of that scope to `apply`
   * synchronously, so no newer list can land between the freshness check and its use. Null means
   * a list failed or the budget ran out; a transient controller failure is not evidence that a
   * PTY exited.
   */
  async list<T>(
    connectionId: PtyInventoryConnection,
    listProcesses: (connectionId: PtyInventoryConnection) => Promise<PtyProcessInfo[]>,
    timeoutMs: number,
    apply: (sessions: PtyProcessInfo[]) => T
  ): Promise<T | null> {
    const deadlineAt = Date.now() + timeoutMs
    this.start(connectionId, listProcesses)
    for (;;) {
      const view = this.newestView(connectionId)
      const runs = [view.base, ...view.overrides.map(([, run]) => run)]
      const listed = await withTimeout<{ ok: true; value: PtyProcessInfo[][] } | { ok: false }>(
        Promise.all(runs.map((run) => run.sessions)).then((value) => ({
          ok: true,
          value
        })),
        Math.max(1, deadlineAt - Date.now()),
        { ok: false }
      )
      if (!listed.ok) {
        return null
      }
      if (sameView(view, this.newestView(connectionId))) {
        const [baseSessions, ...overrideSessions] = listed.value
        return apply(this.compose(view, baseSessions, overrideSessions))
      }
    }
  }

  private start(
    connectionId: PtyInventoryConnection,
    listProcesses: (connectionId: PtyInventoryConnection) => Promise<PtyProcessInfo[]>
  ): void {
    const sessions = listProcesses(connectionId)
    // Why: a superseded run may never be read; whoever does read it reports its failure.
    sessions.catch(() => {})
    const run = { generation: ++this.sequence, sessions }
    if (connectionId === undefined) {
      this.aggregate = run
    } else {
      this.byProvider.set(providerKey(connectionId), run)
    }
  }

  private newestView(connectionId: PtyInventoryConnection): InventoryView {
    const aggregate = this.aggregate
    if (connectionId === undefined) {
      if (!aggregate) {
        throw new Error('pty_inventory_run_missing')
      }
      return {
        base: aggregate,
        onlyProvider: null,
        overrides: [...this.byProvider].filter(([, run]) => run.generation > aggregate.generation)
      }
    }
    const key = providerKey(connectionId)
    const own = this.byProvider.get(key)
    if (!own) {
      throw new Error('pty_inventory_run_missing')
    }
    return aggregate && aggregate.generation > own.generation
      ? { base: aggregate, onlyProvider: key, overrides: [] }
      : { base: own, onlyProvider: null, overrides: [] }
  }

  private compose(
    view: InventoryView,
    baseSessions: PtyProcessInfo[],
    overrideSessions: PtyProcessInfo[][]
  ): PtyProcessInfo[] {
    if (view.onlyProvider !== null) {
      return baseSessions.filter((session) => sessionProviderKey(session) === view.onlyProvider)
    }
    if (view.overrides.length === 0) {
      return baseSessions
    }
    const replaced = new Set(view.overrides.map(([key]) => key))
    return [
      ...baseSessions.filter((session) => !replaced.has(sessionProviderKey(session))),
      ...overrideSessions.flat()
    ]
  }
}
