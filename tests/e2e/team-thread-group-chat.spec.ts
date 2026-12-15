import type { Page } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { createStdinLoggingAgent } from './helpers/game-member-stdin-agent'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { waitForActivePaneHookDescriptor, waitForActivePanePtyId } from './helpers/terminal'
import { postLeadAgentRow } from './helpers/team-panel-inbox'
import { openLeadHome, openTeamInbox, teamInbox } from './helpers/agent-home'
import { waitForRuntimeWorktree } from './helpers/game-cycle-contract'
import { writeSettings } from './helpers/settings-write'
import { RuntimeClient } from '../../src/cli/runtime-client'
import type { GameInboxThreadsRead } from '../../src/shared/orchestrator-game-team-thread'

// Why two: the owner reads Bandeja at the default width and wide; both must keep their shape.
const PANEL_WIDTHS = [
  ['default', 280],
  ['wide', 480]
] as const
const ACK = 'no, thanks, I only wait for CI'
const SHA = '7e6cbafcb30'
const REPORT = [
  `Pushed the fix at ${SHA}. What changed:`,
  '',
  '- **Pending** lists only real questions',
  '- the thread draws `Markdown` like the chat',
  '- long posts fold with Show more',
  '',
  ...Array.from({ length: 14 }, (_, at) => `Detail ${at + 1}: see src/renderer/src/Thread.tsx.`)
].join('\n')

async function capture(page: Page, name: string, outputPath: (name: string) => string) {
  for (const [label, width] of PANEL_WIDTHS) {
    await page.evaluate((next) => window.__store!.getState().setRightSidebarWidth(next), width)
    await page.screenshot({ animations: 'disabled', path: outputPath(`${name}-${label}.png`) })
  }
  await page.evaluate(() => window.__store!.getState().setRightSidebarWidth(280))
}

// The Team thread and Inbox read like a group chat (ORCA-1754).
test('the Team thread reads like a group chat: Markdown posts, real asks only, @mentions', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(300_000)
  const agent = createStdinLoggingAgent()
  try {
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
    await writeSettings(orcaPage, {
      uiLanguage: 'en',
      theme: 'dark',
      defaultTuiAgent: 'codex',
      agentCmdOverrides: { codex: agent.command },
      agentDefaultArgs: { codex: '' }
    })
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
    await waitForRuntimeWorktree(client, worktreeId)
    const run = await client.call<{ run: { id: string } }>('orchestration.runCreate', {
      objective: 'Group chat',
      from: lead
    })
    const member = async (ticket: string) => {
      const task = await client.call<{ task: { id: string } }>('orchestration.taskCreate', {
        spec: `Work on ${ticket}`,
        taskTitle: ticket,
        run: run.result.run.id,
        callerTerminalHandle: lead
      })
      const started = await client.call<{
        dispatchId: string
        effects: { kind: string; role?: string; id?: string }[]
      }>('orchestration.workerStart', {
        task: task.result.task.id,
        from: lead,
        worktree: `id:${worktreeId}`,
        displayName: ticket,
        agent: 'codex',
        timeoutMs: 20_000
      })
      const handle = started.result.effects.find(
        (effect) => effect.kind === 'terminal' && effect.role === 'agent'
      )?.id
      expect(handle, `workerStart opened no agent terminal for ${ticket}`).toBeTruthy()
      return { handle: handle!, dispatchId: started.result.dispatchId }
    }
    const busy = await member('ORCA-12')
    const asking = await member('ORCA-14')
    const send = (
      from: string,
      type: string,
      subject: string,
      body: string,
      payload?: Record<string, unknown>
    ) =>
      client.call('orchestration.send', {
        from,
        to: lead,
        type,
        subject,
        body,
        ...(payload ? { payload: JSON.stringify(payload) } : {})
      })
    await send(busy.handle, 'status', 'ORCA-12: report', REPORT)
    await send(busy.handle, 'escalation', 'Re: Daily', ACK)
    await send(asking.handle, 'escalation', 'Ship now?', 'Ship the arcade now or wait?', {
      options: ['Ship in lab.111 (Recommended)', 'Wait for lab.112']
    })
    // A member names another: the copy reaches it, and the post says so; a thank-you reaches nobody.
    await send(busy.handle, 'status', 'Port', '@ORCA-14 which port does the preview use?')
    await send(asking.handle, 'status', 'Re: Port', 'Thanks @ORCA-12!')

    await postLeadAgentRow(electronApp, { paneKey: pane.paneKey, worktreeId })
    for (const one of [busy, asking]) {
      const shown = await client.call<{ terminal: { tabId: string; leafId: string } }>(
        'terminal.show',
        { terminal: one.handle }
      )
      await postLeadAgentRow(electronApp, {
        paneKey: `${shown.result.terminal.tabId}:${shown.result.terminal.leafId}`,
        worktreeId
      })
    }
    await openLeadHome(orcaPage)

    // Pending: the one real ask, with its options as buttons, the recommended one marked; no ack.
    const pending = await openTeamInbox(orcaPage, 'pending')
    const rows = pending.locator('[data-testid^="team-inbox-waiting-"]')
    await expect(rows).toHaveCount(1, { timeout: 30_000 })
    await expect(pending).not.toContainText(ACK)
    await expect(
      rows.first().locator('[data-team-inbox-option="Ship in lab.111"]')
    ).toHaveAttribute('data-recommended', '')
    await expect(rows.first().getByRole('button', { name: 'Wait for lab.112' })).toBeVisible()
    await expect(rows.first().getByRole('button', { name: 'Other' })).toBeVisible()
    await capture(orcaPage, 'pending', (name) => testInfo.outputPath(name))

    // Thread: Markdown, folded with Show more, no SHA or repo path, the ack plain and unflagged.
    const thread = (await openTeamInbox(orcaPage, 'messages')).getByTestId('game-team-thread')
    const report = thread.locator('article').filter({ hasText: 'Pending' }).first()
    await expect(report.locator('li')).toHaveCount(3, { timeout: 30_000 })
    await expect(report.locator('strong')).toHaveText('Pending')
    await expect(report).not.toContainText(SHA)
    await expect(report).not.toContainText('src/renderer')
    const more = report.getByRole('button', { name: 'Show more' })
    await expect(more).toBeVisible()
    const ack = thread.locator('article').filter({ hasText: ACK })
    await expect(ack).toHaveAttribute('data-team-post-kind', 'note')
    await expect(ack.getByRole('button')).toHaveCount(0)
    await expect(thread.locator('[data-team-post-to="ORCA-14"]')).toHaveCount(1)
    const thanks = thread.locator('article').filter({ hasText: 'Thanks' })
    await expect(thanks.locator('[data-team-post-to]')).toHaveCount(0)
    await capture(orcaPage, 'thread', (name) => testInfo.outputPath(name))
    await more.click()
    await expect(report.getByRole('button', { name: 'Show less' })).toBeVisible()
    await expect(report).toContainText('Detail 14')
    await capture(orcaPage, 'thread-open', (name) => testInfo.outputPath(name))

    // The composer writes to the team, or to the member named with @.
    const composer = teamInbox(orcaPage).getByRole('textbox', { name: 'Your message to the team' })
    await expect(teamInbox(orcaPage).locator('[data-team-composer-to="team"]')).toBeVisible()
    await composer.fill('@ORCA-1')
    const list = teamInbox(orcaPage).getByRole('listbox', { name: 'Members' })
    await expect(list).toBeVisible()
    await capture(orcaPage, 'composer-mentions', (name) => testInfo.outputPath(name))
    await list.getByRole('option').filter({ hasText: 'ORCA-14' }).locator('button').click()
    await composer.pressSequentially('hold the merge until lab.112')
    await expect(teamInbox(orcaPage).locator('[data-team-composer-to="ORCA-14"]')).toBeVisible()
    await composer.press('Enter')
    await expect(composer).toHaveValue('')
    await expect
      .poll(async () => {
        const read = await client.call<GameInboxThreadsRead>('game.inboxThreads', {
          worktreeId,
          team: true
        })
        return read.result.team?.posts.find((post) => post.body.includes('hold the merge'))?.to
      })
      .toEqual(['ORCA-14'])
    await expect(thread.locator('[data-team-post-to="ORCA-14"]')).toHaveCount(2)
    await expect(thread).not.toContainText('The person wrote to you')
    await capture(orcaPage, 'thread-mention', (name) => testInfo.outputPath(name))

    // In Spanish too, as the person reads it.
    await writeSettings(orcaPage, { uiLanguage: 'es' })
    await expect(
      teamInbox(orcaPage).getByRole('textbox', { name: 'Tu mensaje al equipo' })
    ).toBeVisible()
    await capture(orcaPage, 'thread-es', (name) => testInfo.outputPath(name))
    await writeSettings(orcaPage, { uiLanguage: 'en' })
    // The recommended option answers the ask: it leaves Pending and the thread shows the answer.
    const pendingAgain = await openTeamInbox(orcaPage, 'pending')
    await pendingAgain.getByRole('button', { name: /Ship in lab\.111/ }).click()
    await expect(pendingAgain.getByRole('button', { name: /Wait for lab\.112/ })).toHaveCount(0, {
      timeout: 15_000
    })
    const answeredThread = (await openTeamInbox(orcaPage, 'messages')).getByTestId(
      'game-team-thread'
    )
    await expect(answeredThread.locator('[data-team-post-reply]').last()).toContainText(
      'Ship in lab.111'
    )
    await capture(orcaPage, 'answered', (name) => testInfo.outputPath(name))
  } finally {
    agent.dispose()
  }
})
