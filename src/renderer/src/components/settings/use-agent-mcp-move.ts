import { useState } from 'react'
import { translate, getIntlLocale } from '@/i18n/i18n'
import { useConfirmationDialog } from '@/components/confirmation-dialog-context'
import type { McpAgent } from '../../../../shared/agent-mcp-servers'
import { MCP_AGENT_LABELS } from './mcp-servers-pane-model'

export type AgentMcpMoveTarget = { agent: McpAgent; names: string[] }

/** What a move did, kept as data so the page designs the message. */
export type AgentMcpMoveNotice = {
  moved: string[]
  backups: { agent: McpAgent; path: string }[]
  refused: { name: string; reason: string }[]
  failures: string[]
}

const listOf = (items: string[]): string =>
  new Intl.ListFormat(getIntlLocale(), { type: 'conjunction' }).format(items)

/**
 * "Move to Orca": a confirm, then each agent's servers moved in main. Why a confirm: the move
 * rewrites the agent's own config, after a backup next to it.
 */
export function useAgentMcpMove(args: { connectionId: string | null; onMoved: () => void }): {
  move: (targets: AgentMcpMoveTarget[]) => Promise<void>
  notice: AgentMcpMoveNotice | null
} {
  const confirm = useConfirmationDialog()
  const [notice, setNotice] = useState<AgentMcpMoveNotice | null>(null)

  const move = async (targets: AgentMcpMoveTarget[]): Promise<void> => {
    const count = targets.reduce((sum, one) => sum + one.names.length, 0)
    // Why possessive per agent: "removed from the Claude, Codex config" reads as one broken noun.
    const owners = listOf(
      targets.map((one) =>
        translate('auto.components.settings.mcpServers.agentOwn', "{{value0}}'s", {
          value0: MCP_AGENT_LABELS[one.agent]
        })
      )
    )
    const confirmed = await confirm({
      title: translate(
        'auto.components.settings.mcpServers.moveTitle',
        'Move {{value0}} to Orca?',
        {
          value0:
            count === 1
              ? targets[0].names[0]
              : translate('auto.components.settings.mcpServers.moveCount', '{{value0}} servers', {
                  value0: String(count)
                })
        }
      ),
      description: translate(
        'auto.components.settings.mcpServers.moveBody',
        'Orca keeps them and gives them to new sessions. They are removed from {{value0}} config, after a backup is saved next to it.',
        { value0: owners }
      ),
      confirmLabel: translate('auto.components.settings.mcpServers.moveConfirm', 'Move to Orca')
    })
    if (!confirmed) {
      return
    }
    const next: AgentMcpMoveNotice = { moved: [], backups: [], refused: [], failures: [] }
    for (const target of targets) {
      try {
        const result = await window.api.agentMcpServers.move({
          ...(args.connectionId ? { connectionId: args.connectionId } : {}),
          ...target
        })
        next.moved.push(...result.moved)
        next.refused.push(...result.refused)
        if (result.backup) {
          next.backups.push({ agent: target.agent, path: result.backup })
        }
      } catch (error) {
        next.failures.push(error instanceof Error ? error.message : String(error))
      }
    }
    setNotice(next)
    args.onMoved()
  }

  return { move, notice }
}
