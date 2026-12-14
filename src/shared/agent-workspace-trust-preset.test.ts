import { describe, expect, it } from 'vitest'
import { workspaceTrustPreset } from './agent-workspace-trust-preset'

describe('workspaceTrustPreset', () => {
  it('pre-trusts the folder by default, and never once the person turns pre-trust off', () => {
    expect(workspaceTrustPreset('codex', undefined)).toBe('codex')
    expect(workspaceTrustPreset('cursor', { agentWorkspaceTrustEnabled: true })).toBe('cursor')
    expect(workspaceTrustPreset('codex', { agentWorkspaceTrustEnabled: false })).toBeUndefined()
    expect(workspaceTrustPreset('claude', { agentWorkspaceTrustEnabled: true })).toBeUndefined()
  })
})
