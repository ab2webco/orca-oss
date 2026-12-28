import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { getDefaultWorkspaceSession } from '../../shared/constants'
import { makePaneKey } from '../../shared/stable-pane-id'

const userData = vi.hoisted(() => ({ dir: '' }))
vi.mock('electron', () => ({
  BrowserWindow: { fromId: vi.fn(() => null), getAllWindows: vi.fn(() => []) },
  webContents: { fromId: vi.fn(() => null) },
  ipcMain: { on: vi.fn(), removeListener: vi.fn() },
  app: { getPath: vi.fn(() => userData.dir) }
}))

import { OrcaRuntimeService } from './orca-runtime'

const WORKTREE_ID = 'repo-lead::/tmp/game-lead-liveness'
const LEAD = { tabId: 'tab-lead', leafId: '11111111-1111-4111-8111-111111111111' }
const CALLER = { tabId: 'tab-caller', leafId: '22222222-2222-4222-8222-222222222222' }
const OTHER = { tabId: 'tab-other', leafId: '33333333-3333-4333-8333-333333333333' }

/** How the restarted runtime holds the PTY the lead's saved layout names. */
type RestartedLeadPty = {
  /** Another pane already bound to that PTY. */
  boundTo?: typeof LEAD
  /** The worktree the PTY registered in, when not the lead tab's own. */
  worktreeId?: string
  disconnected?: boolean
  /** What the daemon runs in it; Claude by default. */
  foreground?: string
}

afterEach(() => {
  rmSync(userData.dir, { recursive: true, force: true })
})

// Why the casts: a real lead needs `orca game lead` from a placed Claude pane; the pane graph here is real.
function runtimeWithLeadPane(
  leadPtyId: string,
  leadConnectionId: string | null = null,
  /** The user data of the run before an Orca restart; its lead's tab has not mounted in this one. */
  restartedFrom: string | null = null,
  restartedPty: RestartedLeadPty = {}
) {
  userData.dir = restartedFrom ?? mkdtempSync(join(tmpdir(), 'orca-lead-liveness-'))
  const ptyIdOf = new Map([
    [LEAD, leadPtyId],
    [CALLER, 'pty-caller']
  ])
  const alive = new Set(ptyIdOf.values())
  // Why: after a restart the provider holds a daemon PTY only once its pane mounts; the daemon still runs it.
  const unattached = new Map<string, { foreground: string | null; daemonAlive: boolean }>()
  if (restartedFrom) {
    unattached.set(leadPtyId, {
      foreground: restartedPty.foreground ?? 'claude',
      daemonAlive: true
    })
  }
  // Why: the saved layout still names the lead pane's PTY while the window has no leaf for it.
  const defaults = getDefaultWorkspaceSession()
  const session = {
    ...defaults,
    tabsByWorktree: { [WORKTREE_ID]: [{ id: LEAD.tabId, worktreeId: WORKTREE_ID }] },
    terminalLayoutsByTabId: {
      [LEAD.tabId]: {
        root: { type: 'leaf', leafId: LEAD.leafId },
        activeLeafId: LEAD.leafId,
        expandedLeafId: null,
        ptyIdsByLeafId: { [LEAD.leafId]: leadPtyId }
      }
    }
  }
  const store = {
    getRepos: () => [],
    getRepo: () => undefined,
    getAllWorktreeMeta: () => ({}),
    getWorktreeMeta: () => undefined,
    getSettings: () => ({ workspaceDir: '/tmp/workspaces' }),
    getProjects: () => [],
    getWorkspaceSession: () => session,
    setWorkspaceSession: () => undefined
  }
  const runtime = new OrcaRuntimeService(store as never)
  runtime.setPtyController({
    write: () => true,
    kill: () => true,
    getForegroundProcess: async (ptyId) => unattached.get(ptyId)?.foreground ?? null,
    probePtyLiveness: async (ptyId) => unattached.get(ptyId)?.daemonAlive ?? alive.has(ptyId),
    // Why: the provider's inspection throws terminal_gone for a PTY it no longer holds.
    inspectProcess: async (ptyId) => {
      if (!alive.has(ptyId) || unattached.has(ptyId)) {
        throw new Error('terminal_gone')
      }
      return { foregroundProcess: 'claude', hasChildProcesses: true }
    }
  })
  runtime.attachWindow(1)
  for (const [pane, ptyId] of ptyIdOf) {
    const unmounted = restartedFrom !== null && pane === LEAD
    runtime.registerPty(
      ptyId,
      unmounted ? (restartedPty.worktreeId ?? WORKTREE_ID) : WORKTREE_ID,
      pane === LEAD ? leadConnectionId : null,
      unmounted ? restartedPty.boundTo : pane
    )
  }
  const mounted = () => [...ptyIdOf].filter(([pane]) => restartedFrom === null || pane !== LEAD)
  const syncGraph = () =>
    runtime.syncWindowGraph(1, {
      tabs: mounted().map(([pane]) => ({
        tabId: pane.tabId,
        worktreeId: WORKTREE_ID,
        title: 'Claude',
        activeLeafId: pane.leafId,
        layout: { type: 'leaf' as const, leafId: pane.leafId }
      })),
      leaves: mounted().map(([pane, ptyId], index) => ({
        tabId: pane.tabId,
        worktreeId: WORKTREE_ID,
        leafId: pane.leafId,
        paneRuntimeId: index + 1,
        ptyId: ptyId || null
      }))
    })
  syncGraph()
  for (const ptyId of alive) {
    runtime.onPtySpawned(ptyId)
  }
  if (restartedPty.disconnected) {
    const ptys = (runtime as unknown as { ptysById: Map<string, { connected: boolean }> }).ptysById
    ptys.get(leadPtyId)!.connected = false
  }
  const internals = runtime as unknown as {
    getTerminalHandleForPaneKey: (paneKey: string) => string | null
    getPaneKeyForTerminalHandle: (handle: string) => string | null
    gameBoardProjectOf: (caller: { terminalHandle?: string }) => Promise<unknown>
  }
  const handleOf = (pane: typeof LEAD) =>
    internals.getTerminalHandleForPaneKey(makePaneKey(pane.tabId, pane.leafId))!
  vi.spyOn(internals, 'gameBoardProjectOf').mockImplementation(async (args) => ({
    key: 'repo:lead',
    isMember: false,
    memberTicket: null,
    lead: {
      handle: args.terminalHandle!,
      paneKey: internals.getPaneKeyForTerminalHandle(args.terminalHandle!)
    }
  }))
  const leads = runtime.getGameLeads()
  const mobile = runtime as unknown as {
    findPtyForMobileTerminalTab: (
      worktreeId: string,
      tab: unknown,
      options: { allowWorktreeOnlyMatch: boolean }
    ) => { ptyId: string } | null
  }
  return {
    runtime,
    userDataDir: userData.dir,
    /** The PTY a phone's snapshot of the lead's tab resolves to, as the renderer publishes it. */
    mobileLeadPty: () =>
      mobile.findPtyForMobileTerminalTab(
        WORKTREE_ID,
        {
          type: 'terminal',
          id: LEAD.tabId,
          title: 'Claude',
          parentTabId: LEAD.tabId,
          leafId: LEAD.leafId,
          parentLayout: session.terminalLayoutsByTabId[LEAD.tabId],
          isActive: true
        },
        { allowWorktreeOnlyMatch: true }
      )?.ptyId ?? null,
    lead: restartedFrom ? null : handleOf(LEAD),
    caller: handleOf(CALLER),
    /** The renderer drops an exited pane's ptyId from its graph, unless it has not seen the exit yet. */
    exitLead: (exitCode: number, renderer: 'dropsPtyId' | 'keepsPtyId' | 'notSynced') => {
      alive.delete(leadPtyId)
      runtime.onPtyExit(leadPtyId, exitCode)
      if (renderer === 'dropsPtyId') {
        ptyIdOf.set(LEAD, '')
      }
      if (renderer !== 'notSynced') {
        syncGraph()
      }
    },
    /** Orca restarted and the lead's tab has not mounted: the daemon answers for its PTY, the provider does not. */
    restartWithLeadUnmounted: (daemon: { foreground: string | null; alive: boolean }) => {
      unattached.set(leadPtyId, { foreground: daemon.foreground, daemonAlive: daemon.alive })
    },
    /** A reattached PTY brings its spawn-time handle, and the pane's earlier handle still resolves (ORCA-1221). */
    reattachLeadAs: (handle: string) => {
      runtime.registerPreAllocatedHandleForPty(leadPtyId, handle)
      return handleOf(LEAD)
    },
    listed: async () => (await leads.list()).leads.map((one) => one.handle),
    listedPanes: async () => (await leads.list()).leads.map((one) => one.paneKey ?? null),
    restoring: async () => (await leads.list()).restoring ?? [],
    /** The pane the lead's layout PTY answers to now. */
    leadPtyPane: () =>
      (runtime as unknown as { ptysById: Map<string, { paneKey?: string | null }> }).ptysById.get(
        leadPtyId
      )?.paneKey ?? null,
    /** The daemon's inventory names the lead's PTY with this spawn handle and process incarnation. */
    daemonReports: (handle: string, incarnationId: string) => {
      // Why this order: the inventory compares the incarnation it reads with the recorded one first.
      ;(
        runtime as unknown as {
          adoptControllerTerminalHandle: (ptyId: string, handle: string, inc: string) => void
        }
      ).adoptControllerTerminalHandle(leadPtyId, handle, incarnationId)
      runtime.onPtySpawned(leadPtyId, incarnationId, { awaitsRegistration: false })
    },
    /** The PTY a handle answers for now, or null once it is stale. */
    ptyOf: (handle: string) =>
      runtime.showTerminal(handle).then(
        (terminal) => terminal.ptyId,
        () => null
      ),
    claimFrom: (terminalHandle: string) =>
      leads.register({ terminalHandle, project: 'orca-oss', label: 'Alfred', claim: true })
  }
}

describe('game lead liveness, through the runtime', () => {
  it('keeps a lead whose pane runs Claude, and turns another claiming pane away', async () => {
    const game = runtimeWithLeadPane('pty-lead')
    await expect(game.claimFrom(game.lead!)).resolves.toEqual({ registered: true })

    await expect(game.claimFrom(game.caller)).resolves.toEqual({
      registered: false,
      live: { handle: game.lead! }
    })
    expect(await game.listed()).toEqual([game.lead!])
  })

  it.each(['dropsPtyId', 'keepsPtyId', 'notSynced'] as const)(
    'drops a lead whose Claude session exited (renderer %s), so another pane claims it',
    async (renderer) => {
      const game = runtimeWithLeadPane('pty-lead')
      await game.claimFrom(game.lead!)

      game.exitLead(0, renderer)

      expect(await game.listed()).toEqual([])
      await expect(game.claimFrom(game.caller)).resolves.toEqual({ registered: true })
      expect(await game.listed()).toEqual([game.caller])
    }
  )

  it.each(['dropsPtyId', 'notSynced'] as const)(
    'drops an SSH lead whose Claude session exited (renderer %s)',
    async (renderer) => {
      const game = runtimeWithLeadPane('ssh:conn-1@@relay-lead', 'conn-1')
      await game.claimFrom(game.lead!)

      game.exitLead(0, renderer)

      expect(await game.listed()).toEqual([])
      await expect(game.claimFrom(game.caller)).resolves.toEqual({ registered: true })
    }
  )

  it('keeps an SSH lead through a relay drop, inside the reconnect grace', async () => {
    const game = runtimeWithLeadPane('ssh:conn-1@@relay-lead', 'conn-1')
    await game.claimFrom(game.lead!)

    game.exitLead(-1, 'notSynced')

    expect(await game.listed()).toEqual([game.lead!])
    await expect(game.claimFrom(game.caller)).resolves.toEqual({
      registered: false,
      live: { handle: game.lead! }
    })
  })

  it('keeps a lead whose tab has not mounted since a restart while the daemon still runs its Claude', async () => {
    const game = runtimeWithLeadPane('pty-lead')
    await game.claimFrom(game.lead!)

    game.restartWithLeadUnmounted({ foreground: 'claude', alive: true })

    expect(await game.listed()).toEqual([game.lead!])
    await expect(game.claimFrom(game.caller)).resolves.toEqual({
      registered: false,
      live: { handle: game.lead! }
    })
  })

  it.each([
    ['its pane is back at the shell', { foreground: 'zsh', alive: true }],
    ['the daemon no longer runs its PTY', { foreground: null, alive: false }]
  ])('drops an unmounted lead after a restart when %s', async (_case, daemon) => {
    const game = runtimeWithLeadPane('pty-lead')
    await game.claimFrom(game.lead!)

    game.restartWithLeadUnmounted(daemon)

    expect(await game.listed()).toEqual([])
    await expect(game.claimFrom(game.caller)).resolves.toEqual({ registered: true })
  })

  // Why: after a restart only leads whose tab had mounted came back; the others' daemon PTYs ran on.
  it('restores a kept lead after a restart while its tab has not mounted and the daemon runs it', async () => {
    const before = runtimeWithLeadPane('pty-lead')
    await before.claimFrom(before.lead!)

    const after = runtimeWithLeadPane('pty-lead', null, before.userDataDir)

    expect(await after.listed()).toEqual([expect.stringMatching(/^term_/)])
    expect(await after.listedPanes()).toEqual([makePaneKey(LEAD.tabId, LEAD.leafId)])
    await expect(after.claimFrom(after.caller)).resolves.toEqual({
      registered: false,
      live: { handle: (await after.listed())[0] }
    })
  })

  // Why: binding only its pane key left the phone with no terminal for it and a CLI close retiring nothing.
  it('keeps a lead restored through its layout PTY reachable from the phone and closed by its own tab', async () => {
    const before = runtimeWithLeadPane('pty-lead')
    await before.claimFrom(before.lead!)
    const after = runtimeWithLeadPane('pty-lead', null, before.userDataDir)
    expect(after.mobileLeadPty()).toBe('pty-lead')

    const [handle] = await after.listed()

    expect(after.mobileLeadPty()).toBe('pty-lead')
    const retire = vi.spyOn(after.runtime, 'retireExplicitlyClosedTerminalTab')
    await expect(after.runtime.closeTerminal(handle)).resolves.toMatchObject({ tabId: LEAD.tabId })
    expect(retire).toHaveBeenCalledWith(WORKTREE_ID, LEAD.tabId)
  })

  // Why each: the saved layout may name a PTY that is not this pane's to take (ORCA-1821 F4).
  it.each([
    ['another pane is already bound to it', { boundTo: OTHER }],
    ['it registered in another worktree', { worktreeId: 'repo-other::/tmp/elsewhere' }],
    ['it is not connected', { disconnected: true }]
  ] as [string, RestartedLeadPty][])(
    'never restores an unmounted lead through its layout PTY when %s',
    async (_case, restartedPty) => {
      const before = runtimeWithLeadPane('pty-lead')
      await before.claimFrom(before.lead!)

      const after = runtimeWithLeadPane('pty-lead', null, before.userDataDir, restartedPty)

      expect(await after.listed()).toEqual([])
      expect(await after.restoring()).toEqual([
        { project: 'orca-oss', paneKey: makePaneKey(LEAD.tabId, LEAD.leafId) }
      ])
      const bound = restartedPty.boundTo
      expect(after.leadPtyPane()).toBe(bound ? makePaneKey(bound.tabId, bound.leafId) : null)
    }
  )

  // Why: an SSH relay's PTY id is not this host's daemon's, so its pane is never bound from the layout.
  it('never restores an unmounted SSH lead through its layout PTY', async () => {
    const sshPtyId = 'ssh:conn-1@@relay-lead'
    const before = runtimeWithLeadPane(sshPtyId, 'conn-1')
    await before.claimFrom(before.lead!)

    const after = runtimeWithLeadPane(sshPtyId, 'conn-1', before.userDataDir)

    expect(await after.listed()).toEqual([])
    expect(await after.restoring()).toEqual([
      { project: 'orca-oss', paneKey: makePaneKey(LEAD.tabId, LEAD.leafId) }
    ])
    expect(after.leadPtyPane()).toBeNull()
  })

  // Why (ORCA-1821 r4): the surviving process keeps the handle it carries; a replacement never inherits it.
  it('lists an unmounted lead after a restart by the handle its own process carries, and never hands it to another incarnation', async () => {
    const before = runtimeWithLeadPane('pty-lead')
    await before.claimFrom(before.lead!)
    const after = runtimeWithLeadPane('pty-lead', null, before.userDataDir)
    after.daemonReports(before.lead!, 'inc-1')

    expect(await after.listed()).toEqual([before.lead!])
    await expect(after.ptyOf(before.lead!)).resolves.toBe('pty-lead')

    // Why the same handle: a replacement started from the old one's environment would carry it.
    after.daemonReports(before.lead!, 'inc-2')

    await expect(after.ptyOf(before.lead!)).resolves.toBeNull()
    expect(await after.listed()).not.toContain(before.lead!)
  })

  it('forgets a kept lead whose unmounted pane is back at its shell after a restart', async () => {
    const before = runtimeWithLeadPane('pty-lead')
    await before.claimFrom(before.lead!)

    const after = runtimeWithLeadPane('pty-lead', null, before.userDataDir, { foreground: 'zsh' })

    expect(await after.listed()).toEqual([])
    expect(await after.restoring()).toEqual([])
    await expect(after.claimFrom(after.caller)).resolves.toEqual({ registered: true })
  })

  it('keeps the lead pane as the lead after it answers to a new handle (ORCA-1221)', async () => {
    const game = runtimeWithLeadPane('pty-lead')
    await game.claimFrom(game.lead!)

    const lead = game.reattachLeadAs('term_env')

    expect(lead).toBe('term_env')
    await expect(game.claimFrom(lead)).resolves.toEqual({ registered: true })
    expect(await game.listed()).toEqual([lead])
    await expect(game.claimFrom(game.caller)).resolves.toEqual({
      registered: false,
      live: { handle: lead }
    })
  })
})
