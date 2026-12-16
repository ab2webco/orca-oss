// Ours: upstream's busy test drives its structured-session rig; this one drives what this build
// counts as Claude in use, an open Claude chat process or a Claude terminal on this host.
import { afterEach, expect, it } from 'vitest'
import { OrcaRuntimeService } from '../runtime/orca-runtime'
import { structuredAgentIdle } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { claudeStructuredSessions } from '../agent-session-adapter/claude-structured-session-registry'
import type { ClaudeStructuredSession } from '../agent-session-adapter/claude-structured-session'
import {
  agentCliAutoUpdateFor,
  agentCliUpdateStoreOf
} from '../runtime/construction/runtime-agent-cli-auto-update'
import { getDefaultSettings } from '../../shared/constants'
import type { GlobalSettings } from '../../shared/settings/global-settings-types'

const LEAF = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
// A launch description is what records the agent a terminal was started with.
const LAUNCH = { agentArgs: '', agentEnv: {} }
const worktree = { worktreeId: 'repo::/wt', worktreePath: '/wt' } as never

afterEach(async () => {
  await claudeStructuredSessions.close('chat-busy-test')
})

it('counts a Claude chat only while its process runs, never one restored from disk', () => {
  const chat = { processOpen: false, close: async () => {} } as unknown as ClaudeStructuredSession
  claudeStructuredSessions.createWith('chat-busy-test', worktree, () => chat)
  expect(structuredAgentIdle('claude', true)).toBe(true)
  Object.assign(chat, { processOpen: true })
  expect(structuredAgentIdle('claude', true)).toBe(false)
  expect(structuredAgentIdle('codex', true)).toBe(true)
})

it('counts connected local Claude terminals, not remote, WSL or other agents', () => {
  const runtime = new OrcaRuntimeService()
  runtime.registerPty('shell', 'repo::/wt', null, { tabId: 'tab_shell', leafId: LEAF })
  expect(runtime.hasLocalAgentPty('claude')).toBe(false)
  runtime.registerPty('codex', 'repo::/wt', null, {
    tabId: 'tab_codex',
    leafId: LEAF,
    launchAgent: 'codex',
    launchConfig: LAUNCH
  })
  expect(runtime.hasLocalAgentPty('claude')).toBe(false)
  runtime.registerPty('remote', 'repo::/wt', 'ssh-conn', {
    tabId: 'tab_remote',
    leafId: LEAF,
    launchAgent: 'claude',
    launchConfig: LAUNCH
  })
  runtime.registerPty(
    'wsl',
    'repo::/wt',
    null,
    { tabId: 'tab_wsl', leafId: LEAF, launchAgent: 'claude', launchConfig: LAUNCH },
    true
  )
  expect(runtime.hasLocalAgentPty('claude')).toBe(false)
  runtime.registerPty('claude', 'repo::/wt', null, {
    tabId: 'tab_claude',
    leafId: LEAF,
    launchAgent: 'claude',
    launchConfig: LAUNCH
  })
  expect(runtime.hasLocalAgentPty('claude')).toBe(true)
  runtime.onPtyExit('claude', 0)
  expect(runtime.hasLocalAgentPty('claude')).toBe(false)
})

it('counts an Agent Teams terminal as Claude, which runs the same binary', () => {
  const runtime = new OrcaRuntimeService()
  runtime.registerPty('teams', 'repo::/wt', null, {
    tabId: 'tab_teams',
    leafId: LEAF,
    launchAgent: 'claude-agent-teams',
    launchConfig: LAUNCH
  })
  expect(runtime.hasLocalAgentPty('claude')).toBe(true)
  runtime.onPtyExit('teams', 0)
  expect(runtime.hasLocalAgentPty('claude')).toBe(false)
})

it('gives every caller on one runtime the same updater', () => {
  const runtime = {}
  const host = { requireStore: () => storeFixture().store, hasLocalAgentPty: () => false }
  expect(agentCliAutoUpdateFor(runtime, host)).toBe(agentCliAutoUpdateFor(runtime, host))
})

function storeFixture() {
  let settings: GlobalSettings = getDefaultSettings('/home/user')
  const writes: Partial<GlobalSettings>[] = []
  const notified: (boolean | undefined)[] = []
  let flushes = 0
  const store = {
    getSettings: () => settings,
    updateSettings: (updates: Partial<GlobalSettings>, options?: { notifyListeners?: boolean }) => {
      notified.push(options?.notifyListeners)
      writes.push(updates)
      settings = { ...settings, ...updates }
    },
    flush: () => {
      flushes += 1
    }
  }
  return { store, writes, notified, flushes: () => flushes }
}

it('writes and flushes the prompt answer only when its check still holds', async () => {
  const fixture = storeFixture()
  const adapted = agentCliUpdateStoreOf(fixture.store)
  await adapted.updateSettingsAndFlush(
    { agentCliAutoUpdatePromptSeen: true },
    { shouldUpdate: () => false }
  )
  expect(fixture.writes).toEqual([])
  const next = await adapted.updateSettingsAndFlush(
    { agentCliAutoUpdatePromptSeen: true },
    { shouldUpdate: (current) => current === fixture.store.getSettings() }
  )
  expect(fixture.writes).toEqual([{ agentCliAutoUpdatePromptSeen: true }])
  expect(fixture.flushes()).toBe(1)
  expect(next.agentCliAutoUpdatePromptSeen).toBe(true)
})

it('tells the renderer when the prompt answer is written', async () => {
  const fixture = storeFixture()
  await agentCliUpdateStoreOf(fixture.store).updateSettingsAndFlush(
    { agentCliAutoUpdatePromptSeen: true },
    { notifyListeners: true }
  )
  expect(fixture.notified).toEqual([true])
})
