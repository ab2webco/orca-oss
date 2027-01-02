import { randomUUID } from 'node:crypto'
import type { RuntimeMobileSessionTabsResult } from '../../src/shared/runtime-types'
import type { RpcRequest, RpcResponse } from './mock-server-rpc-handlers'
import {
  isShowcaseScenario,
  showcaseTerminalHandle,
  showcaseTerminalTitle
} from './mock-server-showcase-scenario'

// Why: the client's snapshot-acceptance gate keys on the publisher epoch, so it
// must stay stable for the process and change on restart like a real publisher —
// hence a uuid, not a clock read two restarts could land on.
// The `mobile-local:` prefix is reserved for phone-local writes — never use it.
const PUBLICATION_EPOCH = `mock-server:${randomUUID()}`
const GROUP_ID = 'group-1'
const PARENT_TAB_ID = 'tab-1'
// The host only ever publishes terminal-layout UUIDs here; pane-key parsing
// rejects any other shape, so a placeholder would mask pane-attribution bugs.
const LEAF_ID = 'f47ac10b-58cc-4372-a567-0e02b2c3d479'
// MOCK_MEMBER_TAB=1 adds Ivo's own terminal as a second, inactive tab (ORCA-1840).
export const MOCK_MEMBER_TAB_TERMINAL = 'term-2'
const memberTabShown = (): boolean => process.env.MOCK_MEMBER_TAB === '1'
const MEMBER_TAB_ID = 'tab-2'
const MEMBER_LEAF_ID = '9b2d4c1e-7a3f-4e6b-8c5d-2f1a0e9b7c64'
// The host publishes terminal surfaces as `${parentTabId}::${leafId}`.
const SURFACE_TAB_ID = `${PARENT_TAB_ID}::${LEAF_ID}`

/** One ready terminal tab bound to the `term-1` fixture. Mirrors the full
 *  `session.tabs.list` contract so mock-server repros of tab, split-pane, and
 *  pane-attribution bugs aren't shape-incomplete. */
function createMockSessionTabs(worktreeId: string): RuntimeMobileSessionTabsResult {
  const terminal = isShowcaseScenario ? showcaseTerminalHandle(worktreeId) : 'term-1'
  return {
    worktree: worktreeId,
    publicationEpoch: PUBLICATION_EPOCH,
    snapshotVersion: 1,
    activeGroupId: GROUP_ID,
    activeTabId: SURFACE_TAB_ID,
    activeTabType: 'terminal',
    // Groups track top-level tabs, so they carry parentTabId, not surface ids.
    tabGroups: [
      {
        id: GROUP_ID,
        activeTabId: PARENT_TAB_ID,
        tabOrder: memberTabShown() ? [PARENT_TAB_ID, MEMBER_TAB_ID] : [PARENT_TAB_ID],
        recentTabIds: [PARENT_TAB_ID]
      }
    ],
    tabs: [
      {
        type: 'terminal',
        id: SURFACE_TAB_ID,
        title: isShowcaseScenario ? showcaseTerminalTitle(terminal) : 'zsh',
        parentTabId: PARENT_TAB_ID,
        leafId: LEAF_ID,
        status: 'ready',
        terminal,
        isActive: true
      },
      ...(memberTabShown()
        ? [
            {
              type: 'terminal' as const,
              id: `${MEMBER_TAB_ID}::${MEMBER_LEAF_ID}`,
              title: 'Ivo',
              parentTabId: MEMBER_TAB_ID,
              leafId: MEMBER_LEAF_ID,
              status: 'ready' as const,
              terminal: MOCK_MEMBER_TAB_TERMINAL,
              isActive: false
            }
          ]
        : [])
    ]
  }
}

/** Default session-tabs backend: without it the session screen hangs on
 *  'Loading tabs'. Returns false for methods it does not own. */
export function handleMockSessionTabsRequest(
  request: RpcRequest,
  respond: (response: RpcResponse) => void,
  success: (id: string, result: unknown, streaming?: boolean) => RpcResponse,
  // Shared with `terminal.list` so both surfaces agree on which worktree an
  // absent or `id:`-prefixed selector means.
  resolveWorktreeId: (selector: unknown) => string | undefined
): boolean {
  if (request.method === 'session.tabs.list') {
    const worktreeId = resolveWorktreeId(request.params?.worktree) ?? 'mock'
    respond(success(request.id, createMockSessionTabs(worktreeId)))
    return true
  }
  if (request.method === 'session.tabs.subscribe') {
    // Without a live stream the client's health loop keeps invalidating list
    // fetches mid-flight (barrier bump on the failed probe), so the session
    // screen never leaves 'Loading tabs'. snapshot then updated => 'live'.
    const worktreeId = resolveWorktreeId(request.params?.worktree) ?? 'mock'
    const snapshot = createMockSessionTabs(worktreeId)
    respond(success(request.id, { type: 'snapshot', ...snapshot }, true))
    respond(success(request.id, { type: 'updated', ...snapshot }, true))
    return true
  }
  if (request.method === 'session.tabs.unsubscribe') {
    respond(success(request.id, { unsubscribed: true }))
    return true
  }
  return false
}
