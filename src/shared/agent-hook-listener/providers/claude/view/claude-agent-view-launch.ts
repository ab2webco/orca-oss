import { findClaudeExecutableIndex } from '../../../../agent-launch/startup/agent-resume-launch-command'
import { withArgsAfterAgentExecutable } from '../../../../agent-launch/startup/agent-executable-args'
import {
  quoteStartupArg,
  type AgentStartupShell
} from '../../../../agent-launch/startup/tui-agent-startup-shell'

export function withClaudeAgentViewPlugin(
  command: string,
  root: string,
  // Why: our terminal shell type adds fish, which argument insertion treats as POSIX.
  shell: AgentStartupShell | 'fish'
): string {
  return (
    withArgsAfterAgentExecutable(
      command,
      shell === 'fish' ? 'posix' : shell,
      findClaudeExecutableIndex,
      ` --plugin-dir ${quoteStartupArg(root, shell === 'fish' ? 'posix' : shell)}`
    ) ?? command
  )
}
