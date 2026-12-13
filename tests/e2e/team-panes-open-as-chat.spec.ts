/**
 * ORCA-1687 step 1: with Default view set to Chat, the lead's and members' tabs that are already
 * open as terminals switch to chat at once; a tab the user toggled back to terminal stays terminal.
 */

import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import type { Page } from '@stablyai/playwright-test'
import type { StoreApi } from 'zustand'
import type { SidebarTeamRoster } from '../../src/renderer/src/components/sidebar/sidebar-team-roster'
import type { TeamLeadCard, TeamMemberCard } from '../../src/shared/team-panel-model-types'
import { test, expect } from './helpers/orca-app'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { waitForActivePaneHookDescriptor, waitForActiveTerminalManager } from './helpers/terminal'
import { writeSettings } from './helpers/settings-write'

declare global {
  // oxlint-disable-next-line typescript-eslint/consistent-type-definitions -- declaration merging requires interface
  interface Window {
    __sidebarTeamRosterStore?: StoreApi<SidebarTeamRoster>
  }
}

type Pane = { paneKey: string; worktreeId: string; terminalTabId: string }

async function markClaudePane(page: Page, pane: Pane): Promise<void> {
  await page.evaluate(({ paneKey, worktreeId }) => {
    window.__store
      ?.getState()
      .setAgentStatus(
        paneKey,
        { state: 'done', prompt: '', agentType: 'claude' },
        'Claude',
        undefined,
        { worktreeId }
      )
  }, pane)
}

/** A second terminal tab in the worktree, opened as a terminal before Default view is Chat. */
async function openMemberTab(page: Page, worktreeId: string, leafId: string): Promise<Pane> {
  const terminalTabId = await page.evaluate(
    (id) =>
      window
        .__store!.getState()
        .createTab(id, undefined, undefined, { launchAgent: 'claude', activate: false }).id,
    worktreeId
  )
  return { paneKey: `${terminalTabId}:${leafId}`, worktreeId, terminalTabId }
}

async function seedRoster(page: Page, lead: Pane, member: Pane): Promise<void> {
  await page.evaluate(
    ({ lead, member }) => {
      const roster = window.__sidebarTeamRosterStore
      if (!roster) {
        throw new Error('window.__sidebarTeamRosterStore is not available')
      }
      const now = Date.now()
      const facts = {
        terminalHandle: null,
        host: { kind: 'local' as const },
        agentType: 'claude',
        since: now,
        liveAction: null,
        model: null,
        account: null,
        characterKey: null
      }
      const leadCard: TeamLeadCard = {
        ...facts,
        paneKey: lead.paneKey,
        worktreeId: lead.worktreeId,
        name: 'Lead',
        status: 'idle',
        condition: 'idle',
        branch: null,
        ownerAsk: null
      }
      const memberCard: TeamMemberCard = {
        ...facts,
        paneKey: member.paneKey,
        worktreeId: member.worktreeId,
        name: 'Toad',
        status: 'working',
        condition: 'working',
        ticket: null,
        branch: null,
        flowPhase: null,
        summary: null,
        pr: null,
        needsYou: false,
        limitResetsAt: null,
        found: false
      }
      roster.setState({ model: { lead: leadCard, members: [memberCard] } })
    },
    { lead, member }
  )
}

async function viewModeOf(page: Page, pane: Pane): Promise<string> {
  return page.evaluate(({ worktreeId, terminalTabId }) => {
    const tab = (window.__store!.getState().unifiedTabsByWorktree[worktreeId] ?? []).find(
      (one) => one.contentType === 'terminal' && one.entityId === terminalTabId
    )
    return tab ? (tab.viewMode ?? 'terminal') : 'missing'
  }, pane)
}

async function setViewMode(
  page: Page,
  pane: Pane,
  how: { byUser: true } | { byUser: false; mode: 'terminal' | 'chat' }
): Promise<void> {
  await page.evaluate(
    ({ pane, how }) => {
      const state = window.__store!.getState()
      const tab = (state.unifiedTabsByWorktree[pane.worktreeId] ?? []).find(
        (one) => one.contentType === 'terminal' && one.entityId === pane.terminalTabId
      )
      if (!tab) {
        throw new Error('unified terminal tab not found')
      }
      if (how.byUser) {
        state.toggleTabViewMode(tab.id)
      } else {
        state.setTabViewMode(tab.id, how.mode)
      }
    },
    { pane, how }
  )
}

test.describe('Lead and member tabs follow Default view: Chat (ORCA-1687)', () => {
  test('open terminal tabs switch to chat at once, except one the user toggled back', async ({
    orcaPage
  }) => {
    await waitForSessionReady(orcaPage)
    const worktreeId = await waitForActiveWorktree(orcaPage)
    await ensureTerminalVisible(orcaPage)
    await waitForActiveTerminalManager(orcaPage, 30_000)
    const screenshotDir = path.join(process.cwd(), 'validation-screenshots', 'team-panes-as-chat')
    mkdirSync(screenshotDir, { recursive: true })

    const descriptor = await waitForActivePaneHookDescriptor(orcaPage)
    const lead: Pane = {
      paneKey: descriptor.paneKey,
      worktreeId: descriptor.worktreeId,
      terminalTabId: descriptor.paneKey.split(':')[0]
    }
    const member = await openMemberTab(orcaPage, worktreeId, randomUUID())
    await markClaudePane(orcaPage, lead)
    await markClaudePane(orcaPage, member)
    await writeSettings(orcaPage, {
      experimentalNativeChat: true,
      openAgentTabsInChatByDefault: false
    })
    await seedRoster(orcaPage, lead, member)
    expect(await viewModeOf(orcaPage, lead)).toBe('terminal')
    expect(await viewModeOf(orcaPage, member)).toBe('terminal')

    await writeSettings(orcaPage, { openAgentTabsInChatByDefault: true })
    await expect.poll(() => viewModeOf(orcaPage, lead)).toBe('chat')
    await expect.poll(() => viewModeOf(orcaPage, member)).toBe('chat')
    // Why :visible: the member's inactive tab may keep its own chat root mounted but hidden.
    await expect(orcaPage.locator('[data-native-chat-root="true"]:visible')).toHaveCount(1, {
      timeout: 15_000
    })
    await orcaPage.screenshot({ path: path.join(screenshotDir, '01-lead-as-chat.png') })

    // The user's own toggle back is remembered; Orca's own switch to terminal is not.
    await setViewMode(orcaPage, lead, { byUser: true })
    await setViewMode(orcaPage, member, { byUser: false, mode: 'terminal' })
    expect(await viewModeOf(orcaPage, lead)).toBe('terminal')
    expect(await viewModeOf(orcaPage, member)).toBe('terminal')
    await writeSettings(orcaPage, { openAgentTabsInChatByDefault: false })
    await writeSettings(orcaPage, { openAgentTabsInChatByDefault: true })
    await seedRoster(orcaPage, lead, member)

    // Why the member first: its switch proves the sync ran on this roster before the lead is read.
    await expect.poll(() => viewModeOf(orcaPage, member)).toBe('chat')
    expect(await viewModeOf(orcaPage, lead)).toBe('terminal')
    await expect(orcaPage.locator('[data-native-chat-root="true"]:visible')).toHaveCount(0)
    await orcaPage.screenshot({ path: path.join(screenshotDir, '02-lead-kept-terminal.png') })
  })
})
