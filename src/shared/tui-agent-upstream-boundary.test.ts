import { describe, expect, it } from 'vitest'
import { TUI_AGENT_CONFIG as UPSTREAM_TUI_AGENT_CONFIG } from './agent-launch/catalog/tui-agent-config'
import { TUI_AGENT_CONFIG } from './tui-agent-config'
import { UPSTREAM_ONLY_TUI_AGENTS } from './tui-agent-upstream-boundary'

describe('TuiAgent against upstream v1.4.304', () => {
  it('knows the same agents as upstream’s catalog, which carries claude-zai', () => {
    expect(Object.keys(TUI_AGENT_CONFIG).sort()).toEqual(
      Object.keys(UPSTREAM_TUI_AGENT_CONFIG).sort()
    )
    expect(Object.keys(UPSTREAM_TUI_AGENT_CONFIG)).toContain('claude-zai')
  })

  it('takes the upstream-only agents with the commands upstream launches them by', () => {
    for (const agent of UPSTREAM_ONLY_TUI_AGENTS) {
      const ours = TUI_AGENT_CONFIG[agent]
      const upstream = UPSTREAM_TUI_AGENT_CONFIG[agent]
      expect([
        ours.detectCmd,
        ours.launchCmd,
        ours.expectedProcess,
        ours.promptInjectionMode
      ]).toEqual([
        upstream.detectCmd,
        upstream.launchCmd,
        upstream.expectedProcess,
        upstream.promptInjectionMode
      ])
    }
  })

  it('launches Claude GLM from upstream’s picker with our claude-zai wrapper, not with claude', () => {
    const ours = TUI_AGENT_CONFIG['claude-zai']
    const upstream = UPSTREAM_TUI_AGENT_CONFIG['claude-zai']
    expect([upstream.detectCmd, upstream.launchCmd, upstream.expectedProcess]).toEqual([
      ours.detectCmd,
      ours.launchCmd,
      ours.expectedProcess
    ])
    expect(upstream.launchCmd).toBe('claude-zai')
  })
})
