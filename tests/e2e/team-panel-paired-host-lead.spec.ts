import { spawnSync } from 'node:child_process'
import path from 'node:path'
import type { ElectronApplication, Page, TestInfo } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { emitCodexHookStatus, readHookEndpoint } from './helpers/agent-hook-endpoint'
import { createStdinLoggingAgent } from './helpers/game-member-stdin-agent'
import {
  createRuntimeDesktopPairingOffer,
  launchPairedElectronClient,
  type PairedElectronClient
} from './helpers/paired-electron-client'
import { agentHome, homeMembers, openLeadHome, showTeamView } from './helpers/agent-home'
import { setTheme, setWindowWidth, THEMES } from './helpers/settings-window'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { waitForActivePaneHookDescriptor, waitForActivePanePtyId } from './helpers/terminal'
import { writeSettings } from './helpers/settings-write'
import { RuntimeClient } from '../../src/cli/runtime-client'
import type { OrchestratorGameState } from '../../src/shared/orchestrator-game-state'
import type { RuntimeTerminalListResult } from '../../src/shared/runtime-types'
import type { ExecutionHostId } from '../../src/shared/execution-host'

const cliEntry = path.join(process.cwd(), 'out', 'cli', 'index.js')
const MEMBERS = ['Caballero · ORCA-1694 Scene', 'Escudero · ORCA-1695 Roster']
type EnvironmentCall = (
  event: unknown,
  args: { method: string; params?: { paneKey?: string } }
) => Promise<unknown>

// Why recorded in main: the pane key the window sends the host is the bug, and the panel shows only its outcome.
async function recordGameStatePanes(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ ipcMain }) => {
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, EnvironmentCall> })
      ._invokeHandlers
    const real = handlers.get('runtimeEnvironments:call')!
    const seen: string[] = []
    const leads: unknown[] = []
    ;(globalThis as { __gameStatePanes?: string[] }).__gameStatePanes = seen
    ;(globalThis as { __gameLeads?: unknown[] }).__gameLeads = leads
    ipcMain.removeHandler('runtimeEnvironments:call')
    ipcMain.handle('runtimeEnvironments:call', async (event, args) => {
      if (args.method === 'game.state') {
        seen.push(args.params?.paneKey ?? '')
      }
      const response = await real(event, args)
      if (args.method === 'game.leads') {
        leads.push(response)
      }
      return response
    })
  })
}

const gameStatePanesOf = (app: ElectronApplication): Promise<string[]> =>
  app.evaluate(() => (globalThis as { __gameStatePanes?: string[] }).__gameStatePanes ?? [])

// Why attached: the host this window reads and the pane key it sends decide which team it draws.
async function attachClientRows(
  page: Page,
  app: ElectronApplication,
  testInfo: TestInfo,
  name: string
): Promise<void> {
  const client = await page.evaluate(() => {
    const state = window.__store!.getState()
    return {
      activeWorktreeId: state.activeWorktreeId,
      activeHostId: state.activeWorkspaceExecutionHostId,
      tabs: Object.fromEntries(
        Object.entries(state.tabsByWorktree).map(([id, tabs]) => [id, tabs.map((tab) => tab.id)])
      ),
      rows: Object.values(state.agentStatusByPaneKey).map((one) => ({
        paneKey: one.paneKey,
        terminalHandle: one.terminalHandle ?? null
      }))
    }
  })
  const leads = await app.evaluate(() =>
    ((globalThis as { __gameLeads?: unknown[] }).__gameLeads ?? []).slice(-1)
  )
  const body = JSON.stringify(
    { ...client, lastLeads: leads, gameStatePanes: await gameStatePanesOf(app) },
    null,
    2
  )
  await testInfo.attach(name, { body, contentType: 'application/json' })
}

function focusOn(userDataDir: string, handle: string, environmentId: string) {
  const { ORCA_ENVIRONMENT: _e, ORCA_PAIRING_CODE: _p, ...clean } = process.env
  void _e
  void _p
  return spawnSync(
    process.execPath,
    [cliEntry, 'terminal', 'focus', '--terminal', handle, '--on', environmentId, '--json'],
    {
      env: { ...clean, ORCA_USER_DATA_PATH: userDataDir, ORCA_DEV_CLI_INVOCATION: '1' },
      encoding: 'utf8',
      timeout: 60_000
    }
  )
}

// ORCA-1694: a lead that runs on a paired host draws its members in this window's Team scene, from
// the host's workspace in the sidebar and from the lead's own tab opened here.
/** Opens the host's lead's Home once the host reports its team; the hooks keep that team working. */
async function openHostLeadHome(page: Page, postHooks: () => Promise<void>): Promise<void> {
  const view = await showTeamView(page)
  await expect
    .poll(
      async () => {
        await postHooks()
        return view.locator('[data-team-sidebar-agent]').count()
      },
      { timeout: 90_000, message: "the host's team never reached this window's Team view" }
    )
    .toBeGreaterThan(0)
  await openLeadHome(page)
}

test("a paired host's lead shows its members in this window's Team scene", async ({
  electronApp,
  orcaPage,
  testRepoPath
}, testInfo) => {
  test.setTimeout(480_000)
  const agent = createStdinLoggingAgent()
  let paired: PairedElectronClient | null = null
  try {
    await waitForSessionReady(orcaPage)
    const worktreeId = await waitForActiveWorktree(orcaPage)
    await ensureTerminalVisible(orcaPage)
    await waitForActivePanePtyId(orcaPage)
    const pane = await waitForActivePaneHookDescriptor(orcaPage)
    const hostUserData = await electronApp.evaluate(({ app }) => app.getPath('userData'))
    const host = new RuntimeClient(hostUserData, 30_000, null, null)
    const lead = (
      await host.call<{ terminal: { handle: string } }>('terminal.resolvePane', {
        paneKey: pane.paneKey
      })
    ).result.terminal.handle
    await writeSettings(orcaPage, {
      defaultTuiAgent: 'codex',
      agentCmdOverrides: { codex: agent.command },
      agentDefaultArgs: { codex: '' }
    })
    await host.call('terminal.send', {
      terminal: lead,
      text: 'node -e "setInterval(() => {}, 1e9)"',
      enter: true
    })
    await expect
      .poll(async () => {
        const registered = await host.call<{ registered: boolean }>('game.leadRegister', {
          terminalHandle: lead,
          project: 'e2e',
          label: 'Alfred'
        })
        return registered.result.registered
      })
      .toBe(true)
    const endpoint = await readHookEndpoint(electronApp)
    await emitCodexHookStatus(endpoint, {
      paneKey: pane.paneKey,
      worktreeId,
      state: 'working',
      prompt: 'Lead the team'
    })
    const run = await host.call<{ run: { id: string } }>('orchestration.runCreate', {
      objective: 'Paired lead scene',
      from: lead
    })
    await expect
      .poll(async () => {
        const listed = await host.call<{ worktrees: { id: string }[] }>('worktree.list', {})
        return listed.result.worktrees.some((one) => one.id === worktreeId)
      })
      .toBe(true)
    const memberPanes: { paneKey: string; worktreeId: string }[] = []
    for (const displayName of MEMBERS) {
      const task = await host.call<{ task: { id: string } }>('orchestration.taskCreate', {
        spec: `Work on ${displayName}`,
        taskTitle: displayName,
        run: run.result.run.id,
        callerTerminalHandle: lead
      })
      const started = await host.call<{
        effects: { kind: string; role?: string; id?: string }[]
      }>('orchestration.workerStart', {
        task: task.result.task.id,
        from: lead,
        worktree: `id:${worktreeId}`,
        displayName,
        agent: 'codex',
        timeoutMs: 20_000
      })
      const handle = started.result.effects.find(
        (effect) => effect.kind === 'terminal' && effect.role === 'agent'
      )?.id
      const listed = await host.call<RuntimeTerminalListResult>('terminal.list')
      const terminal = listed.result.terminals.find((one) => one.handle === handle)
      expect(terminal, `the ${displayName} terminal is not listed`).toBeTruthy()
      memberPanes.push({
        paneKey: `${terminal!.tabId}:${terminal!.leafId}`,
        worktreeId: terminal!.worktreeId
      })
    }
    // Why again on each read: the cards must show the states the host shows, not ones that aged.
    const postHooks = async (): Promise<void> => {
      await emitCodexHookStatus(endpoint, {
        paneKey: pane.paneKey,
        worktreeId,
        state: 'working',
        prompt: 'Lead the team'
      })
      for (const member of memberPanes) {
        await emitCodexHookStatus(endpoint, { ...member, state: 'working', prompt: 'Work' })
      }
    }
    // The host's own read: the lead's pane key there lists both members, working.
    await expect
      .poll(
        async () => {
          await postHooks()
          const state = (
            await host.call<OrchestratorGameState>('game.state', {
              worktreeId,
              terminalHandle: lead,
              paneKey: pane.paneKey
            })
          ).result
          return state.agents.filter((one) => one.isMember && !one.isLeader).length
        },
        { timeout: 90_000, message: 'the host never listed both members' }
      )
      .toBe(2)

    paired = await launchPairedElectronClient(
      await createRuntimeDesktopPairingOffer(orcaPage),
      testInfo,
      'Paired host lead scene'
    )
    const { page, app, environmentId } = paired
    await recordGameStatePanes(app)
    const clientWorktreeId = async (): Promise<string | null> =>
      page.evaluate(
        (repoPath) =>
          window
            .__store!.getState()
            .allWorktrees()
            .find((one) => one.path === repoPath)?.id ?? null,
        testRepoPath
      )
    await expect
      .poll(clientWorktreeId, {
        timeout: 60_000,
        message: "the paired window never listed the host's workspace"
      })
      .not.toBeNull()
    const remoteWorktreeId = (await clientWorktreeId())!

    // The host's workspace, opened from the sidebar, shows its lead's tab here.
    await page.evaluate(
      ({ id, hostId }) => window.__store!.getState().setActiveWorktree(id, hostId),
      { id: remoteWorktreeId, hostId: `runtime:${environmentId}` as ExecutionHostId }
    )
    await ensureTerminalVisible(page, 30_000)
    await openHostLeadHome(page, postHooks)
    const panel = agentHome(page)
    const members = homeMembers(page)
    // The lead and both members as the host shows them: working, never an idle lead alone.
    const expectHostTeam = async (where: string): Promise<void> => {
      await expect
        .poll(
          async () => {
            await postHooks()
            const texts = await members.allInnerTexts()
            return texts.map((text) => /Working/.test(text))
          },
          { timeout: 90_000, message: `the scene lost the host's team from ${where}` }
        )
        .toEqual([true, true])
      await expect(panel).toHaveAttribute('data-agent-home-role', 'lead')
      await expect(panel.locator('[data-team-scene]')).toBeVisible()
      for (const name of MEMBERS) {
        await expect(members.filter({ hasText: name.split(' · ')[0] })).toHaveCount(1)
      }
      await attachClientRows(page, app, testInfo, `client-rows-${where}.json`)
      // Why exact: the host finds the lead's members only by its own pane key.
      expect(new Set(await gameStatePanesOf(app))).toEqual(new Set([pane.paneKey]))
    }
    await expectHostTeam('workspace')

    // The lead's own tab, reached from the workspace: still its members, read the same way.
    const clientUserData = await app.evaluate(({ app: electron }) => electron.getPath('userData'))
    const focused = focusOn(clientUserData, lead, environmentId)
    expect(focused.status, focused.stderr).toBe(0)
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const state = window.__store!.getState()
            const tabId = state.activeTabIdByWorktree?.[state.activeWorktreeId ?? '']
            return Boolean(tabId && window.__paneManagers?.get(tabId)?.getActivePane?.())
          }),
        { timeout: 30_000 }
      )
      .toBe(true)
    await openHostLeadHome(page, postHooks)
    // Why the panel's own 20 s poll: a read after the lead's tab opened here is the one under test.
    const before = (await gameStatePanesOf(app)).length
    await expect
      .poll(async () => (await gameStatePanesOf(app)).length, { timeout: 60_000 })
      .toBeGreaterThan(before)
    await expectHostTeam('lead-tab')

    for (const theme of THEMES) {
      await setTheme(page, theme)
      for (const width of [1440, 390]) {
        await setWindowWidth(app, page, width)
        await page.waitForTimeout(500)
        await expect(members).toHaveCount(2)
        await panel.screenshot({
          animations: 'disabled',
          path: testInfo.outputPath(`paired-lead-team-${theme}-${width}.png`)
        })
      }
    }
  } finally {
    await paired?.dispose()
    agent.dispose()
  }
})
