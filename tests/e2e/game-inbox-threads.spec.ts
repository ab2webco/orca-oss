import type { ElectronApplication, Page } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { createStdinLoggingAgent } from './helpers/game-member-stdin-agent'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { waitForActivePaneHookDescriptor, waitForActivePanePtyId } from './helpers/terminal'
import { expectPlaceholdersFit } from './helpers/placeholder-fit'
import { openTeamInbox, postLeadAgentRow } from './helpers/team-panel-inbox'
import { openTeamInbox as openBandeja, teamInbox } from './helpers/agent-home'
import { waitForRuntimeWorktree } from './helpers/game-cycle-contract'
import { RuntimeClient } from '../../src/cli/runtime-client'
import type { GameInboxThreads } from '../../src/shared/orchestrator-game-inbox-threads'
import { writeSettings } from './helpers/settings-write'

// Why the sidebar, not the window: the panel's width is what varies in use; 2000 clamps to its maximum.
const PANEL_WIDTHS = [
  ['min', 220],
  ['default', 280],
  ['max', 2000]
] as const

const PR_URL = 'https://github.com/o/r/pull/41'
type RuntimeCall = (event: unknown, args: { method: string }) => Promise<{ result?: object }>

/**
 * Signs the e2e app in to GitHub as far as the Team thread asks: `gh:viewer` with an avatar. The
 * e2e host has no gh login; a data URL keeps the face offline.
 */
async function giveGitHubViewer(electronApp: ElectronApplication): Promise<void> {
  await electronApp.evaluate(({ ipcMain }) => {
    const face = `data:image/svg+xml,${encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28"><rect width="28" height="28" fill="#2f6feb"/><circle cx="14" cy="11" r="5" fill="#fff"/><rect x="6" y="18" width="16" height="8" rx="4" fill="#fff"/></svg>'
    )}`
    ipcMain.removeHandler('gh:viewer')
    ipcMain.handle('gh:viewer', () => ({ login: 'e2e-owner', email: null, avatarUrl: face }))
  })
}

/**
 * Lays ORCA-12's open PR over the real game.state, as a GitHub read would give it: the member's
 * review and the project's review list. The e2e host has no hosted remote to read one from.
 */
async function giveOrca12APr(electronApp: ElectronApplication): Promise<void> {
  await electronApp.evaluate(({ ipcMain }, url) => {
    const { _invokeHandlers: handlers } = ipcMain as unknown as {
      _invokeHandlers: Map<string, RuntimeCall>
    }
    const real = handlers.get('runtime:call')!
    ipcMain.removeHandler('runtime:call')
    ipcMain.handle('runtime:call', async (event, args: { method: string }) => {
      const response = await real(event, args)
      if (args.method !== 'game.state' || !response.result) {
        return response
      }
      const result = response.result as {
        agents?: { displayName?: string | null; review?: unknown }[]
        project?: Record<string, unknown> | null
      }
      const title = 'The Team thread shows PR cards'
      const review = {
        provider: 'github',
        number: 41,
        title,
        url,
        state: 'open',
        ci: 'success',
        diff: { additions: 12, deletions: 3, files: 4 },
        repo: 'o/r'
      }
      return {
        ...response,
        result: {
          ...result,
          agents: (result.agents ?? []).map((agent) =>
            agent.displayName === 'ORCA-12' ? { ...agent, review } : agent
          ),
          project: {
            ...result.project,
            reviews: {
              provider: 'github',
              total: 1,
              url: null,
              items: [{ id: '#41', title, url, status: 'success' }]
            }
          }
        }
      }
    })
  }, PR_URL)
}

async function setTheme(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await writeSettings(page, { theme })
  await expect
    .poll(async () =>
      page.evaluate(() => (document.documentElement.classList.contains('dark') ? 'dark' : 'light'))
    )
    .toBe(theme)
}

// The person reads how the lead and each member talk, and what waits on the lead (ORCA-878).
test("the Inbox shows the team's thread, what waits on the lead and what it answered", async ({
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
      objective: 'Inbox threads',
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
      return { handle: handle!, dispatchId: started.result.dispatchId, taskId: task.result.task.id }
    }
    const busy = await member('ORCA-12')
    const asking = await member('ORCA-14')

    const send = (from: string, to: string, type: string, subject: string, body: string) =>
      client.call('orchestration.send', { from, to, type, subject, body })
    for (let step = 1; step <= 14; step += 1) {
      await send(
        busy.handle,
        lead,
        'status',
        `Step ${step} of the arcade`,
        `Progress note ${step}.`
      )
    }
    await send(lead, busy.handle, 'status', 'Keep going', 'Rebase before the PR.')
    await send(
      busy.handle,
      lead,
      'decision_gate',
      'Ship now?',
      'Ship the arcade in lab.111, or wait for lab.112?'
    )

    // Why its preamble: only the member's own dispatch capability may ask its lead.
    let capability: string | null = null
    await expect
      .poll(
        () => {
          capability =
            new RegExp(
              `Your task ID is: ${asking.taskId}[\\s\\S]*?--dispatch-capability (dcap_[A-Za-z0-9_-]+)`
            ).exec(agent.readStdin())?.[1] ?? null
          return capability
        },
        { timeout: 60_000, message: 'the asking member never got its dispatch capability' }
      )
      .not.toBeNull()
    // Why not awaited: ask blocks until the lead answers.
    let askError: unknown = null
    const ask = (question: string) =>
      client
        .call(
          'orchestration.ask',
          { from: asking.handle, question, timeoutMs: 240_000 },
          { orchestrationCapability: capability! }
        )
        .catch((error: unknown) => {
          askError = error
        })
    void ask('Which port should the preview server use?')
    const pendingQuestion = async (text: string) => {
      let id: string | undefined
      let seen: unknown = null
      try {
        await expect
          .poll(async () => {
            const read = await client.call<GameInboxThreads>('game.inboxThreads', { worktreeId })
            seen = read.result
            id = read.result.waiting.find((one) => one.body.includes(text))?.id
            return id
          })
          .toBeTruthy()
      } catch {
        throw new Error(
          `no waiting question; ask: ${String(askError)}; read: ${JSON.stringify(seen)}`
        )
      }
      return id!
    }
    const portQuestion = await pendingQuestion('Which port')
    await client.call('orchestration.reply', { id: portQuestion, body: '8080', from: lead })
    const renameAsk = ask('May I rename the Inbox tab to Mail?')
    const renameQuestion = await pendingQuestion('rename the Inbox')

    // Since ORCA-1652 the Inbox is Bandeja, the lead's tab; it finds the lead through its agent row.
    await postLeadAgentRow(electronApp, { paneKey: pane.paneKey, worktreeId })
    // Why each member's row too: game.state lists a member, and the painter its character, only once
    // its pane's hooks report, as a real launch's agent does; the stdin stand-in never posts.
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
    await giveOrca12APr(electronApp)
    await giveGitHubViewer(electronApp)
    const { home, needsYou: inbox, count } = await openTeamInbox(orcaPage)
    // The team's mail lands, but nothing is for the person, so no count.
    await expect(home).toBeVisible()
    await expect(count).toHaveCount(0)
    // Every Inbox screen at the panel's minimum, default and maximum width, in both themes.
    const captureEveryWidth = async (name: string): Promise<void> => {
      await orcaPage.setViewportSize({ width: 1440, height: 900 })
      for (const [label, width] of PANEL_WIDTHS) {
        await orcaPage.evaluate(
          (next) => window.__store!.getState().setRightSidebarWidth(next),
          width
        )
        for (const theme of ['dark', 'light'] as const) {
          await setTheme(orcaPage, theme)
          // Why all of Bandeja: the part on screen changes as the spec walks its tabs.
          await expectPlaceholdersFit(teamInbox(orcaPage), `in ${name} at ${width}px ${theme}`)
          await orcaPage.screenshot({
            animations: 'disabled',
            path: testInfo.outputPath(`${name}-panel-${label}-${theme}.png`)
          })
        }
      }
      await orcaPage.evaluate(() => window.__store!.getState().setRightSidebarWidth(280))
    }
    const waiting = inbox.locator('[data-agent-home-waiting] [data-testid^="team-inbox-waiting-"]')
    await expect(waiting).toHaveCount(2)
    await captureEveryWidth('waiting')

    await openBandeja(orcaPage, 'answered')
    const answered = home.locator('[data-testid^="team-inbox-answered-"]')
    await expect(answered).toHaveCount(1)
    await expect(answered).toContainText('8080')

    // The Team thread (ORCA-1702) is Bandeja's Messages: the lead's and every member's mail as one chat.
    const thread = (await openBandeja(orcaPage, 'messages')).getByTestId('game-team-thread')
    await expect(thread.getByText('Ship the arcade in lab.111, or wait for lab.112?')).toBeVisible()
    await expect(thread.getByText('Rebase before the PR.')).toBeVisible()
    // A screenshot of a list that does not scroll proves nothing about the rows above the fold.
    expect(await thread.evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(true)

    // Mail sent while the thread is open shows up in it, pushed.
    await send(busy.handle, lead, 'escalation', 'Blocked on CI', 'The e2e shard 3 is red.')
    await expect(thread.getByText('Blocked on CI')).toBeVisible()
    await captureEveryWidth('thread')

    // The person answers a member's waiting question in place: its blocked ask returns their words.
    const renamePost = thread.getByTestId(`game-team-post-${renameQuestion}`)
    await renamePost.scrollIntoViewIfNeeded()
    // ORCA-1754: a question with no options opens its field from Answer, as Pending does.
    await renamePost.getByRole('button', { name: 'Answer' }).click()
    await renamePost.getByRole('textbox', { name: 'Your answer to ORCA-14' }).fill('Keep Inbox')
    await captureEveryWidth('thread-answer')
    await renamePost.getByRole('textbox', { name: 'Your answer to ORCA-14' }).press('Enter')
    await expect(renamePost.getByRole('textbox')).toHaveCount(0)
    expect(JSON.stringify(await renameAsk)).toContain('Keep Inbox')
    await expect(thread.getByText('Keep Inbox')).toBeVisible()
    // The faces: each member's own character, drawn by the scene painter, not the plain icon.
    await expect(renamePost.locator('[data-team-face]')).toBeVisible()
    await expect(
      thread.locator('[data-team-post-kind="blocked"]').last().locator('[data-team-face]')
    ).toBeVisible()

    // The person writes to the whole team: it is mail to the lead, and the lead's reply shows here.
    const composer = teamInbox(orcaPage).getByRole('textbox', { name: 'Your message to the team' })
    // Why: like a chat, the composer sits on the panel's bottom with the thread filling the space above.
    const gapUnder = await composer.evaluate((node) => {
      // Why Bandeja's root: its bottom is the panel's bottom bar (ORCA-1652).
      const panelBottom = node.closest('[data-team-inbox]')!.getBoundingClientRect().bottom
      return panelBottom - node.closest('form')!.getBoundingClientRect().bottom
    })
    expect(gapUnder).toBeLessThan(16)
    await composer.fill('Pause the arcade until the release.')
    await composer.press('Enter')
    await expect(composer).toHaveValue('')
    let postId: string | undefined
    await expect
      .poll(async () => {
        const read = await client.call<{
          inbox: { messages: { id: string; subject: string }[] }
        }>('game.inbox', { terminalHandle: lead })
        postId = read.result.inbox.messages.find((one) =>
          one.subject.startsWith('Owner in the Team thread: Pause the arcade')
        )?.id
        return postId
      })
      .toBeTruthy()
    await expect(thread.getByText('Pause the arcade until the release.')).toBeVisible()
    // The person's own posts carry their GitHub face, not the plain icon.
    const ownPost = thread
      .locator('[data-testid^="game-team-post-"]')
      .filter({ hasText: 'Pause the arcade until the release.' })
      .last()
    await expect(ownPost.locator('img[data-team-owner-avatar]')).toBeVisible()
    await expect
      .poll(() =>
        ownPost
          .locator('img[data-team-owner-avatar]')
          .evaluate((img) => (img as HTMLImageElement).naturalWidth)
      )
      .toBeGreaterThan(0)
    await client.call('orchestration.reply', {
      id: postId!,
      body: 'Paused; ORCA-12 waits for the release.',
      from: lead
    })
    await expect(thread.getByText('Paused; ORCA-12 waits for the release.')).toBeVisible()
    // Why: toBeVisible holds for a row below the fold; the thread must follow its newest post.
    await expect
      .poll(() => thread.evaluate((node) => node.scrollHeight - node.scrollTop - node.clientHeight))
      .toBeLessThan(4)
    await captureEveryWidth('thread-post')

    // The lead relays the person's words to two members: one quiet line naming both, never its instruction.
    const relay =
      'Message from the person in the Team thread: "Pause the arcade until the release." Reply to your lead confirming.'
    await send(lead, busy.handle, 'status', 'From the person', relay)
    await send(lead, asking.handle, 'status', 'From the person', relay)
    const relayLine = thread.locator('[data-team-post-relay]')
    await expect(relayLine).toHaveCount(1)
    await expect(relayLine).toHaveAttribute('data-team-post-relay', 'ORCA-12 ORCA-14')
    await expect(thread.getByText(/Reply to your lead confirming/)).toHaveCount(0)
    // The Thread in Spanish, as the person reads it.
    await writeSettings(orcaPage, { uiLanguage: 'es' })
    await expect(relayLine).toContainText('Reenvió tu mensaje a ORCA-12, ORCA-14')
    await expect(
      teamInbox(orcaPage).getByRole('textbox', { name: 'Tu mensaje al equipo' })
    ).toBeVisible()
    await orcaPage.screenshot({
      animations: 'disabled',
      path: testInfo.outputPath('thread-relay-es-dark.png')
    })
    await writeSettings(orcaPage, { uiLanguage: 'en' })
    await expect(relayLine).toContainText('Passed your message to ORCA-12, ORCA-14')
    // Why after the captures: each one changed the panel's width, and the thread must keep its end in sight.
    await expect
      .poll(() => thread.evaluate((node) => node.scrollHeight - node.scrollTop - node.clientHeight))
      .toBeLessThan(8)

    // ORCA-12 says its PR is ready: the post carries the PR as a card, like upstream's thread.
    await send(busy.handle, lead, 'merge_ready', 'PR #41 ready', 'Ready for review.')
    const card = thread.locator('[data-team-pr-card="#41"]')
    await expect(card).toBeVisible({ timeout: 30_000 })
    await expect(card).toHaveAttribute('href', PR_URL)
    await expect(card).toContainText('The Team thread shows PR cards')
    await expect(card).toContainText('o/r')
    await expect(card).toContainText('+12')
    await expect(card).toContainText('4 files')
    await captureEveryWidth('thread-pr-card')

    // ORCA-12's PR merges and Orca keeps the lesson: a "saved to memory" chip on its member's line.
    await client.call('game.historyRecord', {
      worktreeId,
      terminalHandle: lead,
      record: {
        ticket: 'ORCA-12',
        repo: null,
        branch: null,
        agent: 'codex',
        account: null,
        launchedAt: null,
        endedAt: new Date().toISOString(),
        outcome: 'merged',
        pr: '#41 merged',
        lastReport: 'PR #41 merged into main'
      }
    })
    const memory = thread.locator('[data-team-post-kind="memory"]')
    await expect(memory).toBeVisible({ timeout: 30_000 })
    await expect(memory).toContainText('Saved to memory')
    await expect(memory).toContainText('Merged: PR #41 merged into main')
    // Why the canvas: the chip sits on the member's line, so it carries the member's face.
    await expect(memory.locator('canvas')).toHaveCount(1)
    await captureEveryWidth('thread-memory')

    // One ticket's posts only, from the filter.
    await orcaPage.getByTestId('game-team-thread-filter').click()
    await orcaPage.getByRole('option', { name: 'ORCA-14' }).click()
    await expect(thread.getByText('Keep Inbox')).toBeVisible()
    await expect(thread.getByText('Blocked on CI')).toHaveCount(0)
    await captureEveryWidth('thread-ticket')
    await openBandeja(orcaPage, 'answered')
    await captureEveryWidth('answered')
    await openBandeja(orcaPage, 'pending')

    // The person answers a member for the lead: the member's blocked ask returns their words.
    const leadMail = async () =>
      (
        await client.call<{ inbox: { messages: { subject: string }[] } }>('game.inbox', {
          terminalHandle: lead
        })
      ).result.inbox.messages.map((one) => one.subject)
    // Why 2: the gate and the CI escalation still wait on the lead, as game watch --lead alerts (ORCA-1482).
    await expect(waiting).toHaveCount(2)
    await expect.poll(leadMail).toContainEqual(expect.stringContaining('Owner answered ORCA-14'))

    // And overrides an answer the lead gave: the member hears it on that question's thread.
    await openBandeja(orcaPage, 'answered')
    const portRow = home.getByTestId(`team-inbox-answered-${portQuestion}`)
    await portRow.getByRole('button', { name: 'Override' }).click()
    await portRow.getByRole('textbox', { name: 'Your answer to ORCA-14' }).fill('Use 3000')
    await captureEveryWidth('override')
    await portRow.getByRole('textbox', { name: 'Your answer to ORCA-14' }).press('Enter')
    await expect(portRow.getByRole('textbox')).toHaveValue('')
    await expect
      .poll(async () => {
        const read = await client.call<GameInboxThreads>('game.inboxThreads', { worktreeId })
        return read.result.threads
          .find((thread) => thread.ticket === 'ORCA-14')
          ?.messages.some((one) => one.from === 'lead' && one.body.includes('Use 3000'))
      })
      .toBe(true)
    await expect
      .poll(leadMail)
      .toContainEqual(expect.stringContaining('Owner overrode your answer on ORCA-14'))
    await expect(portRow).toContainText('You answered: Use 3000')
    await captureEveryWidth('answered-after')
  } finally {
    agent.dispose()
  }
})
