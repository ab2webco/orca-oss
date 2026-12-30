/**
 * ORCA-1833: a client whose active server is a paired host with two live leads in two projects.
 * Clicking each lead's row opens that lead's workspace and terminal in the center and its own Home
 * on the right; a live lead never reads "This agent is no longer on the team.", not even between the
 * click and the final state, and its Home names the paired host, not "This computer".
 */
import { execSync } from 'node:child_process'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Page, TestInfo } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { emitCodexHookStatus, readHookEndpoint } from './helpers/agent-hook-endpoint'
import {
  createRuntimeDesktopPairingOffer,
  launchPairedElectronClient,
  type PairedElectronClient
} from './helpers/paired-electron-client'
import { agentHome, showTeamView } from './helpers/agent-home'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { waitForActivePaneHookDescriptor, waitForActivePanePtyId } from './helpers/terminal'
import { RuntimeClient } from '../../src/cli/runtime-client'
import type { RuntimeTerminalListResult } from '../../src/shared/runtime-types'

type Lead = { handle: string; label: string; paneKey: string; worktreeId: string; path: string }

const KEEP_ALIVE = 'node -e "setInterval(() => {}, 1e9)"'

function createSecondProject(): string {
  const dir = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'orca-e2e-1833-beta-')))
  execSync('git init -q -b main', { cwd: dir })
  execSync('git config user.email "e2e@test.local"', { cwd: dir })
  execSync('git config user.name "E2E Test"', { cwd: dir })
  writeFileSync(path.join(dir, 'README.md'), '# Beta project\n')
  execSync('git add -A && git commit -q -m init', { cwd: dir })
  return dir
}

/** What the client shows now: its active workspace and host, the center's tab and the Home. */
async function clientView(page: Page) {
  return page.evaluate(() => {
    const state = window.__store!.getState()
    const worktreeId = state.activeWorktreeId
    const worktree = worktreeId ? state.getKnownWorktreeById(worktreeId) : undefined
    const home = document.querySelector('[data-right-sidebar-root] [data-agent-home]')
    return {
      worktreePath: worktree?.path ?? null,
      hostId: state.activeWorkspaceExecutionHostId ?? null,
      tabId: worktreeId ? (state.activeTabIdByWorktree?.[worktreeId] ?? null) : null,
      homeRole: home?.getAttribute('data-agent-home-role') ?? null,
      homeState: home?.getAttribute('data-agent-home-state') ?? null,
      homeText: (home as HTMLElement | null)?.innerText ?? '',
      homeMeta: home?.querySelector('[data-agent-home-meta]')?.textContent ?? ''
    }
  })
}

/** The host's own tab id of a client tab: a paired host's tab sits here in a web terminal surface. */
function hostTabIdOf(tabId: string | null): string | null {
  if (!tabId) {
    return null
  }
  const prefix = 'web-terminal-'
  const decoded = tabId.startsWith(prefix) ? decodeURIComponent(tabId.slice(prefix.length)) : tabId
  return decoded.split('::')[0] ?? null
}

type GoneHomeRecorder = { seen: string[]; observer: MutationObserver }

/**
 * Records in the page, from now until it is read, each moment a Home reads gone: a flash between a
 * click and the final state fails the step even when no poll lands on it.
 */
async function recordGoneHome(page: Page): Promise<void> {
  await page.evaluate(() => {
    const scope = window as unknown as { __goneHome?: GoneHomeRecorder }
    scope.__goneHome?.observer.disconnect()
    const seen: string[] = []
    const note = (root: ParentNode): void => {
      const homes = [...root.querySelectorAll<HTMLElement>('[data-agent-home]')]
      if (root instanceof HTMLElement && root.matches('[data-agent-home]')) {
        homes.push(root)
      }
      for (const home of homes) {
        const text = home.textContent ?? ''
        const gone =
          home.dataset.agentHomeState === 'gone' || text.includes('no longer on the team')
        if (gone && seen.length < 20) {
          seen.push(`${Math.round(performance.now())}ms ${home.dataset.agentHomeState}: ${text}`)
        }
      }
    }
    // Why the added nodes too: a card mounted and replaced before this callback ran is gone from the page.
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        record.addedNodes.forEach((node) => node instanceof HTMLElement && note(node))
      }
      note(document)
    })
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
      attributeFilter: ['data-agent-home-state']
    })
    scope.__goneHome = { seen, observer }
    note(document)
  })
}

async function readGoneHome(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const recorder = (window as unknown as { __goneHome?: GoneHomeRecorder }).__goneHome
    recorder?.observer.disconnect()
    return recorder ? [...recorder.seen] : ['the recorder was never installed']
  })
}

async function attachView(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  const body = JSON.stringify(await clientView(page), null, 2)
  await testInfo.attach(name, { body, contentType: 'application/json' })
}

test('each lead of a paired host opens its own terminal and Home on the client', async ({
  electronApp,
  orcaPage,
  testRepoPath
}, testInfo) => {
  test.setTimeout(420_000)
  const betaPath = createSecondProject()
  let paired: PairedElectronClient | null = null
  try {
    await waitForSessionReady(orcaPage)
    const alphaWorktreeId = await waitForActiveWorktree(orcaPage)
    await ensureTerminalVisible(orcaPage)
    await waitForActivePanePtyId(orcaPage)
    const alphaPane = await waitForActivePaneHookDescriptor(orcaPage)
    const hostUserData = await electronApp.evaluate(({ app }) => app.getPath('userData'))
    const host = new RuntimeClient(hostUserData, 30_000, null, null)
    const alphaHandle = (
      await host.call<{ terminal: { handle: string } }>('terminal.resolvePane', {
        paneKey: alphaPane.paneKey
      })
    ).result.terminal.handle
    await host.call('terminal.send', { terminal: alphaHandle, text: KEEP_ALIVE, enter: true })

    const added = await host.call<{ repo: { id: string } }>('repo.add', {
      path: betaPath,
      kind: 'git'
    })
    const betaWorktreeId = (
      await host.call<{ worktrees: { id: string }[] }>('worktree.list', {
        repo: `id:${added.result.repo.id}`
      })
    ).result.worktrees[0]!.id
    await orcaPage.evaluate(
      (id) => window.__store!.getState().setActiveWorktree(id),
      betaWorktreeId
    )
    const betaHandle = (
      await host.call<{ terminal: { handle: string } }>('terminal.create', {
        worktree: `id:${betaWorktreeId}`,
        command: KEEP_ALIVE
      })
    ).result.terminal.handle
    const listed = await host.call<RuntimeTerminalListResult>('terminal.list')
    const betaTerminal = listed.result.terminals.find((one) => one.handle === betaHandle)!
    const leads: Lead[] = [
      {
        handle: alphaHandle,
        label: 'Alfred',
        paneKey: alphaPane.paneKey,
        worktreeId: alphaWorktreeId,
        path: testRepoPath
      },
      {
        handle: betaHandle,
        label: 'Rhea',
        paneKey: `${betaTerminal.tabId}:${betaTerminal.leafId}`,
        worktreeId: betaWorktreeId,
        path: betaPath
      }
    ]
    await orcaPage.evaluate(
      (id) => window.__store!.getState().setActiveWorktree(id),
      alphaWorktreeId
    )
    for (const lead of leads) {
      await expect
        .poll(async () => {
          const registered = await host.call<{ registered: boolean }>('game.leadRegister', {
            terminalHandle: lead.handle,
            project: path.basename(lead.path),
            label: lead.label
          })
          return registered.result.registered
        })
        .toBe(true)
    }
    const endpoint = await readHookEndpoint(electronApp)
    const postHooks = async (): Promise<void> => {
      for (const lead of leads) {
        await emitCodexHookStatus(endpoint, {
          paneKey: lead.paneKey,
          worktreeId: lead.worktreeId,
          state: 'working',
          prompt: 'Lead the team'
        })
      }
    }
    await postHooks()

    paired = await launchPairedElectronClient(
      await createRuntimeDesktopPairingOffer(orcaPage),
      testInfo,
      'Paired host two leads'
    )
    const { page, environmentId } = paired
    const hostId = `runtime:${environmentId}`
    // The paired host as this client names it; its lead's Home must not read "This computer".
    const hostName = await page.evaluate(
      (id) =>
        window.__store!.getState().runtimeEnvironments.find((one) => one.id === id)?.name ?? null,
      environmentId
    )
    expect(hostName).toBeTruthy()
    expect(hostName).not.toMatch(/^This (computer|Mac)$/)
    await expect
      .poll(
        () =>
          page.evaluate(
            (paths) => {
              const known = new Set(
                window
                  .__store!.getState()
                  .allWorktrees()
                  .map((one) => one.path)
              )
              return paths.filter((one) => known.has(one)).length
            },
            leads.map((lead) => lead.path)
          ),
        { timeout: 60_000, message: "the paired window never listed both of the host's projects" }
      )
      .toBe(2)

    const view = await showTeamView(page)
    const leadRow = (lead: Lead) =>
      view.locator(`[data-team-sidebar-lead="${hostId}:${lead.handle}"]`)
    // Why the other lead's row: the open project's lead is drawn as its team, not under Leads.
    const clickLead = async (lead: Lead): Promise<void> => {
      await expect
        .poll(
          async () => {
            await postHooks()
            return leadRow(lead).count()
          },
          { timeout: 90_000, message: `${lead.label}'s row never reached the client's Leads` }
        )
        .toBe(1)
      await recordGoneHome(page)
      await leadRow(lead).click()
    }
    const expectLeadOpen = async (lead: Lead, step: string): Promise<void> => {
      await expect
        .poll(
          async () => {
            await postHooks()
            const shown = await clientView(page)
            return {
              worktreePath: shown.worktreePath,
              hostId: shown.hostId,
              hostTabId: hostTabIdOf(shown.tabId),
              homeRole: shown.homeRole,
              gone: /no longer on the team/.test(shown.homeText),
              // Why the project: the open project's lead is titled "Lead", not its label, by design.
              project: shown.homeMeta.split(' · ')[0] ?? null
            }
          },
          { timeout: 60_000, message: `${step}: ${lead.label} did not open on the client` }
        )
        .toEqual({
          worktreePath: lead.path,
          hostId,
          hostTabId: lead.paneKey.split(':')[0],
          homeRole: 'lead',
          gone: false,
          project: path.basename(lead.path)
        })
      await expect(agentHome(page)).not.toContainText('no longer on the team')
      // After the symptom checks, so code before #1981 fails on the click and not here.
      await expect
        .poll(async () => (await clientView(page)).homeMeta.split(' · ')[1] ?? null, {
          timeout: 15_000,
          message: `${step}: ${lead.label}'s Home did not name the paired host`
        })
        .toBe(hostName)
      expect(
        await readGoneHome(page),
        `${step}: a Home read gone between the click and now`
      ).toEqual([])
      await attachView(page, testInfo, `${step}.json`)
      await page.screenshot({ path: testInfo.outputPath(`${step}.png`) })
    }

    // The first click right after connecting, then each lead in turn, then back.
    const [alpha, beta] = leads as [Lead, Lead]
    await clickLead(beta)
    await expectLeadOpen(beta, '1-beta')
    await clickLead(alpha)
    await expectLeadOpen(alpha, '2-alpha')
    await clickLead(beta)
    await expectLeadOpen(beta, '3-beta-again')
  } finally {
    await paired?.dispose()
    rmSync(betaPath, { recursive: true, force: true })
  }
})
