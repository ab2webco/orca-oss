import { describe, expect, it } from 'vitest'
import type { TuiAgent } from '../../../../../../shared/tui-agent'
import { toUpstreamDetectedAgents, toUpstreamDetectedAgentsLater } from './upstream-detected-agents'

describe('toUpstreamDetectedAgents', () => {
  it('hands over the same list when it holds only upstream agents', () => {
    const agents: TuiAgent[] = ['claude', 'codex']
    expect(toUpstreamDetectedAgents(agents)).toBe(agents)
    expect(toUpstreamDetectedAgents(null)).toBeNull()
  })

  it('leaves claude-zai out, with one stable copy per list so selectors keep identity', () => {
    const agents: TuiAgent[] = ['claude', 'claude-zai', 'codex']
    const upstream = toUpstreamDetectedAgents(agents)
    expect(upstream).toEqual(['claude', 'codex'])
    expect(toUpstreamDetectedAgents(agents)).toBe(upstream)
    expect(agents).toEqual(['claude', 'claude-zai', 'codex'])
  })

  it('maps a detection still in flight', async () => {
    await expect(
      toUpstreamDetectedAgentsLater(Promise.resolve<TuiAgent[]>(['claude-zai']))
    ).resolves.toEqual([])
  })
})
