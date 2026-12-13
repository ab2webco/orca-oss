import type { AgentSessionSlashCommand } from '../../shared/agent-session/agent-session-wire'
import type { CodexAppServerConnection } from '../codex/app-server/codex-app-server-connection-types'
import {
  codexReportCommandRows,
  isCodexSkillsListUnsupported,
  requestCodexSkillReport
} from '../codex/structured/catalog/codex-skill-list'

// Why not /clear: this chat runs /compact only, and the composer refuses a command no host runs.
function runnable(rows: readonly AgentSessionSlashCommand[]): AgentSessionSlashCommand[] {
  return rows.filter((row) => row.name !== 'clear')
}

/** A Codex chat's `/` menu as upstream's skill report builds it: Codex's commands, then its skills. */
export class CodexSessionCommands {
  private rows: AgentSessionSlashCommand[] | null = null

  catalog(): AgentSessionSlashCommand[] {
    return this.rows ?? runnable(codexReportCommandRows())
  }

  /** Reads the skills Codex loads for the chat's folder; an older Codex keeps the commands alone. */
  async refresh(connection: Pick<CodexAppServerConnection, 'request'>, cwd: string): Promise<void> {
    try {
      this.rows = runnable(await requestCodexSkillReport(connection, cwd))
    } catch (error) {
      if (!isCodexSkillsListUnsupported(error)) {
        throw error
      }
    }
  }
}
