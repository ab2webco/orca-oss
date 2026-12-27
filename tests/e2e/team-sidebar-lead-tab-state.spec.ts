/**
 * ORCA-1783, in the Spanish UI the owner saw: selecting the lead, from its Team row or its project
 * under Leads, lands on the lead's own tab even when another tab of its workspace was active and
 * after visiting a member; and the lead's row and its Home say the same state, after a turn that
 * ended with a question and with an open owner question, which only Needs you says.
 */
import type { Locator, Page } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { writeSettings } from './helpers/settings-write'
import { emitCodexHookStatus, readHookEndpoint } from './helpers/agent-hook-endpoint'
import { getActiveTabId, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { waitForActivePaneHookDescriptor } from './helpers/terminal'
import { startLead } from './helpers/team-sidebar-lead'
import {
  addProjectWithoutLead,
  clickTeamSidebarProject
} from './helpers/team-sidebar-project-without-lead'
import {
  installTeamSidebarSeed,
  seededMember,
  setTeamSidebarSeed
} from './helpers/team-sidebar-seed'
import { RuntimeClient } from '../../src/cli/runtime-client'

const TEAM = [
  seededMember('2101', 'Biscuit · ORCA-2101'),
  seededMember('2102', 'Nibbles · ORCA-2102'),
  seededMember('2103', 'Pebble · ORCA-2103')
]

/** A fresh shell tab in the lead's workspace, made active, as the owner's empty shell was. */
async function openOtherTab(page: Page, worktreeId: string): Promise<string> {
  return page.evaluate(
    (id) => window.__store!.getState().createTab(id, undefined, undefined, { activate: true }).id,
    worktreeId
  )
}

async function expectLeadTabActive(page: Page, leadTabId: string, step: string): Promise<void> {
  await expect
    .poll(() => getActiveTabId(page), { message: `${step}: the lead's tab is not the one shown` })
    .toBe(leadTabId)
  await expect
    .poll(() => page.evaluate(() => window.__store!.getState().activeTabType))
    .toBe('terminal')
}

/** The lead row's state line and its Home header's line, which must read the same. */
async function expectOneLeadState(page: Page, body: Locator, text: string, step: string) {
  const row = body.locator(
    '[data-team-sidebar-section="team"] [data-sidebar-team-row="lead"] [data-team-row-part="act"]'
  )
  const home = page.locator(
    '[data-right-sidebar-root] [data-agent-home] [data-agent-home-header] [data-agent-home-line]'
  )
  await expect(home, `${step}: the lead's Home`).toHaveText(text)
  await expect(row, `${step}: the lead's row`).toHaveText(text)
}

test('the lead row opens the lead tab and says the same state as its Home, in Spanish', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(240_000)
  await waitForSessionReady(orcaPage)
  await installTeamSidebarSeed(electronApp)
  await writeSettings(orcaPage, { uiLanguage: 'es' })
  const worktreeId = await waitForActiveWorktree(orcaPage)
  await startLead(electronApp, orcaPage, { ask: false })
  const { paneKey } = await waitForActivePaneHookDescriptor(orcaPage)
  const leadTabId = paneKey.split(':')[0]!
  await setTeamSidebarSeed(electronApp, { agents: TEAM, project: null })

  await orcaPage.locator('[data-team-sidebar-rail] [data-team-rail="team"]').click()
  const body = orcaPage.locator('[data-team-sidebar]')
  const leadRow = body.locator(`[data-team-sidebar-agent="${paneKey}"]`)
  await expect(leadRow, 'the team never drew its lead').toBeVisible({ timeout: 120_000 })

  // (1) Another tab of the lead's workspace is active: the lead row brings back the lead's tab.
  await openOtherTab(orcaPage, worktreeId)
  expect(await getActiveTabId(orcaPage)).not.toBe(leadTabId)
  await leadRow.click()
  await expectLeadTabActive(orcaPage, leadTabId, 'lead row over another tab')
  await orcaPage.screenshot({ path: testInfo.outputPath('lead-row-opens-lead-tab.png') })

  // After visiting a member, with another tab active again.
  await body.locator('[data-team-sidebar-agent="seed:2101"]').click()
  await openOtherTab(orcaPage, worktreeId)
  await leadRow.click()
  await expectLeadTabActive(orcaPage, leadTabId, 'lead row after a member')

  // From another project, the lead's project under Leads does the same.
  await openOtherTab(orcaPage, worktreeId)
  await clickTeamSidebarProject(body, await addProjectWithoutLead(orcaPage))
  expect(await getActiveTabId(orcaPage)).not.toBe(leadTabId)
  await body.locator('[data-team-sidebar-section="leads"] [data-team-sidebar-lead]').first().click()
  await expectLeadTabActive(orcaPage, leadTabId, 'project under Leads')

  // (2) The lead's turn ended with a question while its three members work.
  await leadRow.click()
  await emitCodexHookStatus(await readHookEndpoint(electronApp), {
    paneKey,
    worktreeId,
    state: 'done',
    lastAssistantMessage: '¿Publico la barra lateral en la build del laboratorio?'
  })
  // Why the seed again: it asks the panel to read game.state now, not at its next 20 s read.
  await setTeamSidebarSeed(electronApp, { agents: TEAM, project: null })
  await expectOneLeadState(orcaPage, body, 'Esperando a 3 agentes', 'turn ended with a question')
  await orcaPage.screenshot({ path: testInfo.outputPath('lead-state-turn-ended.png') })

  // An open owner question: it lives in Needs you, and both still say the same plain state.
  const userDataDir = await electronApp.evaluate(({ app }) => app.getPath('userData'))
  const client = new RuntimeClient(userDataDir, 30_000, null, null)
  const handle = (
    await client.call<{ terminal: { handle: string } }>('terminal.resolvePane', { paneKey })
  ).result.terminal.handle
  await client.call('game.ownerAsk', {
    worktreeId,
    terminalHandle: handle,
    ticket: 'ORCA-1783',
    question: '¿Publico la barra lateral en la build del laboratorio?',
    options: ['Sí', 'Todavía no']
  })
  await expect(body.locator('[data-team-sidebar-needs-you-line]')).toBeVisible()
  await expectOneLeadState(orcaPage, body, 'Esperando a 3 agentes', 'open owner question')
  await orcaPage.screenshot({ path: testInfo.outputPath('lead-state-owner-question.png') })
})
