import { delimiter } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const read = vi.fn()
vi.mock('../../../claude/agent-view/agent-view-service', () => ({
  getClaudeAgentViewService: () => ({ read })
}))

import { applyClaudeAgentViewEnv } from './claude-agent-view'

const ready = {
  pluginDir: '/ud/claude-agent-view/abc/orca-agent-view',
  configDir: '/home/me/.claude'
}
const opts = (extra: object = {}) =>
  ({ agentStatusHooksEnabled: true, userDataPath: '/ud', ...extra }) as never

beforeEach(() => {
  read.mockReset()
  read.mockReturnValue(ready)
})

describe('applyClaudeAgentViewEnv', () => {
  it('adds the plugin dir and names the config dir it was installed for', () => {
    const env: Record<string, string> = {}
    applyClaudeAgentViewEnv(env, opts())
    expect(env.CLAUDE_CODE_PLUGIN_DIRS).toBe(ready.pluginDir)
    expect(env.ORCA_CLAUDE_AGENT_VIEW_PLUGIN_DIR).toBe(ready.pluginDir)
    expect(env.ORCA_CLAUDE_CONFIG_DIR).toBe(ready.configDir)
  })

  it('keeps the user plugin dirs and does not list Orca twice', () => {
    const env: Record<string, string> = {
      CLAUDE_CODE_PLUGIN_DIRS: `/mine${delimiter}${ready.pluginDir}`
    }
    applyClaudeAgentViewEnv(env, opts())
    expect(env.CLAUDE_CODE_PLUGIN_DIRS).toBe(`/mine${delimiter}${ready.pluginDir}`)
  })

  it.each([
    ['the switch is off', { claudeSubagentNavigationEnabled: false }],
    ['status hooks are off', { agentStatusHooksEnabled: false }],
    ['Claude is turned off', { disabledTuiAgents: ['claude'] }],
    ['the pane is WSL (the guest relay supplies its own)', { isWsl: true }]
  ])('adds nothing when %s', (_name, extra) => {
    const env: Record<string, string> = {}
    applyClaudeAgentViewEnv(env, opts(extra))
    expect(env).toEqual({})
  })

  it('adds nothing before the service has installed the binding', () => {
    read.mockReturnValue(undefined)
    const env: Record<string, string> = {}
    applyClaudeAgentViewEnv(env, opts())
    expect(env).toEqual({})
  })

  it('drops a plugin dir an outer Orca left in the environment', () => {
    const env: Record<string, string> = {
      ORCA_CLAUDE_AGENT_VIEW_PLUGIN_DIR: '/outer/plugin',
      CLAUDE_CODE_PLUGIN_DIRS: `/mine${delimiter}/outer/plugin`
    }
    applyClaudeAgentViewEnv(env, opts({ claudeSubagentNavigationEnabled: false }))
    expect(env.CLAUDE_CODE_PLUGIN_DIRS).toBe('/mine')
    expect(env.ORCA_CLAUDE_AGENT_VIEW_PLUGIN_DIR).toBeUndefined()
  })
})
