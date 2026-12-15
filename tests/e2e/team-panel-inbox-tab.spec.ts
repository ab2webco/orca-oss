import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Locator, Page } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { emitCodexHookStatus, readHookEndpoint } from './helpers/agent-hook-endpoint'
import { createStdinLoggingAgent } from './helpers/game-member-stdin-agent'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { waitForActivePaneHookDescriptor, waitForActivePanePtyId } from './helpers/terminal'
import { expectPlaceholdersFit } from './helpers/placeholder-fit'
import { writeSettings } from './helpers/settings-write'
import {
  needsYou,
  openAnswered,
  openLeadHome,
  openTeamInbox,
  rightSidebar,
  teamRailBadge
} from './helpers/agent-home'
import { RuntimeClient } from '../../src/cli/runtime-client'
import type { GameInboxThreads } from '../../src/shared/orchestrator-game-inbox-threads'

// Why gated: every width, theme and language is evidence for a reviewer, too slow for each CI run.
const CAPTURE = process.env.ORCA_E2E_CAPTURE === '1'
const WIDTHS = CAPTURE ? [1440, 768, 390, 320] : [320]
const THEMES = CAPTURE ? (['dark', 'light'] as const) : (['dark'] as const)
// Why Pending's tab: Bandeja's own words, so a capture waits for the language it names (ORCA-1652).
const PENDING = { en: 'Pending', es: 'Pendientes' } as const

async function setTheme(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await writeSettings(page, { theme })
  await expect
    .poll(async () =>
      page.evaluate(() => (document.documentElement.classList.contains('dark') ? 'dark' : 'light'))
    )
    .toBe(theme)
}

function createOtherRepo(): string {
  const repoPath = mkdtempSync(path.join(os.tmpdir(), 'orca-inbox-tab-other-'))
  writeFileSync(path.join(repoPath, 'README.md'), 'other project\n')
  execFileSync('git', ['init', '-b', 'main'], { cwd: repoPath })
  execFileSync('git', ['add', '.'], { cwd: repoPath })
  execFileSync(
    'git',
    ['-c', 'user.name=Orca E2E', '-c', 'user.email=orca-e2e@example.com', 'commit', '-m', 'seed'],
    { cwd: repoPath }
  )
  return repoPath
}

// The Inbox tab reads the real board, threads and every project's questions (ORCA-1072).
test('the Inbox tab holds every question for you, the lead mail and its answers', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(600_000)
  const agent = createStdinLoggingAgent()
  const otherRepo = createOtherRepo()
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
    const endpoint = await readHookEndpoint(electronApp)
    await emitCodexHookStatus(endpoint, {
      paneKey: pane.paneKey,
      worktreeId,
      state: 'working',
      prompt: 'Lead the team'
    })

    // The Inbox is Bandeja, a right-sidebar tab; its count is the Team rail's badge (ORCA-1652).
    await openLeadHome(orcaPage)
    await openTeamInbox(orcaPage, 'pending')
    const panel = rightSidebar(orcaPage)
    const inboxTab = teamRailBadge(orcaPage)
    const forYou = needsYou(orcaPage)

    const capture = async (name: string, scroller: Locator | null): Promise<void> => {
      for (const language of ['en', 'es'] as const) {
        await writeSettings(orcaPage, { uiLanguage: language })
        await expect(panel.locator('[data-team-inbox-tab="pending"]')).toContainText(
          PENDING[language]
        )
        for (const width of WIDTHS) {
          await orcaPage.setViewportSize({ width, height: 900 })
          for (const theme of THEMES) {
            await setTheme(orcaPage, theme)
            const overflow = await panel.evaluate((node) => node.scrollWidth - node.clientWidth)
            expect(overflow, `${name} overflows at ${width}px ${theme} ${language}`).toBe(0)
            if (scroller) {
              const wide = await scroller.evaluate((node) => node.scrollWidth - node.clientWidth)
              expect(wide, `${name} list is cut at ${width}px ${theme} ${language}`).toBe(0)
              await expectPlaceholdersFit(scroller, `in ${name} at ${width}px ${theme} ${language}`)
            }
            if (CAPTURE) {
              await orcaPage.screenshot({
                animations: 'disabled',
                path: testInfo.outputPath(`inbox-${name}-${language}-${width}-${theme}.png`)
              })
            }
          }
        }
      }
      await writeSettings(orcaPage, { uiLanguage: 'en' })
      await orcaPage.setViewportSize({ width: 1440, height: 900 })
    }

    // Empty: a lead with no question, no member mail and no other project asking.
    await expect(forYou.locator('[data-team-inbox-empty]')).toBeVisible({ timeout: 60_000 })
    await capture('empty', null)

    const run = await client.call<{ run: { id: string } }>('orchestration.runCreate', {
      objective: 'Inbox tab',
      from: lead
    })
    const task = await client.call<{ task: { id: string } }>('orchestration.taskCreate', {
      spec: 'Work on ORCA-12',
      taskTitle: 'ORCA-12',
      run: run.result.run.id,
      callerTerminalHandle: lead
    })
    const started = await client.call<{ effects: { kind: string; role?: string; id?: string }[] }>(
      'orchestration.workerStart',
      {
        task: task.result.task.id,
        from: lead,
        worktree: `id:${worktreeId}`,
        displayName: 'ORCA-12',
        agent: 'codex',
        timeoutMs: 20_000
      }
    )
    const member = started.result.effects.find(
      (effect) => effect.kind === 'terminal' && effect.role === 'agent'
    )?.id
    expect(member, 'workerStart opened no agent terminal').toBeTruthy()
    const send = (from: string, to: string, type: string, subject: string, body: string) =>
      client.call('orchestration.send', { from, to, type, subject, body })
    await send(member!, lead, 'status', 'Reading the ticket', 'Reading ORCA-12.')
    await send(member!, lead, 'decision_gate', 'Port?', 'Which port should the preview use?')
    const waitingId = async (text: string): Promise<string> => {
      let id: string | undefined
      await expect
        .poll(async () => {
          const read = await client.call<GameInboxThreads>('game.inboxThreads', { worktreeId })
          id = read.result.waiting.find((one) => one.body.includes(text))?.id
          return id
        })
        .toBeTruthy()
      return id!
    }
    await client.call('orchestration.reply', {
      id: await waitingId('Which port'),
      body: 'Use 8080',
      from: lead
    })
    // Why after the reply: the lead's reply settles every gate the member had open.
    // A real `orchestration ask`, with the member's own dispatch capability from its preamble.
    let capability: string | null = null
    await expect
      .poll(
        () => {
          capability =
            new RegExp(
              `Your task ID is: ${task.result.task.id}[\\s\\S]*?--dispatch-capability (dcap_[A-Za-z0-9_-]+)`
            ).exec(agent.readStdin())?.[1] ?? null
          return capability
        },
        { timeout: 60_000, message: 'the member never got its dispatch capability' }
      )
      .not.toBeNull()
    // Why not awaited: ask blocks until the lead answers, and this one is left for the lead.
    void client
      .call(
        'orchestration.ask',
        {
          from: member!,
          question: 'Rebase #917 now or wait for #913?',
          options: 'Rebase now, Wait for #913',
          timeoutMs: 240_000
        },
        { orchestrationCapability: capability! }
      )
      .catch(() => {})
    await waitingId('Rebase #917')

    await client.call('game.ownerAsk', {
      worktreeId,
      terminalHandle: lead,
      ticket: 'ORCA-12',
      question: 'Merge #923 now or wait for #915 first?',
      options: ['Merge now', 'Wait for #915']
    })
    const added = await client.call<{ repo: { id: string; displayName: string } }>('repo.add', {
      path: otherRepo,
      kind: 'git'
    })
    const otherName = added.result.repo.displayName
    await orcaPage.evaluate(async () => {
      await window.__store?.getState().fetchRepos()
    })
    await client.call('game.ownerAsk', {
      worktreeId: `${added.result.repo.id}::${otherRepo}`,
      ticket: 'WEB-212',
      question: 'Ship the price change today or tomorrow?',
      options: ['Today', 'Tomorrow']
    })
    await orcaPage.evaluate(() => window.dispatchEvent(new Event('focus')))

    // Full: this project's question counts on the rail; the other project's waits folded below it.
    const inbox = panel
    const others = inbox.getByRole('button', { name: /Other projects/ })
    await expect(inbox.getByText('Merge #923 now or wait for #915 first?')).toBeVisible({
      timeout: 60_000
    })
    await expect(others).toHaveText('Other projects1', { timeout: 60_000 })
    await expect(others).toHaveAttribute('aria-expanded', 'false')
    await expect(inboxTab).toHaveText('1')
    await expect(inbox.getByText('Ship the price change today or tomorrow?')).toHaveCount(0)
    // ORCA-780: the member's ask is the lead's to answer; it reaches you only through the lead.
    const needsYouCards = inbox.locator('[data-needs-you="true"]')
    await expect(needsYouCards).toHaveCount(1)
    await expect(needsYouCards).toContainText('Needs you')
    await expect(needsYouCards).toContainText('ORCA-12')
    await expect(needsYouCards).toContainText('Merge #923 now or wait for #915 first?')
    const waitingRows = forYou.locator('[data-agent-home-waiting]')
    await expect(inbox.getByText(/Rebase #917 now or wait for #913\?/)).toHaveCount(1)
    await expect(waitingRows.getByText(/Rebase #917 now or wait for #913\?/)).toHaveCount(1)
    // The owner saw only Answer on a member's question that came with choices (ORCA-1652).
    const rebaseRow = waitingRows.locator('li', { hasText: 'Rebase #917' })
    await expect(rebaseRow.getByRole('button', { name: 'Rebase now' })).toBeVisible()
    await expect(rebaseRow.getByRole('button', { name: 'Wait for #913' })).toBeVisible()
    // ORCA-1754: beside the options, the person's own words sit behind Other.
    await expect(rebaseRow.getByRole('button', { name: 'Other', exact: true })).toBeVisible()
    // ORCA-1095 criterion 1: V28's closed card is the question and its options; typing waits behind Other.
    const forYouList = inbox.locator('[data-game-owner-question]')
    await expect(forYouList.getByRole('textbox')).toHaveCount(0)
    await expect(forYouList.getByRole('button', { name: 'Send' })).toHaveCount(0)
    await expect(forYouList.getByRole('button', { name: 'Other', exact: true })).toHaveCount(1)
    await capture('for-you', forYou)
    // Opened, the other project is titled with its own name and stays answerable from here.
    await others.click()
    await expect(others).toHaveAttribute('aria-expanded', 'true')
    await expect(inbox.getByText('Ship the price change today or tomorrow?')).toBeVisible()
    await expect(inbox.getByRole('heading', { name: otherName })).toBeVisible()
    await expect(forYouList.getByRole('button', { name: 'Other', exact: true })).toHaveCount(2)
    await capture('for-you-others', inbox)

    // The Inbox's Waiting, Threads and Answered are sections now: the first two on Homes, the last folded.
    await expect(waitingRows).toBeVisible()
    await expect(waitingRows.getByText(/Rebase #917 now or wait for #913\?/)).toBeVisible()
    // Opened so the reply box behind Other is measured too.
    await waitingRows.getByRole('button', { name: 'Other', exact: true }).click()
    await capture('waiting', forYou)

    // The lead's mail with its members is Bandeja's Messages: the Team thread (ORCA-1702).
    const threads = (await openTeamInbox(orcaPage, 'messages')).getByTestId('game-team-thread')
    await expect(threads.getByText('Reading ORCA-12.')).toBeVisible()
    await capture('threads', threads)

    const answeredList = await openAnswered(orcaPage)
    await expect(answeredList.getByText('Use 8080')).toBeVisible()
    // Opened so the override box is measured too.
    await answeredList.getByRole('button', { name: 'Override' }).click()
    await capture('answered', answeredList)

    // Answering another project's question from here removes it and its heading; the rail never counted it.
    await openTeamInbox(orcaPage, 'pending')
    if ((await others.getAttribute('aria-expanded')) !== 'true') {
      await others.click()
    }
    await inbox.getByRole('button', { name: 'Today' }).click()
    await expect(inbox.getByText('Ship the price change today or tomorrow?')).toHaveCount(0, {
      timeout: 60_000
    })
    await expect(others).toHaveCount(0)
    await expect(inboxTab).toHaveText('1')

    // Answering this project's question moves it to Answered, under what you answered.
    await inbox.getByRole('button', { name: 'Merge now' }).click()
    await expect(inbox.getByText('Merge #923 now or wait for #915 first?')).toHaveCount(0, {
      timeout: 60_000
    })
    // Why 5 s: the badge follows the answer's change push, not the 20 s model poll.
    await expect(inboxTab).toHaveCount(0, { timeout: 5_000 })
    // Both ways of answering reach the lead as its owner mail, the answer first.
    // Why game.inbox: it reads the lead's mail without consuming it, as the lead's own check would.
    const leadHeard = async (): Promise<string[]> =>
      (
        await client.call<{ inbox: { messages: { from: string; body: string }[] } }>('game.inbox', {
          terminalHandle: lead
        })
      ).result.inbox.messages.map((one) => one.body)
    await expect
      .poll(leadHeard, { timeout: 30_000 })
      .toContainEqual(expect.stringContaining('Answer: Merge now'))

    // A question with no options keeps Answer in sight, and a typed answer reaches the lead too.
    const typed = (
      await client.call<{ question: { id: string } }>('game.ownerAsk', {
        worktreeId,
        terminalHandle: lead,
        ticket: 'ORCA-12',
        question: 'Which day should lab.116 ship?',
        options: []
      })
    ).result.question
    const typedCard = inbox.locator(`[data-game-owner-question="${typed.id}"]`)
    await expect(typedCard).toBeVisible({ timeout: 60_000 })
    await expect(typedCard.getByRole('textbox')).toHaveCount(0)
    await typedCard.getByRole('button', { name: 'Answer' }).click()
    await capture('for-you-typing', inbox)
    await typedCard.getByRole('textbox', { name: 'Your answer' }).fill('Thursday, after the RC')
    await typedCard.getByRole('button', { name: 'Send' }).click()
    await expect(typedCard).toHaveCount(0, { timeout: 60_000 })
    await expect
      .poll(leadHeard, { timeout: 30_000 })
      .toContainEqual(expect.stringContaining('Answer: Thursday, after the RC'))
    await openAnswered(orcaPage)
    await expect(inbox.getByText('You answered: Merge now')).toBeVisible({ timeout: 60_000 })
    await expect(inbox.getByText('The lead answered: Use 8080')).toBeVisible()
    await capture('answered-yours', inbox)
    await openTeamInbox(orcaPage, 'pending')

    // Nothing here but a question elsewhere: the empty line, then the folded heading; no rail count.
    await client.call('game.ownerAsk', {
      worktreeId: `${added.result.repo.id}::${otherRepo}`,
      ticket: 'WEB-213',
      question: 'Publish the pricing page now?',
      options: ['Now', 'Later']
    })
    await orcaPage.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(others).toHaveText('Other projects1', { timeout: 60_000 })
    await expect(others).toHaveAttribute('aria-expanded', 'false')
    await expect(forYou.locator('[data-needs-you="true"]')).toHaveCount(0)
    await expect(inboxTab).toHaveCount(0)
    await capture('for-you-elsewhere', inbox)
  } finally {
    agent.dispose()
    rmSync(otherRepo, { recursive: true, force: true })
  }
})
