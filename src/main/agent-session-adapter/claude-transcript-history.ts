import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { normalizeAgentSessionConversationName } from '../../shared/agent-session/conversation-naming/agent-session-conversation-name'
import { isLocalCommandOutputText } from '../../shared/native-chat/tools/native-chat-command-output'
import { parseJsonObject } from '../ai-vault/session-scanner-values'
import { claudeInterruptedMessageId } from '../native-chat/transcript-turn-markers'
import type {
  ClaudeSdkJournalProjector,
  ProjectedJournalRow
} from './claude-sdk-journal-projection'

export type ClaudeTranscriptRecord = Record<string, unknown>

const CLAUDE_SESSION_ID = /^[\w-]+$/

async function readTranscriptRecords(
  projectsRoot: string,
  claudeSessionId: string
): Promise<ClaudeTranscriptRecord[]> {
  if (!CLAUDE_SESSION_ID.test(claudeSessionId)) {
    return []
  }
  const projects = await readdir(projectsRoot).catch(() => [])
  for (const project of projects) {
    const text = await readFile(
      join(projectsRoot, project, `${claudeSessionId}.jsonl`),
      'utf8'
    ).catch(() => null)
    if (text !== null) {
      return text.split('\n').flatMap((line): ClaudeTranscriptRecord[] => {
        const record = parseJsonObject(line)
        return record ? [record] : []
      })
    }
  }
  return []
}

/**
 * The conversation Claude saved as `<projects>/<project>/<session>.jsonl`, as the chain of records
 * that ends at its newest message: a rewound branch or a sidechain is not part of it.
 */
export async function readClaudeTranscript(
  projectsRoot: string,
  claudeSessionId: string
): Promise<ClaudeTranscriptRecord[]> {
  return activeChain(await readTranscriptRecords(projectsRoot, claudeSessionId))
}

/** The name the person gave the conversation, else the newest one Claude generated for it. */
export async function readClaudeTranscriptTitle(
  projectsRoot: string,
  claudeSessionId: string
): Promise<string | null> {
  let custom: string | null = null
  let generated: string | null = null
  for (const record of await readTranscriptRecords(projectsRoot, claudeSessionId)) {
    if (record.type === 'custom-title') {
      custom = normalizeAgentSessionConversationName(record.customTitle) ?? custom
    } else if (record.type === 'ai-title') {
      generated = normalizeAgentSessionConversationName(record.aiTitle) ?? generated
    }
  }
  return custom ?? generated
}

function isConversationRecord(record: ClaudeTranscriptRecord): boolean {
  return (record.type === 'user' || record.type === 'assistant') && record.isSidechain !== true
}

function activeChain(records: ClaudeTranscriptRecord[]): ClaudeTranscriptRecord[] {
  const byUuid = new Map<unknown, ClaudeTranscriptRecord>()
  for (const record of records) {
    byUuid.set(record.uuid, record)
  }
  const chain: ClaudeTranscriptRecord[] = []
  const seen = new Set<unknown>()
  let record = records.findLast(isConversationRecord)
  while (record && !seen.has(record.uuid)) {
    seen.add(record.uuid)
    chain.push(record)
    record = record.parentUuid ? byUuid.get(record.parentUuid) : undefined
  }
  return chain.toReversed().filter(isConversationRecord)
}

/** A turn Claude started for something other than the person: a plugin's prompt, a task's notice. */
function startedByClaude(record: ClaudeTranscriptRecord): boolean {
  const kind = (record.origin as { kind?: unknown } | undefined)?.kind
  return kind !== undefined && kind !== 'human'
}

function promptText(record: ClaudeTranscriptRecord, content: unknown): string | null {
  if (record.isMeta === true || record.isSynthetic === true || record.isCompactSummary === true) {
    return null
  }
  const text =
    typeof content === 'string'
      ? content
      : Array.isArray(content)
        ? content
            .flatMap((block: { type?: unknown; text?: unknown }) =>
              block.type === 'text' && typeof block.text === 'string' ? [block.text] : []
            )
            .join('\n')
        : ''
  return text.trim() && !isLocalCommandOutputText(text) ? text : null
}

/** Journal rows for a saved conversation, written through the projector the chat goes on with. */
export function claudeTranscriptRows(
  projector: ClaudeSdkJournalProjector,
  records: readonly ClaudeTranscriptRecord[]
): ProjectedJournalRow[] {
  const rows: ProjectedJournalRow[] = []
  for (const record of records) {
    const message = record.message as { content?: unknown } | undefined
    const uuid = String(record.uuid)
    if (!message) {
      continue
    }
    if (record.type === 'assistant') {
      // Why the record's uuid: Claude saves each content block of one API message as its own record.
      const content = Array.isArray(message.content) ? message.content : []
      rows.push(...projector.projectAssistant(uuid, content))
      continue
    }
    if (claudeInterruptedMessageId(record)) {
      rows.push(...projector.interrupted())
      continue
    }
    const prompt = promptText(record, message.content)
    if (prompt !== null && startedByClaude(record)) {
      rows.push(...projector.restoredTurnEnded())
    } else if (prompt !== null) {
      rows.push(
        ...projector.restoredTurnEnded(),
        ...projector.userSent(uuid, [{ type: 'text', text: prompt }])
      )
    }
    rows.push(...projector.projectToolResults(message.content))
  }
  rows.push(...projector.restoredTurnEnded())
  return [...rows, ...unfinishedToolCalls(rows)]
}

/** Calls the saved conversation never answered: nothing will, so they stop reading as running. */
function unfinishedToolCalls(rows: readonly ProjectedJournalRow[]): ProjectedJournalRow[] {
  const latest = new Map(rows.map((row) => [row.itemId, row]))
  return [...latest.values()].flatMap((row) =>
    row.body.kind === 'tool-call' && row.body.state === 'running'
      ? [
          {
            ...row,
            body: { ...row.body, state: 'failed' as const, endedAs: 'unverifiable' as const }
          }
        ]
      : []
  )
}
