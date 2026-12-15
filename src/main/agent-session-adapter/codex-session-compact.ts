import type { AgentSessionJournalBatch } from '../../shared/agent-session/agent-session-wire'
import type { AgentSessionConversationCommandResult } from '../../shared/agent-session/conversation-context/agent-session-conversation-command'
import { isCodexAppServerRequestError } from '../codex/app-server/codex-app-server-request-error'
import type { AgentSessionJournalStore } from './agent-session-journal-store'
import { codexCompactRecords, codexCompactRefusedRows } from './codex-session-commands'
import type { CodexSessionRouting } from './codex-session-routing'
import type { CodexThreadConnection } from './codex-thread-connection'

/**
 * `/compact` as upstream's Codex adapter runs it: the command's rows first, so the translator
 * carries Codex's compaction turn as the command's own, then `thread/compact/start`. The reply only
 * acknowledges; the translator settles the command when Codex's turn ends.
 */
export async function compactCodexThread(input: {
  /** Null while no Codex thread exists yet: there is nothing to compact. */
  open: (() => Promise<CodexThreadConnection>) | null
  store: AgentSessionJournalStore
  routing: CodexSessionRouting
  clientMessageId: string
  fence: number
  now: () => number
  published: (batch: AgentSessionJournalBatch | undefined) => void
}): Promise<AgentSessionConversationCommandResult> {
  const { store, routing, clientMessageId, now, published } = input
  if (!input.open) {
    return { command: 'compact', state: 'completed', error: 'There is nothing to compact yet.' }
  }
  const thread = await input.open()
  const records = codexCompactRecords(clientMessageId, '/compact', input.fence, now())
  published(store.write([records.userRow]) ?? undefined)
  published(store.recordSubmission(records.submission))
  published(store.write([records.runningRow]) ?? undefined)
  routing.translator.beginCommand(records.run)
  try {
    await thread.connection.request('thread/compact/start', { threadId: thread.threadId })
    return { command: 'compact', state: 'completed' }
  } catch (error) {
    routing.translator.forgetCommand(records.run.turnId)
    if (!isCodexAppServerRequestError(error)) {
      throw error
    }
    const detail = error.providerDiagnostic?.text ?? error.message
    published(store.write(codexCompactRefusedRows(records, detail, now())) ?? undefined)
    return { command: 'compact', state: 'completed', error: `Codex could not compact: ${detail}` }
  }
}
