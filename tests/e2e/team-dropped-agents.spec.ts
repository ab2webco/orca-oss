/**
 * ORCA-1485: a session the lead dropped still runs, so the Team tab lists it under Dropped, apart
 * from the members. The capture covers the panel's min, default and max widths: a long name, host
 * or branch truncates in its row, never pushing the row sideways.
 */
import type { ElectronApplication } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { homeMembers, openLeadHome, openTeamInbox } from './helpers/agent-home'
import { emitCodexHookStatus, readHookEndpoint } from './helpers/agent-hook-endpoint'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { waitForActivePaneHookDescriptor, waitForActivePanePtyId } from './helpers/terminal'
import { writeSettings } from './helpers/settings-write'
import { RuntimeClient } from '../../src/cli/runtime-client'
import { teamLocalHostLabel } from './helpers/team-local-host-label'

type RuntimeCall = (event: unknown, args: { method: string }) => Promise<unknown>

const MEMBER = {
  paneKey: 'remote:ctx_e2e1484',
  displayName: 'E2E-1484',
  agentType: 'claude',
  state: 'working',
  toolName: null,
  isLeader: false,
  isMember: true,
  remote: { host: 'm1', environmentId: 'env_m1', stateKnown: true }
}

// Why these two: a remote worktree member with a long branch, and a folder member with none.
const DROPPED = [
  {
    paneKey: 'remote-found:env_m1:tab-9:2f1c6a0e-5b7d-4c3a-9e21-7a0d4b8c1f35',
    displayName: 'Merlin',
    agentType: 'claude',
    state: 'working',
    toolName: null,
    isLeader: false,
    isMember: true,
    worktree: {
      id: 'repo-e2e::/srv/orca-1485',
      displayName: 'orca-1485',
      branch: 'refs/heads/fabolivark/orca-1485-drop-keyed-by-session-in-folder-workspaces'
    },
    remote: { host: 'm1', environmentId: 'env_m1', stateKnown: true }
  },
  {
    paneKey: 'tab-3:8d2e4f60-1a3b-4c5d-8e7f-90a1b2c3d4e5',
    displayName: 'E2E-1490',
    agentType: 'codex',
    state: 'idle',
    toolName: null,
    isLeader: false,
    isMember: true
  }
]

/** Adds a remote member and the dropped sessions to the panel's game.state, as a lead's host reports them. */
async function withDropped(
  app: ElectronApplication,
  extra: { members: unknown[]; dropped: unknown[] }
): Promise<void> {
  await app.evaluate(({ ipcMain }, { members, dropped }) => {
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, RuntimeCall> })
      ._invokeHandlers
    const real = handlers.get('runtime:call')!
    ipcMain.removeHandler('runtime:call')
    ipcMain.handle('runtime:call', async (event, args: { method: string }) => {
      const response = (await real(event, args)) as {
        result?: { agents?: unknown[]; droppedAgents?: unknown[] }
      }
      if (args.method === 'game.state' && response?.result?.agents) {
        response.result.agents = [...response.result.agents, ...members]
        response.result.droppedAgents = dropped
      }
      return response
    })
  }, extra)
}

test('the lead Home lists the sessions the lead dropped, apart from its members, at every panel width', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(240_000)
  await waitForSessionReady(orcaPage)
  const worktreeId = await waitForActiveWorktree(orcaPage)
  await ensureTerminalVisible(orcaPage)
  await waitForActivePanePtyId(orcaPage)
  const pane = await waitForActivePaneHookDescriptor(orcaPage)
  await writeSettings(orcaPage, { uiLanguage: 'en', theme: 'dark' })
  const userDataDir = await electronApp.evaluate(({ app }) => app.getPath('userData'))
  const client = new RuntimeClient(userDataDir, 30_000, null, null)
  const lead = (
    await client.call<{ terminal: { handle: string } }>('terminal.resolvePane', {
      paneKey: pane.paneKey
    })
  ).result.terminal.handle
  // Why a foreground process and a hook: a lead pane back at its shell is not a live lead.
  await client.call('terminal.send', {
    terminal: lead,
    text: 'node -e "setInterval(() => {}, 1e9)"',
    enter: true
  })
  await expect
    .poll(async () => {
      const registered = await client.call<{ registered: boolean }>('game.leadRegister', {
        terminalHandle: lead,
        project: 'e2e',
        label: 'Alfred'
      })
      return registered.result.registered
    })
    .toBe(true)
  await emitCodexHookStatus(await readHookEndpoint(electronApp), {
    paneKey: pane.paneKey,
    worktreeId,
    state: 'working',
    prompt: 'Lead the team'
  })
  await withDropped(electronApp, { members: [MEMBER], dropped: DROPPED })

  // The lead's Home keeps its one member; the dropped sessions sit at the end of Bandeja's Pending
  // (3da83296bfd, ORCA-1652).
  await openLeadHome(orcaPage, { timeout: 60_000 })
  await expect(homeMembers(orcaPage)).toHaveCount(1, { timeout: 60_000 })
  // Why by key: a member row shows its character name, never its raw ticket id (owner rule).
  await expect(homeMembers(orcaPage).first()).toHaveAttribute(
    'data-agent-home-member',
    MEMBER.paneKey
  )
  const panel = await openTeamInbox(orcaPage, 'pending')
  const section = panel.locator('[data-team-dropped-section]')
  await expect(section).toBeVisible({ timeout: 60_000 })
  await expect(section).toContainText('Dropped · 2')
  const remote = section.locator(`[data-team-dropped="${DROPPED[0].paneKey}"]`)
  await expect(remote).toContainText('Merlin')
  await expect(remote).toContainText('ORCA-1485')
  await expect(remote.locator('[data-team-host]')).toHaveText('m1')
  await expect(remote).toContainText('fabolivark/orca-1485-drop-keyed-by-session')
  const folder = section.locator(`[data-team-dropped="${DROPPED[1].paneKey}"]`)
  await expect(folder).toContainText('E2E-1490')
  await expect(folder.locator('[data-team-host]')).toHaveText(teamLocalHostLabel())

  // Why read once: the window caps the panel, and the max is what that cap leaves.
  const defaultWidth = await orcaPage.evaluate(() => window.__store!.getState().rightSidebarWidth)
  for (const [label, width] of [
    ['min', 220],
    ['default', defaultWidth],
    ['max', 4000]
  ] as const) {
    await orcaPage.evaluate((w) => window.__store!.getState().setRightSidebarWidth(w), width)
    await expect(remote).toBeVisible()
    const fit = await section.evaluate((node) => {
      const box = node.getBoundingClientRect()
      const parts = [...node.querySelectorAll('[data-team-dropped] > *, [data-team-host]')]
      return {
        overflow: node.scrollWidth - node.clientWidth,
        inside: parts.every((one) => {
          const part = one.getBoundingClientRect()
          return part.left >= box.left - 0.5 && part.right <= box.right + 0.5
        })
      }
    })
    expect(fit.overflow, `${label}: the Dropped list scrolls sideways`).toBeLessThanOrEqual(0)
    expect(fit.inside, `${label}: a row's text sits outside the panel`).toBe(true)
    await panel.screenshot({
      animations: 'disabled',
      path: testInfo.outputPath(`team-dropped-${label}.png`)
    })
  }
})
