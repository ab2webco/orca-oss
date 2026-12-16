import { join, resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '/ud' } }))

import { ClaudeAgentViewService } from './agent-view-service'

const HOME = '/home/me/.claude'
const PROFILE = '/ud/claude-accounts/a1/auth'

function make(claudeOnPath = true) {
  const reconcileConfig = vi.fn(async (_path: string, _enabled: boolean) => {})
  const ensurePlugin = vi.fn(async () => '/ud/claude-agent-view/v1/orca-agent-view')
  const service = new ClaudeAgentViewService('/ud', {
    reconcileConfig,
    ensurePlugin,
    listProfiles: async () => [PROFILE],
    loginEnv: async () => ({ CLAUDE_CONFIG_DIR: HOME }),
    claudeOnPath: async () => claudeOnPath
  })
  return { service, reconcileConfig, ensurePlugin }
}

describe('ClaudeAgentViewService', () => {
  it('binds the shortcut in the home and every account config, and offers the plugin to them', async () => {
    const { service, reconcileConfig, ensurePlugin } = make()
    await service.reconcile({ claudeSubagentNavigationEnabled: true })
    const paths = reconcileConfig.mock.calls.map((call) => call[0]).sort()
    expect(paths).toEqual([join(HOME, 'settings.json'), join(PROFILE, 'settings.json')].sort())
    expect(reconcileConfig.mock.calls.every((call) => call[1] === true)).toBe(true)
    expect(ensurePlugin).toHaveBeenCalledTimes(1)
    expect(service.read(HOME)).toEqual({
      pluginDir: '/ud/claude-agent-view/v1/orca-agent-view',
      configDir: HOME
    })
    expect(service.read(PROFILE)?.configDir).toBe(PROFILE)
    expect(service.read('/somewhere/else')).toBeUndefined()
  })

  it('removes the shortcut and stops offering the plugin when the switch goes off', async () => {
    const { service, reconcileConfig, ensurePlugin } = make()
    await service.reconcile({ claudeSubagentNavigationEnabled: true })
    reconcileConfig.mockClear()
    ensurePlugin.mockClear()
    await service.reconcile({ claudeSubagentNavigationEnabled: false })
    expect(reconcileConfig).toHaveBeenCalled()
    expect(reconcileConfig.mock.calls.every((call) => call[1] === false)).toBe(true)
    expect(ensurePlugin).not.toHaveBeenCalled()
    expect(service.read(HOME)).toBeUndefined()
  })

  it('treats status hooks off as the switch off', async () => {
    const { service, reconcileConfig } = make()
    await service.reconcile({
      claudeSubagentNavigationEnabled: true,
      agentStatusHooksEnabled: false
    })
    expect(reconcileConfig.mock.calls.every((call) => call[1] === false)).toBe(true)
    expect(service.read(HOME)).toBeUndefined()
  })

  it('leaves Claude’s config alone when Claude is not installed', async () => {
    const { service, reconcileConfig } = make(false)
    await service.reconcile({ claudeSubagentNavigationEnabled: true })
    expect(reconcileConfig).not.toHaveBeenCalled()
  })

  it('prepares an account created after startup, and only once', async () => {
    const { service, reconcileConfig } = make()
    await service.reconcile({ claudeSubagentNavigationEnabled: true })
    reconcileConfig.mockClear()
    await service.prepareProfile('/ud/claude-accounts/a2/auth')
    await service.prepareProfile('/ud/claude-accounts/a2/auth')
    expect(reconcileConfig).toHaveBeenCalledTimes(1)
    expect(reconcileConfig).toHaveBeenCalledWith(
      join(resolve('/ud/claude-accounts/a2/auth'), 'settings.json'),
      true
    )
  })

  it('does not hold a launch when a profile reconcile never finishes', async () => {
    vi.useFakeTimers()
    try {
      const { service, reconcileConfig } = make()
      await service.reconcile({ claudeSubagentNavigationEnabled: true })
      reconcileConfig.mockImplementation(() => new Promise<void>(() => {}))
      const prepared = service.prepareProfile('/ud/claude-accounts/a3/auth')
      const again = service.prepareProfile('/ud/claude-accounts/a3/auth')
      await vi.advanceTimersByTimeAsync(300)
      await expect(Promise.all([prepared, again])).resolves.toEqual([undefined, undefined])
    } finally {
      vi.useRealTimers()
    }
  })
})
