import { describe, expect, it } from 'vitest'
import { getAgentResumeArgv } from './agent-resume-argv'
import { isResumableTuiAgent } from '../../agent-session/lifecycle/agent-session-resume'

describe('Claude GLM in upstream’s resume path', () => {
  it('is resumable, and resumes through the claude-zai wrapper, never claude', () => {
    expect(isResumableTuiAgent('claude-zai')).toBe(true)
    expect(
      getAgentResumeArgv('claude-zai', { key: 'session_id', id: 'abc', effort: 'high' })
    ).toEqual(['claude-zai', '--effort', 'high', '--resume', 'abc'])
    expect(getAgentResumeArgv('claude-zai', { key: 'conversation_id', id: 'abc' })).toBeNull()
  })
})
