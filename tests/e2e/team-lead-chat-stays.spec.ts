/**
 * ORCA-1687: a lead started as Claude Agent Teams keeps its chat while Claude has not reported yet
 * (an idle lead sends no hook after a restart), then shows its conversation; the toggle shows the
 * same session as a terminal and back. A pane that runs no chat agent returns to terminal and says
 * why once.
 */

import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Page } from '@stablyai/playwright-test'
import type { TuiAgent } from '../../src/shared/tui-agent'
import { test, expect } from './helpers/orca-app'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { waitForActivePaneHookDescriptor, waitForActiveTerminalManager } from './helpers/terminal'
import { writeSettings } from './helpers/settings-write'

const OWNER_ASK = 'How is ORCA-1687 going?'
const LEAD_REPLY = 'Step 1 is merged. Toad is on the next step and its PR is green.'
const NO_CHAT_AGENT_NOTICE =
  'This pane runs no agent the chat can show, so the tab shows its terminal.'

type ChatTab = { worktreeId: string; terminalTabId: string }

/** A tab that opens in chat view, as a lead restored with Default view: Chat or switched by the team sync. */
async function openChatTab(
  page: Page,
  worktreeId: string,
  launchAgent: TuiAgent | null
): Promise<ChatTab> {
  const terminalTabId = await page.evaluate(
    ({ worktreeId, launchAgent }) =>
      window.__store!.getState().createTab(worktreeId, undefined, undefined, {
        activate: true,
        viewMode: 'chat',
        ...(launchAgent ? { launchAgent } : {})
      }).id,
    { worktreeId, launchAgent }
  )
  return { worktreeId, terminalTabId }
}

async function viewModeOf(page: Page, tab: ChatTab): Promise<string> {
  return page.evaluate(({ worktreeId, terminalTabId }) => {
    const unified = (window.__store!.getState().unifiedTabsByWorktree[worktreeId] ?? []).find(
      (one) => one.contentType === 'terminal' && one.entityId === terminalTabId
    )
    return unified ? (unified.viewMode ?? 'terminal') : 'missing'
  }, tab)
}

/** Every view mode the tab shows over `ms`, so a drop to terminal and back is caught too. */
async function viewModesOver(page: Page, tab: ChatTab, ms: number): Promise<string[]> {
  const seen = new Set<string>()
  const end = Date.now() + ms
  while (Date.now() < end) {
    seen.add(await viewModeOf(page, tab))
    await page.waitForTimeout(100)
  }
  return [...seen]
}

/** The user's own switch, the store action behind the pane-header button and Cmd/Ctrl+Shift+J. */
async function toggleByUser(page: Page, tab: ChatTab): Promise<void> {
  await page.evaluate(({ worktreeId, terminalTabId }) => {
    const state = window.__store!.getState()
    const unified = (state.unifiedTabsByWorktree[worktreeId] ?? []).find(
      (one) => one.contentType === 'terminal' && one.entityId === terminalTabId
    )
    if (!unified) {
      throw new Error('unified terminal tab not found')
    }
    state.toggleTabViewMode(unified.id)
  }, tab)
}

/** A lead conversation: the owner asks, the lead checks the board with one tool call and answers. */
function leadTranscript(sessionId: string): string {
  const start = Date.now() - 60_000
  const at = (offset: number): string => new Date(start + offset * 1_000).toISOString()
  const toolUseId = `toolu_${sessionId.slice(-8)}`
  const lines = [
    {
      type: 'user',
      uuid: `${sessionId}-ask`,
      timestamp: at(0),
      sessionId,
      message: { role: 'user', content: OWNER_ASK }
    },
    {
      type: 'assistant',
      uuid: `${sessionId}-check`,
      timestamp: at(2),
      sessionId,
      message: {
        model: 'claude-opus-4',
        content: [
          { type: 'text', text: 'Let me read the board.' },
          {
            type: 'tool_use',
            id: toolUseId,
            name: 'Bash',
            input: { command: 'orca game state --json', description: 'Read the team state' }
          }
        ]
      }
    },
    {
      type: 'user',
      uuid: `${sessionId}-result`,
      timestamp: at(4),
      sessionId,
      message: {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: toolUseId, content: '{"review":{"ci":"success"}}' }
        ]
      }
    },
    {
      type: 'assistant',
      uuid: `${sessionId}-reply`,
      timestamp: at(6),
      sessionId,
      message: { model: 'claude-opus-4', content: [{ type: 'text', text: LEAD_REPLY }] }
    }
  ]
  return `${lines.map((line) => JSON.stringify(line)).join('\n')}\n`
}

/** Claude's first hook for the lead's pane, naming it claude and its transcript. */
async function reportClaude(
  page: Page,
  args: { paneKey: string; worktreeId: string; sessionId: string; transcriptPath: string }
): Promise<void> {
  await page.evaluate(({ paneKey, worktreeId, sessionId, transcriptPath }) => {
    window.__store
      ?.getState()
      .setAgentStatus(
        paneKey,
        { state: 'done', prompt: '', agentType: 'claude' },
        'Claude',
        undefined,
        { worktreeId },
        { providerSession: { key: 'session_id', id: sessionId, transcriptPath } }
      )
  }, args)
}

test.describe('A lead tab keeps its chat (ORCA-1687)', () => {
  test('an Agent Teams lead keeps chat before Claude reports, and a non-agent pane says why once', async ({
    orcaPage
  }) => {
    await waitForSessionReady(orcaPage)
    const worktreeId = await waitForActiveWorktree(orcaPage)
    await ensureTerminalVisible(orcaPage)
    await waitForActiveTerminalManager(orcaPage, 30_000)
    await writeSettings(orcaPage, {
      experimentalNativeChat: true,
      openAgentTabsInChatByDefault: true
    })
    const screenshotDir = path.join(process.cwd(), 'validation-screenshots', 'team-lead-chat-stays')
    mkdirSync(screenshotDir, { recursive: true })
    const scratchDir = mkdtempSync(path.join(os.tmpdir(), 'orca-e2e-lead-chat-'))

    try {
      const lead = await openChatTab(orcaPage, worktreeId, 'claude-agent-teams')
      const descriptor = await waitForActivePaneHookDescriptor(orcaPage)
      expect(descriptor.paneKey.startsWith(`${lead.terminalTabId}:`)).toBe(true)

      // Before the fix the mounted pane found no chat agent and switched the tab to terminal for good.
      expect(await viewModesOver(orcaPage, lead, 3_000)).toEqual(['chat'])
      const chatRoot = orcaPage.locator('[data-native-chat-root="true"]:visible')
      await expect(chatRoot).toHaveCount(1, { timeout: 15_000 })

      const sessionId = `e2e-lead-chat-${randomUUID()}`
      const transcriptPath = path.join(scratchDir, `${sessionId}.jsonl`)
      writeFileSync(transcriptPath, leadTranscript(sessionId))
      await reportClaude(orcaPage, {
        paneKey: descriptor.paneKey,
        worktreeId,
        sessionId,
        transcriptPath
      })
      await expect(chatRoot.getByText(OWNER_ASK)).toBeVisible({ timeout: 30_000 })
      await expect(chatRoot.getByText(LEAD_REPLY)).toBeVisible()
      await orcaPage.screenshot({ path: path.join(screenshotDir, '01-lead-in-chat.png') })

      await toggleByUser(orcaPage, lead)
      await expect.poll(() => viewModeOf(orcaPage, lead)).toBe('terminal')
      await expect(chatRoot).toHaveCount(0)
      await orcaPage.screenshot({
        path: path.join(screenshotDir, '02-same-session-in-terminal.png')
      })

      await toggleByUser(orcaPage, lead)
      await expect.poll(() => viewModeOf(orcaPage, lead)).toBe('chat')
      await expect(chatRoot.getByText(LEAD_REPLY)).toBeVisible({ timeout: 15_000 })

      // A plain shell cannot be a chat: Orca switches it back and says why, once.
      const shell = await openChatTab(orcaPage, worktreeId, null)
      await expect.poll(() => viewModeOf(orcaPage, shell), { timeout: 15_000 }).toBe('terminal')
      const notice = orcaPage.getByText(NO_CHAT_AGENT_NOTICE)
      await expect(notice).toHaveCount(1, { timeout: 10_000 })
      // Why: the toast slides in; a capture taken mid-transition shows it faded and cut off.
      // A never-shown window does not advance CSS animations, so wait on the box holding still in timer time instead.
      await expect
        .poll(() =>
          notice.evaluate(
            (el) =>
              new Promise<boolean>((resolve) => {
                const box = (): string => {
                  const r = (el.closest('[data-sonner-toast]') ?? el).getBoundingClientRect()
                  return [r.x, r.y, r.width, r.height].join()
                }
                const before = box()
                setTimeout(() => resolve(el.isConnected && box() === before), 400)
              })
          )
        )
        .toBe(true)
      await orcaPage.screenshot({ path: path.join(screenshotDir, '03-shell-says-why.png') })
    } finally {
      rmSync(scratchDir, { recursive: true, force: true })
    }
  })
})
