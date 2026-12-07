import { describe, expect, it } from 'vitest'
import { hasAdvisorAgentHook } from './host-advisor-hooks'

const settingsWith = (event: string, matcher: string, hook: Record<string, unknown>) =>
  JSON.stringify({ hooks: { [event]: [{ matcher, hooks: [hook] }] } })
const SCRIPT = '/home/me/.orca/plugins/advisor/adapters/claude/agent-model.ts'

describe('hasAdvisorAgentHook (ORCA-1606)', () => {
  it('finds the Agent hook by the script it runs, on each event the installer writes', () => {
    for (const event of ['PreToolUse', 'PostToolUse', 'PostToolUseFailure']) {
      expect(
        hasAdvisorAgentHook(settingsWith(event, 'Agent', { command: 'node', args: [SCRIPT] }))
      ).toBe(true)
    }
  })

  it('reads a Windows path and a hook that names the script in its command', () => {
    const windows = 'C:\\Users\\me\\advisor\\adapters\\claude\\agent-model.ts'
    expect(hasAdvisorAgentHook(settingsWith('PreToolUse', 'Agent', { args: [windows] }))).toBe(true)
    expect(hasAdvisorAgentHook(settingsWith('PreToolUse', 'Bash|Agent', { command: SCRIPT }))).toBe(
      true
    )
  })

  it("ignores another tool's matcher, another script and settings it cannot read", () => {
    expect(hasAdvisorAgentHook(settingsWith('PreToolUse', 'Bash', { args: [SCRIPT] }))).toBe(false)
    expect(
      hasAdvisorAgentHook(
        settingsWith('PreToolUse', 'Agent', { args: ['/x/adapters/claude/gate-bash.ts'] })
      )
    ).toBe(false)
    expect(hasAdvisorAgentHook(settingsWith('Stop', 'Agent', { args: [SCRIPT] }))).toBe(false)
    expect(hasAdvisorAgentHook('{not json')).toBe(false)
    expect(hasAdvisorAgentHook(null)).toBe(false)
  })
})
