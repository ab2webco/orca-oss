import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'
import { CLAUDE_AGENT_VIEW_RELAY_METHOD } from '../../shared/agent-hook-listener/providers/claude/view/claude-agent-view'
import { requestGuestOpenCodeOverlayDir } from './wsl-guest-plugin-install'
import { wireWslRelayLink } from './wsl-hook-relay-link'

function link(receive?: (body: unknown) => unknown) {
  const handlers = new Map<string, (params: Record<string, unknown>) => unknown>()
  const child = Object.assign(new EventEmitter(), { kill: vi.fn() })
  const mux = {
    onNotification: vi.fn(),
    onRequest: (method: string, handler: (params: Record<string, unknown>) => unknown) =>
      handlers.set(method, handler),
    onDispose: vi.fn(),
    dispose: vi.fn()
  }
  wireWslRelayLink({
    mux: mux as never,
    child: child as never,
    distro: 'Ubuntu',
    ingest: vi.fn(),
    receiveClaudeAgentView: receive,
    warn: vi.fn(),
    onDead: vi.fn()
  })
  return { handlers, child }
}

describe('the WSL relay link and Claude’s agent-view mod', () => {
  it('answers a guest check-in with the desktop registry’s reply', () => {
    const receive = vi.fn(() => ({ registered: true }))
    const { handlers } = link(receive)
    expect(handlers.get(CLAUDE_AGENT_VIEW_RELAY_METHOD)?.({ body: { action: 'take' } })).toEqual({
      registered: true
    })
    expect(receive).toHaveBeenCalledWith({ action: 'take' })
  })

  it('answers nothing once the link is dead', () => {
    const receive = vi.fn(() => ({ registered: true }))
    const { handlers, child } = link(receive)
    child.emit('close')
    expect(handlers.get(CLAUDE_AGENT_VIEW_RELAY_METHOD)?.({ body: {} })).toEqual({})
    expect(receive).not.toHaveBeenCalled()
  })
})

describe('the guest plugin install reply', () => {
  const mux = (overlayDirs: object) => ({
    request: async () => ({ overlayDirs }),
    isDisposed: () => false
  })
  const deps = { pluginSources: () => ({}), warn: vi.fn() }

  it('carries the guest’s Claude plugin and config dirs next to the OpenCode overlay', async () => {
    const result = await requestGuestOpenCodeOverlayDir(
      mux({ opencode: '/oc', claudeAgentView: '/g/plugin', claudeConfig: '/g/.claude' }) as never,
      deps,
      'Ubuntu'
    )
    expect(result).toEqual({
      kind: 'dir',
      dir: '/oc',
      claudeDir: '/g/plugin',
      claudeConfigDir: '/g/.claude'
    })
  })

  it('never lets a Windows path cross into the guest as its plugin dir', async () => {
    const result = await requestGuestOpenCodeOverlayDir(
      mux({ claudeAgentView: 'C:\\plugin', claudeConfig: '/g/.claude' }) as never,
      deps,
      'Ubuntu'
    )
    expect(result).toEqual({ kind: 'none' })
  })
})

describe('WSL plugin sources', () => {
  it('blank the Claude agent view source when subagent navigation is off', async () => {
    const { wslPluginSources } = await import('./wsl-hook-relay-deps')
    expect(wslPluginSources({ claudeSubagentNavigationEnabled: false }).claudeAgentViewSource).toBe(
      ''
    )
    expect(wslPluginSources(null).claudeAgentViewSource).not.toBe('')
  })

  it('follow the resolver the manager was given, not the module default', async () => {
    const { WslHookRelayManager } = await import('./wsl-hook-relay-manager')
    const manager = new WslHookRelayManager()
    manager.setManagedHookSettingsResolver(() => ({ claudeSubagentNavigationEnabled: false }))
    const sources = (
      manager as unknown as { deps: { pluginSources: () => { claudeAgentViewSource?: string } } }
    ).deps.pluginSources()
    expect(sources.claudeAgentViewSource).toBe('')
  })
})
