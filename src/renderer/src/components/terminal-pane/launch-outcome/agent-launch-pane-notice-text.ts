// ORCA-1718 stand-in: upstream's launch notice wording; the tab-outcome and legacy error parsers stay unported.
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import type { AgentLaunchPaneOutcome } from '../../../../../shared/agent-launch/contracts/agent-launch-pane-verdict'
import { tuiAgentDisplayName } from '../../../../../shared/agent-launch/catalog/tui-agent-display-names'
import { joinSentences } from '../../../../../shared/text/sentence-joining'

/** The recorded reason in words a user can act on; null when it names nothing they can fix. */
function notStartedReason(code: string, agent: string, t: Translate = translate): string | null {
  if (code.includes('ENOENT')) {
    return t(
      'auto.components.terminal.pane.AgentLaunchPaneNotice.commandNotFound',
      "{{agent}} couldn't start because its command wasn't found on this machine.",
      { agent }
    )
  }
  if (code === 'agent_session_exited_during_start') {
    return t(
      'auto.components.terminal.pane.AgentLaunchPaneNotice.exitedDuringStart',
      '{{agent}} exited while starting.',
      { agent }
    )
  }
  if (code === 'worktree_not_found') {
    return t(
      'auto.components.terminal.pane.AgentLaunchPaneNotice.workspaceGone',
      "{{agent}} couldn't start because its workspace is no longer available.",
      { agent }
    )
  }
  return null
}

export function agentLaunchPaneNoticeText(
  refusal: AgentLaunchPaneOutcome,
  agentId?: string | null,
  t: Translate = translate
): string {
  const agent =
    tuiAgentDisplayName(agentId ?? '') ??
    t('auto.components.terminal.pane.AgentLaunchPaneNotice.agent', 'The agent')
  if (refusal.initialOutputDiagnostic === 'git-bash-console-capacity') {
    const explanation = t(
      'auto.components.terminal.pane.AgentLaunchPaneNotice.gitBashConsoleCapacity',
      'Git Bash reported its limit of 128 open terminals on this PC while starting {{agent}}. Close some Git Bash terminals and try again.',
      { agent }
    )
    return refusal.kind === 'unconfirmed'
      ? joinSentences([
          t(
            'auto.components.terminal.pane.AgentLaunchPaneNotice.unconfirmed',
            "Couldn't confirm {{agent}} started. Check its terminal before trying again.",
            { agent }
          ),
          explanation
        ])
      : explanation
  }
  if (refusal.kind === 'unconfirmed') {
    return t(
      'auto.components.terminal.pane.AgentLaunchPaneNotice.unconfirmed',
      "Couldn't confirm {{agent}} started. Check its terminal before trying again.",
      { agent }
    )
  }
  const reason =
    notStartedReason(refusal.code, agent, t) ??
    t(
      'auto.components.terminal.pane.AgentLaunchPaneNotice.notStarted',
      "{{agent}} couldn't start.",
      { agent }
    )
  const action =
    refusal.code === 'worktree_not_found'
      ? t(
          'auto.components.terminal.pane.AgentLaunchPaneNotice.restoreWorkspace',
          'Restore the workspace folder or open an available workspace, then try again.'
        )
      : t(
          'auto.components.terminal.pane.AgentLaunchPaneNotice.tryInTerminal',
          'Run it in a terminal in this folder to see why, then try again.'
        )
  return joinSentences([reason, action])
}
