// @vitest-environment happy-dom

import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useAppStore } from '@/store'
import { TooltipProvider } from '@/components/ui/tooltip'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import type { Repo } from '../../../../../../shared/repo-types'
import type { Worktree } from '../../../../../../shared/worktree/types'
import type { Tab } from '../../../../../../shared/workspace-layout/tab-groups/tab-types'
import type { AgentType } from '../../../../../../shared/agent-status-types'
import { NativeChatPaneHeader } from './NativeChatPaneHeader'
import { renderTabBarItems } from '../../../tab-bar/tab-bar-item-surface'
import type { TabBarItem } from '../../../tab-bar/tab-bar-item-model'
import type { TabBarProps } from '../../../tab-bar/tab-bar-props'
import type { TabBarRuntimeModel } from '../../../tab-bar/use-tab-bar-runtime-model'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const REPO_ID = 'repo-1'
const WORKTREE_ID = `${REPO_ID}::/repo`
const CHAT_TAB_ID = 'chat-tab-1'
const SESSION_ID = 'session-1'
// The label the shared key resolves to in en.json.
const CONTINUE_LABEL = 'Switch to terminal view'

let container: HTMLDivElement
let root: Root

function repo(overrides: Partial<Repo> = {}): Repo {
  return {
    id: REPO_ID,
    path: '/repo',
    displayName: 'repo',
    badgeColor: '#000000',
    addedAt: 0,
    kind: 'git',
    ...overrides
  }
}

function worktree(): Worktree {
  return {
    id: WORKTREE_ID,
    repoId: REPO_ID,
    path: '/repo',
    head: 'abc',
    branch: 'refs/heads/main',
    isBare: false,
    isMainWorktree: true,
    displayName: 'main',
    comment: '',
    linkedIssue: null,
    linkedPR: null,
    linkedLinearIssue: null,
    isArchived: false,
    isUnread: false,
    isPinned: false,
    sortOrder: 0,
    lastActivityAt: 0
  }
}

function chatTab(agent: AgentType): Tab {
  return {
    id: CHAT_TAB_ID,
    entityId: SESSION_ID,
    groupId: 'group-1',
    worktreeId: WORKTREE_ID,
    contentType: 'agent-session',
    agentSessionAgent: agent,
    label: 'Claude Chat',
    customLabel: null,
    color: null,
    sortOrder: 0,
    createdAt: 0
  }
}

function seedStore(agent: AgentType, repoOverrides: Partial<Repo> = {}): void {
  useAppStore.setState({
    repos: [repo(repoOverrides)],
    worktreesByRepo: { [REPO_ID]: [worktree()] },
    unifiedTabsByWorktree: { [WORKTREE_ID]: [chatTab(agent)] }
  })
}

function render(node: React.ReactNode): void {
  act(() => {
    root.render(<TooltipProvider>{node}</TooltipProvider>)
  })
}

function renderHeader(agent: AgentType): void {
  render(
    <NativeChatPaneHeader
      tabId={CHAT_TAB_ID}
      worktreeId={WORKTREE_ID}
      groupId="group-1"
      nativeChat={{ sessionId: SESSION_ID, agent }}
      focused
      colorScheme="dark"
    />
  )
}

/** Renders the chat tab's real menu items from the tab bar's own call site, inside an open menu. */
function renderTabMenu(agent: AgentType): void {
  const item: TabBarItem = {
    type: 'agent-session',
    id: CHAT_TAB_ID,
    unifiedTabId: CHAT_TAB_ID,
    isPinned: false,
    data: chatTab(agent)
  }
  const [tab] = renderTabBarItems({
    items: [item],
    props: { worktreeId: WORKTREE_ID } as unknown as TabBarProps,
    runtime: {
      resolvedGroupId: 'group-1',
      unifiedTabByVisibleId: new Map(),
      tabAgentTypesByTabId: {},
      nativeChatTabWideFallbackUnsafeTabsById: {},
      statusByRelativePath: new Map()
    } as unknown as TabBarRuntimeModel,
    dropIndicatorByVisibleId: new Map(),
    includeTopTabBorder: false,
    togglePinned: () => {}
  })
  const sessionMenuItems = (tab as React.ReactElement<{ sessionMenuItems?: React.ReactNode }>).props
    .sessionMenuItems
  render(
    <DropdownMenu open modal={false}>
      <DropdownMenuTrigger asChild>
        <button type="button">menu</button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>{sessionMenuItems}</DropdownMenuContent>
    </DropdownMenu>
  )
}

function continueButton(): Element | null {
  return document.body.querySelector(`button[aria-label="${CONTINUE_LABEL}"]`)
}

function continueMenuItem(): Element | undefined {
  return Array.from(document.body.querySelectorAll('[role="menuitem"]')).find((element) =>
    element.textContent?.includes(CONTINUE_LABEL)
  )
}

beforeEach(() => {
  useAppStore.setState(useAppStore.getInitialState(), true)
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => {
    root.unmount()
  })
  container.remove()
  useAppStore.setState(useAppStore.getInitialState(), true)
})

describe('a structured chat offers its way to a terminal (ORCA-1775)', () => {
  it('shows Continue in terminal in the pane header of a local Claude chat', () => {
    seedStore('claude')
    renderHeader('claude')
    expect(continueButton()).not.toBeNull()
  })

  it('shows Continue in terminal in the tab menu of a local Claude chat', () => {
    seedStore('claude')
    renderTabMenu('claude')
    expect(continueMenuItem()).toBeDefined()
  })

  // Main serves a chat source for Claude only; a Codex button would end in an error (ORCA-1776).
  it('offers neither for a Codex chat', () => {
    seedStore('codex')
    renderHeader('codex')
    expect(continueButton()).toBeNull()
    renderTabMenu('codex')
    expect(continueMenuItem()).toBeUndefined()
  })

  // Our paired hosts do not serve a chat as a fork source yet.
  it('offers neither for a Claude chat on a paired runtime host', () => {
    seedStore('claude', { executionHostId: 'runtime:env-1' })
    renderHeader('claude')
    expect(continueButton()).toBeNull()
    renderTabMenu('claude')
    expect(continueMenuItem()).toBeUndefined()
  })
})
