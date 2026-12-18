import { describe, expect, it } from 'vitest'
import {
  carriesMemberPermission,
  claudeMemberPermissionArgsOf,
  gameMemberPermissionOf,
  NO_PUSH_CLAUDE_DENY_RULES,
  parseGameMemberPermission,
  withMemberPermissionAgentArgs
} from './orchestrator-game-member-permission'
import { buildAgentStartupPlan } from './tui-agent-startup'
import { tokenizeStartupCommand, type AgentStartupShell } from './tui-agent-startup-shell'

const DENY = claudeMemberPermissionArgsOf('no-push')[0]!

describe('member permission (ORCA-1670)', () => {
  it('reads the values a lead types, and nothing else', () => {
    expect(parseGameMemberPermission(' No-Push ')).toBe('no-push')
    expect(parseGameMemberPermission('default')).toBe('default')
    expect(parseGameMemberPermission('read-only')).toBeNull()
  })

  it('denies a Claude reviewer by default, and nobody else unless the lead asks', () => {
    const of = (ticket: string, agent = 'claude', flag?: 'default' | 'no-push') =>
      gameMemberPermissionOf({ flag, ticket, agent })

    expect(of('CIN-12-REVIEW')).toBe('no-push')
    expect(of('CIN-12')).toBe('default')
    expect(of('CIN-12-REVIEW', 'codex')).toBe('default')
    expect(of('CIN-12-REVIEW', 'claude', 'default')).toBe('default')
    expect(of('CIN-12', 'claude', 'no-push')).toBe('no-push')
  })

  it('passes every rule as one argument, so no later word is read as a rule', () => {
    expect(claudeMemberPermissionArgsOf(undefined)).toEqual([])
    expect(claudeMemberPermissionArgsOf('no-push')).toEqual([
      `--disallowedTools=${NO_PUSH_CLAUDE_DENY_RULES.join(',')}`
    ])
    // Why: Claude splits the list on commas, so a comma inside a rule would cut it in two.
    expect(NO_PUSH_CLAUDE_DENY_RULES.every((rule) => !rule.includes(','))).toBe(true)
  })

  it.each<AgentStartupShell>(['posix', 'powershell', 'cmd'])(
    'quotes the argument so the %s shell hands Claude it whole',
    (shell) => {
      const args = withMemberPermissionAgentArgs('--dangerously-skip-permissions', 'no-push', shell)
      const tokens = tokenizeStartupCommand(args, shell)

      expect(tokens.ok && tokens.tokens).toEqual(['--dangerously-skip-permissions', DENY])
    }
  )

  it('leaves the args as they were without a permission, a null resume included', () => {
    expect(withMemberPermissionAgentArgs('--verbose', undefined, 'posix')).toBe('--verbose')
    expect(withMemberPermissionAgentArgs(null, undefined, 'posix')).toBeNull()
    expect(withMemberPermissionAgentArgs(null, 'no-push', 'posix')).toContain(DENY)
  })

  it.each([
    ['a local launch', false],
    ['an SSH launch', true]
  ])(
    'builds %s whose command and woken pane both carry the deny-list after skip-permissions',
    (_name, isRemote) => {
      const plan = buildAgentStartupPlan({
        agent: 'claude',
        prompt: '',
        cmdOverrides: {},
        platform: 'linux',
        agentArgs: withMemberPermissionAgentArgs(
          '--dangerously-skip-permissions',
          'no-push',
          'posix'
        ),
        sessionOptions: { model: 'claude-opus-5-5', effort: 'high' },
        sessionOptionsOverrideAgentArgs: true,
        isRemote,
        allowEmptyPromptLaunch: true
      })

      expect(plan?.launchCommand).toContain('--dangerously-skip-permissions')
      expect(carriesMemberPermission(plan?.launchCommand)).toBe(true)
      expect(carriesMemberPermission(plan?.launchConfig.agentArgs)).toBe(true)
    }
  )

  it("never reads a user's own deny-list as the member's", () => {
    expect(carriesMemberPermission("claude '--disallowedTools=Bash(rm:*)'")).toBe(false)
    expect(carriesMemberPermission(undefined)).toBe(false)
  })
})
