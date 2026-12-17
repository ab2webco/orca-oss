import { describe, expect, it } from 'vitest'
import type { OnboardingCheck } from './onboarding-checks'
import {
  agentsCheckOf,
  claudeCheckOf,
  gitCheckOf,
  modeCheckOf,
  onboardingAgentOf
} from './onboarding-readiness'

const ok: OnboardingCheck = { kind: 'ok', detail: null }
const checking: OnboardingCheck = { kind: 'checking' }

describe('first run readiness (ORCA-1783)', () => {
  it('reads git from the preflight, never green before the read lands or when it has no answer', () => {
    expect(gitCheckOf({ checked: false, git: { installed: true } })).toEqual(checking)
    expect(gitCheckOf({ checked: true, git: undefined })).toEqual({ kind: 'unknown' })
    expect(gitCheckOf({ checked: true, git: { installed: false } })).toEqual({
      kind: 'fail',
      reason: 'no-git'
    })
    expect(gitCheckOf({ checked: true, git: { installed: true } })).toEqual(ok)
  })

  it('names the agent CLIs found, and fails with none', () => {
    expect(agentsCheckOf(null)).toEqual(checking)
    expect(agentsCheckOf([])).toEqual({ kind: 'fail', reason: 'no-agent' })
    expect(agentsCheckOf(['claude', 'claude-agent-teams', 'codex'])).toEqual({
      kind: 'ok',
      detail: 'Claude, Codex'
    })
    // The team launcher alone is no agent to open.
    expect(agentsCheckOf(['claude-agent-teams'])).toEqual({ kind: 'fail', reason: 'no-agent' })
    expect(claudeCheckOf(['codex'])).toEqual({ kind: 'fail', reason: 'no-claude' })
    expect(claudeCheckOf(['codex', 'claude'])).toEqual(ok)
  })

  it('shows an SSH or paired host whose agents could not be read as unchecked, never as checking forever', () => {
    expect(agentsCheckOf(null, true)).toEqual({ kind: 'unknown' })
    expect(claudeCheckOf(null, true)).toEqual({ kind: 'unknown' })
    // A list that arrived wins over an earlier failed probe.
    expect(claudeCheckOf(['claude'], true)).toEqual(ok)
    // An unread host is no proof that the agent is missing, so the choice can go on.
    const unread = { kind: 'unknown' } as const
    expect(modeCheckOf('team', { git: ok, agents: unread, claude: unread })).toEqual(ok)
    expect(modeCheckOf('agent', { git: ok, agents: unread, claude: unread })).toEqual(ok)
  })

  it('asks for a choice first, then what that choice needs', () => {
    const missing = { kind: 'fail', reason: 'no-agent' } as const
    const noGit = { kind: 'fail', reason: 'no-git' } as const
    const noClaude = { kind: 'fail', reason: 'no-claude' } as const
    expect(modeCheckOf(null, { git: ok, agents: ok, claude: ok })).toEqual({ kind: 'todo' })
    // One agent needs an agent CLI; git is not required, since a folder workspace has none.
    expect(modeCheckOf('agent', { git: noGit, agents: ok, claude: noClaude })).toEqual(ok)
    expect(modeCheckOf('agent', { git: ok, agents: missing, claude: noClaude })).toEqual(missing)
    // A team needs git for its members' workspaces and Claude Code for its lead.
    expect(modeCheckOf('team', { git: noGit, agents: ok, claude: ok })).toEqual(noGit)
    expect(modeCheckOf('team', { git: ok, agents: ok, claude: noClaude })).toEqual(noClaude)
    expect(modeCheckOf('team', { git: checking, agents: ok, claude: ok })).toEqual(checking)
    expect(modeCheckOf('team', { git: { kind: 'unknown' }, agents: ok, claude: ok })).toEqual(ok)
  })

  it('opens the default agent when it is installed, else the first one found', () => {
    expect(onboardingAgentOf(['codex', 'claude'], 'claude')).toBe('claude')
    expect(onboardingAgentOf(['codex', 'gemini'], 'claude')).toBe('codex')
    expect(onboardingAgentOf([], 'claude')).toBeNull()
    expect(onboardingAgentOf(['claude-agent-teams', 'codex'], 'claude-agent-teams')).toBe('codex')
    expect(onboardingAgentOf(null, null)).toBeNull()
  })
})
