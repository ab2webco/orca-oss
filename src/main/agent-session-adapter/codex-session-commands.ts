import { createHash } from 'node:crypto'
import { agentJournalSubmissionKey } from '../../shared/agent-session/journal/agent-session-journal-item-key'
import {
  AGENT_JOURNAL_THREAD_SCOPE,
  type AgentJournalSubmission
} from '../../shared/agent-session/journal/agent-session-journal-types'
import { agentJournalTurnBody } from '../../shared/agent-session/lifecycle/records/agent-session-turn-record'
import { structuredAgentSessionCommandTurn } from '../../shared/agent-session/view/structured-agent-session-command-turn-identity'
import {
  agentSessionFailureFact,
  providerDiagnostic
} from '../../shared/agent-session/failures/agent-session-failure'
import { agentSessionFailureWords } from '../../shared/agent-session/failures/agent-session-failure-words'
import type { StructuredAgentSessionCommandRun } from '../native-chat/agent-session-wire/providers/structured-agent-session-adapter'
import type { ProjectedJournalRow } from './claude-sdk-journal-projection'
import type { CodexSendBlock } from './codex-server-requests'

/** Upstream's Codex conversation command this chat runs: `/compact`, sent as the typed text. */
const COMPACT = /^\/compact(?:\s+([\s\S]*\S))?\s*$/

/** The compact command a send carries, if its one text block is `/compact [instructions]`. */
export function codexCompactCommand(blocks: readonly CodexSendBlock[]): { text: string } | null {
  if (blocks.length !== 1 || blocks[0]!.type !== 'text') {
    return null
  }
  const text = blocks[0]!.text.trim()
  return COMPACT.test(text) ? { text } : null
}

export type CodexCompactRecords = {
  submission: AgentJournalSubmission
  /** The person's `/compact`, marked as the command so no reader parses its text. */
  userRow: ProjectedJournalRow
  /** The command's own turn, running until the translator settles it on Codex's turn end. */
  runningRow: ProjectedJournalRow
  run: StructuredAgentSessionCommandRun
}

/** What upstream's host writes before `thread/compact/start`, so the translator carries the command. */
export function codexCompactRecords(
  clientMessageId: string,
  text: string,
  fence: number,
  now: number
): CodexCompactRecords {
  const userItemId = agentJournalSubmissionKey(clientMessageId)
  const turn = structuredAgentSessionCommandTurn(clientMessageId)
  const running = agentJournalTurnBody({
    turnId: turn.turnId,
    state: 'running',
    userItemId,
    requestedAt: now,
    startedAt: now
  })
  return {
    submission: {
      clientMessageId,
      fence,
      payloadFingerprint: createHash('sha256').update(text).digest('hex'),
      dispatchState: 'accepted',
      providerItemId: null,
      reason: null,
      submittedAt: now,
      resolvedAt: now
    },
    userRow: {
      itemId: userItemId,
      body: {
        kind: 'message',
        role: 'user',
        blocks: [{ type: 'text', text }],
        command: { name: 'compact' }
      },
      turnScope: AGENT_JOURNAL_THREAD_SCOPE
    },
    runningRow: { itemId: turn.itemId, body: running, turnScope: AGENT_JOURNAL_THREAD_SCOPE },
    run: {
      clientMessageId,
      turnId: turn.turnId,
      identity: turn.identity,
      resultIdentity: turn.resultIdentity,
      running
    }
  }
}

/** Codex refused `thread/compact/start`: the command's turn ends failed, with the reason as its row. */
export function codexCompactRefusedRows(
  records: CodexCompactRecords,
  detail: string,
  now: number
): ProjectedJournalRow[] {
  const turnScope = { kind: 'turn' as const, turnItemId: records.runningRow.itemId }
  const fact = agentSessionFailureFact('compactionFailed', {
    detail: providerDiagnostic(detail, 'person')
  })
  const words = agentSessionFailureWords(fact, { surface: 'row', agentName: 'Codex' })
  return [
    {
      itemId: `${records.runningRow.itemId}:refused`,
      body: { kind: 'status', ...words, tone: 'error' },
      turnScope
    },
    {
      itemId: records.runningRow.itemId,
      body: agentJournalTurnBody({
        ...records.run.running,
        state: 'completed',
        outcome: 'failure',
        completedAt: now
      }),
      turnScope: AGENT_JOURNAL_THREAD_SCOPE
    }
  ]
}
