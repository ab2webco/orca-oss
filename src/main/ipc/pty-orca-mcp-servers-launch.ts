import type { AgentStartupShell } from '../../shared/tui-agent-startup-shell'
import type { OrcaMcpServer } from '../../shared/orca-mcp-servers'
import {
  claudeOrcaMcpServersLaunchOf,
  codexOrcaMcpServersLaunchOf
} from '../../shared/orca-mcp-servers-launch'
import { withOrchestratorGameArgs } from '../claude/orchestrator-game-launch'

const DIRECT_AGENT = /^(?:\S*\/)?(claude|codex)(?:\s|$)/

/**
 * A new Claude or Codex session with Orca's own servers ("Yours") added after the executable.
 * Why the skips:
 * - a member launched with a grant (`--strict-mcp-config`) gets only its grant;
 * - a command that already carries them, such as a relaunch, is left alone;
 * - a wrapper or shell pipeline has no executable to put the args after;
 * - cmd quoting would mangle the JSON, so it is left alone too.
 */
export function withOrcaMcpServersCommand(args: {
  command: string | undefined
  servers: readonly OrcaMcpServer[]
  shell: AgentStartupShell | null
}): { command: string | undefined; env: Record<string, string> } {
  const unchanged = { command: args.command, env: {} }
  const command = args.command?.trim() ?? ''
  const agent = DIRECT_AGENT.exec(command)?.[1]
  if (
    args.servers.length === 0 ||
    agent === undefined ||
    args.shell === null ||
    args.shell === 'cmd' ||
    /[;&|<>`]/.test(command) ||
    command.includes('--strict-mcp-config') ||
    command.includes('ORCA_MCP_') ||
    args.servers.some((one) => command.includes(`mcp_servers.${one.name}.`))
  ) {
    return unchanged
  }
  const launch =
    agent === 'claude'
      ? claudeOrcaMcpServersLaunchOf(args.servers)
      : codexOrcaMcpServersLaunchOf(args.servers)
  if (launch.args.length === 0) {
    return unchanged
  }
  return { command: withOrchestratorGameArgs(command, launch, args.shell), env: launch.env }
}

/** Whether a command could take the servers, so a plain terminal skips reading the store. */
export function isOrcaMcpServersAgentCommand(command: string | undefined): boolean {
  return DIRECT_AGENT.test(command?.trim() ?? '')
}
