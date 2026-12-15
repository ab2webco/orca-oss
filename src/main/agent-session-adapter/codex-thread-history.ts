import type { CodexAppServerConnection } from '../codex/app-server/codex-app-server-connection-types'

const TURN_PAGE_LIMIT = 100
const MAX_TURN_PAGES = 20

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null
}

/**
 * A resumed thread's saved turns with their full items, oldest first, paged newest first with
 * `thread/turns/list` as upstream's history pages read them.
 */
export async function readCodexThreadTurns(
  connection: Pick<CodexAppServerConnection, 'request'>,
  threadId: string
): Promise<unknown[]> {
  const turns: unknown[] = []
  let cursor: string | null = null
  for (let page = 0; page < MAX_TURN_PAGES; page += 1) {
    const reply = record(
      await connection.request('thread/turns/list', {
        threadId,
        cursor,
        sortDirection: 'desc',
        limit: TURN_PAGE_LIMIT,
        itemsView: 'full'
      })
    )
    turns.push(...(Array.isArray(reply?.data) ? reply.data : []))
    cursor = typeof reply?.nextCursor === 'string' && reply.nextCursor ? reply.nextCursor : null
    if (!cursor) {
      break
    }
  }
  return turns.toReversed()
}
