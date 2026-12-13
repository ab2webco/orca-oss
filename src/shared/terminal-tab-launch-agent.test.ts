import { describe, expect, it } from 'vitest'
import { terminalTabLaunchAgent, terminalTabLaunchAgentFields } from './terminal-tab-launch-agent'

describe('terminal tab launch agent', () => {
  it('stores claude-zai as upstream Claude with ours beside it, and reads ours back', () => {
    const fields = terminalTabLaunchAgentFields('claude-zai')
    expect(fields).toEqual({ launchAgent: 'claude', ownLaunchAgent: 'claude-zai' })
    expect(terminalTabLaunchAgent(fields)).toBe('claude-zai')
  })

  it('stores upstream agents as they are, and nothing for no agent', () => {
    expect(terminalTabLaunchAgentFields('codex')).toEqual({ launchAgent: 'codex' })
    expect(terminalTabLaunchAgent({ launchAgent: 'codex' })).toBe('codex')
    expect(terminalTabLaunchAgentFields(undefined)).toEqual({})
    expect(terminalTabLaunchAgent(undefined)).toBeUndefined()
  })
})
