import { describe, expect, it } from 'vitest'
import { buildAgentStartupPlan } from './tui-agent-startup'

describe('a prompt forced onto argv', () => {
  it('starts Agent Teams with the lead command as its first prompt, not a draft typed later', () => {
    const plan = buildAgentStartupPlan({
      agent: 'claude-agent-teams',
      prompt: '/orca-game:lead',
      cmdOverrides: {},
      platform: 'darwin',
      promptOnArgv: true
    })
    expect(plan?.launchCommand).toBe("orca claude-teams '/orca-game:lead'")
    expect(plan?.followupPrompt).toBeNull()
  })

  it('leaves Agent Teams on its typed follow-up without the override', () => {
    const plan = buildAgentStartupPlan({
      agent: 'claude-agent-teams',
      prompt: '/orca-game:lead',
      cmdOverrides: {},
      platform: 'darwin'
    })
    expect(plan?.launchCommand).toBe('orca claude-teams')
  })
})
