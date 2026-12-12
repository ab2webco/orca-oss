import { describe, expect, it } from 'vitest'
import { TUI_AGENT_CONFIG as UPSTREAM_TUI_AGENT_CONFIG } from './agent-launch/catalog/tui-agent-config'
import { TUI_AGENT_CONFIG } from './tui-agent-config'
import { UPSTREAM_ONLY_TUI_AGENTS, toUpstreamTuiAgent } from './tui-agent-upstream-boundary'

describe('TuiAgent against upstream v1.4.304', () => {
  it('knows every upstream agent plus claude-zai, and nothing else', () => {
    expect(Object.keys(TUI_AGENT_CONFIG).sort()).toEqual(
      [...Object.keys(UPSTREAM_TUI_AGENT_CONFIG), 'claude-zai'].sort()
    )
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

  it('names a claude-zai pane Claude to upstream code, and passes every other agent through', () => {
    expect(toUpstreamTuiAgent('claude-zai')).toBe('claude')
    expect(toUpstreamTuiAgent('codex')).toBe('codex')
    expect(toUpstreamTuiAgent('jcode')).toBe('jcode')
  })
})
