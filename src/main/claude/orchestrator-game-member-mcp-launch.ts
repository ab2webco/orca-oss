import { isDirectClaudeCommand } from '../../shared/claude-agent-teams-tmux-compat'

const grantError = (reason: string): Error =>
  new Error(`This member's MCP grant cannot be applied: ${reason}. Launch it without --mcp.`)

// Why throw: a launch the args could not ride would load every server while the lead reads a grant.
export function assertMemberMcpGrantCarried(
  grant: readonly string[] | undefined,
  launch: { agent: string; command: string | undefined; member: unknown }
): void {
  if (grant === undefined) {
    return
  }
  if (launch.agent !== 'claude') {
    throw grantError(`Orca cannot narrow a ${launch.agent} member's servers yet`)
  }
  if (launch.member === null) {
    throw grantError('it runs over SSH or in a shell Orca cannot pass Claude args to')
  }
  if (!isDirectClaudeCommand(launch.command)) {
    throw grantError('its Claude command is a custom wrapper')
  }
}
