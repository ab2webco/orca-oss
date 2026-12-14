import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { normalizeAgentSessionConversationName } from '../../shared/agent-session/conversation-naming/agent-session-conversation-name'
import { claudeMessageWithoutSyntheticText } from '../../shared/agent-hook-listener/providers/claude/transcripts/claude-synthetic-message'
import { isLocalCommandOutputText } from '../../shared/native-chat/tools/native-chat-command-output'
import { imageSourcePathFromText } from '../../shared/native-chat/transcript/images/native-chat-image-transcript-markers'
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

function contentText(content: unknown): string {
  return typeof content === 'string'
    ? content
    : Array.isArray(content)
      ? content
          .flatMap((block: { type?: unknown; text?: unknown }) =>
            block.type === 'text' && typeof block.text === 'string' ? [block.text] : []
          )
          .join('\n')
      : ''
}

function promptText(record: ClaudeTranscriptRecord, content: unknown): string | null {
  if (record.isMeta === true || record.isSynthetic === true || record.isCompactSummary === true) {
    return null
  }
  const text = contentText(content)
  return text.trim() && !isLocalCommandOutputText(text) ? text : null
}

const STOP_MARKER = /^\[Request interrupted by user/

/** The paths in Claude's "[Image: source: <path>]" record for a prompt's images: its inline copy
 *  has no path, so this companion is what shows the image again. Keyed by the prompt it follows. */
function imageSourcesByPrompt(records: readonly ClaudeTranscriptRecord[]): Map<unknown, string[]> {
  const byPrompt = new Map<unknown, string[]>()
  for (const record of records) {
    const content = (record.message as { content?: unknown } | undefined)?.content
    const texts = Array.isArray(content)
      ? content.map((block: { type?: unknown; text?: unknown }) =>
          block.type === 'text' && typeof block.text === 'string' ? block.text : null
        )
      : [typeof content === 'string' ? content : null]
    const paths = texts.map((text) => (text === null ? null : imageSourcePathFromText(text)))
    if (record.type !== 'user' || record.isMeta !== true || !paths.length || paths.includes(null)) {
      continue
    }
    const key = record.promptId ?? record.parentUuid
    byPrompt.set(key, [...(byPrompt.get(key) ?? []), ...(paths as string[])])
  }
  return byPrompt
}

/** Claude's record of a Stop: older CLIs name the cut message, newer ones mark the cancel. */
function isStopMarker(record: ClaudeTranscriptRecord, content: unknown): boolean {
  if (claudeInterruptedMessageId(record) || record.interruptedByCancel === true) {
    return true
  }
  return record.type === 'user' && STOP_MARKER.test(contentText(content).trim())
}

function savedAt(record: ClaudeTranscriptRecord): number | undefined {
  const at = typeof record.timestamp === 'string' ? Date.parse(record.timestamp) : Number.NaN
  return Number.isFinite(at) && at > 0 ? at : undefined
}

/** Journal rows for a saved conversation, written through the projector the chat goes on with.
 *  Each turn is timed from its prompt to the last record Claude saved for it, as upstream reads it. */
export function claudeTranscriptRows(
  projector: ClaudeSdkJournalProjector,
  records: readonly ClaudeTranscriptRecord[]
): ProjectedJournalRow[] {
  const rows: ProjectedJournalRow[] = []
  const images = imageSourcesByPrompt(records)
  let lastWorkAt: number | undefined
  for (const record of records) {
    const message = record.message as { content?: unknown } | undefined
    const uuid = String(record.uuid)
    const at = savedAt(record)
    if (!message) {
      continue
    }
    if (record.type === 'assistant') {
      // Why: the CLI writes "No response requested." to repair a resumed Stop; it is not a reply.
      const own = claudeMessageWithoutSyntheticText(record)?.message as typeof message | undefined
      if (!own) {
        continue
      }
      lastWorkAt = at ?? lastWorkAt
      // Why the record's uuid: Claude saves each content block of one API message as its own record.
      const content = Array.isArray(own.content) ? own.content : []
      rows.push(...projector.projectAssistant(uuid, content))
      continue
    }
    if (isStopMarker(record, message.content)) {
      rows.push(...projector.interrupted(at ?? lastWorkAt))
      continue
    }
    const prompt = promptText(record, message.content)
    if (prompt !== null && startedByClaude(record)) {
      rows.push(...projector.restoredTurnEnded(lastWorkAt))
    } else if (prompt !== null) {
      rows.push(
        ...projector.restoredTurnEnded(lastWorkAt),
        ...projector.userSent(
          uuid,
          [
            { type: 'text', text: prompt },
            ...(images.get(record.promptId ?? record.uuid) ?? []).map((path) => ({
              type: 'image-ref' as const,
              path
            }))
          ],
          at
        )
      )
      lastWorkAt = at
    }
    const results = projector.projectToolResults(message.content)
    if (results.length > 0) {
      // Why only results: a local command or meta record between turns is not the turn's work.
      lastWorkAt = at ?? lastWorkAt
    }
    rows.push(...results)
  }
  rows.push(...projector.restoredTurnEnded(lastWorkAt))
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
