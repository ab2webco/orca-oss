/**
 * ORCA-1687 step 3: in a lead's chat, the person's and the lead's messages are the conversation;
 * the orca-game plugin's lead-watch prompt and a background task's notice fold into one closed row
 * each, which open in place. The same session shows as a terminal through the user's toggle.
 */

import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Page } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { waitForActivePaneHookDescriptor, waitForActiveTerminalManager } from './helpers/terminal'
import { writeSettings } from './helpers/settings-write'

const OWNER_ASK = 'Merge Toad’s PR once its checks are green.'
const WATCH_LINE = 'report Toad merge_ready ORCA-1687 read: msg_7'
const WATCH_PREAMBLE =
  'Orca: the orca-game mod runs your lead watch (`game watch --lead`) and restarts it when it ends: do not arm another.'
const TASK_SUMMARY = 'Background command "Wait for #1830 checks" completed (exit code 0)'
const LEAD_REPLY = 'Toad’s PR is green and queued; I will tell you when it lands.'

type Line = Record<string, unknown>

/** A lead conversation as Claude writes it, with the origin it records on each user turn. */
function leadTranscript(sessionId: string): string {
  const start = Date.now() - 120_000
  const at = (offset: number): string => new Date(start + offset * 1_000).toISOString()
  const base = (id: string, offset: number): Line => ({
    uuid: `${sessionId}-${id}`,
    timestamp: at(offset),
    sessionId
  })
  const lines: Line[] = [
    {
      ...base('ask', 0),
      type: 'user',
      origin: { kind: 'human' },
      message: { role: 'user', content: OWNER_ASK }
    },
    {
      ...base('ack', 2),
      type: 'assistant',
      message: {
        model: 'claude-opus-4',
        content: [{ type: 'text', text: 'I will wait for its report.' }]
      }
    },
    {
      ...base('watch', 10),
      type: 'user',
      origin: { kind: 'plugin', name: 'orca-game' },
      message: {
        role: 'user',
        content: [
          'The orca-game plugin sent a message:',
          WATCH_PREAMBLE,
          '',
          WATCH_LINE,
          '',
          'This is how Claude Code surfaces a prompt a plugin submits between turns — it starts this turn in the user’s place. Address the message above.'
        ].join('\n')
      }
    },
    {
      ...base('wait', 12),
      type: 'assistant',
      message: {
        model: 'claude-opus-4',
        content: [{ type: 'text', text: 'Toad reports the PR is ready; waiting for its checks.' }]
      }
    },
    {
      ...base('task', 40),
      type: 'user',
      origin: { kind: 'task-notification' },
      message: {
        role: 'user',
        content: [
          '<task-notification>',
          '<task-id>b1</task-id>',
          '<status>completed</status>',
          `<summary>${TASK_SUMMARY}</summary>`,
          '</task-notification>'
        ].join('\n')
      }
    },
    {
      ...base('reply', 42),
      type: 'assistant',
      message: { model: 'claude-opus-4', content: [{ type: 'text', text: LEAD_REPLY }] }
    }
  ]
  return `${lines.map((line) => JSON.stringify(line)).join('\n')}\n`
}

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

/** The user's own switch, the store action behind the pane-header button and Cmd/Ctrl+Shift+J. */
async function toggleView(page: Page, args: { worktreeId: string; tabId: string }): Promise<void> {
  await page.evaluate(({ worktreeId, tabId }) => {
    const state = window.__store!.getState()
    const unified = (state.unifiedTabsByWorktree[worktreeId] ?? []).find(
      (one) => one.contentType === 'terminal' && one.entityId === tabId
    )
    if (!unified) {
      throw new Error('unified terminal tab not found')
    }
    state.toggleTabViewMode(unified.id)
  }, args)
}

test.describe("Orca's and plugins' turns fold in the lead's chat (ORCA-1687)", () => {
  test('the lead watch and a background task show as closed rows that open in place', async ({
    orcaPage
  }) => {
    await waitForSessionReady(orcaPage)
    const worktreeId = await waitForActiveWorktree(orcaPage)
    await ensureTerminalVisible(orcaPage)
    await waitForActiveTerminalManager(orcaPage, 30_000)
    await writeSettings(orcaPage, { experimentalNativeChat: true })
    const descriptor = await waitForActivePaneHookDescriptor(orcaPage)
    const tabId = descriptor.paneKey.split(':')[0]
    const screenshotDir = path.join(
      process.cwd(),
      'validation-screenshots',
      'native-chat-relay-rows'
    )
    mkdirSync(screenshotDir, { recursive: true })
    const scratchDir = mkdtempSync(path.join(os.tmpdir(), 'orca-e2e-relay-rows-'))

    try {
      const sessionId = `e2e-relay-rows-${randomUUID()}`
      const transcriptPath = path.join(scratchDir, `${sessionId}.jsonl`)
      writeFileSync(transcriptPath, leadTranscript(sessionId))
      await reportClaude(orcaPage, {
        paneKey: descriptor.paneKey,
        worktreeId,
        sessionId,
        transcriptPath
      })
      await toggleView(orcaPage, { worktreeId, tabId })

      const chatRoot = orcaPage.locator('[data-native-chat-root="true"]:visible')
      await expect(chatRoot.getByText(LEAD_REPLY)).toBeVisible({ timeout: 30_000 })
      await expect(chatRoot.getByText(OWNER_ASK)).toBeVisible()

      const watchRow = chatRoot.locator('[data-native-chat-relay="plugin"]')
      // Upstream hides Claude's task notifications as harness noise, so no task row shows.
      const taskRow = chatRoot.locator('[data-native-chat-relay="background-task"]')
      await expect(watchRow).toHaveCount(1)
      await expect(taskRow).toHaveCount(0)
      await expect(watchRow).toContainText('orca-game plugin')
      await expect(watchRow).toContainText(WATCH_LINE)
      await expect(chatRoot.getByText(TASK_SUMMARY)).toHaveCount(0)
      // Closed rows keep the plugin's preamble and Claude's wrapper out of the conversation.
      await expect(chatRoot.getByText(WATCH_PREAMBLE)).toHaveCount(0)
      await expect(chatRoot.getByText(/This is how Claude Code surfaces/)).toHaveCount(0)
      await orcaPage.screenshot({ path: path.join(screenshotDir, '01-lead-chat-rows-closed.png') })

      await watchRow.getByRole('button').click()
      await expect(watchRow.getByRole('button')).toHaveAttribute('aria-expanded', 'true')
      await expect(chatRoot.getByText(WATCH_PREAMBLE, { exact: false })).toBeVisible()
      await orcaPage.screenshot({ path: path.join(screenshotDir, '02-lead-watch-row-open.png') })

      await toggleView(orcaPage, { worktreeId, tabId })
      await expect(chatRoot).toHaveCount(0)
      await orcaPage.screenshot({
        path: path.join(screenshotDir, '03-same-session-in-terminal.png')
      })
    } finally {
      rmSync(scratchDir, { recursive: true, force: true })
    }
  })
})
