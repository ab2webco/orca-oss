import { describe, expect, it, vi } from 'vitest'
import { OrcaRuntimeService } from './orca-runtime'
import { claudeMemberPermissionArgsOf } from '../../shared/orchestrator-game-member-permission'
import type { GameMemberPermissionGrant } from '../../shared/orchestrator-game-member-permission'

const DENY = claudeMemberPermissionArgsOf('no-push')[0]!

type Built = { command?: string; launchConfig?: { agentArgs?: string } }

function createRuntime() {
  const runtime = new OrcaRuntimeService({
    getSettings: () => ({
      disabledTuiAgents: [],
      agentCmdOverrides: {},
      agentDefaultArgs: {
        claude: '--dangerously-skip-permissions',
        codex: '--dangerously-bypass-approvals-and-sandbox'
      },
      agentDefaultEnv: {}
    })
  } as never)
  const internal = runtime as unknown as {
    markLocalWorkspaceTrustedForAgent: () => void
    markRemoteWorkspaceTrustedForAgent: () => Promise<void>
    buildAgentTerminalCreateOptions: (
      workspace: unknown,
      opts: Record<string, unknown>,
      agent: string
    ) => Promise<Built | null>
  }
  internal.markLocalWorkspaceTrustedForAgent = vi.fn()
  internal.markRemoteWorkspaceTrustedForAgent = vi.fn(async () => undefined)
  const member = (
    agent: 'claude' | 'codex',
    memberPermission: GameMemberPermissionGrant | undefined,
    connectionId: string | null = null
  ) =>
    internal.buildAgentTerminalCreateOptions(
      { id: 'wt-1', path: '/tmp/wt-1', connectionId, repo: null, folderWorkspace: null },
      {
        startupAgent: agent,
        orchestrationWorker: true,
        orchestrationGameMember: true,
        ...(memberPermission ? { memberPermission } : {})
      },
      agent
    )
  return { member }
}

describe("a game member's permission in its launch (ORCA-1670)", () => {
  it.each([
    ['here', null],
    ['over SSH', 'ssh-1']
  ])(
    'starts a no-push Claude member %s with the deny-list after skip-permissions, kept for its woken pane',
    async (_where, connectionId) => {
      const { member } = createRuntime()

      const built = await member('claude', 'no-push', connectionId)

      expect(built?.command).toContain('--dangerously-skip-permissions')
      expect(built?.command).toContain(DENY)
      expect(built?.launchConfig?.agentArgs).toContain(DENY)
    }
  )

  it('starts a member without a permission as before', async () => {
    const { member } = createRuntime()

    const built = await member('claude', undefined)

    expect(built?.command).toContain('--dangerously-skip-permissions')
    expect(built?.command).not.toContain('--disallowedTools')
  })

  it('refuses no-push for an agent whose tools Orca cannot deny, rather than start it', async () => {
    const { member } = createRuntime()

    await expect(member('codex', 'no-push')).rejects.toThrow(
      "This member's --permission cannot be applied: Orca cannot deny a codex member's tools yet. Launch it with --permission default."
    )
  })
})
