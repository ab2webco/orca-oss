import type { AgentChatPermissionMode } from '../../shared/agent-launch/permissions/agent-chat-permission-mode'
import type { AgentJournalSkillRef } from '../../shared/agent-session/journal/agent-session-journal-types'
import { pickedSkillsInText } from '../../shared/agent-session/requests/structured-agent-session-send-mutation'
import type {
  CodexAppServerConnection,
  CodexAppServerServerRequest
} from '../codex/app-server/codex-app-server-connection-types'
import {
  CODEX_MCP_ELICITATION_METHOD,
  isCodexPromptMethod,
  type CodexPendingPrompt,
  type CodexPromptRegistry
} from '../codex/structured/prompts/codex-prompt-registry'

/** What became of a request Codex blocked on: a prompt the person answers, or Orca's own reply. */
export type CodexServerRequestDisposition =
  | { kind: 'prompt'; prompt: CodexPendingPrompt }
  | { kind: 'responded' }

/**
 * Upstream's answers for the blocking requests a chat does not show (codex-server-request-
 * disposition.ts, whose imports reach upstream's bots): a prompt method becomes a row, the rest are
 * declined so Codex never waits on a request nobody can see.
 */
export function disposeCodexServerRequest(
  registry: CodexPromptRegistry,
  connection: Pick<CodexAppServerConnection, 'respond' | 'respondWithError'>,
  request: CodexAppServerServerRequest
): CodexServerRequestDisposition {
  if (isCodexPromptMethod(request.method)) {
    const prompt = registry.register(request)
    if (prompt) {
      return { kind: 'prompt', prompt }
    }
    if (request.method === CODEX_MCP_ELICITATION_METHOD) {
      connection.respond(request.id, { action: 'decline', content: null, _meta: null })
      return { kind: 'responded' }
    }
    connection.respondWithError(request.id, -32001, `Orca could not model ${request.method}`)
    return { kind: 'responded' }
  }
  switch (request.method) {
    case 'item/permissions/requestApproval':
      connection.respond(request.id, { permissions: {}, scope: 'turn', strictAutoReview: true })
      break
    case 'item/tool/call':
      connection.respond(request.id, { contentItems: [], success: false })
      break
    case 'applyPatchApproval':
    case 'execCommandApproval':
      connection.respond(request.id, { decision: 'abort' })
      break
    case 'account/chatgptAuthTokens/refresh':
    case 'attestation/generate':
      connection.respondWithError(request.id, -32001, `Orca does not answer ${request.method}`)
      break
    default:
      connection.respondWithError(
        request.id,
        -32000,
        `Orca rejected unrecognized blocking request ${request.method}`
      )
  }
  return { kind: 'responded' }
}

/** A composer block as the chat sends it. */
export type CodexSendBlock =
  | { type: 'text'; text: string }
  | { type: 'image-ref'; path?: string; url?: string; alt?: string }

export type CodexTurnInputItem =
  | { type: 'text'; text: string }
  | { type: 'localImage'; path: string }
  | { type: 'image'; url: string }
  | { type: 'skill'; name: string; path: string }

/** Upstream's turn input: text as text, an image by its path, else by its URL, then each picked
 *  skill the text names with `$name`. */
export function codexTurnInput(
  blocks: readonly CodexSendBlock[],
  skills: readonly AgentJournalSkillRef[] = []
): CodexTurnInputItem[] {
  const input: CodexTurnInputItem[] = []
  for (const block of blocks) {
    if (block.type === 'text') {
      if (block.text) {
        input.push({ type: 'text', text: block.text })
      }
    } else if (block.path) {
      input.push({ type: 'localImage', path: block.path })
    } else if (block.url) {
      input.push({ type: 'image', url: block.url })
    }
  }
  const text = blocks.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('\n')
  for (const skill of pickedSkillsInText(text, skills)) {
    input.push({ type: 'skill', name: skill.name, path: skill.path })
  }
  return input
}

/**
 * The per-turn half of a permission mode, as upstream's turn permission sends it: Ask and Full
 * access state their sandbox; Auto keeps the workspace-write sandbox its thread opened with.
 */
export function codexTurnPermission(mode: AgentChatPermissionMode): Record<string, unknown> {
  if (mode === 'full-access') {
    return { approvalPolicy: 'never', sandboxPolicy: { type: 'dangerFullAccess' } }
  }
  if (mode === 'auto') {
    return { approvalPolicy: 'on-request', approvalsReviewer: 'auto_review' }
  }
  return {
    approvalPolicy: 'on-request',
    approvalsReviewer: 'user',
    sandboxPolicy: { type: 'readOnly' }
  }
}
