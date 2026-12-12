import type { Locator } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { waitForActivePaneHookDescriptor, waitForActivePanePtyId } from './helpers/terminal'
import { expectPlaceholdersFit } from './helpers/placeholder-fit'
import { openLeadHome, openLeadNeedsYou, scrollBoxOverflow, teamInbox } from './helpers/agent-home'
import { writeSettings } from './helpers/settings-write'
import { RuntimeClient } from '../../src/cli/runtime-client'
import type { GameInboxThreads } from '../../src/shared/orchestrator-game-inbox-threads'

// Why the panel's own widths: Dismiss lives in a sidebar the person drags from 220 px up (ORCA-1482).
const MIN_WIDTH = 220
const MAX_REQUEST = 4000

// A wait no reply can settle shows Dismiss; a second Dismiss with a note settles it for the watch too.
test('the Inbox dismisses a wait no reply can settle, with a note, at every panel width', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(300_000)
  await waitForSessionReady(orcaPage)
  const worktreeId = await waitForActiveWorktree(orcaPage)
  await ensureTerminalVisible(orcaPage)
  await waitForActivePanePtyId(orcaPage)
  const pane = await waitForActivePaneHookDescriptor(orcaPage)
  const userDataDir = await electronApp.evaluate(({ app }) => app.getPath('userData'))
  const client = new RuntimeClient(userDataDir, 30_000, null, null)
  const lead = (
    await client.call<{ terminal: { handle: string } }>('terminal.resolvePane', {
      paneKey: pane.paneKey
    })
  ).result.terminal.handle
  await writeSettings(orcaPage, { uiLanguage: 'en', theme: 'dark' })
  // Why a foreground process: a lead pane back at its shell is not a live lead.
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

  // A sender outside the team, whose mail lands in the legacy Run: no reply settles it.
  await client.call('orchestration.send', {
    from: 'term_gone_e2e',
    to: lead,
    type: 'escalation',
    subject: 'Blocked: CI',
    body: 'CI is red on main and I cannot rerun it.'
  })
  let stuckId = ''
  await expect
    .poll(async () => {
      const read = await client.call<GameInboxThreads>('game.inboxThreads', { worktreeId })
      const row = read.result.waiting.find((one) => one.subject === 'Blocked: CI')
      stuckId = row?.stuck ? row.id : ''
      return row?.stuck
    })
    .toBeTruthy()

  // The Inbox's Waiting is Bandeja's Pending, the lead's tab (ORCA-1652).
  const { needsYou: inbox } = await openLeadNeedsYou(orcaPage)
  const bandeja = teamInbox(orcaPage)
  await expect(inbox.locator('[data-agent-home-waiting]')).toBeVisible({ timeout: 60_000 })
  const row = inbox.getByTestId(`team-inbox-waiting-${stuckId}`)
  await expect(row).toBeVisible({ timeout: 60_000 })
  await expect(row.getByRole('button', { name: 'Answer' })).toHaveCount(0)
  await expect(row).toContainText('No reply can reach it')

  const defaultWidth = await orcaPage.evaluate(() => window.__store!.getState().rightSidebarWidth)
  const capture = async (
    step: string,
    panel: Locator,
    scroller: Locator,
    shown: Locator
  ): Promise<void> => {
    for (const [name, width] of [
      ['min', MIN_WIDTH],
      ['default', defaultWidth],
      ['max', MAX_REQUEST]
    ] as const) {
      await orcaPage.setViewportSize({ width: 1440, height: 900 })
      await orcaPage.evaluate(
        (next) => window.__store!.setState({ rightSidebarWidth: next }),
        width
      )
      await expect(shown).toBeVisible()
      const { x: overflow } = await scrollBoxOverflow(shown)
      expect(overflow, `${step} overflows the panel at its ${name} width`).toBe(0)
      await expectPlaceholdersFit(scroller, `in ${step} at the ${name} width`)
      await panel.screenshot({
        animations: 'disabled',
        path: testInfo.outputPath(`inbox-dismiss-${step}-${name}.png`)
      })
    }
    await orcaPage.evaluate(
      (next) => window.__store!.setState({ rightSidebarWidth: next }),
      defaultWidth
    )
  }

  await capture('closed', bandeja, inbox, row)
  // Confirm first: the first Dismiss only asks why.
  await row.getByRole('button', { name: 'Dismiss' }).click()
  const confirm = row.getByRole('button', { name: 'Dismiss' })
  await expect(confirm).toBeDisabled()
  await row
    .getByRole('textbox', { name: 'Why you dismiss it' })
    .fill('Sender is gone; noted on ORCA-1482')
  await capture('confirm', bandeja, inbox, row)
  await confirm.click()

  await expect(row).toHaveCount(0, { timeout: 30_000 })
  // The watch reads game state's waiting list; the audit note stays in the lead's inbox.
  const leadInbox = async () =>
    (
      await client.call<{ inbox: { waiting: { id: string }[]; messages: { body: string }[] } }>(
        'game.inbox',
        { terminalHandle: lead }
      )
    ).result.inbox
  await expect.poll(async () => (await leadInbox()).waiting).toEqual([])
  expect((await leadInbox()).messages.map((one) => one.body)).toContainEqual(
    `Settled ${stuckId} without a reply (inbox): Sender is gone; noted on ORCA-1482`
  )
  // With nothing left Pending says so, and the lead Home's needs-you line folds away.
  await expect(inbox.locator('[data-team-inbox-empty]')).toBeVisible()
  await expect(inbox.locator('[data-agent-home-waiting]')).toHaveCount(0)
  await capture('settled', bandeja, inbox, inbox.locator('[data-team-inbox-empty]'))
  // The Team thread keeps the settled mail as history, with the dismiss note (ORCA-1702).
  await bandeja.locator('[data-team-inbox-tab="messages"]').click()
  await expect(
    bandeja
      .getByTestId('game-team-thread')
      .getByText(`Settled ${stuckId} without a reply (inbox): Sender is gone; noted on ORCA-1482`)
  ).toBeVisible()
  const home = await openLeadHome(orcaPage)
  await expect(home.locator('[data-agent-home-needs-you-line]')).toHaveCount(0)
  await capture('settled-home', home, home, home.locator('[data-agent-home-title]'))
})
